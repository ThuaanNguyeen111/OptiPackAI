import { editChangesOf, planTotalsOf } from './plan-edit.util';

/** AOFP-772 — so bản cấu hình lại với bản trước. */
describe('editChangesOf', () => {
  const parcel = (no: number, box: string, keys: string[]): Parameters<typeof editChangesOf>[0][number] =>
    ({ parcel_no: no, box: { code: box }, placements: keys.map((k) => ({ item_key: k, sku: k.split('#')[0] })) }) as never;

  it('cùng món, khác thùng → đổi thùng (từ → sang), không tính là chuyển món', () => {
    expect(editChangesOf([parcel(1, 'CTN-005', ['A#1', 'B#1'])], [parcel(1, 'CTN-006', ['B#1', 'A#1'])])).toEqual([
      { kind: 'box', from: 'CTN-005', to: 'CTN-006', skus: ['B', 'A'], detail: 'Kiện 1: CTN-005 → CTN-006' },
    ]);
  });

  it('tách một món sang kiện mới → chuyển món + số kiện 1 → 2', () => {
    const changes = editChangesOf([parcel(1, 'CTN-005', ['A#1', 'B#1'])], [parcel(1, 'CTN-005', ['A#1']), parcel(2, 'CTN-001', ['B#1'])]);
    expect(changes.map((c) => c.kind)).toEqual(['move', 'parcel_count']);
    expect(changes[0]?.skus.sort()).toEqual(['A', 'B']);
    expect(changes[1]).toMatchObject({ from: '1', to: '2' });
  });

  it('không đổi gì → không có thay đổi; kế hoạch tính lỗi chưa có kiện → chỉ ghi số kiện', () => {
    const same = [parcel(1, 'CTN-005', ['A#1'])];
    expect(editChangesOf(same, same)).toEqual([]);
    expect(editChangesOf([], same).map((c) => c.kind)).toEqual(['parcel_count']);
  });
});

describe('planTotalsOf', () => {
  it('kiện là bản ghi mongoose (trường nằm ở getter, không phải thuộc tính riêng) vẫn tính đúng', () => {
    const fields = { box: { price_vnd: 4000 }, materials_cost_vnd: 500, zip_bags: [], placements: [{ sku: 'TEE' }], estimated_weight_g: 700, fill_ratio: 0.8 };
    const doc = Object.create(
      Object.defineProperties({}, Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, { get: () => value }]))),
    ) as never;
    expect(planTotalsOf([doc], [])).toMatchObject({ parcels: 1, packaging_cost_vnd: 4500, box_cost_vnd: 4000, estimated_weight_g: 700 });
  });

  it('cộng tiền thùng, vật tư, túi zip dự kiến, cân và độ đầy trung bình', () => {
    const parcels = [
      { box: { price_vnd: 4000 }, materials_cost_vnd: 500, zip_bags: [], placements: [{ sku: 'TEE' }, { sku: 'TEE' }], estimated_weight_g: 700, fill_ratio: 0.8 },
      { box: { price_vnd: 6000 }, materials_cost_vnd: 0, zip_bags: [], placements: [{ sku: 'SHOE' }], estimated_weight_g: 1300, fill_ratio: 0.6 },
    ] as never;
    expect(planTotalsOf(parcels, [{ sku: 'TEE', zip_bag_code: 'ZIP-M', zip_bag_price_vnd: 300 }])).toEqual({
      parcels: 2,
      packaging_cost_vnd: 11100,
      box_cost_vnd: 10000,
      materials_cost_vnd: 500,
      zip_bags: 2,
      estimated_weight_g: 2000,
      avg_fill_ratio: 0.7,
    });
  });
});
