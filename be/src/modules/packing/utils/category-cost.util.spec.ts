import { Types } from 'mongoose';
import { splitParcelCostByCategory, UNKNOWN_CATEGORY } from './category-cost.util';

const order = new Types.ObjectId();
const other = new Types.ObjectId();
const profiles = [
  { sku: 'AO', product_category: 't_shirt' },
  { sku: 'GIAY', product_category: 'shoes' },
];
const cube = (sku: string, side: number, order_id: Types.ObjectId | null = null): { sku: string; dx: number; dy: number; dz: number; order_id: Types.ObjectId | null } => ({
  sku,
  dx: side,
  dy: side,
  dz: side,
  order_id,
});

/** AOFP-763 — báo cáo theo loại hàng: tổng các loại phải bằng tổng tiền bao bì của kỳ. */
describe('splitParcelCostByCategory', () => {
  const parcel = { box: { price_vnd: 4_000 }, materials_cost_vnd: 1_001, zip_bags: [], order_id: order };

  it('kiện một loại hàng: cả tiền về loại đó', () => {
    const shares = splitParcelCostByCategory({ ...parcel, placements: [cube('AO', 10), cube('AO', 10)] } as never, profiles);
    expect(shares).toEqual([{ category: 't_shirt', costVnd: 5_001, orderIds: [order.toString()] }]);
  });

  it('kiện nhiều loại: chia theo thể tích, phần lẻ dồn vào loại lớn nhất, tổng không đổi', () => {
    // giày 20³ = 8000, áo 10³ = 1000 → 8/9 và 1/9 của 5.001 đ
    const shares = splitParcelCostByCategory({ ...parcel, placements: [cube('AO', 10), cube('GIAY', 20)] } as never, profiles);
    expect(shares.map((s) => [s.category, s.costVnd])).toEqual([
      ['shoes', 4_446],
      ['t_shirt', 555],
    ]);
    expect(shares.reduce((sum, s) => sum + s.costVnd, 0)).toBe(5_001);
  });

  it('kiện gộp nhiều đơn: mỗi loại ghi đúng đơn có món loại đó', () => {
    const shares = splitParcelCostByCategory({ ...parcel, placements: [cube('AO', 10, order), cube('GIAY', 20, other)] } as never, profiles);
    expect(shares.find((s) => s.category === 'shoes')?.orderIds).toEqual([other.toString()]);
    expect(shares.find((s) => s.category === 't_shirt')?.orderIds).toEqual([order.toString()]);
  });

  it('kế hoạch cũ không ghi món hoặc không chụp loại: về nhóm chưa rõ loại, vẫn đủ tiền', () => {
    expect(splitParcelCostByCategory(parcel as never, profiles)).toEqual([{ category: UNKNOWN_CATEGORY, costVnd: 5_001, orderIds: [order.toString()] }]);
    const noProfile = splitParcelCostByCategory({ ...parcel, placements: [cube('LA', 10)] } as never, []);
    expect(noProfile).toEqual([{ category: UNKNOWN_CATEGORY, costVnd: 5_001, orderIds: [order.toString()] }]);
  });
});
