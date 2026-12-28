import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app-exception';
import { PLATFORM_LABELS } from '../../marketplace-integration/enums/platform.enum';
import { DASHBOARD_ERROR_CODES } from '../dashboard.errors';
import { DashboardService } from '../dashboard.service';
import { MoneyService } from '../money/money.service';
import { OperationsService } from '../operations/operations.service';
import { vnDayKey } from '../utils/dashboard-metrics.util';
import { toCsvFiles, toPdf, toXlsx } from './report-files';
import { REPORT_FORMATS, REPORT_SECTIONS, reportSections, type ReportFormat, type ReportSectionId } from './report-tables';

export interface ReportFile { filename: string; contentType: string; body: Buffer }

const CONTENT_TYPE = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
} as const;

/** Bỏ trống = có biểu đồ. CSV không chứa được biểu đồ nên bỏ qua. */
const CHARTS: readonly string[] = ['true', 'false'];

const slashed = (day: string): string => day.split('-').reverse().join('/');

/** 26/12/2026 — Xuất trang Báo cáo. Số lấy đúng từ các service đang trả cho màn hình, không có câu truy vấn riêng. */
@Injectable()
export class ReportExportService {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly money: MoneyService,
    private readonly operations: OperationsService,
  ) {}

  async export(query: { from?: string; to?: string; platform?: string; sections?: string; format?: string; charts?: string }, now: Date = new Date()): Promise<ReportFile> {
    const format = REPORT_FORMATS.find((f) => f === query.format);
    if (!format) throw this.invalid('format', query.format, REPORT_FORMATS);
    const ids = this.sectionIds(query.sections);
    if (query.charts !== undefined && !CHARTS.includes(query.charts)) throw this.invalid('charts', query.charts, CHARTS);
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
    const sections = reportSections({ orders, summary, operations }, ids, query.charts !== 'false');
    const first = vnDayKey(range.from);
    const last = vnDayKey(new Date(range.to.getTime() - 1));
    const heading = {
      scope: `Từ ${slashed(first)} đến ${slashed(last)}, ${platform ? `sàn ${PLATFORM_LABELS[platform]}` : 'tất cả sàn'}`,
      createdAt: `${now.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false })} ngày ${slashed(vnDayKey(now))}`,
    };
    const { extension, body } = await this.write(format, sections, heading);
    return { filename: `bao-cao_${first}_${last}${platform ? `_${platform}` : ''}.${extension}`, contentType: CONTENT_TYPE[extension], body };
  }

  private async write(format: ReportFormat, sections: ReturnType<typeof reportSections>, heading: Parameters<typeof toPdf>[1]): Promise<{ extension: keyof typeof CONTENT_TYPE; body: Buffer }> {
    if (format === 'csv') return toCsvFiles(sections);
    return { extension: format, body: await (format === 'pdf' ? toPdf : toXlsx)(sections, heading) };
  }

  /** Bỏ trống = cả 5 mục. */
  private sectionIds(raw: string | undefined): ReportSectionId[] {
    const wanted = (raw ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '');
    if (wanted.length === 0) return [...REPORT_SECTIONS];
    const unknown = wanted.find((w) => !REPORT_SECTIONS.some((id) => id === w));
    if (unknown !== undefined) throw this.invalid('sections', unknown, REPORT_SECTIONS);
    return REPORT_SECTIONS.filter((id) => wanted.includes(id));
  }

  private invalid(field: string, value: string | undefined, allowed: readonly string[]): AppException {
    return new AppException(DASHBOARD_ERROR_CODES.INVALID_REPORT_OPTION, `Giá trị "${value ?? ''}" của ${field} không hợp lệ.`, HttpStatus.BAD_REQUEST, { field, value: value ?? null, allowed: [...allowed] });
  }
}
