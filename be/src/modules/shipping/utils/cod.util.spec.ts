import { chargesPerParcel, codAmountOf, type ChargeOrder, type ChargeParcel } from './cod.util';

//!=============================================
// Tiền thu hộ (COD): đơn COD thu đủ tiền đơn, đơn trả trước = 0; đơn nhiều kiện chia theo
// giá trị hàng từng kiện, tổng luôn bằng đúng tiền đơn.
//!=============================================
describe('cod.util', () => {
  it('đơn COD → thu đủ total_amount; đơn trả trước → 0 (AC2)', () => {
    expect(codAmountOf({ platform: 'lazada', payment_method: 'COD', total_amount: 350000 })).toBe(350000);
    expect(codAmountOf({ platform: 'lazada', payment_method: ' cod ', total_amount: 1000.4 })).toBe(1000);
    expect(codAmountOf({ platform: 'lazada', payment_method: 'MIXEDCARD', total_amount: 350000 })).toBe(0);
    expect(codAmountOf({ platform: 'lazada', payment_method: null, total_amount: 350000 })).toBe(0);
    expect(codAmountOf({ platform: 'aurelle', payment_method: 'PREPAID', total_amount: 350000 })).toBe(0);
  });

  it('đơn AURELLE cũ chưa lưu payment_method → vẫn là COD (AURELLE chỉ có COD)', () => {
    expect(codAmountOf({ platform: 'aurelle', total_amount: 200000 })).toBe(200000);
    expect(codAmountOf({ platform: 'aurelle', payment_method: null, total_amount: 200000 })).toBe(200000);
  });

  it('26/11/2026 — giao thiếu: thu tổng − phần thiếu (phí ship giữ nguyên), không âm', () => {
    expect(codAmountOf({ platform: 'aurelle', total_amount: 630000, short_shipped_amount: 200000 })).toBe(430000);
    expect(codAmountOf({ platform: 'aurelle', total_amount: 100000, short_shipped_amount: 150000 })).toBe(0);
    expect(codAmountOf({ platform: 'aurelle', total_amount: 630000, short_shipped_amount: null })).toBe(630000);
    expect(codAmountOf({ platform: 'aurelle', payment_method: 'PREPAID', total_amount: 630000, short_shipped_amount: 200000 })).toBe(0);
  });
});

describe('chargesPerParcel', () => {
  const item = (sku: string, unit_price: number, quantity = 1): ChargeOrder['items'][number] => ({ sku, name: sku, quantity, unit_price });
  const cod = (total_amount: number, items: ChargeOrder['items'], more: Partial<ChargeOrder> = {}): ChargeOrder => ({
    platform: 'aurelle', payment_method: 'COD', total_amount, items, ...more,
  });
  const box = (parcelNo: number, contents: [string, string, number][], orderIds?: string[]): ChargeParcel => ({
    parcelNo,
    orderIds: orderIds ?? [...new Set(contents.map(([id]) => id))],
    contents: contents.map(([orderId, sku, quantity]) => ({ orderId, sku, quantity })),
  });
  const cods = (r: { codAmount: number }[]): number[] => r.map((x) => x.codAmount);
  const shirtPants = new Map([['A', cod(530_000, [item('AO', 300_000), item('QUAN', 200_000)])]]);
  const twoBoxes = [box(1, [['A', 'AO', 1]]), box(2, [['A', 'QUAN', 1]])];

  it('áo 300k + quần 200k + ship 30k, 2 kiện → thu 318k và 212k, khai 300k và 200k', () => {
    const r = chargesPerParcel(twoBoxes, shirtPants);
    expect(cods(r)).toEqual([318_000, 212_000]);
    expect(r.map((x) => x.goodsValue)).toEqual([300_000, 200_000]);
    expect(r.map((x) => x.items.map((i) => i.code))).toEqual([['AO'], ['QUAN']]);
  });

  it('chia lẻ 3 kiện → làm tròn nghìn, kiện cuối nhận phần lẻ, tổng không lệch đồng nào', () => {
    const orders = new Map([['A', cod(100_001, [item('X', 25_000, 3)])]]);
    const r = chargesPerParcel([box(3, [['A', 'X', 1]]), box(1, [['A', 'X', 1]]), box(2, [['A', 'X', 1]])], orders);
    expect(cods(r)).toEqual([34_001, 33_000, 33_000]);
  });

  it('kiện chung 2 đơn, đơn A còn kiện riêng → mỗi đơn thu đủ tiền của đơn đó', () => {
    const orders = new Map([
      ['A', cod(200_000, [item('AO', 100_000, 2)])],
      ['B', cod(150_000, [item('MU', 150_000)])],
    ]);
    const r = chargesPerParcel([box(1, [['A', 'AO', 1], ['B', 'MU', 1]]), box(2, [['A', 'AO', 1]])], orders);
    expect(cods(r)).toEqual([250_000, 100_000]);
    expect(r.map((x) => x.goodsValue)).toEqual([250_000, 100_000]);
  });

  it('đơn trả trước → không thu nhưng vẫn khai giá trị hàng', () => {
    const orders = new Map([['A', cod(530_000, [item('AO', 300_000), item('QUAN', 200_000)], { payment_method: 'PREPAID' })]]);
    const r = chargesPerParcel(twoBoxes, orders);
    expect(cods(r)).toEqual([0, 0]);
    expect(r.map((x) => x.goodsValue)).toEqual([300_000, 200_000]);
  });

  it('giao thiếu → chia số tiền đã trừ phần thiếu', () => {
    const orders = new Map([['A', cod(730_000, [item('AO', 300_000), item('QUAN', 200_000, 2)], { short_shipped_amount: 200_000 })]]);
    expect(cods(chargesPerParcel(twoBoxes, orders))).toEqual([318_000, 212_000]);
  });

  it('một SKU nhiều dòng khác giá → lấy giá bình quân', () => {
    const orders = new Map([['A', cod(300_000, [item('AO', 100_000), item('AO', 200_000)])]]);
    const r = chargesPerParcel([box(1, [['A', 'AO', 1]]), box(2, [['A', 'AO', 1]])], orders);
    expect(cods(r)).toEqual([150_000, 150_000]);
  });

  it('hàng giá 0 hoặc có kiện không ghi món → thu cả đơn ở kiện số nhỏ nhất', () => {
    const free = new Map([['A', cod(30_000, [item('AO', 0), item('QUAN', 0)])]]);
    expect(cods(chargesPerParcel([...twoBoxes].reverse(), free))).toEqual([0, 30_000]);
    const old = chargesPerParcel([box(1, [], ['A']), box(2, [['A', 'QUAN', 1]])], shirtPants);
    expect(cods(old)).toEqual([530_000, 0]);
    expect(old[0]?.items).toHaveLength(2);
  });

  describe('đặt lại một kiện khi kiện khác đang có mã', () => {
    it('kiện 1 đang thu 318k → kiện 2 đặt lại vẫn 212k, và ngược lại', () => {
      expect(cods(chargesPerParcel(twoBoxes, shirtPants, [318_000, null]))).toEqual([318_000, 212_000]);
      expect(cods(chargesPerParcel(twoBoxes, shirtPants, [null, 212_000]))).toEqual([318_000, 212_000]);
    });

    it('vận đơn cũ thu cả 530k ở kiện 1 → đặt lại kiện 2 không thu thêm; đặt lại kiện 1 vẫn thu đủ', () => {
      expect(cods(chargesPerParcel(twoBoxes, shirtPants, [530_000, null]))).toEqual([530_000, 0]);
      expect(cods(chargesPerParcel(twoBoxes, shirtPants, [null, 0]))).toEqual([530_000, 0]);
    });

    it('vận đơn cũ có đơn của người khác → không đẩy tiền sang đơn kia', () => {
      const orders = new Map([...shirtPants, ['B', cod(100_000, [item('MU', 100_000)])]]);
      const r = chargesPerParcel([...twoBoxes, box(3, [['B', 'MU', 1]])], orders, [530_000, null, null]);
      expect(cods(r)).toEqual([530_000, 0, 100_000]);
    });
  });
});
