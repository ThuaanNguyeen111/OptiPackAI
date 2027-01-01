import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppException } from '../../../common/exceptions/app-exception';
import { PLATFORM_LABELS } from '../../marketplace-integration/enums/platform.enum';
import { ShippingSettings, ShippingSettingsDocument } from '../../shipping/schemas/shipping-settings.schema';
import { User, UserDocument } from '../../users/schemas/user.schema';
import { Warehouse, WarehouseDocument } from '../../warehouse/schemas/warehouse.schema';
import { DASHBOARD_ERROR_CODES } from '../dashboard.errors';
import { DashboardService } from '../dashboard.service';
import { MoneyService } from '../money/money.service';
import { OperationsService } from '../operations/operations.service';
import { vnDayKey, vnDaysBetween } from '../utils/dashboard-metrics.util';
import { toCsvFiles, toPdf, toXlsx, type ReportHeading } from './report-files';
import { REPORT_FORMATS, REPORT_SECTIONS, reportSections, type ReportFormat, type ReportSectionId } from './report-tables';

export interface ReportFile { filename: string; contentType: string; body: Buffer }

const CONTENT_TYPE = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
} as const;

/** `charts` (CSV không chứa được biểu đồ nên bỏ qua) và `compare`: bỏ trống = có. */
const YES_NO: readonly string[] = ['true', 'false'];
/** Mục đã bỏ khỏi trang, trang web cũ còn mở có thể vẫn gửi lên. */
const RETIRED_SECTION = 'channels';
/** `assets` nằm cạnh `src` khi chạy trên máy, cạnh `dist` trong Docker. */
const LOGO_PATHS = ['../../../../assets', '../../../../../assets'].map((up) => join(__dirname, up, 'logo/logo-icon-512.png'));

const slashed = (day: string): string => day.split('-').reverse().join('/');

/** 26/12/2026 — Xuất trang Báo cáo. Số lấy đúng từ các service đang trả cho màn hình, không có câu truy vấn riêng. */
@Injectable()
export class ReportExportService {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly money: MoneyService,
    private readonly operations: OperationsService,
    @InjectModel(ShippingSettings.name) private readonly settingsModel: Model<ShippingSettingsDocument>,
    @InjectModel(Warehouse.name) private readonly warehouseModel: Model<WarehouseDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  private readonly logger = new Logger(ReportExportService.name);

  async export(query: { from?: string; to?: string; platform?: string; sections?: string; format?: string; charts?: string; compare?: string }, userId: string, now: Date = new Date()): Promise<ReportFile> {
    const format = REPORT_FORMATS.find((f) => f === query.format);
    if (!format) throw this.invalid('format', query.format, REPORT_FORMATS);
    const ids = this.sectionIds(query.sections);
    for (const field of ['charts', 'compare'] as const) if (query[field] !== undefined && !YES_NO.includes(query[field])) throw this.invalid(field, query[field], YES_NO);
    const range = this.money.range(query.from, query.to, now);
    const platform = this.money.platform(query.platform);
    // Ba phần cùng một khoảng, kể cả khi `to` bỏ trống.
    const args = [range.from.toISOString(), range.to.toISOString(), query.platform] as const;
    const [orders, summary, operations] = await Promise.all([
      this.money.ordersByDay(...args, now),
      this.dashboard.summary(...args, now),
      this.operations.report(...args, now),
    ]);
    if (orders.total.ordersReceived + orders.total.ordersDelivered + operations.packing.parcels + summary.delivery.shipmentsCreated === 0) {
      throw new AppException(DASHBOARD_ERROR_CODES.REPORT_EMPTY, 'Không có đơn nào trong khoảng ngày và sàn này nên chưa có gì để xuất.', HttpStatus.CONFLICT, {
        from: args[0], to: args[1], platform: platform ?? null,
      });
    }
    // Cùng khoảng ngày trước mà trang web đang so; xem "Tất cả" thì trước đó không có gì để so.
    const compared = query.compare !== 'false';
    const before = [range.previousFrom.toISOString(), range.previousTo.toISOString(), query.platform] as const;
    const [oldSummary, oldOperations, shop, user, logo] = await Promise.all([
      compared ? this.dashboard.summary(...before, now) : null,
      compared ? this.operations.report(...before, now) : null,
      this.shop(),
      this.userModel.findById(userId).select('name').lean<{ name?: string } | null>(),
      this.logo(),
    ]);
    const first = vnDayKey(range.from);
    const last = vnDayKey(new Date(range.to.getTime() - 1));
    const [oldFirst, oldLast] = [vnDayKey(range.previousFrom), vnDayKey(new Date(range.previousTo.getTime() - 1))];
    const days = vnDaysBetween(range.from, range.to).length;
    const name = days > 1 ? `${String(days)} ngày trước` : last === vnDayKey(now) ? 'Hôm qua' : 'Ngày trước';
    const previous = oldSummary && oldOperations ? { summary: oldSummary, operations: oldOperations, name } : null;
    const sections = reportSections({ orders, summary, operations, previous }, ids, query.charts !== 'false');
    const heading: ReportHeading = {
      ...shop,
      days: first === last ? `Ngày ${slashed(first)}` : `Từ ${slashed(first)} đến ${slashed(last)}`,
      platform: platform ? `Sàn ${PLATFORM_LABELS[platform]}` : 'Tất cả sàn',
      against: previous ? `${name}: ${slashed(oldFirst)}${oldFirst === oldLast ? '' : ` đến ${slashed(oldLast)}`}` : null,
      createdAt: `${now.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false })} ngày ${slashed(vnDayKey(now))}`,
      createdBy: user?.name ?? 'Không rõ',
      logo,
    };
    const { extension, body } = await this.write(format, sections, heading);
    return { filename: `bao-cao_${first}_${last}${platform ? `_${platform}` : ''}.${extension}`, contentType: CONTENT_TYPE[extension], body };
  }

  private async write(format: ReportFormat, sections: ReturnType<typeof reportSections>, heading: ReportHeading): Promise<{ extension: keyof typeof CONTENT_TYPE; body: Buffer }> {
    if (format === 'csv') return toCsvFiles(sections);
    return { extension: format, body: await (format === 'pdf' ? toPdf : toXlsx)(sections, heading) };
  }

  /** Tên, địa chỉ cửa hàng như trên nhãn vận đơn: Cài đặt người gửi, thiếu thì lấy của kho đang hoạt động. */
  private async shop(): Promise<Pick<ReportHeading, 'store' | 'address'>> {
    const settings = await this.settingsModel.findOne({ key: 'default' }).select('sender_name sender_address').lean<Pick<ShippingSettings, 'sender_name' | 'sender_address'> | null>();
    const [store, address] = [settings?.sender_name?.trim() ?? '', settings?.sender_address?.trim() ?? ''];
    if (store && address) return { store, address };
    const warehouse = await this.warehouseModel.findOne({ is_active: true }).sort({ created_at: 1 }).select('warehouse_name address').lean<Pick<Warehouse, 'warehouse_name' | 'address'> | null>();
    return { store: store || (warehouse?.warehouse_name ?? null), address: address || (warehouse?.address ?? null) };
  }

  /** Không đọc được logo thì file vẫn xuất, chỉ thiếu hình. */
  private async logo(): Promise<Buffer | null> {
    for (const path of LOGO_PATHS) {
      const image = await readFile(path).catch(() => null);
      if (image) return image;
    }
    this.logger.warn('Không đọc được assets/logo/logo-icon-512.png, file báo cáo xuất ra không có logo.');
    return null;
  }

  /** Bỏ trống = cả 4 mục. */
  private sectionIds(raw: string | undefined): ReportSectionId[] {
    const wanted = (raw ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '' && s !== RETIRED_SECTION);
    if (wanted.length === 0) return [...REPORT_SECTIONS];
    const unknown = wanted.find((w) => !REPORT_SECTIONS.some((id) => id === w));
    if (unknown !== undefined) throw this.invalid('sections', unknown, REPORT_SECTIONS);
    return REPORT_SECTIONS.filter((id) => wanted.includes(id));
  }

  private invalid(field: string, value: string | undefined, allowed: readonly string[]): AppException {
    return new AppException(DASHBOARD_ERROR_CODES.INVALID_REPORT_OPTION, `Giá trị "${value ?? ''}" của ${field} không hợp lệ.`, HttpStatus.BAD_REQUEST, { field, value: value ?? null, allowed: [...allowed] });
  }
}
