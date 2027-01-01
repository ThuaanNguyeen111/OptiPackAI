import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ActivityLog, ActivityLogDocument } from '../../activity-log/schemas/activity-log.schema';
import type { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { isStorefrontPlatform } from '../../marketplace-integration/enums/platform.enum';
import { GroupFulfillmentStatus } from '../../order-groups/enums/group-fulfillment-status.enum';
import { OrderGroup, OrderGroupDocument } from '../../order-groups/schemas/order-group.schema';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { Order, OrderDocument } from '../../orders/schemas/order.schema';
import { PackagingBag, PackagingBagDocument } from '../../packaging/schemas/packaging-bag.schema';
import { PackagingMaterial, PackagingMaterialDocument } from '../../packaging-materials/schemas/packaging-material.schema';
import { PackagingMovement, PackagingMovementDocument } from '../../packaging-materials/schemas/packaging-movement.schema';
import { PackingFeedbackService } from '../../packing/packing-feedback.service';
import { NOT_DEMO, PackingReportService, type GroupScope, type PackingCategoryStats, type PackingReport } from '../../packing/packing-report.service';
import { PackingPlan, PackingPlanDocument, type PlanParcel } from '../../packing/schemas/packing-plan.schema';
import { isLiveParcel, packagingCostOf } from '../../packing/utils/parcels.util';
import { ShipmentStatus } from '../../shipments/enums/shipment-status.enum';
import { Shipment, ShipmentDocument } from '../../shipments/schemas/shipment.schema';
import { StorefrontOrder, StorefrontOrderDocument } from '../../storefront/schemas/storefront.schema';
import { User, UserDocument } from '../../users/schemas/user.schema';
import { UserRole } from '../../../common/enums/user-role.enum';
import { InventoryMovement, InventoryMovementDocument } from '../../warehouse/schemas/inventory-movement.schema';
import { MoneyService } from '../money/money.service';
import { shippingCostOf, vnDayKey, vnDaysBetween } from '../utils/dashboard-metrics.util';
import { ResultCache } from '../utils/result-cache.util';
import {
  backlogOf, completionOf, materialsOf, packWaitOf, planOutcomes, shippingOf, staffOf, trendOf,
  type BacklogDay, type Completion, type MaterialKind, type MaterialUsage, type OrderStay, type PackWait, type PackedDay, type ShippingReport, type StaffRow,
} from './operations.util';

export interface OperationsReport {
  range: { from: Date; to: Date; platform: MarketplacePlatform | null; generatedAt: Date };
  completion: Completion | null;
  materials: MaterialUsage[];
  /** `role` để trang Báo cáo tách tài khoản quản trị khỏi nhân viên kho; null khi tài khoản không còn. */
  staff: (StaffRow & { name: string | null; role: UserRole | null })[];
  /** Trung bình trên mọi nhóm đơn, không phải trung bình của các trung bình. */
  pickMinutes: number | null;
  packMinutes: number | null;
  packing: Pick<PackingReport, 'parcels' | 'groups' | 'orders' | 'scanRate' | 'sealPhotoRate'> & {
    plans: number; followed: number; adjusted: number; rejected: number;
    /** Tối đa 5 câu. */
    suggestions: string[];
    /** Cùng các câu trên, tách thành mã, lý do, số lần báo để web gom nhóm và tự viết lời. */
    suggestionItems: { type: 'sku' | 'box' | 'settings'; code: string | null; reason: string; count: number }[];
  };
  issues: PackingReport['issues'];
  /** Tiền bao bì theo loại hàng, đã lọc theo sàn; cộng `packagingCostVnd` = `packagingCostVnd` của Tổng quan (lệch tối đa phần làm tròn). */
  byCategory: PackingCategoryStats[];
  /** Theo ngày đóng xong. */
  trend: PackedDay[];
  shipping: ShippingReport;
  /**
   * 28/12/2026 — đơn đang nằm ở từng khâu lúc hết mỗi ngày, không tính đơn đã hủy (chưa lưu giờ hủy).
   * `ordersWithoutTime`: đơn đã qua một khâu mà hệ thống không có giờ của khâu đó, nên không xếp được vào ngày nào.
   */
  backlog: { days: BacklogDay[]; ordersWithoutTime: number; toPack: PackWait };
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

/** Lúc vận đơn thôi "đang giao": giao xong, kho nhận lại kiện, hoặc xác nhận mất kiện cuối cùng. */
function closedAtOf(s: Pick<Shipment, 'status' | 'delivered_at' | 'returned_at' | 'carrier_parcels'>): Date | null {
  if (s.status === ShipmentStatus.DELIVERED) return s.delivered_at ?? null;
  if (s.status === ShipmentStatus.RETURNED_TO_WAREHOUSE) return s.returned_at ?? null;
  if (s.status !== ShipmentStatus.LOST) return null;
  const times = arr(s.carrier_parcels).flatMap((p) => (p.lost_confirmed_at ? [p.lost_confirmed_at.getTime()] : []));
  return times.length > 0 ? new Date(Math.max(...times)) : null;
}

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

  private readonly reports = new ResultCache<OperationsReport>();

  /** Giữ kết quả 30 giây theo khoảng ngày và sàn. */
  cachedReport(from?: string, to?: string, platform?: string): Promise<OperationsReport> {
    return this.reports.get({ from, to, platform }, (now) => this.report(from, to, platform, now));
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
    // Không cần danh sách nhóm nên chạy trước.
    const finished = this.completion(range.from.toISOString(), range.to.toISOString(), platformRaw, now);
    finished.catch(() => undefined); // lỗi vẫn ném ra ở Promise.all bên dưới
    const groupIds: Types.ObjectId[] = await this.groupModel.distinct('_id', platform ? { platform, ...NOT_DEMO } : { is_demo: true });
    const scope: GroupScope = platform ? { $in: groupIds } : { $nin: groupIds };
    const from = range.from.toISOString();
    const to = range.to.toISOString();

    const days = vnDaysBetween(range.from, range.to);
    const [plans, packing, created, feedback, shipping, completion, backlog] = await Promise.all([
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
      this.shipping(range, scope, days),
      finished,
      this.backlog(range, platform, days, now),
    ]);
    const [materials, { unitsByGroup, ...people }] = await Promise.all([this.materials(plans), this.staff(plans)]);

    const suggestions = feedback.suggestions.slice(0, SUGGESTION_LIMIT);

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
        suggestions: suggestions.map((s) => s.message),
        suggestionItems: suggestions.map((s) => ({ ...s.target, reason: s.reason, count: s.count })),
      },
      issues: packing.issues,
      byCategory: packing.byCategory,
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
      backlog,
    };
  }

  // ------------------------------------------------------------ đơn đang nằm ở khâu nào

  private async backlog(range: { to: Date }, platform: MarketplacePlatform | null, days: readonly string[], now: Date): Promise<OperationsReport['backlog']> {
    const orders = (await this.money.receivedUntil(range.to, platform)).filter((o) => o.place !== 'canceled' && o.place !== 'unpaid');
    const groupIds = [...new Set(orders.flatMap((o) => (o.groupId ? [o.groupId] : [])))].map((id) => new Types.ObjectId(id));
    const [plans, shipments] = await Promise.all([
      this.planModel
        .find({ order_group_id: { $in: groupIds }, is_active: true, status: 'packed' })
        .select('order_group_id packed_at')
        .lean<{ order_group_id: Types.ObjectId; packed_at: Date | null }[]>(),
      this.shipmentModel
        .find({ order_group_id: { $in: groupIds }, direction: 'forward', status: { $ne: ShipmentStatus.CANCELLED } })
        .select('order_group_id status created_at delivered_at returned_at carrier_parcels.lost_confirmed_at')
        .lean<(Pick<Shipment, 'order_group_id' | 'status' | 'delivered_at' | 'returned_at' | 'carrier_parcels'> & { created_at?: Date })[]>(),
    ]);
    const packedAt = new Map(plans.map((p) => [String(p.order_group_id), p.packed_at]));
    const shipmentOf = new Map(shipments.map((s) => [String(s.order_group_id), s]));
    const stays: (OrderStay & { group: GroupFulfillmentStatus | null })[] = [];
    for (const o of orders) {
      const packed = packedAt.get(o.groupId ?? '') ?? null;
      const shipment = shipmentOf.get(o.groupId ?? '');
      const shipped = shipment?.created_at ?? null;
      const closed = shipment ? closedAtOf(shipment) : null;
      const over = o.place === 'delivered' || (o.place === 'returned' && shipment?.status !== ShipmentStatus.RETURNING_TO_WAREHOUSE);
      if ((over && !closed) || (o.steps >= 2 && !shipped) || (o.steps === 1 && !packed)) continue;
      stays.push({ receivedAt: o.receivedAt, packedAt: packed, shippedAt: shipped, closedAt: closed, group: o.group });
    }
    return { days: backlogOf(days, range.to, stays), ordersWithoutTime: orders.length - stays.length, toPack: packWaitOf(range.to, stays, now.getTime() - range.to.getTime() < HOUR_MS) };
  }

  // ------------------------------------------------------------ vận chuyển

  /** Cùng điều kiện lọc với `DashboardService.deliveryAndCosts`. */
  private async shipping(range: { from: Date; to: Date }, scope: GroupScope, days: readonly string[]): Promise<ShippingReport> {
    const inRange = { $gte: range.from, $lt: range.to };
    const [created, delivered] = await Promise.all([
      this.shipmentModel
        .find({ order_group_id: scope, created_at: inRange, status: { $ne: ShipmentStatus.CANCELLED } })
        .select('order_group_id carrier_code carrier_name created_at estimated_cost_vnd carrier_parcels')
        .lean<(Pick<Shipment, 'order_group_id' | 'carrier_code' | 'carrier_name' | 'estimated_cost_vnd' | 'carrier_parcels'> & { created_at: Date })[]>(),
      this.shipmentModel
        .find({ order_group_id: scope, status: ShipmentStatus.DELIVERED, delivered_at: inRange })
        .select('carrier_code carrier_name created_at delivered_at attempt_count')
        .lean<(Pick<Shipment, 'carrier_code' | 'carrier_name' | 'attempt_count'> & { created_at?: Date; delivered_at: Date })[]>(),
    ]);
    // Mỗi nhóm chỉ có một vận đơn đi (index duy nhất), nên cộng theo vận đơn không đếm trùng đơn.
    const orders = await this.shippedOrders(created.map((s) => s.order_group_id));
    const carrier = (s: { carrier_code: string | null; carrier_name: string | null }): { carrier: string | null; carrierName: string | null } =>
      ({ carrier: s.carrier_code, carrierName: s.carrier_name });
    return shippingOf(
      days,
      created.map((s) => ({ ...carrier(s), at: s.created_at, feeVnd: shippingCostOf(s), orders: orders.get(String(s.order_group_id)) ?? 0 })),
      delivered.map((s) => ({
        ...carrier(s), at: s.delivered_at, firstAttempt: s.attempt_count <= 1,
        hours: s.created_at ? (s.delivered_at.getTime() - s.created_at.getTime()) / HOUR_MS : null,
      })),
    );
  }

  /** Số đơn chưa hủy của từng nhóm đã gửi, cùng cách đếm với `costs.ordersShipped`. */
  private async shippedOrders(groupIds: Types.ObjectId[]): Promise<Map<string, number>> {
    if (groupIds.length === 0) return new Map();
    const rows = await this.orderModel.aggregate<{ _id: Types.ObjectId; orders: number }>([
      { $match: { consolidated_group_id: { $in: groupIds }, status: { $ne: OrderStatus.CANCELED } } },
      { $group: { _id: '$consolidated_group_id', orders: { $sum: 1 } } },
    ]);
    return new Map(rows.map((r) => [String(r._id), r.orders]));
  }

  // ------------------------------------------------------------ thời gian hoàn thành đơn

  /** Cùng tập đơn đã giao của `orders-by-day`, trừ đơn gửi lại vì mất kiện (đơn đổi hàng vốn không nằm trong tập này). */
  private async completion(from: string, to: string, platform: string | undefined, now: Date): Promise<Completion | null> {
    const delivered = await this.money.deliveredOrders(from, to, platform, now);
    if (delivered.length === 0) return null;
    // Đơn gửi lại vì mất kiện không tính.
    const first = delivered.filter((d) => !d.order.resend_root_order_id);
    // Đơn của OptiPack chỉ có giờ đơn về. AURELLE, Chợ Phiên có giờ khách đặt ở đơn website; Lazada, Tiki thì không.
    const numbers = first.flatMap(({ order }) => (isStorefrontPlatform(order.platform) && order.platform_order_number ? [order.platform_order_number] : []));
    const groupIds = [...new Set(first.map((d) => d.groupId))].map((id) => new Types.ObjectId(id));
    const [plans, shipments, web] = await Promise.all([
      this.planModel
        .find({ order_group_id: { $in: groupIds }, is_active: true, status: 'packed' })
        .select('order_group_id packed_at')
        .lean<{ order_group_id: Types.ObjectId; packed_at: Date | null }[]>(),
      this.shipmentModel
        .find({ order_group_id: { $in: groupIds }, direction: 'forward', status: { $ne: ShipmentStatus.CANCELLED } })
        .select('order_group_id created_at')
        .lean<{ order_group_id: Types.ObjectId; created_at?: Date }[]>(),
      numbers.length === 0
        ? []
        : this.storefrontOrderModel.find({ order_number: { $in: numbers } }).select('order_number placed_at').lean<{ order_number: string; placed_at?: Date | null }[]>(),
    ]);
    const placedAt = new Map(web.map((w) => [w.order_number, w.placed_at ?? null]));
    const packedAt = new Map(plans.map((p) => [String(p.order_group_id), p.packed_at]));
    const shippedAt = new Map(shipments.map((s) => [String(s.order_group_id), s.created_at ?? null]));
    return completionOf(first.map(({ order, groupId, at }) => ({
      placedAt: placedAt.get(order.platform_order_number ?? '') ?? order.created_at ?? null,
      packedAt: packedAt.get(groupId) ?? null,
      shippedAt: shippedAt.get(groupId) ?? null,
      deliveredAt: at,
    })));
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
      .select('name role')
      .lean<{ _id: Types.ObjectId; name: string; role: UserRole }[]>();
    const known = new Map(users.map((u) => [String(u._id), u]));
    return { staff: staff.map((s) => ({ ...s, name: known.get(s.id)?.name ?? null, role: known.get(s.id)?.role ?? null })), ...minutes };
  }
}
