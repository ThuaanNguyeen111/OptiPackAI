import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { OrderGroup, OrderGroupDocument } from '../order-groups/schemas/order-group.schema';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { Shipment, ShipmentDocument } from '../shipments/schemas/shipment.schema';
import { ShipmentStatus } from '../shipments/enums/shipment-status.enum';
import { ReturnRequest, ReturnRequestDocument } from '../shipments/schemas/return-request.schema';
import { ReturnStatus } from '../shipments/enums/return.enums';
import { PackingPlan, PackingPlanDocument } from '../packing/schemas/packing-plan.schema';
import { NOT_DEMO, PackingReportService, type GroupScope } from '../packing/packing-report.service';
import {
  MarketplaceStatusOutbox,
  MarketplaceStatusOutboxDocument,
} from '../marketplace-writeback/schemas/status-outbox.schema';
import { SkuBinAssignment, SkuBinAssignmentDocument } from '../warehouse/schemas/sku-bin-assignment.schema';
import {
  PackagingMaterial,
  PackagingMaterialDocument,
  usableStock,
} from '../packaging-materials/schemas/packaging-material.schema';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';
import { DASHBOARD_ERROR_CODES } from './dashboard.errors';
import { MoneyService, type TopProduct } from './money/money.service';
import { amountAfterShortage } from '../shipping/utils/cod.util';
import {
  average,
  changeRate,
  ratio,
  resolveRange,
  shippingCostOf,
  vnDayKey,
  vnDaysBetween,
  type DashboardRange,
} from './utils/dashboard-metrics.util';

const HOUR_MS = 60 * 60 * 1000;
/**
 * 10/11/2026 — Lưu tạm kết quả `summary` 5 giây (BE_MOBILE_CHECKLIST mục 8): nhiều máy / app tự
 * tải lại trong 5 giây chỉ tính 1 lần. Lưu trong bộ nhớ của tiến trình (không qua Redis): giữ
 * nguyên kiểu Date, gộp luôn các request đến cùng lúc vào 1 lượt tính, Redis lỗi cũng không ảnh hưởng.
 */
export const DASHBOARD_CACHE_TTL_MS = 5_000;
const DASHBOARD_CACHE_MAX_KEYS = 50;
/** Đơn hỏa tốc "sắp quá hạn" khi còn ≤ chừng này (cùng mốc cảnh báo của cron SLA). */
const EXPRESS_DUE_SOON_MS = HOUR_MS;
/** Danh sách "top" trong khối kho (SKU thiếu, SKU hết, vật tư dưới mức đặt lại). */
const TOP_LIMIT = 10;

/** Nhóm chưa đóng xong — hạn đóng gói của đơn hỏa tốc còn tính. */
const PRE_PACK_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.AWAITING_PACKAGING,
  GroupFulfillmentStatus.PENDING_APPROVAL,
  GroupFulfillmentStatus.APPROVED_FOR_PACKING,
  GroupFulfillmentStatus.PICKING,
  GroupFulfillmentStatus.PICKED,
  GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
];
/** Ngày theo giờ VN khi gộp ở Mongo — khớp `vnDayKey` (UTC+7, không đổi giờ mùa hè). */
const VN_TIMEZONE = '+07:00';
const IN_FLIGHT_SHIPMENT_STATUSES: ShipmentStatus[] = [
  ShipmentStatus.AWAITING_PICKUP,
  ShipmentStatus.IN_TRANSIT,
  ShipmentStatus.OUT_FOR_DELIVERY,
];

export interface SalesTotals {
  /** Đơn OptiPack nhận trong kỳ (theo thời điểm đồng bộ về), không gồm đơn thay thế khi đổi hàng. */
  ordersReceived: number;
  ordersCanceled: number;
  /**
   * Tổng `total_amount` của đơn nhận trong kỳ còn tính doanh thu ("doanh thu đặt hàng"): trừ đơn
   * đã hủy, chưa thanh toán, thất bại, đã hoàn (AOFP-338, xem `countsAsPlacedRevenue`).
   */
  revenuePlacedVnd: number;
  /** Đơn thuộc vận đơn giao thành công trong kỳ (theo `delivered_at`). */
  ordersDelivered: number;
  /** Tổng `total_amount` của các đơn đó ("doanh thu đã giao"); 26/11/2026 — trừ phần kho giao thiếu. */
  revenueDeliveredVnd: number;
  /** revenuePlaced / số đơn còn tính doanh thu. */
  avgOrderValueVnd: number | null;
  cancelRate: number | null;
}

/** 25/12/2026 (AOFP-762) — số món đã bán: món của đơn nhận trong kỳ, bỏ đơn hủy và chờ thanh toán. */
export interface SalesPeriod extends SalesTotals {
  unitsSold: number;
}

export interface OperatingCosts {
  /** Phí ship các vận đơn tạo trong kỳ: phí thật từng kiện GHN, không có thì báo giá lúc tạo. */
  shippingCostVnd: number;
  /** Số đơn trong các vận đơn đó (để tính phí ship / đơn). */
  ordersShipped: number;
  shippingCostPerOrderVnd: number | null;
  /** Chi phí thùng + vật tư của kế hoạch đóng xong trong kỳ (cùng số của `/packing/reports/summary`). */
  packagingCostVnd: number;
  /** Số đơn của các kế hoạch đó. */
  ordersPacked: number;
  packagingCostPerOrderVnd: number | null;
  /** (ship + bao bì) / doanh thu đặt hàng của kỳ. */
  fulfillmentCostRate: number | null;
}

export interface DashboardSummary {
  range: { from: Date; to: Date; previousFrom: Date; previousTo: Date; platform: MarketplacePlatform | null; generatedAt: Date };
  /** Việc đang chờ xử lý NGAY LÚC GỌI (không theo khoảng ngày). */
  actionQueue: {
    expressDueSoon: number;
    expressOverdue: number;
    awaitingPick: number;
    picking: number;
    partialNeedsReview: number;
    stockShortageGroups: number;
    plansAwaitingApproval: number;
    plansAwaitingPacking: number;
    plansWithHeldParcels: number;
    readyToShip: number;
    shipmentsInFlight: number;
    deliveryFailed: number;
    returningToWarehouse: number;
    carrierBookingErrors: number;
    ordersAwaitingCancelConfirm: number;
    returnsToReview: number;
    returnsToReceive: number;
    returnsToInspect: number;
    marketplaceWritebackFailed: number;
  };
  sales: {
    current: SalesPeriod;
    previous: SalesPeriod;
    change: { ordersReceived: number | null; revenuePlacedVnd: number | null; revenueDeliveredVnd: number | null; avgOrderValueVnd: number | null };
    byPlatform: { platform: string; ordersReceived: number; ordersCanceled: number; revenuePlacedVnd: number; ordersDelivered: number; revenueDeliveredVnd: number }[];
    /** Mỗi ngày (giờ Việt Nam) trong kỳ, kể cả ngày bằng 0. */
    daily: { date: string; ordersReceived: number; revenuePlacedVnd: number; ordersDelivered: number; revenueDeliveredVnd: number }[];
    /** 10 SKU bán nhiều nhất trong kỳ, cùng tập đơn với `unitsSold`. */
    topProducts: TopProduct[];
  };
  delivery: {
    /** Vận đơn tạo trong kỳ (không gồm vận đơn đã huỷ ở hãng). */
    shipmentsCreated: number;
    shipmentsDelivered: number;
    /** Giao thành công ngay lần 1 / vận đơn đã giao trong kỳ. */
    firstAttemptSuccessRate: number | null;
    /** Từ lúc tạo vận đơn → giao thành công (giờ, trung bình). */
    avgDeliveryHours: number | null;
    /** Vận đơn kho đã nhận lại trong kỳ (giao thất bại / hoàn). */
    returnedToWarehouse: number;
  };
  /** `previous`: kỳ trước cùng độ dài. */
  costs: OperatingCosts & { previous: OperatingCosts };
  returns: {
    /**
     * 25/12/2026 (AOFP-762) — phiếu khách trả đã đóng của các đơn GIAO TRONG KỲ, cùng số với
     * `/dashboard/orders-by-day`. Trước đây đếm mọi phiếu từ trước tới nay nên tỷ lệ có thể vượt 100%.
     * Tên field giữ `customerRequests` để FE/mobile không đổi contract.
     */
    customerRequests: number;
    byType: { type: string; count: number }[];
    /** Số đơn có phiếu / số đơn giao trong kỳ, luôn từ 0 đến 1. */
    returnRate: number | null;
  };
  express: {
    /** Đơn hỏa tốc có hạn rơi vào kỳ: hỏa tốc AURELLE theo hạn GIAO (giờ hẹn khách), đánh dấu tay theo hạn đóng gói. */
    total: number;
    onTime: number;
    late: number;
    /** Hạn chưa tới, chưa đóng xong. */
    pending: number;
    onTimeRate: number | null;
  };
  warehouse: {
    /** SKU đang thiếu so với đơn chờ lấy (cộng từ `stock_shortage_items` các nhóm chưa lấy xong). */
    shortageSkus: { sku: string; shortage: number; groups: number }[];
    shortageSkuCount: number;
    /** SKU có vị trí kệ nhưng tổng tồn mọi ô = 0. */
    outOfStockSkus: string[];
    outOfStockSkuCount: number;
    /** Thùng / vật tư đang dùng được (mới + tái sử dụng) ≤ mức đặt lại. */
    materialsBelowReorder: { code: string; name: string; kind: string; usable: number; reorderLevel: number }[];
  };
}

/**
 * AOFP-338 F-49 (Q12) — đơn KHÔNG tính vào "doanh thu đặt hàng": đã hủy, chưa thanh toán, thất bại, đã hoàn.
 * Một nơi duy nhất cho cả tổng, theo sàn và theo ngày.
 */
const NOT_PLACED_REVENUE: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.CANCELED,
  OrderStatus.UNPAID,
  OrderStatus.FAILED,
  OrderStatus.RETURNED,
]);

export function countsAsPlacedRevenue(status: OrderStatus): boolean {
  return !NOT_PLACED_REVENUE.has(status);
}

/** Phần doanh thu tính ở đây; số món và sản phẩm bán chạy lấy từ MoneyService. */
type SalesBlock = Omit<DashboardSummary['sales'], 'current' | 'previous' | 'topProducts'> & { current: SalesTotals; previous: SalesTotals };

/** Đơn nhận trong kỳ đã gộp ở Mongo theo sàn × ngày (giờ VN) × trạng thái — không nạp từng đơn vào RAM. */
interface ReceivedBucket {
  platform: string;
  day: string;
  status: OrderStatus;
  orders: number;
  amount: number;
}

interface OrderRow {
  _id: Types.ObjectId;
  platform: string;
  status: OrderStatus;
  total_amount: number;
  short_shipped_amount?: number | null;
  /** Tiền của phần hãng làm mất (không thu được ở đơn này; đơn gửi lại mang số tiền riêng). */
  lost_amount?: number | null;
  resend_root_order_id?: Types.ObjectId | null;
  created_at?: Date;
  consolidated_group_id?: Types.ObjectId | null;
}

/**
 * 28/10/2026 — Số liệu cho Bảng điều khiển (Store Owner, Admin). CHỈ ĐỌC.
 * Tính trong bộ nhớ từ các collection sẵn có — đủ cho quy mô đồ án (giới hạn khoảng ngày
 * MAX_RANGE_DAYS); khi dữ liệu lớn nên chuyển sang bảng tổng hợp chạy định kỳ.
 * Hiệu suất đóng gói, theo nhân viên, AI đóng gói: dùng `/packing/reports/summary`,
 * `/packing/reports/feedback`, `/packaging-materials/savings` (không lặp lại ở đây).
 */
@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(OrderGroup.name) private readonly groupModel: Model<OrderGroupDocument>,
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    @InjectModel(ReturnRequest.name) private readonly returnModel: Model<ReturnRequestDocument>,
    @InjectModel(PackingPlan.name) private readonly planModel: Model<PackingPlanDocument>,
    @InjectModel(MarketplaceStatusOutbox.name) private readonly outboxModel: Model<MarketplaceStatusOutboxDocument>,
    @InjectModel(SkuBinAssignment.name) private readonly stockModel: Model<SkuBinAssignmentDocument>,
    @InjectModel(PackagingMaterial.name) private readonly materialModel: Model<PackagingMaterialDocument>,
    private readonly packingReport: PackingReportService,
    private readonly money: MoneyService,
  ) {}

  private readonly summaryCache = new Map<string, { expiresAt: number; value: Promise<DashboardSummary> }>();

  /** `summary` có lưu tạm DASHBOARD_CACHE_TTL_MS theo đúng bộ tham số (from, to, platform). Lỗi thì không lưu. */
  cachedSummary(fromIso?: string, toIso?: string, platformRaw?: string): Promise<DashboardSummary> {
    const nowMs = Date.now();
    const key = [fromIso ?? '', toIso ?? '', platformRaw ?? ''].join('|');
    const hit = this.summaryCache.get(key);
    if (hit && hit.expiresAt > nowMs) return hit.value;

    if (this.summaryCache.size >= DASHBOARD_CACHE_MAX_KEYS) {
      for (const [k, entry] of this.summaryCache) {
        if (entry.expiresAt <= nowMs) this.summaryCache.delete(k);
      }
      if (this.summaryCache.size >= DASHBOARD_CACHE_MAX_KEYS) this.summaryCache.clear();
    }

    const value = this.summary(fromIso, toIso, platformRaw, new Date(nowMs));
    const entry = { expiresAt: nowMs + DASHBOARD_CACHE_TTL_MS, value };
    this.summaryCache.set(key, entry);
    value.catch(() => {
      if (this.summaryCache.get(key) === entry) this.summaryCache.delete(key);
    });
    return value;
  }

  async summary(fromIso?: string, toIso?: string, platformRaw?: string, now: Date = new Date()): Promise<DashboardSummary> {
    const range = resolveRange(fromIso, toIso, now);
    if (!range) {
      throw new AppException(
        DASHBOARD_ERROR_CODES.INVALID_DATE_RANGE,
        'Khoảng ngày không hợp lệ: from phải trước to, định dạng ISO, dài tối đa 366 ngày.',
        HttpStatus.BAD_REQUEST,
        { from: fromIso ?? null, to: toIso ?? null },
      );
    }
    const platform = this.parsePlatform(platformRaw);
    // Vận đơn / kế hoạch / phiếu trả không có field sàn → lọc qua id nhóm. Nhóm mẫu (is_demo) không tính.
    const groupIds: Types.ObjectId[] = await this.groupModel.distinct('_id', platform ? { platform, ...NOT_DEMO } : { is_demo: true });
    const scope: GroupScope = platform ? { $in: groupIds } : { $nin: groupIds };

    const before = { ...range, from: range.previousFrom, to: range.previousTo };
    const [actionQueue, sales, current, previous, byDay, express, warehouse] = await Promise.all([
      this.actionQueue(now, platform, scope),
      this.sales(range, platform),
      this.deliveryAndCosts(range, scope),
      this.deliveryAndCosts(before, scope),
      // Số món, sản phẩm bán chạy, tỷ lệ trả hàng: lấy đúng số của `/dashboard/orders-by-day` để hai nơi luôn khớp.
      this.money.ordersByDay(range.from.toISOString(), range.to.toISOString(), platform ?? undefined, now),
      this.express(range, now, platform),
      this.warehouse(platform, scope),
    ]);
    // Bao bì: cùng số của `/packing/reports/summary`, lọc sàn thì chỉ nhóm của sàn đó.
    const [packaging, packagingBefore] = await Promise.all([
      this.packingReport.summary(range.from.toISOString(), range.to.toISOString(), undefined, scope),
      this.packingReport.summary(before.from.toISOString(), before.to.toISOString(), undefined, scope),
    ]);

    return {
      range: { ...range, platform, generatedAt: now },
      actionQueue,
      sales: {
        ...sales,
        current: { ...sales.current, unitsSold: byDay.total.unitsSold },
        previous: { ...sales.previous, unitsSold: byDay.previous.unitsSold },
        topProducts: byDay.topProducts,
      },
      delivery: current.delivery,
      costs: {
        ...operatingCosts(current.shipping, packaging, sales.current.revenuePlacedVnd),
        previous: operatingCosts(previous.shipping, packagingBefore, sales.previous.revenuePlacedVnd),
      },
      returns: { customerRequests: byDay.returns.closed, byType: byDay.returns.byType, returnRate: byDay.returns.rate },
      express,
      warehouse,
    };
  }

  private parsePlatform(raw?: string): MarketplacePlatform | null {
    if (!raw) return null;
    const values = Object.values(MarketplacePlatform) as string[];
    if (!values.includes(raw)) {
      throw new AppException(
        DASHBOARD_ERROR_CODES.INVALID_PLATFORM,
        `Sàn "${raw}" không hợp lệ.`,
        HttpStatus.BAD_REQUEST,
        { platform: raw, allowed: values },
      );
    }
    return raw as MarketplacePlatform;
  }

  private byGroups(scope: GroupScope, field = 'order_group_id'): Record<string, unknown> {
    return { [field]: scope };
  }

  // ------------------------------------------------------------------ việc cần xử lý

  private async actionQueue(now: Date, platform: MarketplacePlatform | null, scope: GroupScope): Promise<DashboardSummary['actionQueue']> {
    const g = { ...(platform ? { platform } : {}), ...NOT_DEMO };
    const byGroup = this.byGroups(scope);
    const groups = (filter: Record<string, unknown>): Promise<number> => this.groupModel.countDocuments(filter).exec();
    const plans = (filter: Record<string, unknown>): Promise<number> => this.planModel.countDocuments(filter).exec();
    const shipments = (filter: Record<string, unknown>): Promise<number> => this.shipmentModel.countDocuments(filter).exec();
    const returns = (filter: Record<string, unknown>): Promise<number> => this.returnModel.countDocuments(filter).exec();
    const [
      expressDueSoon, expressOverdue, awaitingPick, picking, partialNeedsReview, stockShortageGroups,
      plansAwaitingApproval, plansAwaitingPacking, plansWithHeldParcels, readyToShip,
      shipmentsInFlight, deliveryFailed, returningToWarehouse, carrierBookingErrors,
      ordersAwaitingCancelConfirm, returnsToReview, returnsToReceive, returnsToInspect, marketplaceWritebackFailed,
    ] = await Promise.all([
      groups({ ...g, order_priority: 'express', fulfillment_status: { $in: PRE_PACK_STATUSES }, packaging_deadline: { $gte: now, $lte: new Date(now.getTime() + EXPRESS_DUE_SOON_MS) } }),
      groups({ ...g, order_priority: 'express', fulfillment_status: { $in: PRE_PACK_STATUSES }, packaging_deadline: { $lt: now } }),
      groups({ ...g, fulfillment_status: GroupFulfillmentStatus.AWAITING_PACKAGING }),
      groups({ ...g, fulfillment_status: GroupFulfillmentStatus.PICKING }),
      groups({ ...g, fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW }),
      groups({ ...g, fulfillment_status: { $in: [GroupFulfillmentStatus.AWAITING_PACKAGING, GroupFulfillmentStatus.PICKING] }, 'stock_shortage_items.0': { $exists: true } }),
      plans({ ...byGroup, is_active: true, status: 'ready' }),
      plans({ ...byGroup, is_active: true, status: { $in: ['approved', 'packing'] } }),
      plans({ ...byGroup, is_active: true, 'parcels.status': 'held' }),
      groups({ ...g, fulfillment_status: GroupFulfillmentStatus.PACKED }),
      shipments({ ...byGroup, status: { $in: IN_FLIGHT_SHIPMENT_STATUSES } }),
      shipments({ ...byGroup, status: ShipmentStatus.DELIVERY_FAILED }),
      shipments({ ...byGroup, status: ShipmentStatus.RETURNING_TO_WAREHOUSE }),
      shipments({ ...byGroup, status: ShipmentStatus.AWAITING_PICKUP, carrier_booking_error: { $type: 'string' } }),
      this.orderModel.countDocuments({ ...g, need_cancel_confirm: true }).exec(),
      returns({ ...byGroup, status: ReturnStatus.REQUESTED }),
      returns({ ...byGroup, status: ReturnStatus.AWAITING_RECEIPT }),
      returns({ ...byGroup, status: ReturnStatus.RECEIVED }),
      this.outboxModel.countDocuments({ ...byGroup, state: 'failed' }).exec(),
    ]);
    return {
      expressDueSoon, expressOverdue, awaitingPick, picking, partialNeedsReview, stockShortageGroups,
      plansAwaitingApproval, plansAwaitingPacking, plansWithHeldParcels, readyToShip,
      shipmentsInFlight, deliveryFailed, returningToWarehouse, carrierBookingErrors,
      ordersAwaitingCancelConfirm, returnsToReview, returnsToReceive, returnsToInspect, marketplaceWritebackFailed,
    };
  }

  // ------------------------------------------------------------------ kinh doanh

  private async sales(range: DashboardRange, platform: MarketplacePlatform | null): Promise<SalesBlock> {
    const [received, previousReceived, delivered, previousDelivered] = await Promise.all([
      this.ordersReceived(range.from, range.to, platform),
      this.ordersReceived(range.previousFrom, range.previousTo, platform),
      this.ordersDelivered(range.from, range.to, platform),
      this.ordersDelivered(range.previousFrom, range.previousTo, platform),
    ]);
    const current = totals(received, delivered.map((d) => d.order));
    const previous = totals(previousReceived, previousDelivered.map((d) => d.order));

    const platforms = new Map<string, DashboardSummary['sales']['byPlatform'][number]>();
    const platformRow = (p: string): DashboardSummary['sales']['byPlatform'][number] => {
      let row = platforms.get(p);
      if (!row) {
        row = { platform: p, ordersReceived: 0, ordersCanceled: 0, revenuePlacedVnd: 0, ordersDelivered: 0, revenueDeliveredVnd: 0 };
        platforms.set(p, row);
      }
      return row;
    };
    const days = new Map(vnDaysBetween(range.from, range.to).map((d) => [d, { date: d, ordersReceived: 0, revenuePlacedVnd: 0, ordersDelivered: 0, revenueDeliveredVnd: 0 }]));
    for (const b of received) {
      const row = platformRow(b.platform);
      row.ordersReceived += b.orders;
      const day = days.get(b.day);
      if (day) day.ordersReceived += b.orders;
      if (b.status === OrderStatus.CANCELED) row.ordersCanceled += b.orders;
      if (!countsAsPlacedRevenue(b.status)) continue;
      row.revenuePlacedVnd += b.amount;
      if (day) day.revenuePlacedVnd += b.amount;
    }
    const counted = new Set<string>();
    for (const { order, deliveredAt } of delivered) {
      const first = countOnce(counted, order);
      const row = platformRow(order.platform);
      row.ordersDelivered += first;
      row.revenueDeliveredVnd += deliveredAmount(order);
      const day = days.get(vnDayKey(deliveredAt));
      if (day) {
        day.ordersDelivered += first;
        day.revenueDeliveredVnd += deliveredAmount(order);
      }
    }
    return {
      current,
      previous,
      change: {
        ordersReceived: changeRate(current.ordersReceived, previous.ordersReceived),
        revenuePlacedVnd: changeRate(current.revenuePlacedVnd, previous.revenuePlacedVnd),
        revenueDeliveredVnd: changeRate(current.revenueDeliveredVnd, previous.revenueDeliveredVnd),
        avgOrderValueVnd: current.avgOrderValueVnd !== null && previous.avgOrderValueVnd !== null
          ? changeRate(current.avgOrderValueVnd, previous.avgOrderValueVnd)
          : null,
      },
      byPlatform: [...platforms.values()].sort((a, b) => b.revenuePlacedVnd - a.revenuePlacedVnd),
      daily: [...days.values()],
    };
  }

  private async ordersReceived(from: Date, to: Date, platform: MarketplacePlatform | null): Promise<ReceivedBucket[]> {
    const rows = await this.orderModel.aggregate<{
      _id: { platform: string; day: string; status: OrderStatus };
      orders: number;
      amount: number;
    }>([
      { $match: { created_at: { $gte: from, $lt: to }, origin: { $ne: 'replacement' }, ...NOT_DEMO, ...(platform ? { platform } : {}) } },
      {
        $group: {
          _id: {
            platform: '$platform',
            status: '$status',
            day: { $dateToString: { format: '%Y-%m-%d', date: '$created_at', timezone: VN_TIMEZONE } },
          },
          orders: { $sum: 1 },
          amount: { $sum: '$total_amount' },
        },
      },
    ]);
    return rows.map((r) => ({ ...r._id, orders: r.orders, amount: r.amount }));
  }

  /**
   * Đơn "đã giao" = đơn còn hiệu lực trong nhóm có vận đơn giao thành công trong kỳ. Dựa vào
   * vận đơn OptiPack (không dựa trạng thái đơn Lazada — OptiPack không đổi trạng thái đơn trên Lazada).
   */
  private async ordersDelivered(from: Date, to: Date, platform: MarketplacePlatform | null): Promise<{ order: OrderRow; deliveredAt: Date }[]> {
    const shipments = await this.shipmentModel
      .find({ status: ShipmentStatus.DELIVERED, delivered_at: { $gte: from, $lt: to } })
      .select('order_group_id delivered_at')
      .lean<{ order_group_id: Types.ObjectId; delivered_at: Date }[]>();
    if (shipments.length === 0) return [];
    const deliveredAtByGroup = new Map(shipments.map((s) => [String(s.order_group_id), s.delivered_at]));
    const orders = await this.orderModel
      .find({
        consolidated_group_id: { $in: shipments.map((s) => s.order_group_id) },
        status: { $ne: OrderStatus.CANCELED },
        // Đơn đổi hàng không có doanh thu; đơn gửi lại vì mất kiện thì có (phần tiền chưa thu của đơn gốc).
        $or: [{ origin: { $ne: 'replacement' } }, { resend_root_order_id: { $ne: null } }],
        ...NOT_DEMO,
        ...(platform ? { platform } : {}),
      })
      .select('_id platform status total_amount short_shipped_amount lost_amount resend_root_order_id consolidated_group_id')
      .lean<OrderRow[]>();
    return orders.flatMap((order) => {
      const deliveredAt = deliveredAtByGroup.get(String(order.consolidated_group_id));
      return deliveredAt ? [{ order, deliveredAt }] : [];
    });
  }

  // ------------------------------------------------------------------ giao hàng + phí ship

  private async deliveryAndCosts(
    range: DashboardRange,
    scope: GroupScope,
  ): Promise<{ delivery: DashboardSummary['delivery']; shipping: { costVnd: number; orders: number } }> {
    const byGroup = this.byGroups(scope);
    const [created, delivered, returnedToWarehouse] = await Promise.all([
      this.shipmentModel
        .find({ ...byGroup, created_at: { $gte: range.from, $lt: range.to }, status: { $ne: ShipmentStatus.CANCELLED } })
        .select('order_group_id estimated_cost_vnd carrier_parcels')
        .lean<{ order_group_id: Types.ObjectId; estimated_cost_vnd?: number | null; carrier_parcels?: Shipment['carrier_parcels'] }[]>(),
      this.shipmentModel
        .find({ ...byGroup, status: ShipmentStatus.DELIVERED, delivered_at: { $gte: range.from, $lt: range.to } })
        .select('attempt_count created_at delivered_at')
        .lean<{ attempt_count: number; created_at?: Date; delivered_at: Date }[]>(),
      this.shipmentModel.countDocuments({ ...byGroup, status: ShipmentStatus.RETURNED_TO_WAREHOUSE, returned_at: { $gte: range.from, $lt: range.to } }).exec(),
    ]);
    const costVnd = created.reduce((sum, s) => sum + shippingCostOf(s), 0);
    const orders = created.length === 0
      ? 0
      : await this.orderModel.countDocuments({
        consolidated_group_id: { $in: created.map((s) => s.order_group_id) },
        status: { $ne: OrderStatus.CANCELED },
      }).exec();
    const hours = delivered.flatMap((s) => (s.created_at ? [(s.delivered_at.getTime() - s.created_at.getTime()) / HOUR_MS] : []));
    return {
      delivery: {
        shipmentsCreated: created.length,
        shipmentsDelivered: delivered.length,
        firstAttemptSuccessRate: ratio(delivered.filter((s) => s.attempt_count <= 1).length, delivered.length),
        avgDeliveryHours: average(hours),
        returnedToWarehouse,
      },
      shipping: { costVnd: Math.round(costVnd), orders },
    };
  }

  // ------------------------------------------------------------------ đơn hỏa tốc

  /**
   * 🔄 29/10/2026 — đơn hỏa tốc AURELLE (có `delivery_deadline` = giờ hẹn khách) tính đúng hạn theo
   * GIỜ GIAO XONG (vận đơn `delivered_at`); đơn Lazada đánh dấu tay (không có hạn giao) vẫn tính
   * theo giờ đóng gói xong so với hạn đóng gói. Kỳ xét = hạn (giao, hoặc đóng gói) rơi vào kỳ.
   */
  private async express(range: DashboardRange, now: Date, platform: MarketplacePlatform | null): Promise<DashboardSummary['express']> {
    const inRange = { $gte: range.from, $lt: range.to };
    const groups = await this.groupModel
      .find({
        ...(platform ? { platform } : {}),
        ...NOT_DEMO,
        order_priority: 'express',
        $or: [{ delivery_deadline: inRange }, { delivery_deadline: null, packaging_deadline: inRange }],
      })
      .select('_id packaging_deadline delivery_deadline fulfillment_status')
      .lean<{ _id: Types.ObjectId; packaging_deadline: Date | null; delivery_deadline?: Date | null; fulfillment_status: GroupFulfillmentStatus }[]>();
    if (groups.length === 0) return { total: 0, onTime: 0, late: 0, pending: 0, onTimeRate: null };
    const ids = groups.map((g) => g._id);
    const [packed, delivered] = await Promise.all([
      this.planModel
        .find({ order_group_id: { $in: ids }, status: 'packed', packed_at: { $ne: null } })
        .select('order_group_id packed_at')
        .lean<{ order_group_id: Types.ObjectId; packed_at: Date }[]>(),
      this.shipmentModel
        .find({ order_group_id: { $in: ids }, status: ShipmentStatus.DELIVERED, delivered_at: { $ne: null } })
        .select('order_group_id delivered_at')
        .lean<{ order_group_id: Types.ObjectId; delivered_at: Date }[]>(),
    ]);
    const packedAt = new Map<string, Date>();
    for (const p of packed) {
      const key = String(p.order_group_id);
      const prev = packedAt.get(key);
      if (!prev || p.packed_at < prev) packedAt.set(key, p.packed_at);
    }
    const deliveredAt = new Map(delivered.map((d) => [String(d.order_group_id), d.delivered_at]));
    let onTime = 0;
    let late = 0;
    let pending = 0;
    for (const g of groups) {
      if (g.fulfillment_status === GroupFulfillmentStatus.CANCELED) continue;
      const deadline = g.delivery_deadline ?? g.packaging_deadline;
      if (!deadline) continue;
      const at = g.delivery_deadline ? deliveredAt.get(String(g._id)) : packedAt.get(String(g._id));
      if (at) {
        if (at <= deadline) onTime += 1;
        else late += 1;
      } else if (deadline < now) late += 1;
      else pending += 1;
    }
    return { total: onTime + late + pending, onTime, late, pending, onTimeRate: ratio(onTime, onTime + late) };
  }

  // ------------------------------------------------------------------ kho

  private async warehouse(platform: MarketplacePlatform | null, scope: GroupScope): Promise<DashboardSummary['warehouse']> {
    const demoShops: string[] = await this.groupModel.distinct('shop_id', { is_demo: true });
    const [shortGroups, stockRows, materials] = await Promise.all([
      this.groupModel
        .find({
          _id: scope,
          fulfillment_status: { $in: [GroupFulfillmentStatus.AWAITING_PACKAGING, GroupFulfillmentStatus.PICKING] },
          'stock_shortage_items.0': { $exists: true },
        })
        .select('stock_shortage_items')
        .lean<{ stock_shortage_items?: { sku: string; shortage: number }[] }[]>(),
      this.stockModel
        .find({ ...(platform ? { platform } : {}), shop_id: { $nin: demoShops } })
        .select('seller_sku quantity_on_hand')
        .lean<{ seller_sku: string; quantity_on_hand: number }[]>(),
      this.materialModel
        .find({ is_active: true })
        .select('code name kind qty_new qty_reused reorder_level')
        .lean<{ code: string; name: string; kind: string; qty_new: number; qty_reused: number; reorder_level: number }[]>(),
    ]);

    const shortage = new Map<string, { sku: string; shortage: number; groups: number }>();
    for (const g of shortGroups) {
      for (const item of g.stock_shortage_items ?? []) {
        if (item.shortage <= 0) continue;
        const row = shortage.get(item.sku) ?? { sku: item.sku, shortage: 0, groups: 0 };
        row.shortage += item.shortage;
        row.groups += 1;
        shortage.set(item.sku, row);
      }
    }
    const onHand = new Map<string, number>();
    for (const s of stockRows) onHand.set(s.seller_sku, (onHand.get(s.seller_sku) ?? 0) + (s.quantity_on_hand || 0));
    const outOfStock = [...onHand.entries()].filter(([, qty]) => qty <= 0).map(([sku]) => sku).sort();
    return {
      shortageSkus: [...shortage.values()].sort((a, b) => b.shortage - a.shortage).slice(0, TOP_LIMIT),
      shortageSkuCount: shortage.size,
      outOfStockSkus: outOfStock.slice(0, TOP_LIMIT),
      outOfStockSkuCount: outOfStock.length,
      materialsBelowReorder: materials
        .map((m) => ({ code: m.code, name: m.name, kind: m.kind, usable: usableStock(m), reorderLevel: m.reorder_level }))
        .filter((m) => m.usable <= m.reorderLevel)
        .sort((a, b) => a.usable - a.reorderLevel - (b.usable - b.reorderLevel))
        .slice(0, TOP_LIMIT),
    };
  }
}

/** Một đơn khách đặt chỉ đếm một lần dù giao thành nhiều đợt (đơn gốc + đơn gửi lại). */
function countOnce(counted: Set<string>, order: OrderRow): 0 | 1 {
  const key = String(order.resend_root_order_id ?? order._id);
  if (counted.has(key)) return 0;
  counted.add(key);
  return 1;
}

function operatingCosts(
  shipping: { costVnd: number; orders: number },
  packaging: { packagingCostVnd: number; orders: number },
  revenuePlacedVnd: number,
): OperatingCosts {
  const perOrder = (vnd: number, orders: number): number | null => (orders === 0 ? null : Math.round(vnd / orders));
  return {
    shippingCostVnd: shipping.costVnd,
    ordersShipped: shipping.orders,
    shippingCostPerOrderVnd: perOrder(shipping.costVnd, shipping.orders),
    packagingCostVnd: packaging.packagingCostVnd,
    ordersPacked: packaging.orders,
    packagingCostPerOrderVnd: perOrder(packaging.packagingCostVnd, packaging.orders),
    fulfillmentCostRate: ratio(shipping.costVnd + packaging.packagingCostVnd, revenuePlacedVnd),
  };
}

function deliveredAmount(order: OrderRow): number {
  return Math.max(0, amountAfterShortage(order) - (order.lost_amount ?? 0));
}

function totals(received: readonly ReceivedBucket[], delivered: readonly OrderRow[]): SalesTotals {
  const sum = (rows: readonly ReceivedBucket[], key: 'orders' | 'amount'): number => rows.reduce((acc, r) => acc + r[key], 0);
  const placed = received.filter((b) => countsAsPlacedRevenue(b.status));
  const ordersReceived = sum(received, 'orders');
  const canceled = sum(received.filter((b) => b.status === OrderStatus.CANCELED), 'orders');
  const revenuePlacedVnd = sum(placed, 'amount');
  const kept = sum(placed, 'orders');
  return {
    ordersReceived,
    ordersCanceled: canceled,
    revenuePlacedVnd,
    ordersDelivered: new Set(delivered.map((o) => String(o.resend_root_order_id ?? o._id))).size,
    revenueDeliveredVnd: delivered.reduce((sum, o) => sum + deliveredAmount(o), 0),
    avgOrderValueVnd: kept === 0 ? null : Math.round(revenuePlacedVnd / kept),
    cancelRate: ratio(canceled, ordersReceived),
  };
}
