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
import { packagingCostOf, parcelsOfPlan, PLAN_MONEY_FIELDS } from '../../packing/utils/parcels.util';
import { carrierParcelOrderIds, mapGhnStatus } from '../../shipments/carrier-status.util';
import { PARCEL_BACK_STATES, parcelIsBack } from '../../shipments/redelivery.util';
import { InspectionResult, RETURN_REASON_LABELS, ReturnReason, ReturnStatus, ReturnType } from '../../shipments/enums/return.enums';
import { ShipmentStatus } from '../../shipments/enums/shipment-status.enum';
import { isQuotedFee, parcelFeeOf, ReturnCostService, type RmaLean } from '../../shipments/return-cost.service';
import type { ReturnCost } from '../../shipments/return-cost.util';
import { quoteReturnRefund } from '../../shipments/return-refund.util';
import { ReturnRequest, ReturnRequestDocument } from '../../shipments/schemas/return-request.schema';
import { Shipment, ShipmentDocument, type CarrierParcel } from '../../shipments/schemas/shipment.schema';
import { amountAfterShortage } from '../../shipping/utils/cod.util';
import { DASHBOARD_ERROR_CODES } from '../dashboard.errors';
import { GoodsCostService, stockSkuKey } from './goods-cost.service';
import { groupGoodsCost, PROFIT_LINES, profitOf, type GoodsReturn, type PickedGoods, type ProfitEntry, type ProfitLine, type ProfitTotals } from './goods-cost.util';
import { resolveRange, returnsOfDelivered, vnDayKey, vnDaysBetween, type DashboardRange, type DeliveredOrder, type ReturnsOfDelivered } from '../utils/dashboard-metrics.util';
import { InFlight, ResultCache } from '../utils/result-cache.util';
import { expectedMoney, type ExpectedMoney, type PendingOrder } from './expected.util';
import { groupLoss, lossOfWarehouse, lossTotals, type LossEntry, type LossKind, type LossTotals } from './loss.util';
import { groupMoney, hasQuotedShipping, operatingCostOf, totalsOf, type MoneyEntry, type MoneyLine, type MoneyOrder, type MoneyParcel, type MoneyReturn, type MoneyTotals, type OperatingCost, type ParcelOutcome } from './order-money.util';

type OrderLean = Pick<
  Order,
  | 'platform' | 'shop_id' | 'platform_order_id' | 'platform_order_number' | 'status' | 'items' | 'total_amount' | 'payment_method' | 'short_shipped_amount'
  | 'lost_amount' | 'origin' | 'resend_root_order_id' | 'consolidated_group_id' | 'created_at'
> & { _id: Types.ObjectId };
type ShipmentLean = Pick<
  Shipment,
  'order_group_id' | 'status' | 'delivered_at' | 'returned_at' | 'updated_at' | 'estimated_cost_vnd' | 'carrier_parcels' | 'carrier_incident'
> & { _id: Types.ObjectId };

const ORDER_FIELDS =
  'platform shop_id platform_order_id platform_order_number status items.sku items.name items.variation items.quantity items.unit_price items.status total_amount payment_method short_shipped_amount lost_amount origin resend_root_order_id consolidated_group_id created_at';
const DAY_MS = 24 * 60 * 60 * 1000;
/** Bao bì bình quân của ô dự kiến lấy từ các đơn giao trong từng này ngày gần nhất. */
const PACKAGING_SAMPLE_DAYS = 30;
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
  /** Giá vốn, hàng nhập lại, hàng hỏng. Rỗng khi gọi không cần tiền lời. */
  profitEntries: ProfitEntry[];
  goodsNotComputed: Date[];
  /** Các khoản mất, chỉ để xem. Rỗng khi gọi không cần tiền lời. */
  lossEntries: LossEntry[];
}

/** Dữ liệu thô của các nhóm đã giao xong, quay về hoặc mất kiện. Nhiều nơi đọc chung nên không được sửa tại chỗ. */
interface Loaded {
  shipments: ShipmentLean[];
  groups: { _id: Types.ObjectId; group_code?: string }[];
  orders: OrderLean[];
  plans: { order_group_id: Types.ObjectId; parcels: PlanParcel[] }[];
  returns: RmaLean[];
  costs: Map<string, ReturnCost>;
  picked: Map<string, Map<string, PickedGoods>>;
}

export interface MoneyPeriod {
  totals: MoneyTotals;
  /** Tiền lời = `totals.remaining` trừ giá vốn. Để riêng, không làm đổi `totals`. */
  profit: ProfitTotals;
  /** Các khoản mất gom lại để xem; đã nằm trong `totals` và `profit`, không trừ thêm. */
  loss: LossTotals;
  /** Chi phí vận hành mỗi đơn, cùng phạm vi với khung tiền (AURELLE, Chợ Phiên, theo ngày giao). */
  operating: OperatingCost;
  /** Có dòng ship nào đang lấy giá báo trước vì hãng chưa trả phí thật. */
  shippingEstimated: boolean;
  deliveredOrders: number;
  returnLoss: { totalVnd: number; count: number; estimatedCount: number; byReason: { reasonCode: string; label: string; totalVnd: number; count: number }[] };
}

export interface MoneySummary {
  range: { from: Date; to: Date; previousFrom: Date; previousTo: Date; generatedAt: Date };
  /** Sàn đang tính: chỉ AURELLE và Chợ Phiên. Rỗng = sàn đang lọc không áp dụng. */
  platforms: string[];
  current: MoneyPeriod;
  previous: MoneyPeriod;
  /** Các đơn đặt trong kỳ mà giao hết thì được bao nhiêu (theo ngày đặt, khác `current` theo ngày giao). */
  expected: ExpectedMoney;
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

/** Dòng của khối tiền lời: thêm món hàng, giá nhập, mã lô. */
export interface ProfitEntryView extends Omit<MoneyEntryView, 'line' | 'parts'> {
  line: ProfitLine;
  sku: string;
  quantity: number;
  unitCostVnd: number | null;
  unitsWithoutCost: number;
  /** Phần của `amountVnd` lấy từ giá ước tính. */
  estimatedVnd: number;
  lotCodes: string[];
}

/** Một khoản mất, `lossVnd` luôn dương. */
export interface LossEntryView extends Pick<MoneyEntryView, 'date' | 'reason' | 'estimated' | 'groupId' | 'groupCode' | 'orders' | 'returnId' | 'rmaCode'> {
  kind: LossKind;
  lossVnd: number;
  unitsWithoutCost: number;
}

export type OrderPlace = 'delivered' | 'inTransit' | 'preparing' | 'returned' | 'incident' | 'canceled' | 'unpaid';

/** Phần của đơn đủ để biết đơn đang ở đâu. */
type OrderSpot = Pick<OrderLean, '_id' | 'status' | 'consolidated_group_id'>;

type OrderStates = Map<string, { place: OrderPlace; steps: number; group: GroupFulfillmentStatus | null }>;

/** Đơn đặt trong khoảng đang xem, cho ô dự kiến. */
interface PlacedOrders {
  placed: OrderLean[];
  placeOfOrder: (o: OrderLean) => OrderPlace;
  pending: PendingOrder[];
}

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
  /**
   * Trong chính các đơn nhận ở đây, bao nhiêu đơn đã qua từng bước (tới lúc xem).
   * ordersReceived ≥ packed ≥ shipped ≥ delivered nên tỷ lệ giữa hai bước không vượt 100%.
   */
  progress: { packed: number; shipped: number; delivered: number };
  receivedAgo: { sameDay: number; oneDay: number; twoDays: number; threePlusDays: number };
  /** Số món trong các đơn còn tính tiền (`ordersCounted`). Không trừ món khách trả sau đó. */
  unitsSold: number;
  /** `receivedVnd`, `ordersCounted`, `unitsSold`, `revenueNetVnd` cộng các sàn = số chung ở trên. */
  byPlatform: {
    platform: string;
    ordersReceived: number;
    ordersCanceled: number;
    ordersCounted: number;
    receivedVnd: number;
    unitsSold: number;
    ordersDelivered: number;
    revenueNetVnd: number;
  }[];
}

/** Sản phẩm bán chạy trong kỳ, cùng tập đơn với `ordersCounted`. */
export interface TopProduct {
  sku: string;
  name: string;
  variation: string | null;
  quantity: number;
  /** Đơn giá × số lượng, không gồm ship. */
  revenueVnd: number;
  orders: number;
}

export interface OrdersByDay {
  range: { from: Date; to: Date; previousFrom: Date; previousTo: Date; generatedAt: Date };
  days: ({ date: string } & OrdersBucket)[];
  total: OrdersBucket;
  /** Kỳ trước cùng độ dài, để so tăng giảm. */
  previous: OrdersBucket;
  topProducts: TopProduct[];
  returns: ReturnsOfDelivered;
}

const TOP_PRODUCTS = 10;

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
    private readonly goodsCosts: GoodsCostService,
  ) {}

  private readonly summaries = new ResultCache<MoneySummary>();
  private readonly byDays = new ResultCache<OrdersByDay>();
  private readonly loading = new InFlight<Loaded>();
  private readonly countingDays = new InFlight<OrdersByDay>();

  cachedSummary(from?: string, to?: string, platform?: string): Promise<MoneySummary> {
    return this.summaries.get({ from, to, platform }, (now) => this.summary(from, to, platform, now));
  }

  cachedOrdersByDay(from?: string, to?: string, platform?: string): Promise<OrdersByDay> {
    return this.byDays.get({ from, to, platform }, (now) => this.ordersByDay(from, to, platform, now));
  }

  // ------------------------------------------------------------ khung tiền

  async summary(from?: string, to?: string, platformRaw?: string, now: Date = new Date()): Promise<MoneySummary> {
    const range = this.range(from, to, now);
    const platforms = this.webPlatforms(platformRaw);
    const sampleFrom = sampleStart(now);
    const [data, placed, ordersInTransit, returnsNotInspected] = await Promise.all([
      this.collectWithProfit(platforms, range.previousFrom < sampleFrom ? range.previousFrom : sampleFrom, { shared: sharedFrom(range, now) }),
      this.placedOrders(range, platforms),
      this.ordersInTransit(platforms),
      this.returnModel.countDocuments({ platform: { $in: platforms }, status: ReturnStatus.RECEIVED }).exec(),
    ]);
    const inRange = (at: Date): boolean => at >= range.from && at < range.to;
    return {
      range: { ...range, generatedAt: now },
      platforms,
      current: this.period(data, range.from, range.to),
      previous: this.period(data, range.previousFrom, range.previousTo),
      expected: this.expected(placed, data, sampleFrom),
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
    line: MoneyLine | ProfitLine,
    query: { from?: string; to?: string; platform?: string; page?: number; limit?: number },
    now: Date = new Date(),
  ): Promise<{ items: (MoneyEntryView | ProfitEntryView)[]; total: number; page: number; limit: number; totalVnd: number }> {
    const range = this.range(query.from, query.to, now);
    const platforms = this.webPlatforms(query.platform);
    if (isProfitLine(line)) {
      const data = await this.collectWithProfit(platforms, range.from);
      const rows = data.profitEntries.filter((e) => e.line === line && e.at >= range.from && e.at < range.to).sort((a, b) => b.at.getTime() - a.at.getTime());
      return paged(rows, query, (e) => this.profitView(e, data), (e) => e.amountVnd);
    }
    const data = await this.collect(platforms, range.from);
    const rows = data.entries
      // Dòng 0 đ của chênh lệch ship (giá khớp) không cần liệt kê.
      .filter((e) => e.line === line && e.at >= range.from && e.at < range.to && !(line === 'shipping_difference' && e.amountVnd === 0))
      .sort((a, b) => b.at.getTime() - a.at.getTime());
    return paged(rows, query, (e) => this.view(e, data), (e) => e.amountVnd);
  }

  /** Từng khoản làm nên ô lỗ (hoặc của 1 loại), mới trước. */
  async lossList(
    query: { kind?: LossKind; from?: string; to?: string; platform?: string; page?: number; limit?: number },
    now: Date = new Date(),
  ): Promise<{ items: LossEntryView[]; total: number; page: number; limit: number; totalVnd: number }> {
    const range = this.range(query.from, query.to, now);
    const data = await this.collectWithProfit(this.webPlatforms(query.platform), range.from);
    const rows = data.lossEntries
      .filter((e) => (!query.kind || e.kind === query.kind) && e.at >= range.from && e.at < range.to)
      .sort((a, b) => b.at.getTime() - a.at.getTime());
    return paged(rows, query, (e) => {
      const { date, reason, groupId, groupCode, orders, returnId, rmaCode } = this.commonView(e, data);
      return { date, kind: e.kind, reason, lossVnd: e.lossVnd, estimated: e.estimated, unitsWithoutCost: e.unitsWithoutCost, groupId, groupCode, orders, returnId, rmaCode };
    }, (e) => e.lossVnd);
  }

  /** Tiền của 1 nhóm đơn, để hiện ở chi tiết đơn. Đúng các dòng đang nằm trong khung tiền. */
  async group(groupId: string): Promise<{ applicable: boolean; totals: MoneyTotals; profit: ProfitTotals; entries: MoneyEntryView[]; profitEntries: ProfitEntryView[] }> {
    const group = Types.ObjectId.isValid(groupId) ? await this.groupModel.findById(groupId).select('platform').lean<{ platform: string }>() : null;
    if (!group) throw new AppException(DASHBOARD_ERROR_CODES.GROUP_NOT_FOUND, 'Không tìm thấy nhóm đơn.', HttpStatus.NOT_FOUND, { groupId });
    if (!isStorefrontPlatform(group.platform)) return { applicable: false, totals: totalsOf([]), profit: profitOf(0, [], 0), entries: [], profitEntries: [] };
    const data = await this.collectWithProfit(WEB_PLATFORMS, new Date(0), { onlyGroup: new Types.ObjectId(groupId) });
    const totals = totalsOf(data.entries);
    return {
      applicable: true,
      totals,
      profit: profitOf(totals.remaining, data.profitEntries, data.goodsNotComputed.length),
      entries: data.entries.map((e) => this.view(e, data)),
      profitEntries: data.profitEntries.map((e) => this.profitView(e, data)),
    };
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
    const totals = totalsOf(entries);
    const inPeriod = (at: Date): boolean => at >= from && at < to;
    const deliveredOrders = new Set(entries.filter((e) => e.line === 'revenue').flatMap((e) => e.orderIds.map((id) => rootOrderId(data.orders.get(id), id)))).size;
    return {
      totals,
      profit: profitOf(totals.remaining, data.profitEntries.filter((e) => inPeriod(e.at)), data.goodsNotComputed.filter(inPeriod).length),
      loss: lossTotals(data.lossEntries.filter((e) => inPeriod(e.at))),
      operating: operatingCostOf(entries, totals, deliveredOrders),
      shippingEstimated: hasQuotedShipping(entries),
      deliveredOrders,
      returnLoss: {
        totalVnd: losses.reduce((total, l) => total + l.lossVnd, 0),
        count: losses.length,
        estimatedCount: losses.filter((l) => l.estimated).length,
        byReason: [...byReason].map(([reasonCode, row]) => ({ reasonCode, label: RETURN_REASON_LABELS[reasonCode], ...row })).sort((a, b) => b.totalVnd - a.totalVnd),
      },
    };
  }

  private view(e: MoneyEntry, data: Collected): MoneyEntryView {
    return { ...this.commonView(e, data), line: e.line, estimated: e.estimated, parts: e.parts };
  }

  private profitView(e: ProfitEntry, data: Collected): ProfitEntryView {
    return {
      ...this.commonView(e, data),
      line: e.line,
      estimated: e.estimatedVnd !== 0,
      estimatedVnd: e.estimatedVnd,
      sku: e.sku,
      quantity: e.quantity,
      unitCostVnd: e.unitCostVnd,
      unitsWithoutCost: e.unitsWithoutCost,
      lotCodes: e.lotCodes,
    };
  }

  private commonView(e: (MoneyEntry | ProfitEntry | LossEntry), data: Collected): Pick<MoneyEntryView, 'date' | 'reason' | 'amountVnd' | 'groupId' | 'groupCode' | 'orders' | 'returnId' | 'rmaCode'> {
    return {
      date: e.at,
      reason: e.reason,
      amountVnd: 'kind' in e ? e.lossVnd : e.amountVnd,
      groupId: e.groupId,
      groupCode: data.groupCodes.get(e.groupId) ?? null,
      orders: e.orderIds.flatMap((id) => {
        const o = data.orders.get(id);
        return o ? [{ id, code: o.platform_order_number ?? o.platform_order_id, platform: o.platform }] : [];
      }),
      returnId: e.returnId,
      rmaCode: e.returnId ? (data.returns.get(e.returnId)?.rma_code ?? null) : null,
    };
  }

  // ------------------------------------------------------------ gom dữ liệu

  /** Như `collect`, thêm giá vốn, hàng nhập lại và hàng hỏng trong kho. */
  private async collectWithProfit(platforms: readonly MarketplacePlatform[], from: Date, options: { onlyGroup?: Types.ObjectId; shared?: Date } = {}): Promise<Collected> {
    const [data, losses] = await Promise.all([this.collect(platforms, from, { ...options, withGoods: true }), this.goodsCosts.losses(platforms, from, options.onlyGroup)]);
    if (losses.length === 0) return data;
    const groupIds = [...new Set(losses.map((e) => e.groupId))].map((id) => new Types.ObjectId(id));
    const [orders, groups] = await Promise.all([
      this.orderModel.find({ consolidated_group_id: { $in: groupIds } }).select(ORDER_FIELDS).lean<OrderLean[]>(),
      this.groupModel.find({ _id: { $in: groupIds } }).select('group_code').lean<{ _id: Types.ObjectId; group_code?: string }[]>(),
    ]);
    for (const o of orders) data.orders.set(String(o._id), o);
    for (const g of groups) if (g.group_code) data.groupCodes.set(String(g._id), g.group_code);
    for (const e of losses) {
      const entry = { ...e, orderIds: orders.filter((o) => String(o.consolidated_group_id) === e.groupId).map((o) => String(o._id)) };
      data.profitEntries.push(entry);
      data.lossEntries.push(lossOfWarehouse(entry));
    }
    return data;
  }

  /** Mọi dòng tiền của các nhóm có việc kết thúc từ `from` trở đi (hoặc của riêng 1 nhóm). */
  /** Đọc mọi thứ cần để tính các nhóm có việc kết thúc từ `from` trở đi (hoặc của riêng 1 nhóm). */
  private async load(platforms: readonly MarketplacePlatform[], from: Date, onlyGroup?: Types.ObjectId): Promise<Loaded> {
    const since = { $gte: from };
    const shipments = await this.shipmentModel
      .find({
        direction: 'forward',
        ...(onlyGroup ? { order_group_id: onlyGroup } : {}),
        $or: [
          { status: ShipmentStatus.DELIVERED, delivered_at: since },
          { status: ShipmentStatus.RETURNED_TO_WAREHOUSE, returned_at: since },
          { 'carrier_parcels.lost_confirmed_at': since },
          // Có kiện từng giao thất bại: các phần xong ở những ngày khác nhau.
          { 'carrier_parcels.trip_no': { $gt: 1 }, updated_at: since },
          { 'carrier_parcels.back_state': { $in: PARCEL_BACK_STATES }, updated_at: since },
        ],
      })
      .select('order_group_id status delivered_at returned_at updated_at estimated_cost_vnd carrier_parcels')
      .lean<ShipmentLean[]>();
    if (shipments.length === 0) return { shipments, groups: [], orders: [], plans: [], returns: [], costs: new Map(), picked: new Map() };
    const candidates = shipments.map((s) => s.order_group_id);
    // Đọc cùng lúc cho khỏi chờ nhau; phần của sàn khác bỏ ngay bên dưới.
    const [groups, orders, plans, allReturns] = await Promise.all([
      this.groupModel.find({ _id: { $in: candidates }, platform: { $in: [...platforms] }, ...NOT_DEMO }).select('_id group_code').lean<{ _id: Types.ObjectId; group_code?: string }[]>(),
      this.orderModel.find({ consolidated_group_id: { $in: candidates } }).select(ORDER_FIELDS).sort({ created_at: 1, _id: 1 }).lean<OrderLean[]>(),
      this.planModel.find({ order_group_id: { $in: candidates }, is_active: true, status: 'packed' }).select(PLAN_MONEY_FIELDS).lean<{ order_group_id: Types.ObjectId; parcels: PlanParcel[] }[]>(),
      this.returnModel.find({ order_group_id: { $in: candidates } }).lean<RmaLean[]>(),
    ]);
    const groupIds = groups.map((g) => g._id);
    const wanted = new Set(groupIds.map(String));
    const returns = allReturns.filter((r) => wanted.has(String(r.order_group_id)));
    const [costs, picked] = await Promise.all([
      this.returnCosts.costsFor(returns),
      this.goodsCosts.pickedOf([...groupIds, ...returns.flatMap((r) => (r.type === ReturnType.EXCHANGE && r.replacement_group_id ? [r.replacement_group_id] : []))]),
    ]);
    return { shipments, groups, orders, plans, returns, costs, picked };
  }

  /**
   * Mọi dòng tiền của các nhóm có việc kết thúc từ `from` trở đi (hoặc của riêng 1 nhóm). `shared` là mốc đọc chung,
   * sớm hơn `from`: các lệnh của cùng một trang đọc một lần, phần thừa trước `from` bỏ ở đây.
   */
  private async collect(platforms: readonly MarketplacePlatform[], from: Date, { onlyGroup, withGoods = false, shared }: { onlyGroup?: Types.ObjectId; withGoods?: boolean; shared?: Date } = {}): Promise<Collected> {
    const out: Collected = { entries: [], losses: [], discarded: [], lostWithoutCompensation: [], missingFeeGroups: [], orders: new Map(), returns: new Map(), groupCodes: new Map(), profitEntries: [], goodsNotComputed: [], lossEntries: [] };
    if (platforms.length === 0) return out;
    const loaded = shared && shared <= from
      ? await this.loading.join(`${platforms.join(',')}|${String(shared.getTime())}`, () => this.load(platforms, shared))
      : await this.load(platforms, from, onlyGroup);
    const shipments = loaded.shipments.filter((s) => settledSince(s, from));
    const { costs, picked } = loaded;
    const settled = new Set(shipments.map((s) => String(s.order_group_id)));
    const groups = loaded.groups.filter((g) => settled.has(String(g._id)));
    const wanted = new Set(groups.map((g) => String(g._id)));
    for (const g of groups) if (g.group_code) out.groupCodes.set(String(g._id), g.group_code);
    const orders = loaded.orders.filter((o) => wanted.has(String(o.consolidated_group_id)));
    const returns = loaded.returns.filter((r) => wanted.has(String(r.order_group_id)));
    const planOf = new Map(loaded.plans.map((p) => [String(p.order_group_id), p]));
    for (const o of orders) out.orders.set(String(o._id), o);
    for (const r of returns) out.returns.set(String(r._id), r);

    for (const s of shipments) {
      const groupId = String(s.order_group_id);
      if (!wanted.has(groupId)) continue;
      const own = orders.filter((o) => String(o.consolidated_group_id) === groupId);
      const rmas = returns.filter((r) => String(r.order_group_id) === groupId);
      const parcels = this.parcelsOf(s, planOf.get(groupId)?.parcels ?? [], own);
      const deliveredAt = deliveredAtOf(s);
      const exchangeOrder = own.length > 0 && own.every((o) => o.origin === 'replacement' && !o.resend_root_order_id);
      const returnedAt = s.status === ShipmentStatus.RETURNED_TO_WAREHOUSE ? (s.returned_at ?? null) : null;
      const { entries, missingFee } = groupMoney({
        groupId,
        exchangeOrder,
        deliveredAt,
        returnedAt,
        parcels,
        orders: own.map(toMoneyOrder),
        returns: rmas.map((r) => toMoneyReturn(r, costs.get(String(r._id)), own)),
      });
      out.entries.push(...entries);
      if (missingFee && deliveredAt) out.missingFeeGroups.push(deliveredAt);
      if (withGoods) {
        const goods = groupGoodsCost({
          groupId,
          exchangeOrder,
          deliveredAt,
          returnedAt,
          parcels,
          picked: picked.get(groupId) ?? new Map<string, PickedGoods>(),
          ordered: own.filter((o) => o.status !== OrderStatus.CANCELED).flatMap((o) => itemsBought(o).map((i) => ({ sku: i.sku, quantity: i.quantity }))),
          returns: rmas.filter((r) => r.outcome !== 'redelivered').map((r) => toGoodsReturn(r, costs.get(String(r._id)), picked, own)),
        });
        out.profitEntries.push(...goods.entries);
        out.lossEntries.push(...groupLoss({
          groupId,
          money: entries,
          profit: goods.entries,
          discarded: goods.discarded,
          returns: rmas.flatMap((r) => {
            const failedDelivery = r.type === ReturnType.FAILED_DELIVERY;
            const at = failedDelivery ? failedAtOf(r, s) : deliveredAt;
            const cost = costs.get(String(r._id));
            if (!at || cost?.status !== 'ready') return [];
            const orderIds = r.source_order_id ? [String(r.source_order_id)] : own.map((o) => String(o._id));
            return [{ id: String(r._id), at, failedDelivery, exchange: r.type === ReturnType.EXCHANGE, orderIds, cost }];
          }),
        }));
        const settled = deliveredAt ?? returnedAt ?? parcels.find((p) => p.lostAt)?.lostAt;
        if (goods.notComputed && settled) out.goodsNotComputed.push(settled);
      }
      for (const p of parcels) if (p.outcome === 'lost' && p.lostAt && p.compensationVnd === null) out.lostWithoutCompensation.push(p.lostAt);
      for (const r of rmas) {
        const at = r.type === ReturnType.FAILED_DELIVERY ? failedAtOf(r, s) : deliveredAt;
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

  // ------------------------------------------------------------ ô dự kiến

  private async placedOrders(range: DashboardRange, platforms: readonly MarketplacePlatform[]): Promise<PlacedOrders> {
    const placed = platforms.length === 0
      ? []
      : await this.orderModel
        .find({ created_at: { $gte: range.from, $lt: range.to }, platform: { $in: [...platforms] }, origin: { $ne: 'replacement' }, ...NOT_DEMO })
        .select(ORDER_FIELDS)
        .lean<OrderLean[]>();
    const states = await this.statesOf(placed);
    const placeOfOrder = (o: OrderLean): OrderPlace => states.get(String(o._id))?.place ?? 'preparing';
    const waiting = placed.filter((o) => ['preparing', 'inTransit'].includes(placeOfOrder(o)));
    return { placed, placeOfOrder, pending: await this.pendingOf(waiting) };
  }

  private expected({ placed, placeOfOrder, pending }: PlacedOrders, data: Collected, sampleFrom: Date): ExpectedMoney {
    const sample = data.entries.filter((e) => e.line === 'packaging' && e.reason === 'delivered' && e.at >= sampleFrom);
    const sampleOrders = new Set(sample.flatMap((e) => e.orderIds)).size;
    return expectedMoney({
      placedIds: new Set(placed.map((o) => String(o._id))),
      ordersPlaced: placed.filter((o) => !['canceled', 'unpaid'].includes(placeOfOrder(o))).length,
      ordersDelivered: placed.filter((o) => placeOfOrder(o) === 'delivered').length,
      entries: [...data.entries, ...data.profitEntries],
      rootOf: (id) => rootOrderId(data.orders.get(id), id),
      pending,
      packagingPerOrderVnd: sampleOrders === 0 ? null : Math.round(-sample.reduce((sum, e) => sum + e.amountVnd, 0) / sampleOrders),
    });
  }

  private async pendingOf(waiting: readonly OrderLean[]): Promise<PendingOrder[]> {
    if (waiting.length === 0) return [];
    const groupIds = [...new Set(waiting.flatMap((o) => (o.consolidated_group_id ? [String(o.consolidated_group_id)] : [])))].map((id) => new Types.ObjectId(id));
    const skuOf = (o: OrderLean, sku: string): string => stockSkuKey({ platform: o.platform, shopId: o.shop_id, sku });
    const [siblings, plans, shipments, picked, stock] = await Promise.all([
      this.orderModel.find({ consolidated_group_id: { $in: groupIds }, status: { $ne: OrderStatus.CANCELED } }).select('consolidated_group_id').lean<{ consolidated_group_id: Types.ObjectId }[]>(),
      this.planModel.find({ order_group_id: { $in: groupIds }, is_active: true, status: { $in: ['ready', 'approved', 'packing', 'packed'] } }).select(PLAN_MONEY_FIELDS).lean<{ order_group_id: Types.ObjectId; status: string; parcels: PlanParcel[] }[]>(),
      this.shipmentModel.find({ order_group_id: { $in: groupIds }, direction: 'forward', status: { $ne: ShipmentStatus.CANCELLED } }).select('order_group_id status estimated_cost_vnd carrier_parcels').lean<ShipmentLean[]>(),
      this.goodsCosts.pickedOf(groupIds),
      this.goodsCosts.stockCostOf(waiting.flatMap((o) => itemsBought(o).map((i) => ({ platform: o.platform, shopId: o.shop_id, sku: i.sku })))),
    ]);
    return waiting.map((o) => {
      const groupId = String(o.consolidated_group_id);
      const plan = plans.find((p) => String(p.order_group_id) === groupId);
      const shipment = shipments.find((s) => String(s.order_group_id) === groupId);
      const parcels = arr(plan?.parcels);
      const booked = shipment?.carrier_parcels ?? [];
      const fees = shipment ? (booked.length > 0 ? booked.map((c) => parcelFeeOf(c, shipment, booked.length)) : [parcelFeeOf(undefined, shipment, 1)]) : [];
      const items = itemsBought(o);
      return {
        goodsVnd: Math.max(0, goodsOf(o) - (o.short_shipped_amount ?? 0) - (o.lost_amount ?? 0)),
        shippingPaidVnd: Math.max(0, o.total_amount - goodsOf(o)),
        items: items.map((i) => ({ sku: i.sku, quantity: i.quantity })),
        ordersInGroup: Math.max(1, siblings.filter((s) => String(s.consolidated_group_id) === groupId).length),
        picked: picked.get(groupId) ?? new Map<string, PickedGoods>(),
        stock: new Map(items.flatMap((i) => { const cost = stock.get(skuOf(o, i.sku)); return cost ? [[i.sku, cost] as const] : []; })),
        packagingVnd: parcels.length > 0 ? parcels.reduce((sum, p) => sum + packagingCostOf(p), 0) : null,
        packed: plan?.status === 'packed',
        carrierFeeVnd: fees.length === 0 || fees.includes(null) ? null : fees.reduce<number>((sum, f) => sum + (f ?? 0), 0),
      };
    });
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
        outcome: outcomeOf(s.status, cp, hasTrips(s)),
        feeVnd: parcelFeeOf(cp, s, views.length),
        feeEstimated: isQuotedFee(cp),
        packagingVnd: cost.get(p.parcelNo) ?? 0,
        extraFeeVnd: cp?.extra_fee_vnd ?? 0,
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
  ordersByDay(from?: string, to?: string, platformRaw?: string, now: Date = new Date()): Promise<OrdersByDay> {
    // `/dashboard/summary` cũng cần đúng số này nên hai lệnh gọi cùng lúc thì chỉ tính một lần.
    return this.countingDays.join([from ?? '', to ?? String(now.getTime()), platformRaw ?? ''].join('|'), () => this.countDays(from, to, platformRaw, now));
  }

  private async countDays(from: string | undefined, to: string | undefined, platformRaw: string | undefined, now: Date): Promise<OrdersByDay> {
    const range = this.range(from, to, now);
    const platform = this.platform(platformRaw);
    const web = platform ? (isStorefrontPlatform(platform) ? [platform] : []) : WEB_PLATFORMS;
    // Đọc luôn cả kỳ trước để hai kỳ đi qua đúng một cách tính.
    const both = { ...range, from: range.previousFrom };
    const [{ received, states }, money, others] = await Promise.all([
      this.receivedOrders(both, platform),
      this.collect(web, both.from, { shared: sharedFrom(range, now) }),
      this.otherPlatformsDelivered(both, platform),
    ]);

    const total = emptyBucket();
    const previous = emptyBucket();
    const days = new Map(vnDaysBetween(range.from, range.to).map((date) => [date, emptyBucket()]));
    const seen = new Map<OrdersBucket, Set<string>>();
    const into = (at: Date, apply: (bucket: OrdersBucket) => void): void => {
      if (at < range.from) {
        if (at < range.previousTo) apply(previous); // sau `previousTo` là phần không thuộc khoảng nào
        return;
      }
      apply(total);
      const day = days.get(vnDayKey(at));
      if (day) apply(day);
    };
    const products = new Map<string, TopProduct>();
    for (const o of received) {
      if (!o.created_at) continue;
      const { place, steps } = states.get(String(o._id)) ?? { place: 'preparing' as const, steps: 0 };
      const counted = place !== 'canceled' && place !== 'unpaid';
      const amount = isStorefrontPlatform(o.platform) ? goodsOf(o) : o.total_amount;
      const items = itemsBought(o);
      const units = items.reduce((sum, i) => sum + i.quantity, 0);
      into(o.created_at, (b) => {
        b.ordersReceived += 1;
        b.whereNow[place] += 1;
        if (steps >= 1) b.progress.packed += 1;
        if (steps >= 2) b.progress.shipped += 1;
        if (steps >= 3) b.progress.delivered += 1;
        const row = platformRow(b, o.platform);
        row.ordersReceived += 1;
        if (place === 'canceled') row.ordersCanceled += 1;
        if (!counted) return;
        for (const target of [b, row]) {
          target.ordersCounted += 1;
          target.receivedVnd += amount;
          target.unitsSold += units;
        }
      });
      if (counted && o.created_at >= range.from) addProducts(products, items);
    }
    const delivered: DeliveredOrder[] = [];
    const deliver = (o: OrderLean | undefined, orderId: string, groupId: string, platformOf: string, at: Date, goods: number, refunded: number): void => {
      const root = rootOrderId(o, orderId);
      const ago = o?.created_at ? Math.round((Date.parse(vnDayKey(at)) - Date.parse(vnDayKey(o.created_at))) / DAY_MS) : null;
      if (at >= range.from) delivered.push({ orderId, groupId, root });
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
      if (e.line !== 'revenue' || e.at < both.from || e.at >= both.to) continue;
      const id = e.orderIds[0] ?? '';
      const o = money.orders.get(id);
      deliver(o, id, e.groupId, o?.platform ?? '', e.at, e.parts.goodsVnd ?? 0, e.parts.refundedVnd ?? 0);
    }
    for (const { order, at } of others) {
      deliver(order, String(order._id), String(order.consolidated_group_id), order.platform, at, Math.max(0, amountAfterShortage(order) - (order.lost_amount ?? 0)), 0);
    }
    return {
      range: { ...range, generatedAt: now },
      days: [...days].map(([date, bucket]) => ({ date, ...bucket })),
      total,
      previous,
      topProducts: [...products.values()]
        .sort((x, y) => y.quantity - x.quantity || y.revenueVnd - x.revenueVnd || x.sku.localeCompare(y.sku))
        .slice(0, TOP_PRODUCTS),
      returns: await this.closedReturnsOf(delivered),
    };
  }

  private async receivedOrders(range: Pick<DashboardRange, 'from' | 'to'>, platform: MarketplacePlatform | null): Promise<{ received: OrderLean[]; states: OrderStates }> {
    const received = await this.orderModel
      .find({ created_at: { $gte: range.from, $lt: range.to }, origin: { $ne: 'replacement' }, ...NOT_DEMO, ...(platform ? { platform } : {}) })
      .select(ORDER_FIELDS)
      .lean<OrderLean[]>();
    // Một SKU có nhiều tên thì luôn lấy tên ở đơn sớm nhất.
    received.sort((a, b) => (a.created_at?.getTime() ?? 0) - (b.created_at?.getTime() ?? 0) || String(a._id).localeCompare(String(b._id)));
    return { received, states: await this.statesOf(received) };
  }

  /** 28/12/2026 — mọi đơn đã nhận tới `to` và chỗ hiện tại của đơn, cùng tập đơn và cùng luật với `whereNow` của `ordersByDay`. */
  async receivedUntil(to: Date, platform: MarketplacePlatform | null): Promise<{ groupId: string | null; receivedAt: Date; place: OrderPlace; steps: number; group: GroupFulfillmentStatus | null }[]> {
    const orders = await this.orderModel
      .find({ created_at: { $lt: to }, origin: { $ne: 'replacement' }, ...NOT_DEMO, ...(platform ? { platform } : {}) })
      .select('status consolidated_group_id created_at')
      .lean<(OrderSpot & { created_at?: Date })[]>();
    const states = await this.statesOf(orders);
    return orders.flatMap((o) => {
      const state = states.get(String(o._id));
      return o.created_at && state ? [{ groupId: o.consolidated_group_id ? String(o.consolidated_group_id) : null, receivedAt: o.created_at, ...state }] : [];
    });
  }

  /**
   * 26/12/2026 — các đơn giao xong trong khoảng, đúng tập đơn đã giao của `ordersByDay` (đơn gốc và đơn gửi lại là
   * 1 đơn). Dùng để tính thời gian hoàn thành đơn.
   */
  async deliveredOrders(from?: string, to?: string, platformRaw?: string, now: Date = new Date()): Promise<{ order: OrderLean; groupId: string; at: Date }[]> {
    const range = this.range(from, to, now);
    const platform = this.platform(platformRaw);
    const [money, others] = await Promise.all([
      this.collect(this.webPlatforms(platformRaw), range.from, { shared: sharedFrom(range, now) }),
      this.otherPlatformsDelivered(range, platform),
    ]);
    const seen = new Set<string>();
    const rows = [
      ...money.entries
        .filter((e) => e.line === 'revenue' && e.at >= range.from && e.at < range.to)
        .map((e) => ({ orderId: e.orderIds[0] ?? '', groupId: e.groupId, at: e.at, order: money.orders.get(e.orderIds[0] ?? '') })),
      ...others.map(({ order, at }) => ({ orderId: String(order._id), groupId: String(order.consolidated_group_id), at, order })),
    ].filter((row) => {
      const root = rootOrderId(row.order, row.orderId);
      if (seen.has(root)) return false;
      seen.add(root);
      return true;
    });
    return rows.flatMap(({ order, groupId, at }) => (order ? [{ order, groupId, at }] : []));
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
  private async closedReturnsOf(delivered: readonly DeliveredOrder[]): Promise<ReturnsOfDelivered> {
    const groupIds = [...new Set(delivered.map((d) => d.groupId))].map((id) => new Types.ObjectId(id));
    const slips = groupIds.length === 0
      ? []
      : await this.returnModel
        .find({
          order_group_id: { $in: groupIds },
          status: ReturnStatus.CLOSED,
          type: { $in: [ReturnType.RETURN_REFUND, ReturnType.REFUND_ONLY, ReturnType.EXCHANGE] },
        })
        .select('type source_order_id order_group_id')
        .lean<{ type: string; source_order_id?: Types.ObjectId | null; order_group_id: Types.ObjectId }[]>();
    return returnsOfDelivered(
      slips.map((r) => ({ type: r.type, orderId: r.source_order_id ? String(r.source_order_id) : null, groupId: String(r.order_group_id) })),
      delivered,
    );
  }

  /** Mỗi đơn nhận trong kỳ hiện đang ở đâu và đã qua mấy bước. */
  private async statesOf(orders: readonly OrderSpot[]): Promise<OrderStates> {
    const groupIds = orders.flatMap((o) => (o.consolidated_group_id ? [o.consolidated_group_id] : []));
    const [groups, shipments] = await Promise.all([
      this.groupModel.find({ _id: { $in: groupIds } }).select('fulfillment_status').lean<{ _id: Types.ObjectId; fulfillment_status: GroupFulfillmentStatus }[]>(),
      this.shipmentModel.find({ order_group_id: { $in: groupIds } }).select('order_group_id status carrier_incident').lean<ShipmentLean[]>(),
    ]);
    const groupOf = new Map(groups.map((g) => [String(g._id), g.fulfillment_status]));
    const shipmentOf = new Map(shipments.map((s) => [String(s.order_group_id), s]));
    return new Map(orders.map((o) => {
      const group = groupOf.get(String(o.consolidated_group_id));
      const shipment = shipmentOf.get(String(o.consolidated_group_id));
      return [String(o._id), { place: placeOf(o, group, shipment), steps: stepsDone(o, group, shipment?.status), group: group ?? null }];
    }));
  }

  // ------------------------------------------------------------ tham số

  range(from: string | undefined, to: string | undefined, now: Date): DashboardRange {
    const range = resolveRange(from, to, now);
    if (!range) {
      throw new AppException(
        DASHBOARD_ERROR_CODES.INVALID_DATE_RANGE,
        'Khoảng ngày không hợp lệ: from phải trước to, định dạng ISO, dài tối đa 1.830 ngày.',
        HttpStatus.BAD_REQUEST,
        { from: from ?? null, to: to ?? null },
      );
    }
    return range;
  }

  platform(raw: string | undefined): MarketplacePlatform | null {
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

function sampleStart(now: Date): Date {
  return new Date(now.getTime() - PACKAGING_SAMPLE_DAYS * DAY_MS);
}

/** Mốc đủ sớm cho mọi lệnh của Tổng quan và Báo cáo, lùi về 0 giờ (giờ VN) để các lệnh gọi lệch nhau vài mili giây vẫn trùng mốc. */
function sharedFrom(range: DashboardRange, now: Date): Date {
  const earliest = range.previousFrom < sampleStart(now) ? range.previousFrom : sampleStart(now);
  return new Date(`${vnDayKey(earliest)}T00:00:00+07:00`);
}

/** Có kiện từng giao thất bại rồi chờ quyết định, giao lại hoặc nhập kho. */
function hasTrips(s: Pick<ShipmentLean, 'carrier_parcels'>): boolean {
  return arr(s.carrier_parcels).some((p) => parcelIsBack(p) || (p.trip_no ?? 1) > 1);
}

/** Phiếu giao thất bại tính vào ngày kho nhận kiện đó về; phiếu cũ thì theo vận đơn. */
function failedAtOf(r: RmaLean, s: Pick<ShipmentLean, 'returned_at'>): Date | null {
  return (r.trip ? r.created_at : null) ?? s.returned_at ?? null;
}

/** Cùng điều kiện với truy vấn vận đơn ở `load`. */
function settledSince(s: ShipmentLean, from: Date): boolean {
  if (s.status === ShipmentStatus.DELIVERED && s.delivered_at && s.delivered_at >= from) return true;
  if (s.status === ShipmentStatus.RETURNED_TO_WAREHOUSE && s.returned_at && s.returned_at >= from) return true;
  if (hasTrips(s) && s.updated_at && s.updated_at >= from) return true;
  return arr(s.carrier_parcels).some((p) => p.lost_confirmed_at && p.lost_confirmed_at >= from);
}

function rootOrderId(o: OrderLean | undefined, fallback: string): string {
  return String(o?.resend_root_order_id ?? o?._id ?? fallback);
}

function itemsBought(o: Pick<OrderLean, 'items'>): OrderLean['items'] {
  // Đơn trả hết hàng: mọi món mang trạng thái đã hủy nhưng khách vẫn từng mua, nên lấy lại cả đơn.
  const live = o.items.filter((i) => i.status !== OrderStatus.CANCELED);
  return live.length > 0 ? live : o.items;
}

function goodsOf(o: Pick<OrderLean, 'items'>): number {
  return itemsBought(o).reduce((total, i) => total + i.unit_price * i.quantity, 0);
}

/** Cộng các món của 1 đơn vào bảng sản phẩm; 1 đơn có 2 dòng cùng SKU vẫn là 1 đơn. */
function addProducts(products: Map<string, TopProduct>, items: OrderLean['items']): void {
  const inOrder = new Set<string>();
  for (const i of items) {
    const row = products.get(i.sku) ?? { sku: i.sku, name: i.name, variation: i.variation ?? null, quantity: 0, revenueVnd: 0, orders: 0 };
    row.quantity += i.quantity;
    row.revenueVnd += i.unit_price * i.quantity;
    if (!inOrder.has(i.sku)) row.orders += 1;
    inOrder.add(i.sku);
    products.set(i.sku, row);
  }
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
    ...(r.trip
      ? { parcelNo: r.parcel_no ?? null, at: r.created_at ?? null, redelivered: r.outcome === 'redelivered', outboundShippingVnd: cost?.outboundShipping.amountVnd ?? 0 }
      : {}),
  };
}

/** Món shop mất hẳn. Khách làm hỏng nên không được hoàn tiền thì khách đã trả tiền món đó: shop không lỗ. */
function goneOf(r: RmaLean, orders: readonly OrderLean[], restocked: readonly { sku: string; quantity: number }[]): { sku: string; quantity: number }[] {
  if (r.type === ReturnType.EXCHANGE || r.type === ReturnType.FAILED_DELIVERY) {
    return arr(r.inspection)
      .filter((l) => l.result === InspectionResult.DISCARD || (l.result === InspectionResult.QUARANTINE && l.disposition === 'discarded'))
      .map((l) => ({ sku: l.seller_sku, quantity: l.quantity }));
  }
  if (quoteReturnRefund(r, orders.flatMap((o) => o.items)).state !== 'refunded') return [];
  const refunded = r.refund_items && r.refund_items.length > 0 ? r.refund_items : r.items;
  const back = new Map<string, number>();
  for (const l of restocked) back.set(l.sku, (back.get(l.sku) ?? 0) + l.quantity);
  return refunded.flatMap((i) => {
    const have = Math.min(back.get(i.seller_sku) ?? 0, i.quantity);
    back.set(i.seller_sku, (back.get(i.seller_sku) ?? 0) - have);
    return i.quantity > have ? [{ sku: i.seller_sku, quantity: i.quantity - have }] : [];
  });
}

function toGoodsReturn(r: RmaLean, cost: ReturnCost | undefined, picked: ReadonlyMap<string, Map<string, PickedGoods>>, orders: readonly OrderLean[]): GoodsReturn {
  const exchange = r.type === ReturnType.EXCHANGE;
  // Phiếu cũ còn kết quả cách ly: chỉ cộng lại khi món đó đã được nhập lại kho.
  const restocked = arr(r.inspection)
    .filter((l) => l.result === InspectionResult.RESTOCK || (l.result === InspectionResult.QUARANTINE && l.disposition === 'restocked'))
    .map((l) => ({ sku: l.seller_sku, quantity: l.quantity }));
  return {
    id: String(r._id),
    failedDelivery: r.type === ReturnType.FAILED_DELIVERY,
    exchange,
    ...(r.trip ? { parcelNo: r.parcel_no ?? null, at: r.created_at ?? null } : {}),
    closed: r.status === ReturnStatus.CLOSED,
    ready: cost?.status === 'ready',
    sourceOrderId: r.source_order_id ? String(r.source_order_id) : null,
    restocked,
    gone: goneOf(r, orders, restocked),
    replacement:
      exchange && r.replacement_group_id
        ? {
          picked: picked.get(String(r.replacement_group_id)) ?? new Map<string, PickedGoods>(),
          ordered: arr(r.exchange_items).map((i) => ({ sku: i.seller_sku, quantity: i.quantity })),
        }
        : null,
  };
}

function isProfitLine(line: MoneyLine | ProfitLine): line is ProfitLine {
  return (PROFIT_LINES as readonly string[]).includes(line);
}

function paged<T, V>(rows: readonly T[], query: { page?: number; limit?: number }, view: (row: T) => V, amount: (row: T) => number): { items: V[]; total: number; page: number; limit: number; totalVnd: number } {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  return {
    items: rows.slice((page - 1) * limit, page * limit).map(view),
    total: rows.length,
    page,
    limit,
    totalVnd: rows.reduce((total, e) => total + amount(e), 0),
  };
}

function outcomeOf(shipmentStatus: ShipmentStatus, cp: CarrierParcel | undefined, trips: boolean): ParcelOutcome {
  if (cp?.lost_confirmed_at) return 'lost';
  // Từng có kiện giao thất bại: kiện khác đã giao thì vẫn tính, dù kiện này đang chờ hoặc đang giao lại.
  if (trips && cp) return !parcelIsBack(cp) && mapGhnStatus(cp.carrier_status ?? '') === ShipmentStatus.DELIVERED ? 'delivered' : 'returned';
  if (cp?.carrier_status === 'cancel') return 'ignored';
  const own = cp?.carrier_status ? mapGhnStatus(cp.carrier_status) : null;
  if (shipmentStatus === ShipmentStatus.DELIVERED) return 'delivered';
  if (shipmentStatus !== ShipmentStatus.RETURNED_TO_WAREHOUSE) return 'ignored'; // còn trên đường: chưa tính
  return own === ShipmentStatus.DELIVERED ? 'delivered' : 'returned';
}

/** Vận đơn nhiều kiện, một phần quay về: ngày giao là lúc kiện cuối cùng tới khách. */
function deliveredAtOf(s: ShipmentLean): Date | null {
  if (s.status === ShipmentStatus.DELIVERED) return s.delivered_at ?? null;
  if (s.status !== ShipmentStatus.RETURNED_TO_WAREHOUSE && !hasTrips(s)) return null;
  const times = (s.carrier_parcels ?? [])
    .filter((p) => !p.lost_confirmed_at && !parcelIsBack(p) && p.carrier_status && mapGhnStatus(p.carrier_status) === ShipmentStatus.DELIVERED)
    .map((p) => (p.carrier_status_at ?? s.returned_at)?.getTime() ?? 0);
  const latest = Math.max(0, ...times);
  return latest > 0 ? new Date(latest) : null;
}

function placeOf(o: Pick<OrderLean, 'status'>, group: GroupFulfillmentStatus | undefined, shipment: ShipmentLean | undefined): OrderPlace {
  if (o.status === OrderStatus.UNPAID) return 'unpaid';
  const status = shipment?.status;
  if (status === ShipmentStatus.LOST || status === ShipmentStatus.DELIVERY_FAILED || (shipment?.carrier_incident && status !== ShipmentStatus.DELIVERED && status !== ShipmentStatus.CANCELLED && status !== ShipmentStatus.RETURNED_TO_WAREHOUSE)) {
    return 'incident';
  }
  // Hàng đã về kho mà nhóm chưa kết thúc: đang chờ chọn giao lại hay nhập kho.
  if (status === ShipmentStatus.RETURNED_TO_WAREHOUSE && group === GroupFulfillmentStatus.SHIPPED) return 'incident';
  if (group === GroupFulfillmentStatus.RETURNED || status === ShipmentStatus.RETURNED_TO_WAREHOUSE || status === ShipmentStatus.RETURNING_TO_WAREHOUSE) return 'returned';
  // Nhóm đã giao rồi trả đủ hàng: phiếu cũ để trạng thái "đã hủy".
  if (status === ShipmentStatus.DELIVERED) return o.status === OrderStatus.CANCELED || group === GroupFulfillmentStatus.CANCELED ? 'returned' : 'delivered';
  if (o.status === OrderStatus.CANCELED || group === GroupFulfillmentStatus.CANCELED) return 'canceled';
  if (group === GroupFulfillmentStatus.DELIVERED || o.status === OrderStatus.DELIVERED) return 'delivered';
  if (group === GroupFulfillmentStatus.SHIPPED) return 'inTransit';
  if (o.status === OrderStatus.RETURNED) return 'returned';
  return 'preparing';
}

const PACKED_GROUPS: ReadonlySet<GroupFulfillmentStatus> = new Set([
  GroupFulfillmentStatus.PACKED, GroupFulfillmentStatus.SHIPPED, GroupFulfillmentStatus.DELIVERED, GroupFulfillmentStatus.RETURNING, GroupFulfillmentStatus.RETURNED,
]);

/** 0 = chưa đóng xong, 1 = đã đóng, 2 = đã gửi (có vận đơn còn hiệu lực), 3 = đã giao tới khách. */
export function stepsDone(o: Pick<OrderLean, 'status'>, group: GroupFulfillmentStatus | undefined, shipment: ShipmentStatus | undefined): 0 | 1 | 2 | 3 {
  if (shipment === ShipmentStatus.DELIVERED || group === GroupFulfillmentStatus.DELIVERED || (!shipment && o.status === OrderStatus.DELIVERED)) return 3;
  if ((shipment && shipment !== ShipmentStatus.CANCELLED) || group === GroupFulfillmentStatus.SHIPPED) return 2;
  return group && PACKED_GROUPS.has(group) ? 1 : 0;
}

function emptyBucket(): OrdersBucket {
  return {
    ordersReceived: 0, ordersCounted: 0, receivedVnd: 0, ordersDelivered: 0, deliveredVnd: 0, refundedVnd: 0, revenueNetVnd: 0, unitsSold: 0,
    whereNow: { delivered: 0, inTransit: 0, preparing: 0, returned: 0, incident: 0, canceled: 0, unpaid: 0 },
    progress: { packed: 0, shipped: 0, delivered: 0 },
    receivedAgo: { sameDay: 0, oneDay: 0, twoDays: 0, threePlusDays: 0 },
    byPlatform: [],
  };
}

function platformRow(bucket: OrdersBucket, platform: string): OrdersBucket['byPlatform'][number] {
  const found = bucket.byPlatform.find((row) => row.platform === platform);
  if (found) return found;
  const row = { platform, ordersReceived: 0, ordersCanceled: 0, ordersCounted: 0, receivedVnd: 0, unitsSold: 0, ordersDelivered: 0, revenueNetVnd: 0 };
  bucket.byPlatform.push(row);
  return row;
}
