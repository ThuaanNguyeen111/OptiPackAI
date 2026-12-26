import type { ReturnCost } from '../../shipments/return-cost.util';
import type { ProfitEntry } from './goods-cost.util';
import { groupLoss, lossTotals, type GroupLossInput, type SettledReturn } from './loss.util';
import type { MoneyEntry } from './order-money.util';

const AT = new Date('2026-12-12');
const ship = (amountVnd: number) => ({ amountVnd, source: 'outbound' as const, estimated: true });
const cost = (over: Partial<ReturnCost> = {}): ReturnCost => ({
  status: 'ready', outboundShipping: ship(0), returnShipping: ship(30_000), exchangeShipping: ship(0), box: { state: 'own_damaged', costVnd: 5_000, recoveredVnd: 0 },
  materials: { costVnd: 2_000, recoveredVnd: 0 }, exchangePackagingVnd: null, totalVnd: 37_000, estimated: true, ...over,
});
const slip = (over: Partial<SettledReturn> = {}): SettledReturn => ({ id: 'r1', at: AT, failedDelivery: false, exchange: false, orderIds: ['o1'], cost: cost(), ...over });
const money = (line: MoneyEntry['line'], amountVnd: number): MoneyEntry => ({ line, amountVnd, at: AT, reason: 'lost', groupId: 'g', orderIds: ['o1'], returnId: null, parts: {}, estimated: false });
const goods = (amountVnd: number, unitsWithoutCost = 0): ProfitEntry => ({
  line: 'goods_cost', amountVnd, estimatedVnd: 0, at: AT, reason: 'lost', groupId: 'g', orderIds: ['o1'], returnId: null, sku: 'AO', quantity: 1, unitsWithoutCost, unitCostVnd: -amountVnd, lotCodes: [],
});
const run = (over: Partial<GroupLossInput>) => {
  const totals = lossTotals(groupLoss({ groupId: 'g', money: [], profit: [], discarded: [], returns: [], ...over }));
  return { total: totals.totalVnd, kinds: Object.fromEntries(totals.byKind.filter((k) => k.count > 0).map((k) => [k.kind, k.lossVnd])), missing: totals.unitsWithoutCost };
};

describe('Ô lỗ: gom các khoản mất', () => {
  it('khách trả, hàng phải bỏ: ship, bao bì và giá vốn, tổng ship với bao bì bằng đúng lỗ do trả hàng', () => {
    const discarded = [{ returnId: 'r1', at: AT, reason: 'return' as const, orderIds: ['o1'], costVnd: 200_000, estimatedVnd: 0, unitsWithoutCost: 0 }];
    expect(run({ returns: [slip()], discarded })).toEqual({ total: 237_000, kinds: { discarded_goods: 200_000, return_shipping: 30_000, packaging: 7_000 }, missing: 0 });
  });

  it('giao thất bại: ship đi và về nằm ở loại riêng', () => {
    expect(run({ returns: [slip({ failedDelivery: true, cost: cost({ outboundShipping: ship(30_000), box: { state: 'own_reusable', costVnd: 0, recoveredVnd: 5_000 }, materials: { costVnd: 0, recoveredVnd: 2_000 } }) })] }))
      .toEqual({ total: 60_000, kinds: { failed_delivery: 60_000 }, missing: 0 });
  });

  it.each([
    ['chưa bồi thường', [], 200_000],
    ['bồi thường một phần', [money('compensation', 150_000)], 50_000],
    ['bồi thường nhiều hơn giá vốn: không lỗ, không ra số âm', [money('compensation', 300_000)], 0],
  ])('hãng làm mất, %s', (_name, paid, lost) => {
    expect(run({ profit: [goods(-200_000)], money: [money('packaging', -7_000), ...paid] }).total).toBe(lost + 7_000);
  });

  it('món mất chưa có giá vẫn hiện để cảnh báo', () => {
    expect(run({ profit: [goods(0, 2)] })).toEqual({ total: 0, kinds: { lost_goods: 0 }, missing: 2 });
  });
});
