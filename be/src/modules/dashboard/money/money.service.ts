import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../../common/exceptions/app-exception';
import { isStorefrontPlatform, MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { GroupFulfillmentStatus } from '../../order-groups/enums/group-fulfillment-status.enum';
import { OrderGroup, OrderGroupDocument } from '../../order-groups/schemas/order-group.schema';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { Order, OrderDocument } from '../../orders/schemas/order.schema';
import { NOT_DEMO } from '../../packing/packing-report.service';
import { PackingPlan, PackingPlanDocument, type PlanParcel } from '../../packing/schemas/packing-plan.schema';
import { parcelsOfPlan } from '../../packing/utils/parcels.util';
import { carrierParcelOrderIds, mapGhnStatus } from '../../shipments/carrier-status.util';
import { InspectionResult, RETURN_REASON_LABELS, ReturnReason, ReturnStatus, ReturnType } from '../../shipments/enums/return.enums';
import { ShipmentStatus } from '../../shipments/enums/shipment-status.enum';
import { packagingCostOf, parcelFeeOf, ReturnCostService, type RmaLean } from '../../shipments/return-cost.service';
import type { ReturnCost } from '../../shipments/return-cost.util';
import { quoteReturnRefund } from '../../shipments/return-refund.util';
import { ReturnRequest, ReturnRequestDocument } from '../../shipments/schemas/return-request.schema';
import { Shipment, ShipmentDocument, type CarrierParcel } from '../../shipments/schemas/shipment.schema';
import { amountAfterShortage } from '../../shipping/utils/cod.util';
import { DASHBOARD_ERROR_CODES } from '../dashboard.errors';
import { ratio, resolveRange, vnDayKey, vnDaysBetween, type DashboardRange } from '../utils/dashboard-metrics.util';
import { groupMoney, totalsOf, type MoneyEntry, type MoneyLine, type MoneyOrder, type MoneyParcel, type MoneyReturn, type MoneyTotals, type ParcelOutcome } from './order-money.util';

type OrderLean = Pick<
  Order,
  | 'platform' | 'platform_order_id' | 'platform_order_number' | 'status' | 'items' | 'total_amount' | 'payment_method' | 'short_shipped_amount'
  | 'lost_amount' | 'origin' | 'resend_root_order_id' | 'consolidated_group_id' | 'created_at'
> & { _id: Types.ObjectId };
type ShipmentLean = Pick<
  Shipment,
  'order_group_id' | 'status' | 'delivered_at' | 'returned_at' | 'updated_at' | 'estimated_cost_vnd' | 'carrier_parcels' | 'carrier_incident'
> & { _id: Types.ObjectId };

const ORDER_FIELDS =
  'platform platform_order_id platform_order_number status items.sku items.name items.quantity items.unit_price items.status total_amount payment_method short_shipped_amount lost_amount origin resend_root_order_id consolidated_group_id created_at';
const DAY_MS = 24 * 60 * 60 * 1000;
const arr = <T>(value: T[] | null | undefined): T[] => value ?? [];
const WEB_PLATFORMS = Object.values(MarketplacePlatform).filter(isStorefrontPlatform);
const ON_THE_WAY: ShipmentStatus[] = [
  ShipmentStatus.AWAITING_PICKUP, ShipmentStatus.IN_TRANSIT, ShipmentStatus.OUT_FOR_DELIVERY, ShipmentStatus.DELIVERY_FAILED, ShipmentStatus.RETURNING_TO_WAREHOUSE,
];

/** Tiền lỗ của 1 phiếu trả, để xem riêng (đã nằm trong các dòng tiền). */
interface LossRow {
  returnId: string;
  rmaCode: string;
  at: Date;
  reasonCode: ReturnReason;
  lossVnd: number;
  estimated: boolean;
}

interface Collected {
  entries: MoneyEntry[];
  losses: LossRow[];
  discarded: { at: Date; units: number }[];
  lostWithoutCompensation: Date[];
  missingFeeGroups: Date[];
  orders: Map<string, OrderLean>;
  returns: Map<string, RmaLean>;
  groupCodes: Map<string, string>;
}

export interface MoneyPeriod {
  totals: MoneyTotals;
  deliveredOrders: number;
  returnLoss: { totalVnd: number; count: number; estimatedCount: number; byReason: { reasonCode: string; label: string; totalVnd: number; count: number }[] };
}

export interface MoneySummary {
  range: { from: Date; to: Date; previousFrom: Date; previousTo: Date; generatedAt: Date };
  /** Sàn đang tính: chỉ AURELLE và Chợ Phiên. Rỗng = sàn đang lọc không áp dụng. */
  platforms: string[];
  current: MoneyPeriod;
  previous: MoneyPeriod;
  /** Việc chưa vào được số ở trên. */
  notCounted: { ordersInTransit: number; returnsNotInspected: number; damagedUnits: number; lostParcelsWithoutCompensation: number; groupsMissingCarrierFee: number };
}

export interface MoneyEntryView {
  date: Date;
  line: MoneyLine;
  reason: string;
  amountVnd: number;
  estimated: boolean;
  groupId: string;
  groupCode: string | null;
  orders: { id: string; code: string; platform: string }[];
  returnId: string | null;
  rmaCode: string | null;
  parts: Record<string, number>;
}

export type OrderPlace = 'delivered' | 'inTransit' | 'preparing' | 'returned' | 'incident' | 'canceled' | 'unpaid';

export interface OrdersBucket {
  ordersReceived: number;
  /** Đơn còn tính tiền: không gồm đơn hủy, chờ thanh toán. */
  ordersCounted: number;
  /** Tiền hàng của các đơn đó (AURELLE, Chợ Phiên: không gồm ship). */
  receivedVnd: number;
  ordersDelivered: number;
  deliveredVnd: number;
  refundedVnd: number;
  revenueNetVnd: number;
  whereNow: Record<OrderPlace, number>;
  receivedAgo: { sameDay: number; oneDay: number; twoDays: number; threePlusDays: number };
  byPlatform: { platform: string; ordersReceived: number; ordersCanceled: number; ordersDelivered: number; revenueNetVnd: number }[];
}

/**
 * 25/12/2026 — Khung tiền của Tổng quan, đơn theo ngày và tiền của 1 nhóm đơn. CHỈ ĐỌC, luôn tính lúc gọi nên
 * đơn cũ cũng có số và mọi màn ra cùng một kết quả (cùng lấy từ `collect`).
 */
@Injectable()
export class MoneyService {
  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(OrderGroup.name) private readonly groupModel: Model<OrderGroupDocument>,
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    @InjectModel(ReturnRequest.name) private readonly returnModel: Model<ReturnRequestDocument>,
    @InjectModel(PackingPlan.name) private readonly planModel: Model<PackingPlanDocument>,
    private readonly returnCosts: ReturnCostService,
  ) {}

  // ------------------------------------------------------------ khung tiền

  async summary(from?: string, to?: string, platformRaw?: string, now: Date = new Date()): Promise<MoneySummary> {
    const range = this.range(from, to, now);
    const platforms = this.webPlatforms(platformRaw);
    const [data, ordersInTransit, returnsNotInspected] = await Promise.all([
      this.collect(platforms, range.previousFrom),
      this.ordersInTransit(platforms),
      this.returnModel.countDocuments({ platform: { $in: platforms }, status: ReturnStatus.RECEIVED }).exec(),
    ]);
    const inRange = (at: Date): boolean => at >= range.from && at < range.to;
    return {
      range: { ...range, generatedAt: now },
      platforms,
      current: this.period(data, range.from, range.to),
      previous: this.period(data, range.previousFrom, range.previousTo),
      notCounted: {
        ordersInTransit,
        returnsNotInspected,
        damagedUnits: data.discarded.filter((d) => inRange(d.at)).reduce((total, d) => total + d.units, 0),
        lostParcelsWithoutCompensation: data.lostWithoutCompensation.filter(inRange).length,
        groupsMissingCarrierFee: data.missingFeeGroups.filter(inRange).length,
      },
    };
  }

  async entries(
    line: MoneyLine,
    query: { from?: string; to?: string; platform?: string; page?: number; limit?: number },
    now: Date = new Date(),
  ): Promise<{ items: MoneyEntryView[]; total: number; page: number; limit: number; totalVnd: number }> {
    const range = this.range(query.from, query.to, now);
    const data = await this.collect(this.webPlatforms(query.platform), range.from);
    const rows = data.entries
      // Dòng 0 đ của chênh lệch ship (giá khớp) không cần liệt kê.
      .filter((e) => e.line === line && e.at >= range.from && e.at < range.to && !(line === 'shipping_difference' && e.amountVnd === 0))
      .sort((a, b) => b.at.getTime() - a.at.getTime());
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return {
      items: rows.slice((page - 1) * limit, page * limit).map((e) => this.view(e, data)),
      total: rows.length,
      page,
      limit,
      totalVnd: rows.reduce((total, e) => total + e.amountVnd, 0),
    };
  }

  /** Tiền của 1 nhóm đơn, để hiện ở chi tiết đơn. Đúng các dòng đang nằm trong khung tiền. */
  async group(groupId: string): Promise<{ applicable: boolean; totals: MoneyTotals; entries: MoneyEntryView[] }> {
    const group = Types.ObjectId.isValid(groupId) ? await this.groupModel.findById(groupId).select('platform').lean<{ platform: string }>() : null;
    if (!group) throw new AppException(DASHBOARD_ERROR_CODES.GROUP_NOT_FOUND, 'Không tìm thấy nhóm đơn.', HttpStatus.NOT_FOUND, { groupId });
    if (!isStorefrontPlatform(group.platform)) return { applicable: false, totals: totalsOf([]), entries: [] };
    const data = await this.collect(WEB_PLATFORMS, new Date(0), new Types.ObjectId(groupId));
    return { applicable: true, totals: totalsOf(data.entries), entries: data.entries.map((e) => this.view(e, data)) };
  }

  private period(data: Collected, from: Date, to: Date): MoneyPeriod {
    const entries = data.entries.filter((e) => e.at >= from && e.at < to);
    const losses = data.losses.filter((l) => l.at >= from && l.at < to);
    const byReason = new Map<ReturnReason, { totalVnd: number; count: number }>();
    for (const l of losses) {
      const row = byReason.get(l.reasonCode) ?? { totalVnd: 0, count: 0 };
      row.totalVnd += l.lossVnd;
      row.count += 1;
      byReason.set(l.reasonCode, row);
    }
    return {
      totals: totalsOf(entries),
      deliveredOrders: new Set(entries.filter((e) => e.line === 'revenue').flatMap((e) => e.orderIds.map((id) => rootOrderId(data.orders.get(id), id)))).size,
      returnLoss: {
        totalVnd: losses.reduce((total, l) => total + l.lossVnd, 0),
        count: losses.length,
        estimatedCount: losses.filter((l) => l.estimated).length,
        byReason: [...byReason].map(([reasonCode, row]) => ({ reasonCode, label: RETURN_REASON_LABELS[reasonCode], ...row })).sort((a, b) => b.totalVnd - a.totalVnd),
      },
    };
  }

  private view(e: MoneyEntry, data: Collected): MoneyEntryView {
    return {
      date: e.at,
      line: e.line,
      reason: e.reason,
      amountVnd: e.amountVnd,
      estimated: e.estimated,
      groupId: e.groupId,
      groupCode: data.groupCodes.get(e.groupId) ?? null,
      orders: e.orderIds.flatMap((id) => {
        const o = data.orders.get(id);
        return o ? [{ id, code: o.platform_order_number ?? o.platform_order_id, platform: o.platform }] : [];
      }),
      returnId: e.returnId,
      rmaCode: e.returnId ? (data.returns.get(e.returnId)?.rma_code ?? null) : null,
      parts: e.parts,
    };
  }

  // ------------------------------------------------------------ gom dữ liệu

  /** Mọi dòng tiền của các nhóm có việc kết thúc từ `from` trở đi (hoặc của riêng 1 nhóm). */
  private async collect(platforms: readonly MarketplacePlatform[], from: Date, onlyGroup?: Types.ObjectId): Promise<Collected> {
    const out: Collected = { entries: [], losses: [], discarded: [], lostWithoutCompensation: [], missingFeeGroups: [], orders: new Map(), returns: new Map(), groupCodes: new Map() };
    if (platforms.length === 0) return out;
    const since = { $gte: from };
    const shipments = await this.shipmentModel
      .find({
        direction: 'forward',
        ...(onlyGroup ? { order_group_id: onlyGroup } : {}),
        $or: [
          { status: ShipmentStatus.DELIVERED, delivered_at: since },
          { status: ShipmentStatus.RETURNED_TO_WAREHOUSE, returned_at: since },
          { 'carrier_parcels.lost_confirmed_at': since },
        ],
      })
      .select('order_group_id status delivered_at returned_at updated_at estimated_cost_vnd carrier_parcels')
      .lean<ShipmentLean[]>();
    const groups = await this.groupModel
      .find({ _id: { $in: shipments.map((s) => s.order_group_id) }, platform: { $in: [...platforms] }, ...NOT_DEMO })
      .select('_id group_code')
      .lean<{ _id: Types.ObjectId; group_code?: string }[]>();
    if (groups.length === 0) return out;
    for (const g of groups) if (g.group_code) out.groupCodes.set(String(g._id), g.group_code);
    const groupIds = groups.map((g) => g._id);
    const [orders, plans, returns] = await Promise.all([
      this.orderModel.find({ consolidated_group_id: { $in: groupIds } }).select(ORDER_FIELDS).sort({ created_at: 1 }).lean<OrderLean[]>(),
      this.planModel.find({ order_group_id: { $in: groupIds }, is_active: true, status: 'packed' }).select('order_group_id parcels').lean<{ order_group_id: Types.ObjectId; parcels: PlanParcel[] }[]>(),
      this.returnModel.find({ order_group_id: { $in: groupIds } }).lean<RmaLean[]>(),
    ]);
    const costs = await this.returnCosts.costsFor(returns);
    const wanted = new Set(groups.map((g) => String(g._id)));
    for (const o of orders) out.orders.set(String(o._id), o);
    for (const r of returns) out.returns.set(String(r._id), r);

    for (const s of shipments) {
      const groupId = String(s.order_group_id);
      if (!wanted.has(groupId)) continue;
      const own = orders.filter((o) => String(o.consolidated_group_id) === groupId);
      const rmas = returns.filter((r) => String(r.order_group_id) === groupId);
      const parcels = this.parcelsOf(s, plans.find((p) => String(p.order_group_id) === groupId)?.parcels ?? [], own);
      const deliveredAt = deliveredAtOf(s);
      const { entries, missingFee } = groupMoney({
        groupId,
        exchangeOrder: own.length > 0 && own.every((o) => o.origin === 'replacement' && !o.resend_root_order_id),
        deliveredAt,
        returnedAt: s.status === ShipmentStatus.RETURNED_TO_WAREHOUSE ? (s.returned_at ?? null) : null,
        parcels,
        orders: own.map(toMoneyOrder),
        returns: rmas.map((r) => toMoneyReturn(r, costs.get(String(r._id)), own)),
      });
      out.entries.push(...entries);
      if (missingFee && deliveredAt) out.missingFeeGroups.push(deliveredAt);
      for (const p of parcels) if (p.outcome === 'lost' && p.lostAt && p.compensationVnd === null) out.lostWithoutCompensation.push(p.lostAt);
      for (const r of rmas) {
        const at = r.type === ReturnType.FAILED_DELIVERY ? s.returned_at : deliveredAt;
        const cost = costs.get(String(r._id));
        if (r.status !== ReturnStatus.CLOSED || !at) continue;
        const units = (r.inspection ?? []).filter((l) => l.result === InspectionResult.DISCARD).reduce((total, l) => total + l.quantity, 0);
        if (units > 0) out.discarded.push({ at, units });
        if (cost?.status !== 'ready' || cost.totalVnd === null) continue;
        out.losses.push({
          returnId: String(r._id),
          rmaCode: r.rma_code,
          at,
          reasonCode: r.type === ReturnType.FAILED_DELIVERY ? ReturnReason.FAILED_DELIVERY : (r.items[0]?.reason_code ?? ReturnReason.OTHER),
          lossVnd: cost.totalVnd,
          estimated: cost.estimated,
        });
      }
    }
    return out;
  }

  /** Kiện của nhóm: theo kế hoạch đóng gói; kế hoạch cũ đã mất thì theo vận đơn. */
  private parcelsOf(s: ShipmentLean, planned: PlanParcel[], orders: OrderLean[]): MoneyParcel[] {
    const carrier = s.carrier_parcels ?? [];
    const cost = new Map(planned.map((p) => [p.parcel_no, packagingCostOf(p)]));
    const views = planned.length > 0
      ? parcelsOfPlan({ parcels: planned.map((p) => Object.assign({}, p, { placements: arr(p.placements) })) }).map((p) => ({ parcelNo: p.parcelNo, orderIds: p.orderIds, contents: p.contents }))
      : carrier.length > 0
        ? carrier.map((c) => ({ parcelNo: c.parcel_no, orderIds: carrierParcelOrderIds(c).map(String), contents: [] }))
        : [{ parcelNo: 1, orderIds: orders.filter((o) => o.status !== OrderStatus.CANCELED).map((o) => String(o._id)), contents: [] }];
    return views.map((p) => {
      const cp = carrier.find((c) => c.parcel_no === p.parcelNo);
      return {
        ...p,
        outcome: outcomeOf(s.status, cp),
        feeVnd: parcelFeeOf(cp, s, views.length),
        packagingVnd: cost.get(p.parcelNo) ?? 0,
        lostAt: cp?.lost_confirmed_at ?? null,
        compensationVnd: cp?.compensation_vnd ?? null,
      };
    });
  }

  private async ordersInTransit(platforms: readonly MarketplacePlatform[]): Promise<number> {
    if (platforms.length === 0) return 0;
    const groupIds: Types.ObjectId[] = await this.shipmentModel.distinct('order_group_id', { status: { $in: ON_THE_WAY } });
    return this.orderModel
      .countDocuments({ consolidated_group_id: { $in: groupIds }, platform: { $in: [...platforms] }, status: { $ne: OrderStatus.CANCELED }, ...NOT_DEMO })
      .exec();
  }

  // ------------------------------------------------------------ đơn theo ngày

  /**
   * Đơn nhận và đơn đã giao theo từng ngày (giờ VN), mọi sàn. AURELLE, Chợ Phiên tính tiền hàng và trừ tiền hoàn
   * bằng đúng các dòng doanh thu của khung tiền; Lazada, Tiki giữ cách tính cũ (tổng tiền đơn).
   */
  async ordersByDay(from?: string, to?: string, platformRaw?: string, now: Date = new Date()): Promise<{
    range: { from: Date; to: Date; generatedAt: Date };
    days: ({ date: string } & OrdersBucket)[];
    total: OrdersBucket;
    returns: { closed: number; rate: number | null };
  }> {
    const range = this.range(from, to, now);
    const platform = this.platform(platformRaw);
    const web = platform ? (isStorefrontPlatform(platform) ? [platform] : []) : WEB_PLATFORMS;
    const [received, money, others] = await Promise.all([
      this.orderModel
        .find({ created_at: { $gte: range.from, $lt: range.to }, origin: { $ne: 'replacement' }, ...NOT_DEMO, ...(platform ? { platform } : {}) })
        .select(ORDER_FIELDS)
        .lean<OrderLean[]>(),
      this.collect(web, range.from),
      this.otherPlatformsDelivered(range, platform),
    ]);
    const places = await this.placesOf(received);

    const total = emptyBucket();
    const days = new Map(vnDaysBetween(range.from, range.to).map((date) => [date, emptyBucket()]));
    const seen = new Map<OrdersBucket, Set<string>>();
    const into = (at: Date, apply: (bucket: OrdersBucket) => void): void => {
      apply(total);
      const day = days.get(vnDayKey(at));
      if (day) apply(day);
    };
    for (const o of received) {
      if (!o.created_at) continue;
      const place = places.get(String(o._id)) ?? 'preparing';
      const counted = place !== 'canceled' && place !== 'unpaid';
      const amount = isStorefrontPlatform(o.platform) ? goodsOf(o) : o.total_amount;
      into(o.created_at, (b) => {
        b.ordersReceived += 1;
        b.whereNow[place] += 1;
        if (counted) {
          b.ordersCounted += 1;
          b.receivedVnd += amount;
        }
        const row = platformRow(b, o.platform);
        row.ordersReceived += 1;
        if (place === 'canceled') row.ordersCanceled += 1;
      });
    }
    const deliver = (o: OrderLean | undefined, orderId: string, platformOf: string, at: Date, goods: number, refunded: number): void => {
      const root = rootOrderId(o, orderId);
      const ago = o?.created_at ? Math.round((Date.parse(vnDayKey(at)) - Date.parse(vnDayKey(o.created_at))) / DAY_MS) : null;
      into(at, (b) => {
        const known = seen.get(b) ?? new Set<string>();
        seen.set(b, known);
        b.deliveredVnd += goods;
        b.refundedVnd += refunded;
        b.revenueNetVnd += goods - refunded;
        const row = platformRow(b, platformOf);
        row.revenueNetVnd += goods - refunded;
        // Đơn gốc và đơn gửi lại là 1 đơn của khách: chỉ đếm 1 lần.
        if (known.has(root)) return;
        known.add(root);
        b.ordersDelivered += 1;
        row.ordersDelivered += 1;
        if (ago !== null) b.receivedAgo[ago <= 0 ? 'sameDay' : ago === 1 ? 'oneDay' : ago === 2 ? 'twoDays' : 'threePlusDays'] += 1;
      });
    };
    for (const e of money.entries) {
      if (e.line !== 'revenue' || e.at < range.from || e.at >= range.to) continue;
      const id = e.orderIds[0] ?? '';
      const o = money.orders.get(id);
      deliver(o, id, o?.platform ?? '', e.at, e.parts.goodsVnd ?? 0, e.parts.refundedVnd ?? 0);
    }
    for (const { order, at } of others) {
      deliver(order, String(order._id), order.platform, at, Math.max(0, amountAfterShortage(order) - (order.lost_amount ?? 0)), 0);
    }
    const closed = await this.closedReturnsOf(range, platform);
    return {
      range: { from: range.from, to: range.to, generatedAt: now },
      days: [...days].map(([date, bucket]) => ({ date, ...bucket })),
      total,
      returns: { closed, rate: ratio(closed, total.ordersDelivered) },
    };
  }

  /** Lazada, Tiki: đơn thuộc vận đơn giao thành công trong kỳ. */
  private async otherPlatformsDelivered(range: DashboardRange, platform: MarketplacePlatform | null): Promise<{ order: OrderLean; at: Date }[]> {
    if (platform && isStorefrontPlatform(platform)) return [];
    const shipments = await this.shipmentModel
      .find({ status: ShipmentStatus.DELIVERED, delivered_at: { $gte: range.from, $lt: range.to } })
      .select('order_group_id delivered_at')
      .lean<{ order_group_id: Types.ObjectId; delivered_at: Date }[]>();
    const at = new Map(shipments.map((s) => [String(s.order_group_id), s.delivered_at]));
    const orders = await this.orderModel
      .find({
        consolidated_group_id: { $in: shipments.map((s) => s.order_group_id) },
        platform: platform ?? { $nin: WEB_PLATFORMS },
        status: { $ne: OrderStatus.CANCELED },
        $or: [{ origin: { $ne: 'replacement' } }, { resend_root_order_id: { $ne: null } }],
        ...NOT_DEMO,
      })
      .select(ORDER_FIELDS)
      .lean<OrderLean[]>();
    return orders.flatMap((order) => {
      const when = at.get(String(order.consolidated_group_id));
      return when ? [{ order, at: when }] : [];
    });
  }

  /** Phiếu khách trả đã đóng của các đơn GIAO TRONG KỲ, để tỷ lệ trả hàng chia đúng kỳ. */
  private async closedReturnsOf(range: DashboardRange, platform: MarketplacePlatform | null): Promise<number> {
    const groupIds: Types.ObjectId[] = await this.shipmentModel.distinct('order_group_id', {
      status: ShipmentStatus.DELIVERED,
      delivered_at: { $gte: range.from, $lt: range.to },
    });
    return this.returnModel
      .countDocuments({
        order_group_id: { $in: groupIds },
        status: ReturnStatus.CLOSED,
        type: { $in: [ReturnType.RETURN_REFUND, ReturnType.REFUND_ONLY, ReturnType.EXCHANGE] },
        ...(platform ? { platform } : {}),
      })
      .exec();
  }

  /** Mỗi đơn nhận trong kỳ hiện đang ở đâu. */
  private async placesOf(orders: readonly OrderLean[]): Promise<Map<string, OrderPlace>> {
    const groupIds = orders.flatMap((o) => (o.consolidated_group_id ? [o.consolidated_group_id] : []));
    const [groups, shipments] = await Promise.all([
      this.groupModel.find({ _id: { $in: groupIds } }).select('fulfillment_status').lean<{ _id: Types.ObjectId; fulfillment_status: GroupFulfillmentStatus }[]>(),
      this.shipmentModel.find({ order_group_id: { $in: groupIds } }).select('order_group_id status carrier_incident').lean<ShipmentLean[]>(),
    ]);
    const groupOf = new Map(groups.map((g) => [String(g._id), g.fulfillment_status]));
    const shipmentOf = new Map(shipments.map((s) => [String(s.order_group_id), s]));
    return new Map(orders.map((o) => [String(o._id), placeOf(o, groupOf.get(String(o.consolidated_group_id)), shipmentOf.get(String(o.consolidated_group_id)))]));
  }

  // ------------------------------------------------------------ tham số

  private range(from: string | undefined, to: string | undefined, now: Date): DashboardRange {
    const range = resolveRange(from, to, now);
    if (!range) {
      throw new AppException(
        DASHBOARD_ERROR_CODES.INVALID_DATE_RANGE,
        'Khoảng ngày không hợp lệ: from phải trước to, định dạng ISO, dài tối đa 366 ngày.',
        HttpStatus.BAD_REQUEST,
        { from: from ?? null, to: to ?? null },
      );
    }
    return range;
  }

  private platform(raw: string | undefined): MarketplacePlatform | null {
    if (!raw) return null;
    const values = Object.values(MarketplacePlatform);
    const found = values.find((p) => (p as string) === raw);
    if (!found) throw new AppException(DASHBOARD_ERROR_CODES.INVALID_PLATFORM, `Sàn "${raw}" không hợp lệ.`, HttpStatus.BAD_REQUEST, { platform: raw, allowed: values });
    return found;
  }

  private webPlatforms(raw: string | undefined): MarketplacePlatform[] {
    const platform = this.platform(raw);
    return platform ? (isStorefrontPlatform(platform) ? [platform] : []) : WEB_PLATFORMS;
  }
}

// ---------------------------------------------------------------- hàm thuần

function rootOrderId(o: OrderLean | undefined, fallback: string): string {
  return String(o?.resend_root_order_id ?? o?._id ?? fallback);
}

function goodsOf(o: Pick<OrderLean, 'items'>): number {
  // Đơn trả hết hàng: mọi món mang trạng thái đã hủy nhưng khách vẫn từng mua, nên lấy lại cả đơn.
  const live = o.items.filter((i) => i.status !== OrderStatus.CANCELED);
  return (live.length > 0 ? live : o.items).reduce((total, i) => total + i.unit_price * i.quantity, 0);
}

function toMoneyOrder(o: OrderLean): MoneyOrder {
  return {
    id: String(o._id),
    platform: o.platform,
    payment_method: o.payment_method,
    total_amount: o.total_amount,
    short_shipped_amount: o.short_shipped_amount,
    items: o.items.map((i) => ({ sku: i.sku, name: i.name, quantity: i.quantity, unit_price: i.unit_price })),
    goodsVnd: Math.max(0, goodsOf(o) - (o.short_shipped_amount ?? 0)),
    isResend: Boolean(o.resend_root_order_id),
  };
}

function toMoneyReturn(r: RmaLean, cost: ReturnCost | undefined, orders: readonly OrderLean[]): MoneyReturn {
  const own = r.source_order_id ? orders.filter((o) => o._id.equals(r.source_order_id)) : orders;
  const refund = quoteReturnRefund(r, own.flatMap((o) => o.items));
  return {
    id: String(r._id),
    failedDelivery: r.type === ReturnType.FAILED_DELIVERY,
    exchange: r.type === ReturnType.EXCHANGE,
    ready: cost?.status === 'ready',
    sourceOrderId: r.source_order_id ? String(r.source_order_id) : null,
    refundedVnd: refund.state === 'refunded' ? (refund.amount ?? 0) : 0,
    returnShippingVnd: cost?.returnShipping.amountVnd ?? 0,
    exchangeShippingVnd: cost?.exchangeShipping.amountVnd ?? 0,
    exchangePackagingVnd: cost?.exchangePackagingVnd ?? 0,
    recoveredVnd: (cost?.box.recoveredVnd ?? 0) + (cost?.materials.recoveredVnd ?? 0),
    estimated: cost?.estimated ?? false,
  };
}

function outcomeOf(shipmentStatus: ShipmentStatus, cp: CarrierParcel | undefined): ParcelOutcome {
  if (cp?.lost_confirmed_at) return 'lost';
  if (cp?.carrier_status === 'cancel') return 'ignored';
  const own = cp?.carrier_status ? mapGhnStatus(cp.carrier_status) : null;
  if (shipmentStatus === ShipmentStatus.DELIVERED) return 'delivered';
  if (shipmentStatus !== ShipmentStatus.RETURNED_TO_WAREHOUSE) return 'ignored'; // còn trên đường: chưa tính
  return own === ShipmentStatus.DELIVERED ? 'delivered' : 'returned';
}

/** Vận đơn nhiều kiện, một phần quay về: ngày giao là lúc kiện cuối cùng tới khách. */
function deliveredAtOf(s: ShipmentLean): Date | null {
  if (s.status === ShipmentStatus.DELIVERED) return s.delivered_at ?? null;
  if (s.status !== ShipmentStatus.RETURNED_TO_WAREHOUSE) return null;
  const times = (s.carrier_parcels ?? [])
    .filter((p) => !p.lost_confirmed_at && p.carrier_status && mapGhnStatus(p.carrier_status) === ShipmentStatus.DELIVERED)
    .map((p) => (p.carrier_status_at ?? s.returned_at)?.getTime() ?? 0);
  const latest = Math.max(0, ...times);
  return latest > 0 ? new Date(latest) : null;
}

function placeOf(o: OrderLean, group: GroupFulfillmentStatus | undefined, shipment: ShipmentLean | undefined): OrderPlace {
  if (o.status === OrderStatus.UNPAID) return 'unpaid';
  const status = shipment?.status;
  if (status === ShipmentStatus.LOST || status === ShipmentStatus.DELIVERY_FAILED || (shipment?.carrier_incident && status !== ShipmentStatus.DELIVERED && status !== ShipmentStatus.CANCELLED && status !== ShipmentStatus.RETURNED_TO_WAREHOUSE)) {
    return 'incident';
  }
  if (group === GroupFulfillmentStatus.RETURNED || status === ShipmentStatus.RETURNED_TO_WAREHOUSE || status === ShipmentStatus.RETURNING_TO_WAREHOUSE) return 'returned';
  // Nhóm đã giao rồi trả đủ hàng: phiếu cũ để trạng thái "đã hủy".
  if (status === ShipmentStatus.DELIVERED) return o.status === OrderStatus.CANCELED || group === GroupFulfillmentStatus.CANCELED ? 'returned' : 'delivered';
  if (o.status === OrderStatus.CANCELED || group === GroupFulfillmentStatus.CANCELED) return 'canceled';
  if (group === GroupFulfillmentStatus.DELIVERED || o.status === OrderStatus.DELIVERED) return 'delivered';
  if (group === GroupFulfillmentStatus.SHIPPED) return 'inTransit';
  if (o.status === OrderStatus.RETURNED) return 'returned';
  return 'preparing';
}

function emptyBucket(): OrdersBucket {
  return {
    ordersReceived: 0, ordersCounted: 0, receivedVnd: 0, ordersDelivered: 0, deliveredVnd: 0, refundedVnd: 0, revenueNetVnd: 0,
    whereNow: { delivered: 0, inTransit: 0, preparing: 0, returned: 0, incident: 0, canceled: 0, unpaid: 0 },
    receivedAgo: { sameDay: 0, oneDay: 0, twoDays: 0, threePlusDays: 0 },
    byPlatform: [],
  };
}

function platformRow(bucket: OrdersBucket, platform: string): OrdersBucket['byPlatform'][number] {
  const found = bucket.byPlatform.find((row) => row.platform === platform);
  if (found) return found;
  const row = { platform, ordersReceived: 0, ordersCanceled: 0, ordersDelivered: 0, revenueNetVnd: 0 };
  bucket.byPlatform.push(row);
  return row;
}
