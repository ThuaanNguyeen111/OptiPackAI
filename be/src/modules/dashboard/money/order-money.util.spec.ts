import { groupMoney, hasQuotedShipping, operatingCostOf, totalsOf, type GroupMoneyInput, type MoneyOrder, type MoneyParcel, type MoneyReturn } from './order-money.util';

const DELIVERED = new Date('2026-12-20T05:00:00Z');
const BACK = new Date('2026-12-22T05:00:00Z');
const LOST = new Date('2026-12-21T05:00:00Z');

const order = (id: string, goods = 300_000, ship = 30_000, over: Partial<MoneyOrder> = {}): MoneyOrder => ({
  id, platform: 'aurelle', payment_method: 'COD', total_amount: goods + ship, goodsVnd: goods, isResend: false,
  items: [{ sku: `AO-${id}`, name: 'Áo', quantity: 1, unit_price: goods }], ...over,
});
const parcel = (orderIds: string[], over: Partial<MoneyParcel> = {}): MoneyParcel => ({
  parcelNo: 1, orderIds, contents: orderIds.map((o) => ({ orderId: o, sku: `AO-${o}`, quantity: 1 })), outcome: 'delivered',
  feeVnd: 30_000, packagingVnd: 7_000, lostAt: null, compensationVnd: null, ...over,
});
const rma = (over: Partial<MoneyReturn> = {}): MoneyReturn => ({
  id: 'r1', failedDelivery: false, exchange: false, ready: true, sourceOrderId: 'A', refundedVnd: 0,
  returnShippingVnd: 30_000, exchangeShippingVnd: 0, exchangePackagingVnd: 0, recoveredVnd: 0, estimated: true, ...over,
});
const input = (over: Partial<GroupMoneyInput> = {}): GroupMoneyInput => ({
  groupId: 'g', exchangeOrder: false, deliveredAt: DELIVERED, returnedAt: null, parcels: [parcel(['A'])], orders: [order('A')], returns: [], ...over,
});
const remaining = (over: Partial<GroupMoneyInput> = {}): number => totalsOf(groupMoney(input(over)).entries).remaining;

describe('groupMoney — bảng "Từng trường hợp, có số" trong tài liệu quy tắc tiền', () => {
  it('giao thành công → 293.000', () => { expect(remaining()).toBe(293_000); });

  it('hai đơn chung một thùng → 623.000, chênh lệch ship +30.000', () => {
    const t = totalsOf(groupMoney(input({ parcels: [parcel(['A', 'B'])], orders: [order('A'), order('B')] })).entries);
    expect(t).toMatchObject({ revenue: 600_000, shipping_difference: 30_000, packaging: -7_000, remaining: 623_000 });
  });

  it('trả hoàn tiền, thùng còn tốt → −32.000', () =>
    { expect(remaining({ returns: [rma({ refundedVnd: 300_000, recoveredVnd: 5_000 })] })).toBe(-32_000); });

  it('trả hoàn tiền, bao bì khác → −37.000', () => { expect(remaining({ returns: [rma({ refundedVnd: 300_000 })] })).toBe(-37_000); });

  it('kho kiểm không đạt, không phải lỗi shop → không hoàn, giữ doanh thu → 263.000', () => { expect(remaining({ returns: [rma()] })).toBe(263_000); });

  it('đổi hàng do shop, thùng cũ hỏng → 226.000', () =>
    { expect(remaining({ returns: [rma({ exchange: true, exchangeShippingVnd: 30_000, exchangePackagingVnd: 7_000 })] })).toBe(226_000); });

  it('giao thất bại, thùng còn tốt, bịch do nhân viên mở → −60.000, tính vào ngày kho nhận lại', () => {
    const { entries } = groupMoney(input({
      deliveredAt: null, returnedAt: BACK, parcels: [parcel(['A'], { outcome: 'returned' })], returns: [rma({ failedDelivery: true, sourceOrderId: null, recoveredVnd: 7_000 })],
    }));
    expect(totalsOf(entries)).toMatchObject({ revenue: 0, shipping_difference: -30_000, return_shipping: -30_000, remaining: -60_000 });
    expect(entries.every((e) => e.at === BACK)).toBe(true);
  });

  it('giao thất bại chưa kiểm → chưa có dòng nào', () =>
    { expect(groupMoney(input({ deliveredAt: null, returnedAt: BACK, parcels: [parcel(['A'], { outcome: 'returned' })], returns: [rma({ failedDelivery: true, ready: false })] })).entries).toEqual([]); });

  it('kiện mất: trừ bao bì ngay; bồi thường nhập sau vẫn vào ngày xác nhận mất', () => {
    const lost = (compensationVnd: number | null) => groupMoney(input({ deliveredAt: null, parcels: [parcel(['A'], { outcome: 'lost', lostAt: LOST, feeVnd: 0, compensationVnd })] })).entries;
    expect(totalsOf(lost(null)).remaining).toBe(-7_000);
    expect(totalsOf(lost(200_000)).remaining).toBe(193_000);
    expect(lost(200_000).every((e) => e.at === LOST)).toBe(true);
  });

  it('kiện mất rồi gửi lại, chưa bồi thường → 286.000 qua hai nhóm', () => {
    const first = remaining({ deliveredAt: null, parcels: [parcel(['A'], { outcome: 'lost', lostAt: LOST, feeVnd: 0 })] });
    expect(first + remaining({ orders: [order('A', 300_000, 30_000, { isResend: true })] })).toBe(286_000);
  });

  it('hủy trước khi giao → 0', () => { expect(remaining({ deliveredAt: null, parcels: [parcel(['A'], { outcome: 'ignored' })] })).toBe(0); });
});

describe('groupMoney — chênh lệch ship', () => {
  const diff = (o: MoneyOrder, feeVnd: number | null) => groupMoney(input({ orders: [o], parcels: [parcel(['A'], { feeVnd })] }));

  it('khách 28.000, hãng 29.500 → −1.500; còn lại khớp tiền vào trừ tiền ra', () => {
    const { entries } = diff(order('A', 300_000, 28_000), 29_500);
    expect(entries.find((e) => e.line === 'shipping_difference')).toMatchObject({ amountVnd: -1_500, reason: 'quote_mismatch' });
    expect(totalsOf(entries).remaining).toBe(328_000 - 29_500 - 7_000);
  });
  it('đơn cũ miễn ship → trừ trọn phí hãng', () =>
    { expect(diff(order('A', 1_200_000, 0), 25_000).entries.find((e) => e.line === 'shipping_difference')).toMatchObject({ amountVnd: -25_000, reason: 'free_shipping' }); });
  it('không biết phí hãng → không đoán, báo thiếu', () => {
    const res = diff(order('A'), null);
    expect(res.missingFee).toBe(true);
    expect(res.entries.some((e) => e.line === 'shipping_difference')).toBe(false);
  });
});

describe('groupMoney — kiện lẻ', () => {
  const two = order('A', 0, 30_000, { total_amount: 330_000, goodsVnd: 300_000, items: [{ sku: 'X', name: 'X', quantity: 1, unit_price: 200_000 }, { sku: 'Y', name: 'Y', quantity: 1, unit_price: 100_000 }] });
  const p1 = parcel(['A'], { contents: [{ orderId: 'A', sku: 'X', quantity: 1 }] });
  const p2 = parcel(['A'], { parcelNo: 2, contents: [{ orderId: 'A', sku: 'Y', quantity: 1 }], outcome: 'lost', lostAt: LOST, feeVnd: 0 });

  it('đơn 2 kiện mất 1 → doanh thu và ship chỉ của kiện khách nhận', () => {
    const t = totalsOf(groupMoney(input({ orders: [two], parcels: [p1, p2] })).entries);
    expect(t).toMatchObject({ revenue: 200_000, shipping_difference: 20_000 - 30_000, packaging: -14_000 });
  });
  it('giao thiếu → doanh thu trừ phần thiếu, ship giữ nguyên', () => {
    const t = totalsOf(groupMoney(input({ orders: [{ ...two, short_shipped_amount: 100_000 }], parcels: [p1] })).entries);
    expect(t).toMatchObject({ revenue: 200_000, shipping_difference: 0 });
  });
  it('kế hoạch cũ không ghi món → tính cả đơn', () => {
    const t = totalsOf(groupMoney(input({ parcels: [parcel(['A'], { contents: [] })] })).entries);
    expect(t).toMatchObject({ revenue: 300_000, shipping_difference: 0 });
  });
  it('đơn hàng đổi: ship đi và bao bì không tính lại', () => { expect(groupMoney(input({ exchangeOrder: true })).entries).toEqual([]); });
});

describe('phí ship ước tính và chi phí vận hành mỗi đơn', () => {
  const shipLine = (over: Partial<GroupMoneyInput>) => groupMoney(input(over)).entries.find((e) => e.line === 'shipping_difference');

  it('kiện chưa có phí hãng thật thì dòng ship ghi là ước tính, số tiền không đổi', () => {
    expect(shipLine({})?.estimated).toBe(false);
    expect(shipLine({ parcels: [parcel(['A'], { feeEstimated: true })] })).toMatchObject({ estimated: true, amountVnd: 0 });
  });

  it('phí giao đi là số thật thì không báo ước tính, dù ship trả về là ước tính', () => {
    const flag = (over: Partial<GroupMoneyInput>) => hasQuotedShipping(groupMoney(input(over)).entries);
    expect(flag({ returns: [rma({ refundedVnd: 300_000 })] })).toBe(false);
    expect(flag({ parcels: [parcel(['A'], { feeEstimated: true })] })).toBe(true);
  });

  it('cộng phí hãng thu, ship trả về và bao bì đã trừ phần thu hồi, chia cho đơn đã giao', () => {
    const { entries } = groupMoney(input({ parcels: [parcel(['A', 'B'])], orders: [order('A'), order('B')], returns: [rma({ refundedVnd: 300_000, recoveredVnd: 5_000 })] }));
    expect(operatingCostOf(entries, totalsOf(entries), 2)).toEqual({
      deliveredOrders: 2, shippingVnd: 60_000, packagingVnd: 2_000, shippingPerOrderVnd: 30_000, packagingPerOrderVnd: 1_000, perOrderVnd: 31_000, rate: 62_000 / 300_000,
    });
  });

  it('chưa giao đơn nào thì để trống, không chia cho 0', () => {
    expect(operatingCostOf([], totalsOf([]), 0)).toEqual({ deliveredOrders: 0, shippingVnd: 0, packagingVnd: 0, shippingPerOrderVnd: null, packagingPerOrderVnd: null, perOrderVnd: null, rate: null });
  });
});
