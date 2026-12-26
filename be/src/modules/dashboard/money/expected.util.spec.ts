import { expectedMoney, type ExpectedInput, type PendingOrder } from './expected.util';
import type { MoneyEntry } from './order-money.util';

const AT = new Date('2026-12-10');
const line = (over: Partial<MoneyEntry>): MoneyEntry => ({ line: 'revenue', amountVnd: 0, at: AT, reason: 'delivered', groupId: 'g', orderIds: ['o1'], returnId: null, parts: {}, estimated: false, ...over });
const pending = (over: Partial<PendingOrder> = {}): PendingOrder => ({
  goodsVnd: 300_000, shippingPaidVnd: 30_000, items: [{ sku: 'AO', quantity: 1 }], ordersInGroup: 1, picked: new Map(),
  stock: new Map([['AO', { unitCostVnd: 200_000, estimated: true }]]), packagingVnd: null, packed: false, carrierFeeVnd: null, ...over,
});
const run = (over: Partial<ExpectedInput>) => expectedMoney({ placedIds: new Set(['o1']), ordersPlaced: 1, ordersDelivered: 0, entries: [], rootOf: (id) => id, pending: [], packagingPerOrderVnd: 7_000, ...over });

describe('Ô dự kiến: đơn đặt trong kỳ mà giao hết', () => {
  it('100 đơn, đã giao 40: đúng ví dụ trong kế hoạch', () => {
    const ids = Array.from({ length: 100 }, (_, i) => `o${String(i)}`);
    const entries = ids.slice(0, 40).flatMap((id) => [
      line({ orderIds: [id], amountVnd: 300_000 }),
      line({ orderIds: [id], line: 'packaging', amountVnd: -7_000 }),
      { ...line({ orderIds: [id], amountVnd: -200_000 }), line: 'goods_cost' as never },
    ]);
    const out = run({ placedIds: new Set(ids), ordersPlaced: 100, ordersDelivered: 40, entries, pending: ids.slice(40).map(() => pending()) });
    expect(out).toMatchObject({
      ordersPending: 60, revenue: { doneVnd: 12_000_000, ifAllDeliveredVnd: 30_000_000 }, profit: { doneVnd: 3_720_000, ifAllDeliveredVnd: 9_300_000 },
      estimate: { ordersWithoutPacking: 60, ordersWithEstimatedCost: 60, unitsWithoutCost: 0 },
    });
  });

  it('nhóm gộp 2 đơn đã đóng, đã có phí hãng: chia đôi bao bì và phí', () => {
    const shared = { ordersInGroup: 2, packagingVnd: 8_000, packed: true, carrierFeeVnd: 34_000, picked: new Map([['AO', { units: 2, lots: [{ lotCode: 'L', quantity: 2, unitCostVnd: 190_000, estimated: false }] }]]) };
    expect(run({ pending: [pending(shared), pending(shared)] })).toMatchObject({
      pending: { revenueVnd: 600_000, shippingDifferenceVnd: 26_000, packagingVnd: -8_000, goodsCostVnd: -380_000 }, estimate: { ordersWithoutPacking: 0, ordersWithEstimatedCost: 0 },
    });
  });

  it('đơn của kỳ khác trong cùng nhóm không tính; đơn gửi lại tính về đơn gốc', () => {
    const entries = [line({ line: 'packaging', orderIds: ['o1', 'khac'], amountVnd: -8_000 }), line({ orderIds: ['khac'], amountVnd: 500_000 }), line({ orderIds: ['gui-lai'], amountVnd: 300_000 })];
    expect(run({ entries, rootOf: (id) => (id === 'gui-lai' ? 'o1' : id) })).toMatchObject({ revenue: { doneVnd: 300_000 }, profit: { doneVnd: 296_000 } });
  });

  it('món chưa có giá thì đếm riêng, chưa có đơn nào để lấy bao bì bình quân thì để trống', () => {
    const out = run({ pending: [pending({ stock: new Map(), items: [{ sku: 'AO', quantity: 2 }] })], packagingPerOrderVnd: null });
    expect(out).toMatchObject({ pending: { goodsCostVnd: 0, packagingVnd: 0 }, estimate: { packagingPerOrderVnd: null, unitsWithoutCost: 2 } });
  });
});
