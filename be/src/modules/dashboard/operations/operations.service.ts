import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ActivityLog, ActivityLogDocument } from '../../activity-log/schemas/activity-log.schema';
import type { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { isStorefrontPlatform } from '../../marketplace-integration/enums/platform.enum';
import { OrderGroup, OrderGroupDocument } from '../../order-groups/schemas/order-group.schema';
import { Order, OrderDocument } from '../../orders/schemas/order.schema';
import { PackagingBag, PackagingBagDocument } from '../../packaging/schemas/packaging-bag.schema';
import { PackagingMaterial, PackagingMaterialDocument } from '../../packaging-materials/schemas/packaging-material.schema';
import { PackagingMovement, PackagingMovementDocument } from '../../packaging-materials/schemas/packaging-movement.schema';
import { PackingFeedbackService } from '../../packing/packing-feedback.service';
import { NOT_DEMO, PackingReportService, type GroupScope, type PackingReport } from '../../packing/packing-report.service';
import { PackingPlan, PackingPlanDocument, type PlanParcel } from '../../packing/schemas/packing-plan.schema';
import { isLiveParcel, packagingCostOf } from '../../packing/utils/parcels.util';
import { ShipmentStatus } from '../../shipments/enums/shipment-status.enum';
import { Shipment, ShipmentDocument } from '../../shipments/schemas/shipment.schema';
import { StorefrontOrder, StorefrontOrderDocument } from '../../storefront/schemas/storefront.schema';
import { User, UserDocument } from '../../users/schemas/user.schema';
import { InventoryMovement, InventoryMovementDocument } from '../../warehouse/schemas/inventory-movement.schema';
import { MoneyService } from '../money/money.service';
import { shippingCostOf, vnDayKey, vnDaysBetween } from '../utils/dashboard-metrics.util';
import {
  completionOf, materialsOf, planOutcomes, shippingOf, staffOf, trendOf,
  type Completion, type MaterialKind, type MaterialUsage, type PackedDay, type ShippingReport, type StaffRow,
} from './operations.util';

export interface OperationsReport {
  range: { from: Date; to: Date; platform: MarketplacePlatform | null; generatedAt: Date };
  completion: Completion | null;
  materials: MaterialUsage[];
  staff: (StaffRow & { name: string | null })[];
  /** Trung bình trên mọi nhóm đơn, không phải trung bình của các trung bình. */
  pickMinutes: number | null;
  packMinutes: number | null;
  packing: Pick<PackingReport, 'parcels' | 'groups' | 'orders' | 'scanRate' | 'sealPhotoRate'> & {
    plans: number; followed: number; adjusted: number; rejected: number;
    /** Tối đa 5 câu. */
    suggestions: string[];
  };
  issues: PackingReport['issues'];
  /** Theo ngày đóng xong. */
  trend: PackedDay[];
  shipping: ShippingReport;
}

type PlanLean = Pick<PackingPlan, 'order_group_id' | 'packing_started_at' | 'packed_by' | 'orders'> & { _id: Types.ObjectId; packed_at: Date; parcels: PlanParcel[] };

const PLAN_FIELDS = [
  'order_group_id', 'packing_started_at', 'packed_at', 'packed_by', 'orders.status',
  'parcels.parcel_no', 'parcels.status', 'parcels.sealed_by', 'parcels.sealed_at', 'parcels.materials', 'parcels.materials_cost_vnd', 'parcels.zip_bags',
  'parcels.box.code', 'parcels.box.name', 'parcels.box.kind', 'parcels.box.price_vnd',
].join(' ');
const PICK_STARTED = 'order_group.picking_started';
const PICK_RESTARTED = 'order_group.pick_round_restarted';
const SUGGESTION_LIMIT = 5;
/** `.lean()` không điền giá trị mặc định: kế hoạch cũ thiếu mảng. */
const arr = <T>(rows: T[] | null | undefined): T[] => rows ?? [];
const HOUR_MS = 60 * 60_000;
const CACHE_TTL_MS = 5_000;
const CACHE_MAX_KEYS = 50;

/**
 * 26/12/2026 — Số vận hành cho Tổng quan và trang Báo cáo: thời gian hoàn thành đơn, vật liệu, năng suất kho,
 * kết quả đóng gói. CHỈ ĐỌC, tính lúc gọi. "Nhóm trong khoảng" = kế hoạch đóng xong (`packed_at`) trong khoảng.
 */
@Injectable()
export class OperationsService {
  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(OrderGroup.name) private readonly groupModel: Model<OrderGroupDocument>,
    @InjectModel(PackingPlan.name) private readonly planModel: Model<PackingPlanDocument>,
    @InjectModel(PackagingMaterial.name) private readonly materialModel: Model<PackagingMaterialDocument>,
    @InjectModel(PackagingBag.name) private readonly bagModel: Model<PackagingBagDocument>,
    @InjectModel(PackagingMovement.name) private readonly materialMovementModel: Model<PackagingMovementDocument>,
    @InjectModel(InventoryMovement.name) private readonly stockMovementModel: Model<InventoryMovementDocument>,
    @InjectModel(ActivityLog.name) private readonly activityModel: Model<ActivityLogDocument>,
    @InjectModel(StorefrontOrder.name) private readonly storefrontOrderModel: Model<StorefrontOrderDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly packingReport: PackingReportService,
    private readonly packingFeedback: PackingFeedbackService,
    private readonly money: MoneyService,
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
  ) {}

  private readonly cache = new Map<string, { expiresAt: number; value: Promise<OperationsReport> }>();

  /** Lưu tạm 5 giây theo bộ tham số, như `DashboardService.cachedSummary`. Lỗi thì không lưu. */
  cachedReport(from?: string, to?: string, platform?: string): Promise<OperationsReport> {
    const nowMs = Date.now();
    const key = [from ?? '', to ?? '', platform ?? ''].join('|');
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > nowMs) return hit.value;
    if (this.cache.size >= CACHE_MAX_KEYS) this.cache.clear();
    const value = this.report(from, to, platform, new Date(nowMs));
    const entry = { expiresAt: nowMs + CACHE_TTL_MS, value };
    this.cache.set(key, entry);
    value.catch(() => {
      if (this.cache.get(key) === entry) this.cache.delete(key);
    });
    return value;
  }

  /** Ngày (giờ VN) của đơn thật đầu tiên, cho nút "Tất cả". Cùng tập đơn nhận của `orders-by-day`. */
  async firstOrderDay(): Promise<string | null> {
    const first = await this.orderModel
      .findOne({ origin: { $ne: 'replacement' }, ...NOT_DEMO, created_at: { $type: 'date' } })
      .sort({ created_at: 1 })
      .select('created_at')
      .lean<{ created_at: Date } | null>();
    return first ? vnDayKey(first.created_at) : null;
  }

  async report(fromIso?: string, toIso?: string, platformRaw?: string, now: Date = new Date()): Promise<OperationsReport> {
    const range = this.money.range(fromIso, toIso, now);
    const platform = this.money.platform(platformRaw);
    const groupIds: Types.ObjectId[] = await this.groupModel.distinct('_id', platform ? { platform, ...NOT_DEMO } : { is_demo: true });
    const scope: GroupScope = platform ? { $in: groupIds } : { $nin: groupIds };
    const from = range.from.toISOString();
    const to = range.to.toISOString();

    const days = vnDaysBetween(range.from, range.to);
    const [plans, packing, created, feedback, completion, shipping] = await Promise.all([
      this.planModel
        .find({ status: 'packed', packed_at: { $gte: range.from, $lt: range.to }, order_group_id: scope })
        .select(PLAN_FIELDS)
        .lean<PlanLean[]>(),
      this.packingReport.summary(from, to, undefined, scope),
      this.planModel
        .find({ created_at: { $gte: range.from, $lt: range.to }, order_group_id: scope })
        .select('rejected_at adjustments.kind')
        .lean<Pick<PackingPlan, 'rejected_at' | 'adjustments'>[]>(),
      this.packingFeedback.report(from, to, undefined, scope),
      this.completion(from, to, platformRaw, now),
      this.shipping(range, scope, days),
    ]);
    const [materials, { unitsByGroup, ...people }] = await Promise.all([this.materials(plans), this.staff(plans)]);

    // Món của một nhóm ghi vào lần đóng xong gần nhất, để cộng các ngày không đếm hai lần.
    const lastPlan = new Map([...plans].sort((a, b) => a.packed_at.getTime() - b.packed_at.getTime()).map((p) => [String(p.order_group_id), String(p._id)]));
    return {
      range: { from: range.from, to: range.to, platform, generatedAt: now },
      completion,
      materials,
      ...people,
      packing: {
        parcels: packing.parcels,
        groups: packing.groups,
        orders: packing.orders,
        scanRate: packing.scanRate,
        sealPhotoRate: packing.sealPhotoRate,
        ...planOutcomes(created.map((p) => ({
          rejected: Boolean(p.rejected_at),
          // `back_to_picking` là cách xử lý một lần từ chối, không phải chỉnh tay.
          adjusted: arr(p.adjustments).some((a) => a.kind !== 'back_to_picking'),
        }))),
        suggestions: feedback.suggestions.slice(0, SUGGESTION_LIMIT).map((s) => s.message),
      },
      issues: packing.issues,
      trend: trendOf(days, plans.map((p) => {
        const live = p.parcels.filter(isLiveParcel);
        return {
          at: p.packed_at,
          costVnd: live.reduce((sum, parcel) => sum + packagingCostOf(parcel), 0),
          orders: p.orders.filter((o) => o.status !== 'canceled').length,
          parcels: live.length,
          units: lastPlan.get(String(p.order_group_id)) === String(p._id) ? (unitsByGroup.get(String(p.order_group_id)) ?? 0) : 0,
        };
      })),
      shipping,
    };
  }

  // ------------------------------------------------------------ vận chuyển

  /** Cùng điều kiện lọc với `DashboardService.deliveryAndCosts`. */
  private async shipping(range: { from: Date; to: Date }, scope: GroupScope, days: readonly string[]): Promise<ShippingReport> {
    const inRange = { $gte: range.from, $lt: range.to };
    const [created, delivered] = await Promise.all([
      this.shipmentModel
        .find({ order_group_id: scope, created_at: inRange, status: { $ne: ShipmentStatus.CANCELLED } })
        .select('carrier_code carrier_name created_at estimated_cost_vnd carrier_parcels')
        .lean<(Pick<Shipment, 'carrier_code' | 'carrier_name' | 'estimated_cost_vnd' | 'carrier_parcels'> & { created_at: Date })[]>(),
      this.shipmentModel
        .find({ order_group_id: scope, status: ShipmentStatus.DELIVERED, delivered_at: inRange })
        .select('carrier_code carrier_name created_at delivered_at attempt_count')
        .lean<(Pick<Shipment, 'carrier_code' | 'carrier_name' | 'attempt_count'> & { created_at?: Date; delivered_at: Date })[]>(),
    ]);
    const carrier = (s: { carrier_code: string | null; carrier_name: string | null }): { carrier: string | null; carrierName: string | null } =>
      ({ carrier: s.carrier_code, carrierName: s.carrier_name });
    return shippingOf(
      days,
      created.map((s) => ({ ...carrier(s), at: s.created_at, feeVnd: shippingCostOf(s) })),
      delivered.map((s) => ({
        ...carrier(s), at: s.delivered_at, firstAttempt: s.attempt_count <= 1,
        hours: s.created_at ? (s.delivered_at.getTime() - s.created_at.getTime()) / HOUR_MS : null,
      })),
    );
  }

  // ------------------------------------------------------------ thời gian hoàn thành đơn

  /** Cùng tập đơn đã giao của `orders-by-day`, trừ đơn gửi lại vì mất kiện (đơn đổi hàng vốn không nằm trong tập này). */
  private async completion(from: string, to: string, platform: string | undefined, now: Date): Promise<Completion | null> {
    const delivered = await this.money.deliveredOrders(from, to, platform, now);
    if (delivered.length === 0) return null;
    const groupIds = [...new Set(delivered.map((d) => d.groupId))].map((id) => new Types.ObjectId(id));
    const [orders, plans] = await Promise.all([
      this.orderModel
        .find({ _id: { $in: delivered.map((d) => new Types.ObjectId(d.orderId)) }, resend_root_order_id: null })
        .select('platform platform_order_number created_at')
        .lean<{ _id: Types.ObjectId; platform: string; platform_order_number?: string; created_at?: Date }[]>(),
      this.planModel
        .find({ order_group_id: { $in: groupIds }, is_active: true, status: 'packed' })
        .select('order_group_id packed_at')
        .lean<{ order_group_id: Types.ObjectId; packed_at: Date | null }[]>(),
    ]);
    // Đơn của OptiPack chỉ có giờ đơn về. AURELLE, Chợ Phiên có giờ khách đặt ở đơn website; Lazada, Tiki thì không.
    const numbers = orders.flatMap((o) => (isStorefrontPlatform(o.platform) && o.platform_order_number ? [o.platform_order_number] : []));
    const web = numbers.length === 0
      ? []
      : await this.storefrontOrderModel.find({ order_number: { $in: numbers } }).select('order_number placed_at').lean<{ order_number: string; placed_at?: Date | null }[]>();
    const placedAt = new Map(web.map((w) => [w.order_number, w.placed_at ?? null]));
    const packedAt = new Map(plans.map((p) => [String(p.order_group_id), p.packed_at]));
    const orderOf = new Map(orders.map((o) => [String(o._id), o]));
    return completionOf(delivered.flatMap((d) => {
      const o = orderOf.get(d.orderId);
      if (!o) return [];
      return [{
        placedAt: placedAt.get(o.platform_order_number ?? '') ?? o.created_at ?? null,
        packedAt: packedAt.get(d.groupId) ?? null,
        shippedAt: d.shipmentCreatedAt,
        deliveredAt: d.at,
      }];
    }));
  }

  // ------------------------------------------------------------ vật liệu

  private async materials(plans: readonly PlanLean[]): Promise<MaterialUsage[]> {
    const movements = plans.length === 0
      ? []
      : await this.materialMovementModel
        .find({ packing_plan_id: { $in: plans.map((p) => p._id) }, type: 'consume' })
        .select('material_code condition delta saving_vnd packing_plan_id parcel_no')
        .lean<Pick<PackagingMovement, 'material_code' | 'condition' | 'delta' | 'saving_vnd' | 'packing_plan_id' | 'parcel_no'>[]>();
    const parcels = plans.flatMap((plan) => plan.parcels.filter(isLiveParcel).map((p) => ({
      planId: String(plan._id),
      parcelNo: p.parcel_no,
      box: { code: p.box.code, name: p.box.name, kind: p.box.kind === 'mailer' ? ('mailer' as const) : ('box' as const), priceVnd: Math.round(p.box.price_vnd ?? 0) },
      materials: arr(p.materials).map((m) => ({ code: m.code, name: m.name, costVnd: m.cost_vnd })),
      // Làm tròn từng khoản của kiện như `packagingCostOf`, để cộng lại đúng bằng `packagingCostVnd`.
      materialsCostVnd: Math.round(p.materials_cost_vnd),
      zipBags: arr(p.zip_bags).map((b) => ({ code: b.code, name: b.name, costVnd: Math.round(b.cost_vnd) })),
    })));
    const codes = [...new Set([
      ...movements.map((m) => m.material_code),
      ...parcels.flatMap((p) => [p.box.code, ...p.materials.flatMap((m) => (m.code ? [m.code] : []))]),
    ])];
    const [known, bags] = await Promise.all([
      this.materialModel.find({ code: { $in: codes } }).select('code name kind').lean<{ code: string; name: string; kind: MaterialKind }[]>(),
      this.bagModel.find({ code: { $in: codes } }).select('code name').lean<{ code: string; name: string }[]>(),
    ]);
    const catalog = new Map<string, { name: string; kind: MaterialKind }>([
      ...bags.map((b) => [b.code, { name: b.name, kind: 'bag' as const }] as const),
      ...known.map((m) => [m.code, { name: m.name, kind: m.kind }] as const),
    ]);
    return materialsOf(
      parcels,
      movements.map((m) => ({
        code: m.material_code, planId: String(m.packing_plan_id), parcelNo: m.parcel_no,
        reused: m.condition === 'reused', units: Math.abs(m.delta), savedVnd: m.saving_vnd,
      })),
      catalog,
    );
  }

  // ------------------------------------------------------------ năng suất kho

  private async staff(plans: readonly PlanLean[]): Promise<Pick<OperationsReport, 'staff' | 'pickMinutes' | 'packMinutes'> & { unitsByGroup: Map<string, number> }> {
    const groupIds = [...new Set(plans.map((p) => String(p.order_group_id)))];
    // `pick_events` không lưu ai quét nên người lấy đọc ở sổ kho.
    const [movements, starts] = groupIds.length === 0
      ? [[], []]
      : await Promise.all([
        this.stockMovementModel
          .find({ type: { $in: ['pick', 'pick_cancel'] }, ref_type: 'order_group', ref_id: { $in: groupIds } })
          .select('type ref_id actor_id delta created_at')
          .lean<Pick<InventoryMovement, 'type' | 'ref_id' | 'actor_id' | 'delta' | 'created_at'>[]>(),
        this.activityModel
          .find({ order_group_id: { $in: groupIds.map((id) => new Types.ObjectId(id)) }, action: { $in: [PICK_STARTED, PICK_RESTARTED] } })
          .select('order_group_id action occurred_at')
          .lean<Pick<ActivityLog, 'order_group_id' | 'action' | 'occurred_at'>[]>(),
      ]);
    // 'system' và các mã không phải id tài khoản: không rõ người.
    const account = (id: string | null | undefined): string | null => (id && /^[0-9a-f]{24}$/i.test(id) ? id.toLowerCase() : null);
    const { staff, ...minutes } = staffOf(
      movements.map((m) => ({
        groupId: m.ref_id ?? '', type: m.type === 'pick_cancel' ? 'pick_cancel' : 'pick',
        actorId: account(m.actor_id), units: Math.abs(m.delta), at: m.created_at,
      })),
      starts.map((s) => ({ groupId: String(s.order_group_id), restarted: s.action === PICK_RESTARTED, at: s.occurred_at })),
      plans.map((p) => ({
        packingStartedAt: p.packing_started_at ?? null,
        packedAt: p.packed_at,
        packedBy: p.packed_by ? String(p.packed_by) : null,
        parcels: p.parcels.filter(isLiveParcel).map((x) => ({ sealedBy: x.sealed_by ? String(x.sealed_by) : null, sealedAt: x.sealed_at ?? null })),
      })),
    );
    const users = await this.userModel
      .find({ _id: { $in: staff.flatMap((s) => (s.id ? [new Types.ObjectId(s.id)] : [])) } })
      .select('name')
      .lean<{ _id: Types.ObjectId; name: string }[]>();
    const names = new Map(users.map((u) => [String(u._id), u.name]));
    return { staff: staff.map((s) => ({ ...s, name: names.get(s.id) ?? null })), ...minutes };
  }
}
