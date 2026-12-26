import { groupGoodsCost, profitOf, warehouseLoss, type CostedLot, type GoodsParcel, type GoodsReturn, type GroupGoodsInput, type PickedGoods, type ProfitEntry } from './goods-cost.util';

const DAY = (n: number): Date => new Date(Date.UTC(2026, 11, n));
const DELIVERED = DAY(10);
const BACK = DAY(15);
const SKU = 'AO-M';
const COST = 100_000;

const lot = (quantity: number, unitCostVnd: number | null = COST, over: Partial<CostedLot> = {}): CostedLot => ({ lotCode: 'LO-1', quantity, unitCostVnd, estimated: false, ...over });
const goods = (...lots: CostedLot[]): PickedGoods => ({ units: lots.reduce((n, l) => n + l.quantity, 0), lots });
const parcel = (over: Partial<GoodsParcel> = {}): GoodsParcel => ({ orderIds: ['o1'], contents: [{ orderId: 'o1', sku: SKU, quantity: 1 }], outcome: 'delivered', lostAt: null, ...over });
const slip = (over: Partial<GoodsReturn> = {}): GoodsReturn => ({
  id: 'r1', failedDelivery: false, exchange: false, closed: true, ready: true, sourceOrderId: 'o1', restocked: [{ sku: SKU, quantity: 1 }], replacement: null, ...over,
});
const base = (over: Partial<GroupGoodsInput> = {}): GroupGoodsInput => ({
  groupId: 'g1', exchangeOrder: false, deliveredAt: DELIVERED, returnedAt: null, parcels: [parcel()], picked: new Map([[SKU, goods(lot(1))]]), ordered: [], returns: [], ...over,
});
const failedParcel = { deliveredAt: null, returnedAt: BACK, parcels: [parcel({ outcome: 'returned' })] };
const newGoods = { picked: new Map([[SKU, goods(lot(1))]]), ordered: [{ sku: SKU, quantity: 1 }] };

const net = (entries: readonly ProfitEntry[]): number => entries.reduce((sum, e) => sum + e.amountVnd, 0);
const days = (entries: readonly ProfitEntry[]): number[] => [...new Set(entries.map((e) => e.at.getUTCDate()))];

describe('Giá vốn: món rời kho thì trừ, món nhập lại kho được thì cộng lại', () => {
  it.each<[string, Partial<GroupGoodsInput>, number, number[]]>([
    ['giao thành công', {}, -COST, [10]],
    ['khách trả, kho nhập lại được', { returns: [slip()] }, 0, [10]],
    ['khách trả, kho phải bỏ', { returns: [slip({ restocked: [] })] }, -COST, [10]],
    ['khách trả nhưng không được hoàn tiền vì khách làm hỏng', { returns: [slip({ restocked: [] })] }, -COST, [10]],
    ['chỉ hoàn tiền, khách giữ hàng', { returns: [slip({ restocked: [] })] }, -COST, [10]],
    ['đổi hàng, hàng cũ nhập lại được', { returns: [slip({ exchange: true, replacement: newGoods })] }, -COST, [10]],
    ['đổi hàng, hàng cũ phải bỏ', { returns: [slip({ exchange: true, restocked: [], replacement: newGoods })] }, -2 * COST, [10]],
    ['giao thất bại, kho nhập lại được', { ...failedParcel, returns: [slip({ failedDelivery: true })] }, 0, [15]],
    ['giao thất bại, kho phải bỏ', { ...failedParcel, returns: [slip({ failedDelivery: true, restocked: [] })] }, -COST, [15]],
    ['hãng làm mất', { deliveredAt: null, parcels: [parcel({ outcome: 'lost', lostAt: DAY(12) })] }, -COST, [12]],
    ['gửi lại đơn bị mất', { parcels: [parcel()] }, -COST, [10]],
  ])('%s', (_name, over, expected, on) => {
    const { entries, notComputed } = groupGoodsCost(base(over));
    expect(net(entries)).toBe(expected);
    expect(days(entries)).toEqual(on);
    expect(notComputed).toBe(false);
  });

  it('giao thất bại mà kho chưa kiểm xong: chưa tính gì', () => {
    expect(groupGoodsCost(base({ ...failedParcel, returns: [slip({ failedDelivery: true, closed: false, ready: false, restocked: [] })] })).entries).toEqual([]);
    expect(groupGoodsCost(base(failedParcel)).entries).toEqual([]);
  });

  it('phiếu trả chưa kiểm, phiếu đổi chưa gửi hàng mới: chưa cộng lại, chưa trừ hàng đổi', () => {
    expect(net(groupGoodsCost(base({ returns: [slip({ closed: false })] })).entries)).toBe(-COST);
    expect(net(groupGoodsCost(base({ returns: [slip({ exchange: true, ready: false, replacement: newGoods })] })).entries)).toBe(0);
  });

  it('đơn đổi giao thất bại, hàng nhập lại kho: giá vốn hàng đổi được cộng lại', () => {
    // Bên nhóm gốc đã trừ hàng đổi; nhóm của đơn đổi không trừ lại, chỉ cộng khi hàng quay về.
    const { entries } = groupGoodsCost(base({ ...failedParcel, exchangeOrder: true, returns: [slip({ failedDelivery: true })] }));
    expect(entries).toMatchObject([{ line: 'goods_restocked', amountVnd: COST }]);
  });
});

describe('Chia giá vốn cho từng kiện', () => {
  it('một SKU lấy từ hai lô khác giá: tính theo bình quân, ghi đủ hai mã lô', () => {
    const picked = new Map([[SKU, goods(lot(1, 90_000), lot(3, 120_000, { lotCode: 'LO-2' }))]]);
    const { entries } = groupGoodsCost(base({ picked, parcels: [parcel({ contents: [{ orderId: 'o1', sku: SKU, quantity: 4 }] })] }));
    expect(entries).toMatchObject([{ amountVnd: -450_000, unitCostVnd: 112_500, quantity: 4, lotCodes: ['LO-1', 'LO-2'] }]);
  });

  it('hai kiện, một tới khách một quay về: đúng ngày của từng kiện, số lẻ không làm lệch 1 đồng', () => {
    const picked = new Map([[SKU, goods(lot(1, 90_000), lot(1, 95_001))]]);
    const { entries } = groupGoodsCost(base({ picked, returnedAt: BACK, parcels: [parcel(), parcel({ outcome: 'returned' })], returns: [slip({ failedDelivery: true })] }));
    const on = (day: number): ProfitEntry[] => entries.filter((e) => e.at.getUTCDate() === day);
    expect(on(10)).toHaveLength(1);
    expect(net(on(15))).toBe(0);
    expect(-net(entries.filter((e) => e.line === 'goods_cost'))).toBe(185_001);
  });

  it('nhóm gộp hai đơn: mỗi đơn một phần, tổng không bị nhân đôi', () => {
    const picked = new Map([[SKU, goods(lot(3))]]);
    const contents = [{ orderId: 'o1', sku: SKU, quantity: 1 }, { orderId: 'o2', sku: SKU, quantity: 2 }];
    const { entries } = groupGoodsCost(base({ picked, parcels: [parcel({ orderIds: ['o1', 'o2'], contents })] }));
    expect(entries.map((e) => [e.orderIds, e.amountVnd])).toEqual([[['o1'], -COST], [['o2'], -2 * COST]]);
  });

  it('khách trả một phần: chỉ cộng lại số nhập kho', () => {
    const { entries } = groupGoodsCost(base({ picked: new Map([[SKU, goods(lot(3))]]), parcels: [parcel({ contents: [{ orderId: 'o1', sku: SKU, quantity: 3 }] })], returns: [slip()] }));
    expect(net(entries)).toBe(-2 * COST);
  });

  it('kiện còn trên đường: chưa tính nhưng vẫn giữ phần của nó', () => {
    const { entries } = groupGoodsCost(base({ picked: new Map([[SKU, goods(lot(2))]]), parcels: [parcel({ outcome: 'ignored' }), parcel()] }));
    expect(net(entries)).toBe(-COST);
  });
});

describe('Thiếu dữ liệu thì báo, không đoán', () => {
  it('món chưa có giá không phải hàng 0 đồng: đếm riêng', () => {
    const picked = new Map([[SKU, { units: 3, lots: [lot(1), lot(1, null)] }]]); // 1 có giá, 1 lô chưa có giá, 1 không rõ lô
    const { entries } = groupGoodsCost(base({ picked, parcels: [parcel({ contents: [{ orderId: 'o1', sku: SKU, quantity: 3 }] })] }));
    expect(profitOf(500_000, entries, 0)).toMatchObject({ goodsCostVnd: -COST, totalVnd: 400_000, unitsWithoutCost: 2 });
    const none = groupGoodsCost(base({ picked: new Map() })).entries;
    expect(none).toMatchObject([{ amountVnd: 0, unitCostVnd: null, unitsWithoutCost: 1 }]);
  });

  it('kế hoạch cũ không ghi món: các kiện cùng kết quả thì lấy tổng của nhóm, khác kết quả thì để là chưa tính được', () => {
    const empty = (outcome: GoodsParcel['outcome']): GoodsParcel => parcel({ outcome, contents: [] });
    const picked = new Map([[SKU, goods(lot(2))]]);
    const same = groupGoodsCost(base({ picked, parcels: [empty('delivered'), empty('delivered')] }));
    expect([net(same.entries), same.notComputed]).toEqual([-2 * COST, false]);
    expect(groupGoodsCost(base({ picked, returnedAt: BACK, parcels: [empty('delivered'), empty('returned')] }))).toEqual({ entries: [], discarded: [], notComputed: true });
  });

  it('không còn kiện nào, hoặc hàng quay về nhiều hơn hàng đã gửi: báo chưa tính đủ', () => {
    expect(groupGoodsCost(base({ parcels: [] })).notComputed).toBe(true);
    const more = groupGoodsCost(base({ returns: [slip({ restocked: [{ sku: SKU, quantity: 2 }] })] }));
    expect([net(more.entries), more.notComputed]).toEqual([0, true]);
    expect(groupGoodsCost(base({ returns: [slip({ restocked: [{ sku: 'KHÁC', quantity: 1 }] })] })).notComputed).toBe(true);
  });

  it('kiện hãng đã hủy: lúc đi không trừ, lúc về không cộng, không báo thiếu', () => {
    expect(groupGoodsCost(base({ parcels: [parcel({ outcome: 'ignored' })], returns: [slip()] }))).toEqual({ entries: [], discarded: [], notComputed: false });
  });
});

describe('Khối tiền lời', () => {
  it('tổng = còn lại + ba khoản; ghi riêng phần dùng giá ước tính', () => {
    const picked = new Map([[SKU, goods(lot(1), lot(1, 80_000, { estimated: true }))]]);
    const { entries } = groupGoodsCost(base({ picked, parcels: [parcel({ contents: [{ orderId: 'o1', sku: SKU, quantity: 2 }] })], returns: [slip()] }));
    const loss = warehouseLoss({ groupId: 'g1', orderIds: [], at: DELIVERED, reason: 'damaged_on_shelf', sku: SKU, goods: goods(lot(1)) });
    expect(profitOf(300_000, [...entries, loss], 1)).toEqual({
      goodsCostVnd: -180_000, goodsRestockedVnd: 90_000, warehouseLossVnd: -COST, totalVnd: 110_000, estimatedCostVnd: -80_000, unitsWithoutCost: 0, groupsWithoutGoodsCost: 1,
    });
  });
});
