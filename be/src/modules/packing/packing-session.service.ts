import { Warehouse, type WarehouseDocument } from '../warehouse/schemas/warehouse.schema';

import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { UserRole } from '../../common/enums/user-role.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { PackagingStockAlertService } from '../packaging-materials/packaging-stock-alert.service';
import { PackagingBoxService, type ConsumedBox } from '../packaging/packaging-box.service';
import {
  PackagingMaterialService,
  type ConsumedMaterial,
  type MaterialShortfall,
} from '../packaging/packaging-material.service';
import { PackagingMaterialsService } from '../packaging-materials/packaging-materials.service';
import { usableStock } from '../packaging-materials/schemas/packaging-material.schema';
import { PackagingBagService } from '../packaging/packaging-bag.service';
import {
  MarketplaceSkuMapping,
  MarketplaceSkuMappingDocument,
} from '../master-skus/schemas/marketplace-sku-mapping.schema';
import { resolveMasterSkus } from '../master-skus/stock-key.util';
import {
  PackingPlan,
  PackingPlanDocument,
  type PlanBoxSourceOverride,
  type PlanParcel,
  type PlanScan,
} from './schemas/packing-plan.schema';
import {
  planBoxSources,
  type BoxSource,
  type BoxSourcePlan,
  type BoxStock,
} from './utils/box-source.util';
import { packagingUsage, type PackagingUsageLine, type UsageStock } from './utils/packaging-usage.util';
import type { BoxSourceReason } from './dto/packing-plan.dto';
import { PACKING_ERROR_CODES } from './packing.errors';
import { PackingPlanService } from './packing-plan.service';
import { PackingSettingsService, type ActivePackingSettings } from './packing-settings.service';
import { allowedWeightRangeG, isWeightOutOfRange, type WeightTolerance } from './utils/weight-tolerance.util';
import { isLiveParcel, type Plain } from './utils/parcels.util';
import { summarizeRecipientNames } from '../order-groups/utils/recipient-name.util';
import type { PackPlanDto } from './dto/packing-plan.dto';
import type {
  UnsealParcelDto,
  ReportIssueDto,
  ReviewParcelDto,
  ScanItemDto,
  SealParcelDto,
  SlipsPrintedDto,
  UnpackParcelDto,
  UnscanItemDto,
} from './dto/packing-session.dto';
import { formatKg } from '../../common/utils/measure-format.util';

/** AOFP-332 — kho chọn được khi lấy món thay. */
export interface ReplacementWarehouse {
  id: string;
  code: string;
  name: string;
}

type ParcelData = Plain<PlanParcel>;

/** Kiện mở lại: ảnh niêm phong cũ chuyển sang nhật ký, lần niêm phong sau chụp mới. */
function withoutSealPhotos(p: ParcelData): ParcelData {
  const rest = { ...p };
  delete rest.seal_photo_urls;
  return rest;
}
type PlanData = Omit<Plain<PackingPlan>, 'parcels'> & { _id: Types.ObjectId; parcels: ParcelData[] };

export interface ScanOutcome {
  parcelNo: number;
  sku: string;
  itemKeys: string[];
  /** Món của kiện còn chưa quét. */
  remainingInParcel: number;
  /** Gửi lại cùng client_event_id — không đếm thêm. */
  duplicate: boolean;
}

export interface SessionResult {
  plan: PackingPlanDocument;
  /** true = vừa chuyển cả kế hoạch + nhóm sang packed (controller báo Lazada). */
  completed: boolean;
}

/** (21/10/2026) Nhân viên chọn nguồn thùng khi niêm phong. */
export interface BoxChoice {
  source: 'auto' | 'new' | 'reused';
  reason?: BoxSourceReason;
  note?: string;
}

interface ResolvedBoxChoice {
  source: BoxSource;
  /** Ghi vào sổ kho khi chọn khác gợi ý. */
  ledgerNote: string | null;
  override: PlanBoxSourceOverride | null;
}

export interface BoxSourcePreview {
  plan: PackingPlanDocument;
  parcels: BoxSourcePlan[];
  stock: { code: string; name: string; qtyNew: number; qtyReused: number; reusable: boolean }[];
  allowReusedForFragile: boolean;
}

const SOURCE_LABEL: Record<BoxSource, string> = { new: 'mới', reused: 'tái sử dụng' };

function choiceOf(dto: { box_source?: BoxChoice['source']; box_source_reason?: BoxSourceReason; box_source_note?: string }): BoxChoice | null {
  if (!dto.box_source) return null;
  return { source: dto.box_source, reason: dto.box_source_reason, note: dto.box_source_note };
}

/** Trạng thái kế hoạch cho phép làm việc với kiện. */
const SESSION_STATUSES = ['approved', 'packing'];

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * ===================================================================
 * Phiên đóng gói (05/10/2026)
 * ===================================================================
 * Trước đây "đóng gói" chỉ là 1 lần gửi cân cho cả nhóm, kiện lệch cân vẫn
 * thành packed ngay và không ai kiểm món nào đã vào thùng nào. Giờ:
 *   ready ──approve──► packing ──(mọi kiện còn giao đều sealed)──► packed
 * Kế hoạch approved cũ vẫn bắt đầu được qua start/quét.
 * Mỗi kiện: pending (quét từng món, sai kiện/thừa bị chặn) → niêm phong + cân
 * (trừ thùng + vật tư ĐÚNG lúc này) → sealed, hoặc held khi lệch cân quá ngưỡng
 * → người KHÁC người niêm phong xem lại (chấp nhận / cân lại / mở ra đóng lại).
 * Nhóm đơn vẫn ở approved_for_packing trong suốt phiên, sang packed cùng
 * transaction với kiện cuối cùng. POST pack (lối tắt) vẫn giữ: tự ghi quét
 * `bypass` rồi niêm phong mọi kiện còn lại theo cùng luật cân.
 * ===================================================================
 */
@Injectable()
export class PackingSessionService {
  private readonly logger = new Logger(PackingSessionService.name);

  constructor(
    @InjectModel(PackingPlan.name) private readonly planModel: Model<PackingPlanDocument>,
    @InjectModel(MarketplaceSkuMapping.name) private readonly mappingModel: Model<MarketplaceSkuMappingDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly planService: PackingPlanService,
    private readonly orderGroupsService: OrderGroupsService,
    private readonly boxService: PackagingBoxService,
    private readonly materialService: PackagingMaterialService,
    private readonly materialsService: PackagingMaterialsService,
    private readonly settingsService: PackingSettingsService,
    private readonly notificationsService: NotificationsService,
    private readonly bagService: PackagingBagService,
    private readonly stockAlerts: PackagingStockAlertService,
    // AOFP-332 — spec cũ dựng bằng `new` không truyền → undefined.
    @InjectModel(Warehouse.name) private readonly warehouseModel?: Model<WarehouseDocument>,
  ) {}

  /** AOFP-332 — kho đang hoạt động để chọn chỗ lấy món thay (Staff đóng gói không gọi được API kho). */
  async replacementWarehouses(): Promise<ReplacementWarehouse[]> {
    if (!this.warehouseModel) return [];
    const rows = await this.warehouseModel
      .find({ is_active: true })
      .select('warehouse_code warehouse_name')
      .sort({ warehouse_code: 1 })
      .lean();
    return rows.map((w) => ({ id: String(w._id), code: w.warehouse_code, name: w.warehouse_name }));
  }

  // ------------------------------------------------------------------ bắt đầu / hoàn tất

  async start(groupId: string, expectedVersion: number, userId: string): Promise<PackingPlanDocument> {
    await this.orderGroupsService.assertHasActiveOrders(groupId);
    const plan = await this.planService.requireActivePlan(groupId);
    if (plan.status === 'packing') return plan; // bấm lại — không lỗi
    this.assertSession(plan, 'bắt đầu đóng');
    if (plan.version !== expectedVersion) throw this.planService.versionConflict(groupId);
    return this.save(plan, { ...this.startFields(plan, userId), activity: [...this.data(plan).activity, this.activity('start', userId, 'Bắt đầu đóng gói')] });
  }

  /**
   * Hoàn tất thủ công: dùng khi các kiện còn lại đều đã niêm phong nhưng kế hoạch
   * chưa tự sang packed (vd đơn cuối cùng còn kiện chưa đóng vừa bị hủy).
   */
  async finish(groupId: string, expectedVersion: number, userId: string): Promise<SessionResult> {
    const plan = await this.planService.requireActivePlan(groupId);
    if (plan.status !== 'packing') throw this.planService.wrongStatus(groupId, plan.status, 'hoàn tất đóng gói');
    if (plan.version !== expectedVersion) throw this.planService.versionConflict(groupId);
    const result = await this.runInTransaction((session) => this.finalizeIfComplete(plan, userId, session));
    if (!result) {
      const open = plan.parcels.filter((p) => isLiveParcel(p) && p.status !== 'sealed');
      throw new AppException(
        PACKING_ERROR_CODES.NOT_COMPLETE,
        open.length > 0
          ? `Còn ${String(open.length)} kiện chưa niêm phong hoặc đang chờ xem lại.`
          : 'Kế hoạch không còn kiện nào để giao.',
        HttpStatus.CONFLICT,
        { groupId, parcels: open.map((p) => ({ parcelNo: p.parcel_no, status: p.status })) },
      );
    }
    await this.notifyPacked(groupId, result);
    return { plan: result, completed: true };
  }

  // ------------------------------------------------------------------ quét món

  async scan(groupId: string, parcelNo: number, dto: ScanItemDto, userId: string): Promise<{ plan: PackingPlanDocument; scan: ScanOutcome }> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const plan = await this.planService.requireActivePlan(groupId);
      this.assertSession(plan, 'quét món');
      const data = this.data(plan);

      if (dto.client_event_id) {
        for (const p of data.parcels) {
          const hits = p.scans.filter((s) => s.client_event_id === dto.client_event_id);
          if (hits.length > 0) {
            return {
              plan,
              scan: {
                parcelNo: p.parcel_no,
                sku: hits[0]?.sku ?? '',
                itemKeys: hits.map((h) => h.item_key),
                remainingInParcel: this.unscanned(p).length,
                duplicate: true,
              },
            };
          }
        }
      }

      const parcel = this.parcelOf(data, parcelNo);
      if (parcel.status !== 'pending') throw this.parcelWrongStatus(groupId, parcel, 'quét món');
      const sku = await this.resolveScannedSku(groupId, data, dto.code);
      if (!parcel.placements.some((p) => p.sku === sku)) {
        const belongs = data.parcels
          .filter((p) => isLiveParcel(p) && p.placements.some((q) => q.sku === sku))
          .map((p) => p.parcel_no);
        throw new AppException(
          PACKING_ERROR_CODES.SCAN_WRONG_PARCEL,
          `Món "${sku}" không thuộc kiện ${String(parcelNo)}${belongs.length > 0 ? ` — món này của kiện ${belongs.join(', ')}` : ''}.`,
          HttpStatus.CONFLICT,
          { parcelNo, sku, belongsToParcels: belongs },
        );
      }
      const quantity = dto.quantity ?? 1;
      const open = this.unscanned(parcel).filter((p) => p.sku === sku);
      if (open.length < quantity) {
        throw new AppException(
          PACKING_ERROR_CODES.SCAN_OVER,
          `Kiện ${String(parcelNo)} chỉ còn ${String(open.length)} món "${sku}" chưa quét — không quét thêm ${String(quantity)}.`,
          HttpStatus.CONFLICT,
          { parcelNo, sku, remaining: open.length, requested: quantity },
        );
      }
      const now = new Date();
      const scans: PlanScan[] = open.slice(0, quantity).map((p) => ({
        item_key: p.item_key,
        sku,
        method: dto.scan_method,
        by: new Types.ObjectId(userId),
        at: now,
        client_event_id: dto.client_event_id ?? null,
      }));
      const parcels = data.parcels.map((p) => (p.parcel_no === parcelNo ? { ...p, scans: [...p.scans, ...scans] } : p));
      const updated = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: plan.version, is_active: true },
        { $set: { parcels, ...this.startFields(plan, userId) }, $inc: { version: 1 } },
        { returnDocument: 'after' },
      );
      if (!updated) continue; // quét đồng thời → đọc lại, kiểm tra lại
      return {
        plan: updated,
        scan: {
          parcelNo,
          sku,
          itemKeys: scans.map((s) => s.item_key),
          remainingInParcel: this.unscanned(parcel).length - scans.length,
          duplicate: false,
        },
      };
    }
    throw this.planService.versionConflict(groupId);
  }

  /**
   * (01/12/2026) "Đủ cả kiện": nhân viên tự kiểm rồi xác nhận mọi món còn lại của MỘT kiện,
   * không quét từng món. Dùng được cho mọi nhóm, kể cả kiện chung nhiều đơn (khác "đóng nhanh"
   * cả nhóm): từng kiện được xác nhận riêng và web liệt kê món theo đơn trước khi gửi.
   * Các món ghi `bypass` (không phải quét thật) + một dòng nhật ký. Cài đặt bắt buộc quét vẫn chặn.
   */
  async confirmParcel(groupId: string, parcelNo: number, expectedVersion: number, userId: string): Promise<PackingPlanDocument> {
    await this.orderGroupsService.assertHasActiveOrders(groupId);
    const plan = await this.planService.requireActivePlan(groupId);
    this.assertSession(plan, 'xác nhận đủ kiện');
    if (plan.version !== expectedVersion) throw this.planService.versionConflict(groupId);
    const settings = await this.settingsService.get();
    if (settings.requireScan) {
      throw new AppException(
        PACKING_ERROR_CODES.SCAN_REQUIRED,
        'Cài đặt đóng gói đang bắt buộc quét từng món — không xác nhận cả kiện được.',
        HttpStatus.CONFLICT,
        { groupId, parcelNo },
      );
    }
    const data = this.data(plan);
    const parcel = this.parcelOf(data, parcelNo);
    if (parcel.status !== 'pending') throw this.parcelWrongStatus(groupId, parcel, 'xác nhận đủ kiện');
    const open = this.unscanned(parcel);
    if (open.length === 0) return plan;
    const now = new Date();
    const added: PlanScan[] = open.map((p) => ({
      item_key: p.item_key,
      sku: p.sku,
      method: 'bypass',
      by: new Types.ObjectId(userId),
      at: now,
      client_event_id: null,
    }));
    return this.save(plan, {
      parcels: data.parcels.map((p) => (p.parcel_no === parcelNo ? { ...p, scans: [...p.scans, ...added] } : p)),
      ...this.startFields(plan, userId),
      activity: [
        ...data.activity,
        this.activity('confirm_all', userId, `Xác nhận đủ ${String(added.length)} món của kiện ${String(parcelNo)} mà không quét`, parcelNo),
      ],
    });
  }

  async unscan(groupId: string, parcelNo: number, dto: UnscanItemDto, userId: string): Promise<PackingPlanDocument> {
    const plan = await this.planService.requireActivePlan(groupId);
    this.assertSession(plan, 'gỡ lần quét');
    if (plan.version !== dto.expected_version) throw this.planService.versionConflict(groupId);
    const data = this.data(plan);
    const parcel = this.parcelOf(data, parcelNo);
    if (parcel.status !== 'pending') throw this.parcelWrongStatus(groupId, parcel, 'gỡ lần quét');
    if (!parcel.scans.some((s) => s.item_key === dto.item_key)) {
      throw new AppException(
        PACKING_ERROR_CODES.SCAN_NOT_FOUND,
        `Kiện ${String(parcelNo)} chưa quét món "${dto.item_key}".`,
        HttpStatus.NOT_FOUND,
        { parcelNo, itemKey: dto.item_key },
      );
    }
    const parcels = data.parcels.map((p) =>
      p.parcel_no === parcelNo ? { ...p, scans: p.scans.filter((s) => s.item_key !== dto.item_key) } : p,
    );
    return this.save(plan, {
      parcels,
      activity: [
        ...data.activity,
        this.activity('unscan', userId, `Gỡ lần quét ${dto.item_key}`, parcelNo, dto.reason.trim()),
      ],
    });
  }

  // ------------------------------------------------------------------ phiếu đơn hàng (AOFP-474)

  /**
   * Ghi nhận đã in phiếu đơn hàng (mỗi đơn có hàng trong kiện 1 tờ) — bước cuối trước khi gập
   * nắp: đặt phiếu lên trên hàng rồi niêm phong. In lại thì ghi đè lần in mới nhất.
   */
  async markSlipsPrinted(groupId: string, dto: SlipsPrintedDto, userId: string): Promise<PackingPlanDocument> {
    const plan = await this.planService.requireActivePlan(groupId);
    this.assertSession(plan, 'in phiếu đơn hàng');
    if (plan.version !== dto.expected_version) throw this.planService.versionConflict(groupId);
    const data = this.data(plan);
    const targets =
      dto.parcel_no !== undefined
        ? [this.parcelOf(data, dto.parcel_no)]
        : data.parcels.filter((p) => p.status === 'pending');
    for (const p of targets) {
      if (p.status !== 'pending') throw this.parcelWrongStatus(groupId, p, 'in phiếu đơn hàng');
    }
    const nos = new Set(targets.map((p) => p.parcel_no));
    const by = new Types.ObjectId(userId);
    const now = new Date();
    return this.save(plan, {
      parcels: data.parcels.map((p) => (nos.has(p.parcel_no) ? { ...p, slip_printed_at: now, slip_printed_by: by } : p)),
      ...this.startFields(plan, userId),
    });
  }

  // ------------------------------------------------------------------ niêm phong + cân

  async seal(groupId: string, parcelNo: number, dto: SealParcelDto, userId: string): Promise<SessionResult> {
    await this.orderGroupsService.assertHasActiveOrders(groupId);
    const plan = await this.planService.requireActivePlan(groupId);
    this.assertSession(plan, 'niêm phong kiện');
    if (plan.version !== dto.expected_version) throw this.planService.versionConflict(groupId);
    const data = this.data(plan);
    const parcel = this.parcelOf(data, parcelNo);
    if (parcel.status !== 'pending') throw this.parcelWrongStatus(groupId, parcel, 'niêm phong');
    const missing = this.unscanned(parcel);
    const settings = await this.settingsService.get();
    // 12/12/2026 — web bỏ ô quét: món chưa quét ghi `bypass` lúc niêm phong; chỉ cài đặt bắt buộc quét mới chặn.
    if (missing.length > 0 && settings.requireScan) {
      throw new AppException(
        PACKING_ERROR_CODES.PARCEL_NOT_FULLY_SCANNED,
        `Kiện ${String(parcelNo)} còn ${String(missing.length)} món chưa quét — quét đủ trước khi niêm phong.`,
        HttpStatus.CONFLICT,
        { parcelNo, missing: missing.map((p) => ({ itemKey: p.item_key, sku: p.sku })) },
      );
    }
    const choice = choiceOf(dto);
    const choices = new Map<number, BoxChoice>(choice ? [[parcelNo, choice]] : []);
    const photos = new Map(dto.photo_urls?.length ? [[parcelNo, dto.photo_urls]] : []);
    return this.sealParcels(plan, new Map([[parcelNo, dto.weight_kg]]), settings, userId, missing.length > 0, choices, photos);
  }

  /**
   * (21/10/2026) CHỈ ĐỌC — mỗi kiện sẽ lấy thùng từ ngăn nào nếu niêm phong ngay (tái sử
   * dụng trước), kiện đã niêm phong lấy từ ngăn nào, tồn từng ngăn.
   */
  async boxSourcePreview(groupId: string): Promise<BoxSourcePreview> {
    const plan = await this.planService.requireActivePlan(groupId);
    const data = this.data(plan);
    const { plans, stock } = await this.boxSourcePlans(data);
    return {
      plan,
      parcels: plans,
      stock: [...stock.values()],
      // Luật "dễ vỡ chỉ thùng mới" đã bỏ (01/12/2026); giữ trường cho app cũ.
      allowReusedForFragile: true,
    };
  }

  /** AOFP-780 — CHỈ ĐỌC: tồn trước → sau của thùng/túi/vật tư từng kiện dùng (kho của nhóm đơn). */
  async packagingUsagePreview(groupId: string): Promise<{ version: number; lines: PackagingUsageLine[] }> {
    const plan = await this.planService.requireActivePlan(groupId);
    const data = this.data(plan);
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    const [materials, bags, movements] = await Promise.all([
      this.materialsService.listForGroup(data.order_group_id, true),
      this.bagService.list(false, group.warehouse_id?.toString()),
      this.materialsService.consumedByPlan(plan._id),
    ]);
    const stock = new Map<string, UsageStock>([
      ...bags.map((b) => [b.code, { name: b.name, kind: 'bag', usable: b.quantity_on_hand }] as const),
      ...materials.map((m) => [m.code, { name: m.name, kind: m.kind, usable: usableStock(m) }] as const),
    ]);
    const bagOfSku = new Map(data.item_profiles.flatMap((i) => (i.zip_bag_code ? [[i.sku, i.zip_bag_code] as const] : [])));
    return { version: plan.version, lines: packagingUsage(data.parcels, bagOfSku, stock, movements) };
  }

  private async boxSourcePlans(
    data: PlanData,
  ): Promise<{ plans: BoxSourcePlan[]; stock: Map<string, BoxSourcePreview['stock'][number]> }> {
    const codes = new Set(data.parcels.map((p) => p.box.code));
    const stock = new Map<string, BoxSourcePreview['stock'][number]>();
    // AOFP-373 — tồn ở kho của nhóm đang đóng.
    for (const m of await this.materialsService.listForGroup(data.order_group_id, true)) {
      if (!codes.has(m.code)) continue;
      stock.set(m.code, { code: m.code, name: m.name, qtyNew: m.qty_new, qtyReused: m.qty_reused, reusable: m.reusable });
    }
    const pools = new Map<string, BoxStock>([...stock].map(([code, s]) => [code, s]));
    return { plans: planBoxSources(data.parcels, pools), stock };
  }

  /**
   * (21/10/2026) Kiểm lựa chọn nguồn thùng của các kiện sắp niêm phong. Chọn đúng gợi ý →
   * không ghi gì thêm; chọn KHÁC gợi ý → bắt buộc mã lý do, ghi vào kiện + sổ kho.
   */
  private async resolveBoxChoices(
    data: PlanData,
    targets: ParcelData[],
    choices: Map<number, BoxChoice>,
    userId: string,
  ): Promise<Map<number, ResolvedBoxChoice>> {
    const out = new Map<number, ResolvedBoxChoice>();
    const explicit = targets.flatMap((p) => {
      const c = choices.get(p.parcel_no);
      return c && c.source !== 'auto' ? [{ parcel: p, choice: c, source: c.source }] : [];
    });
    if (explicit.length === 0) return out;
    const { plans } = await this.boxSourcePlans(data);
    const planned = new Map(plans.map((p) => [p.parcelNo, p.planned]));
    for (const { parcel, choice, source } of explicit) {
      const no = parcel.parcel_no;
      if (parcel.box_consumed) {
        throw new AppException(
          PACKING_ERROR_CODES.BOX_ALREADY_CONSUMED,
          `Kiện ${String(no)} đã trừ thùng ở lần niêm phong trước (mở ra đóng lại) — không chọn lại nguồn thùng.`,
          HttpStatus.CONFLICT,
          { parcelNo: no },
        );
      }
      const suggested = planned.get(no) ?? null;
      if (suggested === null || suggested === source) {
        out.set(no, { source, ledgerNote: null, override: null });
        continue;
      }
      if (!choice.reason) {
        throw new AppException(
          PACKING_ERROR_CODES.BOX_SOURCE_REASON_REQUIRED,
          `Kiện ${String(no)}: hệ thống gợi ý thùng ${SOURCE_LABEL[suggested]} — chọn thùng ${SOURCE_LABEL[source]} thì phải chọn lý do.`,
          HttpStatus.BAD_REQUEST,
          { parcelNo: no, planned: suggested, chosen: source },
        );
      }
      const note = choice.note?.trim() ? choice.note.trim() : null;
      if (choice.reason === 'OTHER' && !note) {
        throw new AppException(PACKING_ERROR_CODES.NOTE_REQUIRED, 'Chọn lý do "Khác" thì phải ghi chú cụ thể.', HttpStatus.BAD_REQUEST);
      }
      out.set(no, {
        source,
        ledgerNote: `Kiện ${String(no)}: chọn thùng ${SOURCE_LABEL[source]} thay ${SOURCE_LABEL[suggested]} — ${choice.reason}${note ? `: ${note}` : ''}`,
        override: { source, planned: suggested, reason: choice.reason, note, by: new Types.ObjectId(userId), at: new Date() },
      });
    }
    return out;
  }

  /**
   * Lối tắt (giữ từ trước): cân cho ĐỦ các kiện chưa niêm phong trong 1 lần — tự
   * ghi quét `bypass` cho món chưa quét. Kiện lệch cân vẫn bị GIỮ (không còn
   * thành packed ngay như trước 05/10/2026).
   */
  async quickPack(groupId: string, dto: PackPlanDto, userId: string): Promise<SessionResult> {
    await this.orderGroupsService.assertHasActiveOrders(groupId);
    const plan = await this.planService.requireActivePlan(groupId);
    this.assertSession(plan, 'xác nhận đóng gói');
    if (plan.version !== dto.expected_version) throw this.planService.versionConflict(groupId);
    const settings = await this.settingsService.get();
    if (settings.requireScan) {
      throw new AppException(
        PACKING_ERROR_CODES.SCAN_REQUIRED,
        'Cài đặt đóng gói đang bắt buộc quét từng món — dùng quét + niêm phong từng kiện.',
        HttpStatus.CONFLICT,
        { groupId },
      );
    }
    // 23/10/2026 — nhóm gộp nhiều người nhận khác tên: bắt quét từng món vào đúng kiện
    // (quick pack ghi "bypass" cho mọi món → không có gì chứng minh món đúng người).
    const liveOrders = plan.orders.filter((o) => o.status !== 'canceled');
    const names = summarizeRecipientNames(liveOrders.map((o) => o.recipient_name ?? null));
    if (names.differ) {
      throw new AppException(
        PACKING_ERROR_CODES.SCAN_REQUIRED,
        `Nhóm đơn gộp ${String(names.names.length)} người nhận khác tên (${names.names.join(', ')}) — phải quét từng món vào đúng kiện rồi niêm phong, không dùng "đóng nhanh".`,
        HttpStatus.CONFLICT,
        { groupId, reason: 'recipient_names_differ', recipientNames: names.names },
      );
    }
    // 28/10/2026 (G7) — nhóm gộp ≥ 2 đơn (kể cả cùng tên): mỗi đơn là 1 vận đơn riêng, món bỏ
    // nhầm sang kiện của đơn kia thì khi khách trả hàng sẽ lệch sổ → cũng phải quét từng món.
    if (liveOrders.length >= 2) {
      throw new AppException(
        PACKING_ERROR_CODES.SCAN_REQUIRED,
        `Nhóm đơn gộp ${String(liveOrders.length)} đơn — mỗi đơn một vận đơn riêng, phải quét từng món vào đúng kiện của đơn đó rồi niêm phong, không dùng "đóng nhanh".`,
        HttpStatus.CONFLICT,
        { groupId, reason: 'multi_order_group', orderCount: liveOrders.length },
      );
    }
    const pending = this.data(plan).parcels.filter((p) => p.status === 'pending');
    const weights = new Map<number, number>();
    const choices = new Map<number, BoxChoice>();
    const photos = new Map<number, string[]>();
    for (const w of dto.parcels) {
      const choice = choiceOf(w);
      if (choice) choices.set(w.parcel_no, choice);
      if (w.photo_urls?.length) photos.set(w.parcel_no, w.photo_urls);
      if (!pending.some((p) => p.parcel_no === w.parcel_no) || weights.has(w.parcel_no)) {
        throw new AppException(
          PACKING_ERROR_CODES.PACK_WEIGHTS_MISMATCH,
          `Kiện ${String(w.parcel_no)} không phải kiện đang chờ niêm phong hoặc bị gửi cân hai lần.`,
          HttpStatus.BAD_REQUEST,
          { parcelNo: w.parcel_no, pending: pending.map((p) => p.parcel_no) },
        );
      }
      weights.set(w.parcel_no, w.weight_kg);
    }
    if (weights.size !== pending.length) {
      throw new AppException(
        PACKING_ERROR_CODES.PACK_WEIGHTS_MISMATCH,
        `Cần cân cho đủ ${String(pending.length)} kiện chưa niêm phong, mới có ${String(weights.size)}.`,
        HttpStatus.BAD_REQUEST,
        { expected: pending.length, received: weights.size, pending: pending.map((p) => p.parcel_no) },
      );
    }
    return this.sealParcels(plan, weights, settings, userId, true, choices, photos);
  }

  private async sealParcels(
    plan: PackingPlanDocument,
    weights: Map<number, number>,
    settings: ActivePackingSettings,
    userId: string,
    bypassScan: boolean,
    choices = new Map<number, BoxChoice>(),
    photos = new Map<number, string[]>(),
  ): Promise<SessionResult> {
    const groupId = plan.order_group_id.toString();
    const data = this.data(plan);
    const by = new Types.ObjectId(userId);
    const now = new Date();
    const targets = data.parcels.filter((p) => weights.has(p.parcel_no));
    if (settings.requireSealPhoto) {
      const missing = targets.filter((p) => !photos.get(p.parcel_no)?.length).map((p) => p.parcel_no);
      if (missing.length > 0) {
        throw new AppException(
          PACKING_ERROR_CODES.SEAL_PHOTO_REQUIRED,
          `Chụp ít nhất 1 ảnh cho kiện ${missing.join(', ')} trước khi niêm phong.`,
          HttpStatus.CONFLICT,
          { parcelNos: missing },
        );
      }
    }
    const noSlip = targets.filter((p) => !p.slip_printed_at).map((p) => p.parcel_no);
    if (noSlip.length > 0) {
      throw new AppException(
        PACKING_ERROR_CODES.SLIP_NOT_PRINTED,
        `In phiếu đơn hàng của kiện ${noSlip.join(', ')}, đặt lên trên hàng rồi mới niêm phong.`,
        HttpStatus.CONFLICT,
        { parcelNos: noSlip },
      );
    }
    const resolved = await this.resolveBoxChoices(data, targets, choices, userId);

    let consumed: ConsumedBox[] = [];
    let consumedMaterials: ConsumedMaterial[] = [];
    let shortfalls: MaterialShortfall[] = [];
    const outcome = await this.runInTransaction(async (session) => {
      const toConsume = targets.filter((p) => !p.box_consumed);
      consumed = await this.boxService.consumeForPack(
        session,
        toConsume.map((p) => ({
          boxCode: p.box.code,
          planId: plan._id,
          parcelNo: p.parcel_no,
          source: resolved.get(p.parcel_no)?.source,
          note: resolved.get(p.parcel_no)?.ledgerNote ?? null,
        })),
        plan.order_group_id,
        userId,
      );
      const materialResult = await this.materialService.consumeForPack(
        session,
        toConsume.flatMap((p) =>
          p.materials.flatMap((m) =>
            m.code === null ? [] : [{ code: m.code, quantity: m.quantity, planId: plan._id, parcelNo: p.parcel_no }],
          ),
        ),
        plan.order_group_id,
        userId,
      );
      consumedMaterials = materialResult.consumed;
      shortfalls = materialResult.shortfalls;

      // (08/10/2026) Túi zip: mỗi món có túi = 1 túi, trừ cùng lúc với thùng (chỉ lần niêm phong đầu).
      const bagByParcel = new Map<string, { code: string; quantity: number; parcelNo: number }>();
      const bagOfSku = new Map(data.item_profiles.flatMap((i) => (i.zip_bag_code ? [[i.sku, i.zip_bag_code] as const] : [])));
      for (const p of toConsume) {
        for (const q of p.placements) {
          const code = bagOfSku.get(q.sku);
          if (!code) continue;
          const key = `${String(p.parcel_no)}|${code}`;
          const row = bagByParcel.get(key) ?? { code, quantity: 0, parcelNo: p.parcel_no };
          row.quantity += 1;
          bagByParcel.set(key, row);
        }
      }
      let bagCosts: { parcelNo: number; code: string; name: string; quantity: number; costVnd: number }[] = [];
      if (bagByParcel.size > 0) {
        const bags = await this.bagService.consumeForParcels(
          session,
          [...bagByParcel.values()],
          { groupId: plan.order_group_id, planId: plan._id },
          userId,
        );
        bagCosts = bags.costs;
        consumedMaterials = [...consumedMaterials, ...bags.consumed];
        shortfalls = [...shortfalls, ...bags.shortfalls.map((s) => ({ ...s, planId: plan._id }))];
      }

      const usedSource = new Map(consumed.flatMap((c) => (c.sources ?? []).map((s) => [s.parcelNo, s.source] as const)));
      const parcels = data.parcels.map((p): ParcelData => {
        const weight = weights.get(p.parcel_no);
        if (weight === undefined) return p;
        const abnormal = isWeightOutOfRange(p.estimated_weight_g, weight, settings);
        const scanned = new Set(p.scans.map((s) => s.item_key));
        const bypass: PlanScan[] = bypassScan
          ? p.placements
              .filter((q) => !scanned.has(q.item_key))
              .map((q) => ({ item_key: q.item_key, sku: q.sku, method: 'bypass', by, at: now, client_event_id: null }))
          : [];
        return {
          ...p,
          scans: [...p.scans, ...bypass],
          status: abnormal ? 'held' : 'sealed',
          box_consumed: true,
          ...(p.box_consumed
            ? {}
            : { zip_bags: bagCosts.filter((b) => b.parcelNo === p.parcel_no).map((b) => ({ code: b.code, name: b.name, quantity: b.quantity, cost_vnd: b.costVnd })) }),
          box_source_used: p.box_consumed ? p.box_source_used : (usedSource.get(p.parcel_no) ?? null),
          box_source_override: p.box_consumed ? p.box_source_override : (resolved.get(p.parcel_no)?.override ?? null),
          sealed_by: by,
          sealed_at: now,
          ...(photos.get(p.parcel_no)?.length ? { seal_photo_urls: photos.get(p.parcel_no) } : {}),
          actual_weight_kg: weight,
          is_abnormal: abnormal,
          weighings: [...p.weighings, { weight_kg: weight, kind: 'seal', is_abnormal: abnormal, by, at: now }],
          materials_shortfall: p.box_consumed
            ? p.materials_shortfall
            : shortfalls.filter((s) => s.parcelNo === p.parcel_no).map((s) => ({ code: s.code, missing: s.missing })),
        };
      });
      const overrideLog = [...resolved].flatMap(([no, r]) =>
        r.override ? [this.activity('box_source', userId, r.ledgerNote ?? `Kiện ${String(no)}: đổi nguồn thùng`, no, r.override.reason)] : [],
      );
      const updated = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: plan.version, is_active: true },
        {
          $set: {
            parcels,
            ...this.startFields(plan, userId),
            ...(overrideLog.length > 0 ? { activity: [...data.activity, ...overrideLog] } : {}),
          },
          $inc: { version: 1 },
        },
        { session, returnDocument: 'after' },
      );
      if (!updated) throw this.planService.versionConflict(groupId);
      const finalized = await this.finalizeIfComplete(updated, userId, session);
      return { plan: finalized ?? updated, completed: finalized !== null };
    });

    for (const p of outcome.plan.parcels.filter((x) => weights.has(x.parcel_no) && x.status === 'held'))
      await this.notifyHeld(groupId, p, settings);
    await this.notifyStock(consumed, consumedMaterials, shortfalls);
    if (outcome.completed) await this.notifyPacked(groupId, outcome.plan);
    return outcome;
  }

  // ------------------------------------------------------------------ kiện lệch cân

  async review(groupId: string, parcelNo: number, dto: ReviewParcelDto, userId: string): Promise<SessionResult> {
    if (dto.reason === 'OTHER' && !dto.note?.trim()) {
      throw new AppException(PACKING_ERROR_CODES.NOTE_REQUIRED, 'Chọn lý do "Khác" thì phải ghi chú cụ thể.', HttpStatus.BAD_REQUEST);
    }
    const plan = await this.planService.requireActivePlan(groupId);
    if (plan.status !== 'packing') throw this.planService.wrongStatus(groupId, plan.status, 'xem lại kiện');
    if (plan.version !== dto.expected_version) throw this.planService.versionConflict(groupId);
    const data = this.data(plan);
    const parcel = this.parcelOf(data, parcelNo);
    if (parcel.status !== 'held') throw this.parcelWrongStatus(groupId, parcel, 'xem lại');
    // AOFP-331 — "Cân lại" cũng gỡ được kiện giữ (nhập số khớp ước tính) → người niêm phong không tự làm.
    // "Mở ra đóng lại" vẫn cho: kiện về chờ đóng, phải cân lại từ đầu.
    if ((dto.action === 'accept' || dto.action === 'reweigh') && parcel.sealed_by?.toString() === userId) {
      throw new AppException(
        PACKING_ERROR_CODES.SELF_REVIEW_FORBIDDEN,
        'Cần người khác xem lại kiện này — người niêm phong không tự chấp nhận hay cân lại kiện lệch cân.',
        HttpStatus.FORBIDDEN,
        { parcelNo },
      );
    }
    if (dto.action === 'reweigh' && dto.weight_kg === undefined) {
      throw new AppException(PACKING_ERROR_CODES.WEIGHT_REQUIRED, 'Cân lại phải gửi weight_kg.', HttpStatus.BAD_REQUEST);
    }
    const settings = await this.settingsService.get();
    const by = new Types.ObjectId(userId);
    const now = new Date();
    const review = { action: dto.action, reason: dto.reason, note: dto.note?.trim() ? dto.note.trim() : null, by, at: now };

    let next: ParcelData;
    if (dto.action === 'accept') {
      next = { ...parcel, status: 'sealed', reviews: [...parcel.reviews, review] };
    } else if (dto.action === 'reweigh') {
      const weight = dto.weight_kg ?? 0;
      const abnormal = isWeightOutOfRange(parcel.estimated_weight_g, weight, settings);
      next = {
        ...parcel,
        status: abnormal ? 'held' : 'sealed',
        actual_weight_kg: weight,
        is_abnormal: abnormal,
        weighings: [...parcel.weighings, { weight_kg: weight, kind: 'reweigh', is_abnormal: abnormal, by, at: now }],
        reviews: [...parcel.reviews, review],
      };
    } else {
      // Mở ra đóng lại: thùng đã trừ tồn từ lần niêm phong trước — box_consumed giữ true.
      next = {
        ...withoutSealPhotos(parcel),
        status: 'pending',
        actual_weight_kg: null,
        is_abnormal: false,
        sealed_by: null,
        sealed_at: null,
        scans: dto.rescan === true ? [] : parcel.scans,
        reviews: [...parcel.reviews, review],
      };
    }
    const parcels = data.parcels.map((p) => (p.parcel_no === parcelNo ? next : p));
    const keptPhotos =
      dto.action === 'reopen' && parcel.seal_photo_urls?.length
        ? { $push: { activity: this.activity('unseal', userId, `Mở kiện ${String(parcelNo)} ra đóng lại (lệch cân)`, parcelNo, dto.reason, parcel.seal_photo_urls) } }
        : {};
    const reviewed = await this.runInTransaction(async (session) => {
      const updated = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: plan.version, is_active: true },
        { $set: { parcels }, ...keptPhotos, $inc: { version: 1 } },
        { session, returnDocument: 'after' },
      );
      if (!updated) throw this.planService.versionConflict(groupId);
      const finalized = await this.finalizeIfComplete(updated, userId, session);
      return { plan: finalized ?? updated, completed: finalized !== null };
    });
    if (reviewed.completed) await this.notifyPacked(groupId, reviewed.plan);
    return reviewed;
  }

  // ------------------------------------------------------------------ hoàn tác niêm phong (08/10/2026)

  /**
   * Mở lại 1 kiện đã niêm phong (sealed/held) để đóng lại. Kế hoạch còn `packing`:
   * nhân viên đóng gói làm được. Nhóm đã `packed` (chưa giao): chỉ Admin/Store
   * Owner — kế hoạch về `packing`, nhóm về `approved_for_packing`. Đã giao thì
   * không hoàn tác (409). Thùng `reusable` → đóng lại bằng chính thùng, không
   * trừ tồn lần 2; `damaged` → thùng + vật tư lần trước coi như mất (đã trừ lúc
   * niêm phong), niêm phong lại sẽ trừ cái mới, ghi hao hụt cho báo cáo.
   * Lazada không có API hoàn tác Pack — controller trả cảnh báo.
   */
  async unseal(
    groupId: string,
    parcelNo: number,
    dto: UnsealParcelDto,
    userId: string,
    role: UserRole,
  ): Promise<{ plan: PackingPlanDocument; wasPacked: boolean }> {
    if (dto.reason === 'OTHER' && !dto.note?.trim()) {
      throw new AppException(PACKING_ERROR_CODES.NOTE_REQUIRED, 'Chọn lý do "Khác" thì phải ghi chú cụ thể.', HttpStatus.BAD_REQUEST);
    }
    const plan = await this.planService.requireActivePlan(groupId);
    if (plan.status !== 'packing' && plan.status !== 'packed') {
      throw this.planService.wrongStatus(groupId, plan.status, 'hoàn tác niêm phong');
    }
    const wasPacked = plan.status === 'packed';
    if (wasPacked && role !== UserRole.ADMIN && role !== UserRole.STORE_OWNER) {
      throw new AppException(
        PACKING_ERROR_CODES.UNSEAL_NOT_ALLOWED,
        'Nhóm đã đóng xong — chỉ Admin hoặc Store Owner được hoàn tác niêm phong.',
        HttpStatus.FORBIDDEN,
        { groupId },
      );
    }
    if (plan.version !== dto.expected_version) throw this.planService.versionConflict(groupId);
    const data = this.data(plan);
    const parcel = this.parcelOf(data, parcelNo);
    if (parcel.status !== 'sealed' && parcel.status !== 'held') {
      throw this.parcelWrongStatus(groupId, parcel, 'hoàn tác niêm phong (chỉ kiện đã niêm phong hoặc đang bị giữ)');
    }
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    const expectedGroup = wasPacked ? GroupFulfillmentStatus.PACKED : GroupFulfillmentStatus.APPROVED_FOR_PACKING;
    if (group.fulfillment_status !== expectedGroup) {
      throw this.planService.wrongStatus(groupId, group.fulfillment_status, 'hoàn tác niêm phong');
    }

    const damaged = dto.box_condition === 'damaged';
    const now = new Date();
    const by = new Types.ObjectId(userId);
    const next: ParcelData = {
      ...withoutSealPhotos(parcel),
      status: 'pending',
      actual_weight_kg: null,
      is_abnormal: false,
      sealed_by: null,
      sealed_at: null,
      scans: dto.rescan === true ? [] : parcel.scans,
      // Thùng hỏng: lần niêm phong trước đã trừ thùng + vật tư → mất; đóng lại phải trừ cái mới.
      box_consumed: damaged ? false : parcel.box_consumed,
      // Thùng hỏng → niêm phong lại sẽ lấy thùng khác, nguồn thùng chọn lại từ đầu.
      box_source_used: damaged ? null : parcel.box_source_used,
      box_source_override: damaged ? null : parcel.box_source_override,
      materials_shortfall: damaged ? [] : parcel.materials_shortfall,
    };
    const parcels = data.parcels.map((p) => (p.parcel_no === parcelNo ? next : p));
    const adjustment = {
      kind: 'unseal' as const,
      detail: `Kiện ${String(parcelNo)}: hoàn tác niêm phong (thùng ${parcel.box.code}: ${damaged ? 'hỏng, ghi hao hụt' : 'còn tốt, dùng lại'})`,
      skus: [...new Set(parcel.placements.map((p) => p.sku))],
      box_codes: [parcel.box.code],
      old_box_outcome: damaged ? ('damaged' as const) : ('unused' as const),
      waste_cost_vnd: damaged ? (parcel.box.price_vnd ?? 0) : 0,
      reason: dto.reason,
      note: dto.note?.trim() ? dto.note.trim() : null,
      by,
      at: now,
    };
    const updated = await this.runInTransaction(async (session) => {
      const res = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: plan.version, is_active: true, status: plan.status },
        {
          $set: wasPacked
            ? { parcels, status: 'packing', packed_by: null, packed_at: null, pack_mode: null }
            : { parcels },
          $push: {
            adjustments: adjustment,
            activity: this.activity('unseal', userId, `Hoàn tác niêm phong kiện ${String(parcelNo)}`, parcelNo, dto.reason, parcel.seal_photo_urls),
          },
          $inc: { version: 1 },
        },
        { session, returnDocument: 'after' },
      );
      if (!res) throw this.planService.versionConflict(groupId);
      if (wasPacked) {
        await this.orderGroupsService.transitionFulfillmentStatus(
          groupId,
          GroupFulfillmentStatus.APPROVED_FOR_PACKING,
          group.__v,
          session,
        );
      }
      return res;
    });
    return { plan: updated, wasPacked };
  }

  // ------------------------------------------------------------------ sự cố lúc đóng

  async reportIssue(groupId: string, dto: ReportIssueDto, userId: string): Promise<PackingPlanDocument> {
    const plan = await this.planService.requireActivePlan(groupId);
    this.assertSession(plan, 'báo sự cố');
    if (plan.version !== dto.expected_version) throw this.planService.versionConflict(groupId);
    const data = this.data(plan);
    const parcel = this.parcelOf(data, dto.parcel_no);
    if (parcel.status !== 'pending') throw this.parcelWrongStatus(groupId, parcel, 'báo sự cố (mở kiện ra trước)');
    const placement = parcel.placements.find((p) => p.item_key === dto.item_key);
    if (!placement) {
      throw new AppException(
        PACKING_ERROR_CODES.ITEM_NOT_IN_PARCEL,
        `Món "${dto.item_key}" không nằm trong kiện ${String(dto.parcel_no)}.`,
        HttpStatus.NOT_FOUND,
        { parcelNo: dto.parcel_no, itemKey: dto.item_key },
      );
    }
    const by = new Types.ObjectId(userId);
    const note = dto.note?.trim() ? dto.note.trim() : null;
    const issueNote = `Sự cố lúc đóng (${dto.issue}) — ${placement.item_key}${note ? `: ${note}` : ''}`;

    if (dto.resolution === 'replace') {
      if (!dto.warehouse_id) {
        throw new AppException(
          PACKING_ERROR_CODES.REPLACEMENT_WAREHOUSE_REQUIRED,
          'Lấy món thay cần chọn kho lấy hàng.',
          HttpStatus.BAD_REQUEST,
        );
      }
      const warehouseId = dto.warehouse_id;
      const updated = await this.runInTransaction(async (session) => {
        // Món cũ bị loại (không trả kệ) rồi lấy món thay: "đã lấy" của lượt giữ nguyên.
        await this.orderGroupsService.adjustPickedUnits(groupId, [{ sku: placement.sku, quantity: 1 }], {
          restock: false,
          kind: 'pack_issue',
          note: issueNote,
          actorId: userId,
          session,
        });
        await this.orderGroupsService.takeReplacementUnit(
          groupId,
          placement.sku,
          warehouseId,
          dto.bin_location_id,
          userId,
          session,
        );
        const parcels = data.parcels.map((p) =>
          p.parcel_no === dto.parcel_no ? { ...p, scans: p.scans.filter((s) => s.item_key !== dto.item_key) } : p,
        );
        const doc = await this.planModel.findOneAndUpdate(
          { _id: plan._id, version: plan.version, is_active: true },
          {
            $set: {
              parcels,
              issues: [
                ...data.issues,
                { parcel_no: dto.parcel_no, item_key: dto.item_key, sku: placement.sku, issue: dto.issue, resolution: 'replaced', note, by, at: new Date(), ...(dto.photo_urls?.length ? { photo_urls: dto.photo_urls } : {}) },
              ],
            },
            $inc: { version: 1 },
          },
          { session, returnDocument: 'after' },
        );
        if (!doc) throw this.planService.versionConflict(groupId);
        return doc;
      });
      await this.notifyIssue(groupId, placement.sku, dto.issue, 'đã lấy món thay từ kệ', [UserRole.STORE_OWNER]);
      return updated;
    }

    // Trả về lấy hàng: chỉ khi chưa có kiện nào trừ thùng (đã niêm phong) — không thì phải lấy món thay.
    if (data.parcels.some((p) => p.box_consumed)) {
      throw new AppException(
        PACKING_ERROR_CODES.ISSUE_HAS_SEALED_PARCELS,
        'Đã có kiện niêm phong — không trả cả nhóm về lấy hàng được. Lấy món thay từ kệ (resolution = replace).',
        HttpStatus.CONFLICT,
        { groupId },
      );
    }
    const superseded = await this.runInTransaction(async (session) => {
      await this.orderGroupsService.adjustPickedUnits(groupId, [{ sku: placement.sku, quantity: 1 }], {
        restock: false,
        kind: 'pack_issue',
        note: issueNote,
        actorId: userId,
        session,
      });
      const doc = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: plan.version, is_active: true },
        {
          $set: {
            is_active: false,
            status: 'superseded',
            issues: [
              ...data.issues,
              { parcel_no: dto.parcel_no, item_key: dto.item_key, sku: placement.sku, issue: dto.issue, resolution: 'back_to_picking', note, by, at: new Date(), ...(dto.photo_urls?.length ? { photo_urls: dto.photo_urls } : {}) },
            ],
          },
          $inc: { version: 1 },
        },
        { session, returnDocument: 'after' },
      );
      if (!doc) throw this.planService.versionConflict(groupId);
      const group = await this.orderGroupsService.findOrderGroupById(groupId);
      await this.orderGroupsService.transitionFulfillmentStatus(groupId, GroupFulfillmentStatus.PICKING, group.__v, session);
      return doc;
    });
    await this.orderGroupsService.reconcileReservation(groupId);
    await this.notifyIssue(groupId, placement.sku, dto.issue, 'nhóm đơn quay lại bước lấy hàng để lấy món thay', [
      UserRole.WAREHOUSE_STAFF,
      UserRole.STORE_OWNER,
    ]);
    return superseded;
  }

  // ------------------------------------------------------------------ tháo kiện (đơn hủy sau khi đóng)

  async unpack(
    groupId: string,
    parcelNo: number,
    dto: UnpackParcelDto,
    userId: string,
  ): Promise<{
    plan: PackingPlanDocument;
    completed: boolean;
    restocked: number;
    withoutLocation: number;
    box: string;
    materials: { code: string; quantity: number; outcome: string }[];
  }> {
    const plan = await this.planService.requireActivePlan(groupId);
    if (plan.version !== dto.expected_version) throw this.planService.versionConflict(groupId);
    const data = this.data(plan);
    const parcel = this.parcelOf(data, parcelNo);
    if (parcel.status !== 'to_unpack') throw this.parcelWrongStatus(groupId, parcel, 'tháo kiện');
    const recovered = this.validateRecoveredMaterials(parcel, dto.recovered_materials ?? []);
    // AOFP-332 (Q6) — thùng đã cắt hạ không còn là thùng nguyên cỡ: không về ngăn tái sử dụng.
    const boxCondition = parcel.box.cut_from_inner_height_mm != null ? 'damaged' : dto.box_condition;
    const counts = new Map<string, number>();
    for (const p of parcel.placements) counts.set(p.sku, (counts.get(p.sku) ?? 0) + 1);
    const now = new Date();
    const note = dto.note?.trim() ? dto.note.trim() : null;

    let restocked = 0;
    let withoutLocation = 0;
    let box = 'not_consumed';
    let materials: { code: string; quantity: number; outcome: 'reused' | 'discarded' | 'unknown' }[] = [];
    const outcome = await this.runInTransaction(async (session) => {
      const adjusted = await this.orderGroupsService.adjustPickedUnits(
        groupId,
        [...counts].map(([sku, quantity]) => ({ sku, quantity })),
        { restock: true, kind: 'unpack', note: `Tháo kiện ${String(parcelNo)} (đơn hủy sau khi đóng)`, actorId: userId, session },
      );
      restocked = adjusted.restocked;
      withoutLocation = adjusted.withoutLocation;
      if (parcel.box_consumed) {
        const results = await this.materialsService.recoverFromUnpack(
          [
            { code: parcel.box.code, quantity: 1, condition: boxCondition },
            // Vật tư chèn chỉ thu hồi phần người dùng khai còn dùng được; phần còn lại coi như đã dùng.
            ...recovered.map((r) => ({ code: r.code, quantity: r.quantity, condition: 'reusable' as const, strict: true })),
          ],
          { groupId: plan.order_group_id, planId: plan._id, parcelNo },
          userId,
          session,
        );
        const [boxResult, ...rest] = results;
        box = boxResult?.outcome ?? 'unknown';
        materials = rest;
      }
      const parcels = data.parcels.map((p): ParcelData =>
        p.parcel_no === parcelNo
          ? {
              ...p,
              status: 'voided',
              unpack: {
                reason: p.unpack?.reason ?? 'Đơn bị hủy sau khi đã bắt đầu đóng gói',
                requested_at: p.unpack?.requested_at ?? now,
                box_condition: parcel.box_consumed ? boxCondition : null,
                units_restocked: adjusted.restocked,
                recovered_materials: parcel.box_consumed
                  ? [{ code: parcel.box.code, quantity: 1, outcome: box as 'reused' | 'discarded' | 'unknown' }, ...materials]
                  : [],
                note,
                by: new Types.ObjectId(userId),
                done_at: now,
              },
            }
          : p,
      );
      const group = await this.orderGroupsService.findOrderGroupById(groupId);
      const stillToUnpack = parcels.some((p) => p.status === 'to_unpack');
      // Nhóm đã hủy hết + tháo xong → kế hoạch kết thúc (nhả mọi giữ chỗ).
      const close = !stillToUnpack && group.fulfillment_status === GroupFulfillmentStatus.CANCELED;
      const doc = await this.planModel.findOneAndUpdate(
        { _id: plan._id, version: plan.version, is_active: true },
        { $set: { parcels, ...(close ? { is_active: false, status: 'superseded' } : {}) }, $inc: { version: 1 } },
        { session, returnDocument: 'after' },
      );
      if (!doc) throw this.planService.versionConflict(groupId);
      if (close) return { plan: doc, completed: false };
      const finalized = await this.finalizeIfComplete(doc, userId, session);
      return { plan: finalized ?? doc, completed: finalized !== null };
    });
    if (outcome.completed) await this.notifyPacked(groupId, outcome.plan);
    return { ...outcome, restocked, withoutLocation, box, materials };
  }

  /**
   * Vật tư chèn khai thu hồi phải có trong kiện và không vượt số lượng của kiện.
   * Kiện chưa niêm phong (chưa trừ vật tư) thì không có gì để thu hồi → bỏ qua.
   */
  private validateRecoveredMaterials(
    parcel: ParcelData,
    lines: { code: string; quantity: number }[],
  ): { code: string; quantity: number }[] {
    if (!parcel.box_consumed) return [];
    const merged = new Map<string, number>();
    for (const l of lines) merged.set(l.code, (merged.get(l.code) ?? 0) + l.quantity);
    for (const [code, quantity] of merged) {
      const inParcel = parcel.materials.filter((m) => m.code === code).reduce((s, m) => s + m.quantity, 0);
      if (inParcel === 0 || quantity > inParcel) {
        throw new AppException(
          PACKING_ERROR_CODES.RECOVER_MATERIAL_INVALID,
          inParcel === 0
            ? `Kiện ${String(parcel.parcel_no)} không có vật tư "${code}".`
            : `Kiện ${String(parcel.parcel_no)} chỉ có ${String(inParcel)} "${code}", không thu hồi ${String(quantity)}.`,
          HttpStatus.BAD_REQUEST,
          { parcelNo: parcel.parcel_no, code, inParcel, requested: quantity },
        );
      }
    }
    return [...merged].map(([code, quantity]) => ({ code, quantity }));
  }

  // ------------------------------------------------------------------ nội bộ

  /**
   * Kế hoạch đang `packing` mà mọi kiện CÒN GIAO đều sealed → kế hoạch + nhóm
   * sang packed (cùng transaction của caller). Kiện đang tháo không chặn — việc
   * giao bị chặn riêng tới khi tháo xong. Trả kế hoạch mới, hoặc null.
   */
  private async finalizeIfComplete(
    plan: PackingPlanDocument,
    userId: string,
    session: ClientSession,
  ): Promise<PackingPlanDocument | null> {
    if (plan.status !== 'packing') return null;
    const live = plan.parcels.filter(isLiveParcel);
    if (live.length === 0 || live.some((p) => p.status !== 'sealed')) return null;
    const group = await this.orderGroupsService.findOrderGroupById(plan.order_group_id.toString());
    if (group.fulfillment_status !== GroupFulfillmentStatus.APPROVED_FOR_PACKING) return null;
    const quick = live.some((p) => p.scans.some((s) => s.method === 'bypass'));
    const updated = await this.planModel.findOneAndUpdate(
      { _id: plan._id, version: plan.version, is_active: true, status: 'packing' },
      {
        $set: {
          status: 'packed',
          packed_by: new Types.ObjectId(userId),
          packed_at: new Date(),
          pack_mode: quick ? 'quick' : 'scan',
        },
        $inc: { version: 1 },
      },
      { session, returnDocument: 'after' },
    );
    if (!updated) throw this.planService.versionConflict(plan.order_group_id.toString());
    await this.orderGroupsService.transitionFulfillmentStatus(
      plan.order_group_id.toString(),
      GroupFulfillmentStatus.PACKED,
      group.__v,
      session,
    );
    return updated;
  }

  /** Mã quét → SKU sàn của kế hoạch: khớp SKU sàn, hoặc SKU nội bộ đã nối (không phân biệt hoa/thường). */
  private async resolveScannedSku(groupId: string, data: PlanData, code: string): Promise<string> {
    const wanted = normalizeCode(code);
    const skus = [...new Set(data.parcels.filter(isLiveParcel).flatMap((p) => p.placements.map((q) => q.sku)))];
    const direct = skus.find((s) => normalizeCode(s) === wanted);
    if (direct) return direct;
    const group = await this.orderGroupsService.findOrderGroupById(groupId);
    const masters = await resolveMasterSkus(this.mappingModel, group.platform, group.shop_id, skus);
    const viaMaster = skus.find((s) => {
      const m = masters.get(s);
      return m !== undefined && normalizeCode(m) === wanted;
    });
    if (viaMaster) return viaMaster;
    throw new AppException(
      PACKING_ERROR_CODES.SCAN_NOT_IN_PLAN,
      `Mã "${code}" không thuộc kế hoạch đóng gói của nhóm này.`,
      HttpStatus.NOT_FOUND,
      { groupId, code },
    );
  }

  private unscanned(parcel: ParcelData): ParcelData['placements'] {
    const scanned = new Set(parcel.scans.map((s) => s.item_key));
    return parcel.placements.filter((p) => !scanned.has(p.item_key)).sort((a, b) => a.step - b.step);
  }

  private startFields(plan: PackingPlanDocument, userId: string): Record<string, unknown> {
    return plan.status === 'approved'
      ? { status: 'packing', packing_started_by: new Types.ObjectId(userId), packing_started_at: new Date() }
      : {};
  }

  private activity(
    kind: 'start' | 'unscan' | 'assign' | 'finish' | 'unseal' | 'box_source' | 'confirm_all',
    userId: string,
    detail: string,
    parcelNo: number | null = null,
    reason: string | null = null,
    photoUrls?: string[],
  ): PackingPlan['activity'][number] {
    return {
      kind,
      parcel_no: parcelNo,
      detail,
      reason,
      by: new Types.ObjectId(userId),
      at: new Date(),
      ...(photoUrls?.length ? { photo_urls: photoUrls } : {}),
    };
  }

  private async save(plan: PackingPlanDocument, set: Record<string, unknown>): Promise<PackingPlanDocument> {
    const updated = await this.planModel.findOneAndUpdate(
      { _id: plan._id, version: plan.version, is_active: true },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: 'after' },
    );
    if (!updated) throw this.planService.versionConflict(plan.order_group_id.toString());
    return updated;
  }

  /** Bản sao thuần của kế hoạch (không phải subdocument Mongoose) để tính rồi ghi lại. */
  private data(plan: PackingPlanDocument): PlanData {
    return plan.toObject<PlanData>();
  }

  private parcelOf(data: PlanData, parcelNo: number): ParcelData {
    const parcel = data.parcels.find((p) => p.parcel_no === parcelNo);
    if (!parcel) {
      throw new AppException(
        PACKING_ERROR_CODES.PARCEL_NOT_FOUND,
        `Kế hoạch không có kiện ${String(parcelNo)} (có ${String(data.parcels.length)} kiện).`,
        HttpStatus.NOT_FOUND,
        { parcelNo, parcelCount: data.parcels.length },
      );
    }
    return parcel;
  }

  private assertSession(plan: PackingPlanDocument, action: string): void {
    if (!SESSION_STATUSES.includes(plan.status)) {
      throw this.planService.wrongStatus(plan.order_group_id.toString(), plan.status, action);
    }
  }

  private parcelWrongStatus(groupId: string, parcel: ParcelData, action: string): AppException {
    const label: Record<string, string> = {
      pending: 'chưa niêm phong',
      sealed: 'đã niêm phong',
      held: 'đang chờ xem lại (lệch cân)',
      to_unpack: 'phải tháo (đơn đã hủy)',
      voided: 'đã tháo',
    };
    return new AppException(
      PACKING_ERROR_CODES.PARCEL_WRONG_STATUS,
      `Không thể ${action}: kiện ${String(parcel.parcel_no)} ${label[parcel.status] ?? parcel.status}.`,
      HttpStatus.CONFLICT,
      { groupId, parcelNo: parcel.parcel_no, status: parcel.status },
    );
  }

  private async runInTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await this.connection.startSession();
    try {
      return await session.withTransaction(() => work(session));
    } finally {
      await session.endSession();
    }
  }

  // ------------------------------------------------------------------ thông báo (best-effort)

  private async safeNotify(params: Parameters<NotificationsService['notify']>[0]): Promise<void> {
    try {
      await this.notificationsService.notify(params);
    } catch (error: unknown) {
      this.logger.error(`Gửi thông báo thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * AOFP-518 — nhóm vừa đóng gói xong (mọi kiện niêm phong, đã dán tem mã nhóm): báo Điều phối
   * quét tem ở trang Vận chuyển để chọn hãng, tạo vận đơn và in nhãn.
   */
  private async notifyPacked(groupId: string, plan: PackingPlanDocument): Promise<void> {
    try {
      const group = await this.orderGroupsService.findOrderGroupById(groupId);
      const parcels = plan.parcels.filter(isLiveParcel).length;
      await this.safeNotify({
        recipientRole: UserRole.SHIPPING_COORDINATOR,
        type: NotificationType.GROUP_READY_TO_SHIP,
        severity: 'info',
        title: `Nhóm ${group.group_code ?? groupId} đã đóng gói xong`,
        message: `${String(parcels)} kiện đã niêm phong, dán tem mã nhóm, chờ ở khu giao. Quét tem ở trang Vận chuyển để chọn hãng, tạo vận đơn và in nhãn.`,
        relatedEntityType: 'order_group',
        relatedEntityId: groupId,
      });
    } catch (error: unknown) {
      this.logger.error(`Báo nhóm đã đóng gói thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async notifyHeld(groupId: string, parcel: PlanParcel, tolerance: WeightTolerance): Promise<void> {
    const estimated = parcel.estimated_weight_g / 1000;
    const actual = parcel.actual_weight_kg ?? 0;
    const label = `${parcel.platform_order_id ?? groupId} (kiện ${String(parcel.parcel_no)})`;
    const title = `Kiện ${label} lệch cân — chờ xem lại`;
    const range = allowedWeightRangeG(parcel.estimated_weight_g, tolerance);
    const reason =
      range !== null
        ? `Cân thật ${formatKg(actual)}, ước tính ${formatKg(estimated)} (cho qua từ ${formatKg(range.min / 1000)} đến ${formatKg(range.max / 1000)}). `
        : `Cân thật ${formatKg(actual)}, kiện chưa có cân ước tính (SKU thiếu cân nặng) nên không đối chiếu được. `;
    const message = reason + 'Kiện chưa được bàn giao. Một nhân viên khác cần chấp nhận, cân lại hoặc mở kiện ra kiểm tra.';
    for (const recipientRole of [UserRole.PACKAGING_STAFF, UserRole.STORE_OWNER]) {
      await this.safeNotify({
        recipientRole,
        type: NotificationType.PACKING_PARCEL_HELD,
        severity: 'warning',
        title,
        message,
        relatedEntityType: 'order_group',
        relatedEntityId: groupId,
      });
    }
  }

  private async notifyIssue(groupId: string, sku: string, issue: string, outcome: string, roles: UserRole[]): Promise<void> {
    const what: Record<string, string> = { damaged: 'hỏng', missing: 'thiếu', wrong_item: 'sai' };
    for (const recipientRole of roles) {
      await this.safeNotify({
        recipientRole,
        type: NotificationType.PACKING_ISSUE,
        severity: 'warning',
        title: `Món ${sku} bị ${what[issue] ?? issue} lúc đóng gói`,
        message: `Nhân viên đóng gói báo món ${sku} bị ${what[issue] ?? issue}; ${outcome}.`,
        relatedEntityType: 'order_group',
        relatedEntityId: groupId,
      });
    }
  }

  /**
   * 08/11/2026 — giao cho PackagingStockAlertService: báo sớm (≤ ngưỡng + 20%), dưới ngưỡng, hết;
   * gửi Admin + Store Owner + Warehouse Staff. Chỉ báo khi mức xấu đi so với trước lúc niêm phong.
   */
  private async notifyStock(
    consumed: ConsumedBox[],
    consumedMaterials: ConsumedMaterial[],
    shortfalls: MaterialShortfall[],
  ): Promise<void> {
    const trigger = 'sau khi niêm phong kiện';
    for (const box of consumed)
      await this.stockAlerts.notifyIfWorse({ kind: 'box', code: box.code, name: box.code, before: box.before, after: box.after, reorderLevel: box.reorderLevel, trigger });
    for (const m of consumedMaterials)
      await this.stockAlerts.notifyIfWorse({ kind: 'material', code: m.code, name: m.name, before: m.before, after: m.after, reorderLevel: m.reorderLevel, trigger });
    const missingByCode = new Map<string, number>();
    for (const s of shortfalls) missingByCode.set(s.code, (missingByCode.get(s.code) ?? 0) + s.missing);
    for (const [code, missing] of missingByCode) await this.stockAlerts.notifyShortfall('material', code, missing);
  }
}
