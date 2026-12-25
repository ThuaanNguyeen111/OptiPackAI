import { Types } from 'mongoose';
import { DashboardService } from './dashboard.service';
import { DASHBOARD_ERROR_CODES } from './dashboard.errors';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { ShipmentStatus } from '../shipments/enums/shipment-status.enum';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';

//!=============================================
// 28/10/2026 — Bảng điều khiển: số liệu lấy từ dữ liệu thật (không còn số giả ở FE).
//!=============================================
type Filter = Record<string, unknown>;
interface Rule { when: (f: Filter) => boolean; rows: unknown[] }
interface Chain { select: jest.Mock<Chain>; lean: jest.Mock<Promise<unknown[]>> }

/** Model giả: find(filter) trả hàng của rule khớp đầu tiên; countDocuments trả số cố định theo rule. */
interface ModelMock { find: jest.Mock; countDocuments: jest.Mock; distinct: jest.Mock; aggregate: jest.Mock }
interface RawOrder { platform: string; status: string; total_amount: number; created_at: Date }
function model(rules: Rule[] = [], counts: { when: (f: Filter) => boolean; n: number }[] = []): ModelMock {
  const rowsFor = (f: Filter): unknown[] => rules.find((r) => r.when(f))?.rows ?? [];
  return {
    find: jest.fn((f: Filter): Chain => {
      const chain: Chain = { select: jest.fn((): Chain => chain), lean: jest.fn(() => Promise.resolve(rowsFor(f))) };
      return chain;
    }),
    countDocuments: jest.fn((f: Filter) => ({ exec: () => Promise.resolve(counts.find((c) => c.when(f))?.n ?? 0) })),
    distinct: jest.fn(() => Promise.resolve([])),
    // Gộp như $group của ordersReceived: sàn × ngày giờ VN × trạng thái.
    aggregate: jest.fn((pipeline: [{ $match: Filter }]) => {
      const buckets = new Map<string, { _id: { platform: string; day: string; status: string }; orders: number; amount: number }>();
      for (const o of rowsFor(pipeline[0].$match) as RawOrder[]) {
        const day = new Date(o.created_at.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
        const key = `${o.platform}|${day}|${o.status}`;
        const b = buckets.get(key) ?? { _id: { platform: o.platform, day, status: o.status }, orders: 0, amount: 0 };
        b.orders += 1;
        b.amount += o.total_amount;
        buckets.set(key, b);
      }
      return Promise.resolve([...buckets.values()]);
    }),
  };
}

describe('DashboardService.summary', () => {
  const now = new Date('2026-10-28T10:00:00.000Z');
  const from = '2026-10-21T17:00:00.000Z'; // 00:00 ngày 22/10 giờ VN
  const to = '2026-10-28T17:00:00.000Z';
  const inRange = (f: Filter, field: string): boolean => {
    const v = f[field] as { $gte?: Date } | undefined;
    return v?.$gte?.toISOString() === from;
  };
  const g1 = new Types.ObjectId();
  const g2 = new Types.ObjectId();

  /** Phần lấy từ MoneyService: cùng số với `/dashboard/orders-by-day`. */
  const byDay = {
    total: { unitsSold: 5 },
    previous: { unitsSold: 4 },
    topProducts: [{ sku: 'AO-DEN-M', name: 'Áo', variation: 'Đen / M', quantity: 5, revenueVnd: 400_000, orders: 2 }],
    returns: { closed: 1, rate: 0.5, byType: [{ type: 'return_refund', count: 1 }] },
  };

  function build(over: Partial<Record<string, ModelMock>> = {}): { service: DashboardService; report: jest.Mock; ordersByDay: jest.Mock } {
    const ordersByDay = jest.fn().mockResolvedValue(byDay);
    const report = jest.fn().mockResolvedValue({ packagingCostVnd: 30_000, orders: 3 });
    const service = new DashboardService(
      (over.order ?? model([
        { when: (f) => inRange(f, 'created_at'), rows: [
          { _id: new Types.ObjectId(), platform: 'aurelle', status: OrderStatus.PENDING, total_amount: 300_000, created_at: new Date('2026-10-22T03:00:00Z') },
          { _id: new Types.ObjectId(), platform: 'aurelle', status: OrderStatus.CANCELED, total_amount: 999_000, created_at: new Date('2026-10-22T04:00:00Z') },
          { _id: new Types.ObjectId(), platform: 'lazada', status: OrderStatus.PENDING, total_amount: 100_000, created_at: new Date('2026-10-27T18:00:00Z') },
        ] },
        { when: (f) => 'consolidated_group_id' in f && '$or' in f, rows: [
          { _id: new Types.ObjectId(), platform: 'aurelle', status: OrderStatus.DELIVERED, total_amount: 300_000, consolidated_group_id: g1 },
        ] },
      ], [{ when: (f) => 'consolidated_group_id' in f, n: 2 }, { when: (f) => f.need_cancel_confirm === true, n: 1 }])) as never,
      (over.group ?? model([
        { when: (f) => f.order_priority === 'express', rows: [
          { _id: g1, packaging_deadline: new Date('2026-10-23T00:00:00Z'), fulfillment_status: GroupFulfillmentStatus.DELIVERED },
          { _id: g2, packaging_deadline: new Date('2026-10-24T00:00:00Z'), fulfillment_status: GroupFulfillmentStatus.PICKING },
        ] },
        { when: (f) => 'stock_shortage_items.0' in f, rows: [
          { stock_shortage_items: [{ sku: 'AO-DEN-M', shortage: 2 }, { sku: 'QUAN-L', shortage: 0 }] },
          { stock_shortage_items: [{ sku: 'AO-DEN-M', shortage: 1 }] },
        ] },
      ], [{ when: (f) => f.fulfillment_status === GroupFulfillmentStatus.AWAITING_PACKAGING, n: 4 }])) as never,
      (over.shipment ?? model([
        { when: (f) => inRange(f, 'created_at'), rows: [
          { order_group_id: g1, estimated_cost_vnd: 99_000, carrier_parcels: [{ carrier_order_code: 'GHN1', carrier_status: 'delivered', fee: { total: 20_900 } }] },
          { order_group_id: g2, estimated_cost_vnd: 25_000, carrier_parcels: [] },
        ] },
        { when: (f) => f.status === ShipmentStatus.DELIVERED && inRange(f, 'delivered_at'), rows: [
          { order_group_id: g1, attempt_count: 1, created_at: new Date('2026-10-23T00:00:00Z'), delivered_at: new Date('2026-10-24T00:00:00Z') },
        ] },
      ])) as never,
      model() as never,
      (over.plan ?? model([{ when: (f) => f.status === 'packed', rows: [{ order_group_id: g1, packed_at: new Date('2026-10-22T20:00:00Z') }] }])) as never,
      model() as never,
      (over.stock ?? model([{ when: () => true, rows: [
        { seller_sku: 'AO-DEN-M', quantity_on_hand: 0 }, { seller_sku: 'AO-DEN-M', quantity_on_hand: 0 }, { seller_sku: 'QUAN-L', quantity_on_hand: 5 },
      ] }])) as never,
      model([{ when: () => true, rows: [
        { code: 'BOX-M', name: 'Thùng M', kind: 'box', qty_new: 3, qty_reused: 1, reorder_level: 10 },
        { code: 'BOX-L', name: 'Thùng L', kind: 'box', qty_new: 50, qty_reused: 0, reorder_level: 10 },
      ] }]) as never,
      { summary: report } as never,
      { ordersByDay } as never,
    );
    return { service, report, ordersByDay };
  }

  it('doanh thu: đặt hàng (trừ đơn hủy) + đã giao theo vận đơn; theo sàn; theo ngày giờ VN', async () => {
    const { summary } = { summary: await build().service.summary(from, to, undefined, now) };
    expect(summary.sales.current).toMatchObject({
      ordersReceived: 3, ordersCanceled: 1, revenuePlacedVnd: 400_000, ordersDelivered: 1, revenueDeliveredVnd: 300_000, avgOrderValueVnd: 200_000, cancelRate: 0.333,
    });
    expect(summary.sales.byPlatform.map((p) => [p.platform, p.revenuePlacedVnd])).toEqual([['aurelle', 300_000], ['lazada', 100_000]]);
    expect(summary.sales.daily).toHaveLength(7);
    expect(summary.sales.daily.find((d) => d.date === '2026-10-28')).toMatchObject({ ordersReceived: 1, revenuePlacedVnd: 100_000 }); // 18h UTC 27 = 28 ở VN
    expect(summary.sales.daily.find((d) => d.date === '2026-10-24')).toMatchObject({ ordersDelivered: 1, revenueDeliveredVnd: 300_000 });
  });

  it('đơn bị mất kiện rồi gửi lại: đếm một đơn, doanh thu không cộng trùng phần bị mất', async () => {
    const root = new Types.ObjectId();
    const order = model([{ when: (f) => 'consolidated_group_id' in f && '$or' in f, rows: [
      { _id: root, platform: 'aurelle', status: OrderStatus.DELIVERED, total_amount: 530_000, lost_amount: 212_000, consolidated_group_id: g1 },
      { _id: new Types.ObjectId(), platform: 'aurelle', status: OrderStatus.DELIVERED, total_amount: 212_000, resend_root_order_id: root, consolidated_group_id: g1 },
    ] }]);
    const s = await build({ order }).service.summary(from, to, undefined, now);
    expect(s.sales.current).toMatchObject({ ordersDelivered: 1, revenueDeliveredVnd: 530_000 });
    expect(s.sales.byPlatform.find((p) => p.platform === 'aurelle')).toMatchObject({ ordersDelivered: 1, revenueDeliveredVnd: 530_000 });
  });

  it('AOFP-338 F-49: đơn chưa thanh toán / thất bại / đã hoàn không tính vào doanh thu đặt hàng', async () => {
    const at = new Date('2026-10-23T03:00:00Z');
    const order = model([
      { when: (f) => inRange(f, 'created_at'), rows: [
        { platform: 'aurelle', status: OrderStatus.PENDING, total_amount: 200_000, created_at: at },
        { platform: 'aurelle', status: OrderStatus.UNPAID, total_amount: 500_000, created_at: at },
        { platform: 'lazada', status: OrderStatus.FAILED, total_amount: 700_000, created_at: at },
        { platform: 'lazada', status: OrderStatus.RETURNED, total_amount: 900_000, created_at: at },
      ] },
    ]);
    const summary = await build({ order }).service.summary(from, to, undefined, now);
    expect(summary.sales.current).toMatchObject({ ordersReceived: 4, ordersCanceled: 0, revenuePlacedVnd: 200_000, avgOrderValueVnd: 200_000 });
    expect(summary.sales.byPlatform.map((p) => [p.platform, p.revenuePlacedVnd])).toEqual([['aurelle', 200_000], ['lazada', 0]]);
    expect(summary.sales.daily.find((d) => d.date === '2026-10-23')).toMatchObject({ ordersReceived: 4, revenuePlacedVnd: 200_000 });
    expect(order.find.mock.calls.some(([f]) => inRange(f as Filter, 'created_at'))).toBe(false); // không nạp từng đơn
  });

  it('chi phí: phí GHN thật + báo giá; bao bì lấy từ báo cáo đóng gói; tỷ lệ trên doanh thu', async () => {
    const { service, report } = build();
    const s = await service.summary(from, to, undefined, now);
    expect(s.costs).toMatchObject({ shippingCostVnd: 45_900, ordersShipped: 2, shippingCostPerOrderVnd: 22_950, packagingCostVnd: 30_000, packagingCostPerOrderVnd: 10_000, fulfillmentCostRate: 0.19 });
    expect(report).toHaveBeenCalledWith(from, to, undefined, { $nin: [] });
    expect(s.delivery).toMatchObject({ shipmentsCreated: 2, shipmentsDelivered: 1, firstAttemptSuccessRate: 1, avgDeliveryHours: 24 });
  });

  it('chi phí kỳ trước tính riêng cho đúng khoảng ngày kỳ trước', async () => {
    const previousFrom = '2026-10-14T17:00:00.000Z';
    const shipment = model([
      { when: (f) => (f.created_at as { $gte?: Date } | undefined)?.$gte?.toISOString() === previousFrom, rows: [{ order_group_id: g2, estimated_cost_vnd: 40_000, carrier_parcels: [] }] },
    ]);
    const { service, report } = build({ shipment });
    const s = await service.summary(from, to, undefined, now);
    expect(report).toHaveBeenCalledWith(previousFrom, from, undefined, { $nin: [] });
    expect(s.costs).toMatchObject({ shippingCostVnd: 0, ordersShipped: 0, shippingCostPerOrderVnd: null });
    expect(s.costs.previous).toMatchObject({ shippingCostVnd: 40_000, ordersShipped: 2, shippingCostPerOrderVnd: 20_000, packagingCostPerOrderVnd: 10_000 });
  });

  it('AOFP-762: số món đã bán, top sản phẩm và trả hàng lấy đúng số của đơn theo ngày', async () => {
    const { service, ordersByDay } = build();
    const s = await service.summary(from, to, 'aurelle', now);
    expect(ordersByDay).toHaveBeenCalledWith(from, to, 'aurelle', now);
    expect(s.sales.current.unitsSold).toBe(5);
    expect(s.sales.previous.unitsSold).toBe(4);
    expect(s.sales.topProducts).toEqual(byDay.topProducts);
    expect(s.returns).toEqual({ customerRequests: 1, returnRate: 0.5, byType: [{ type: 'return_refund', count: 1 }] });
  });

  it('hỏa tốc: đóng trước hạn = đúng hạn; quá hạn chưa đóng = trễ', async () => {
    const s = await build().service.summary(from, to, undefined, now);
    expect(s.express).toEqual({ total: 2, onTime: 1, late: 1, pending: 0, onTimeRate: 0.5 });
  });

  it('việc cần xử lý + kho: đếm theo trạng thái, SKU thiếu cộng dồn, SKU hết hàng, vật tư dưới mức đặt lại', async () => {
    const s = await build().service.summary(from, to, undefined, now);
    expect(s.actionQueue.awaitingPick).toBe(4);
    expect(s.actionQueue.ordersAwaitingCancelConfirm).toBe(1);
    expect(s.warehouse.shortageSkus).toEqual([{ sku: 'AO-DEN-M', shortage: 3, groups: 2 }]);
    expect(s.warehouse.outOfStockSkus).toEqual(['AO-DEN-M']);
    expect(s.warehouse.materialsBelowReorder).toEqual([{ code: 'BOX-M', name: 'Thùng M', kind: 'box', usable: 4, reorderLevel: 10 }]);
  });

  it('lọc sàn: báo cáo đóng gói nhận đúng id nhóm của sàn; sàn lạ → 400', async () => {
    const group = model();
    group.distinct.mockResolvedValue([g1]);
    const { service, report } = build({ group });
    await service.summary(from, to, 'aurelle', now);
    expect(report).toHaveBeenCalledWith(from, to, undefined, { $in: [g1] });
    expect(group.distinct).toHaveBeenCalledWith('_id', { platform: 'aurelle', is_demo: { $ne: true } });
    await expect(service.summary(from, to, 'shopee', now)).rejects.toMatchObject({ errorCode: DASHBOARD_ERROR_CODES.INVALID_PLATFORM });
  });

  it('nhóm mẫu (is_demo) không tính vào số liệu vận hành', async () => {
    const group = model();
    group.distinct.mockResolvedValue([g2]);
    const order = model();
    const shipment = model();
    const stock = model();
    const { service, report } = build({ group, order, shipment, stock });
    await service.summary(from, to, undefined, now);
    expect(group.distinct).toHaveBeenCalledWith('_id', { is_demo: true });
    expect(stock.find).toHaveBeenCalledWith({ shop_id: { $nin: [g2] } });
    expect(report).toHaveBeenCalledWith(from, to, undefined, { $nin: [g2] });
    expect(shipment.find).toHaveBeenCalledWith(expect.objectContaining({ order_group_id: { $nin: [g2] } }));
    expect(group.countDocuments).toHaveBeenCalledWith(expect.objectContaining({ is_demo: { $ne: true } }));
    const [pipeline] = order.aggregate.mock.calls[0] as [[{ $match: Filter }]];
    expect(pipeline[0].$match).toMatchObject({ is_demo: { $ne: true } });
  });

  it('khoảng ngày sai → 400 DASH_INVALID_DATE_RANGE', async () => {
    await expect(build().service.summary(to, from, undefined, now)).rejects.toMatchObject({ errorCode: DASHBOARD_ERROR_CODES.INVALID_DATE_RANGE });
  });
});
