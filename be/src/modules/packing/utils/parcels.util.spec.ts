import { itemsInParcels, parcelsOfPlan, packagingCostOf } from './parcels.util';

describe('itemsInParcels — hàng thật nằm trong các kiện được hỏi', () => {
  const plan = {
    parcels: [
      { parcel_no: 1, placements: [{ sku: 'AO' }, { sku: 'AO' }, { sku: 'QUAN' }] },
      { parcel_no: 2, placements: [{ sku: 'AO' }] },
      { parcel_no: 3, placements: [] },
      { parcel_no: 4 },
    ],
  };

  it('gộp theo SKU, chỉ tính kiện được hỏi', () => {
    expect(itemsInParcels(plan, [2])).toEqual([{ sku: 'AO', quantity: 1 }]);
    expect(itemsInParcels(plan, [1, 2])).toEqual([{ sku: 'AO', quantity: 3 }, { sku: 'QUAN', quantity: 1 }]);
    expect(itemsInParcels(plan, [2, 2])).toEqual([{ sku: 'AO', quantity: 1 }]);
  });

  it('không có kiện đó, kiện không ghi món, hoặc không hỏi kiện nào → null', () => {
    expect(itemsInParcels(plan, [9])).toBeNull();
    expect(itemsInParcels(plan, [1, 3])).toBeNull();
    expect(itemsInParcels(plan, [4])).toBeNull();
    expect(itemsInParcels(plan, [])).toBeNull();
  });
});

describe('parcelsOfPlan — món trong kiện theo từng đơn', () => {
  const box = { code: 'B', name: 'B', outer_mm: { length_mm: 1, width_mm: 1, height_mm: 1 } };
  const base = { status: 'sealed', box, platform_order_id: null, estimated_weight_g: 1, actual_weight_kg: null, shipping_cost_vnd: null };

  it('kiện chung ghi đúng chủ từng món; kiện cũ không ghi món → rỗng', () => {
    const plan = {
      parcels: [
        { ...base, parcel_no: 1, order_id: 'A', order_ids: ['A', 'B'], placements: [{ sku: 'AO', order_id: 'A' }, { sku: 'AO', order_id: 'B' }, { sku: 'AO', order_id: 'A' }] },
        { ...base, parcel_no: 2, order_id: 'A', placements: [{ sku: 'QUAN' }] },
        { ...base, parcel_no: 3, order_id: 'A' },
      ],
    };
    expect(parcelsOfPlan(plan as never).map((x) => x.contents)).toEqual([
      [{ orderId: 'A', sku: 'AO', quantity: 2 }, { orderId: 'B', sku: 'AO', quantity: 1 }],
      [{ orderId: 'A', sku: 'QUAN', quantity: 1 }],
      [],
    ]);
  });
});

describe('packagingCostOf', () => {
  const box = { price_vnd: 5_000 };
  it('thùng + vật tư + túi zip', () => {
    expect(packagingCostOf({ box, materials_cost_vnd: 2_000, zip_bags: [{ code: 'ZIP-M', name: 'Túi', quantity: 2, cost_vnd: 1_600 }] } as never)).toBe(8_600);
  });
  it('kiện cũ không có túi zip, thiếu trường tiền: giữ số cũ, không ra NaN', () => {
    expect(packagingCostOf({ box, materials_cost_vnd: 2_000 } as never)).toBe(7_000);
    expect(packagingCostOf({ box: {}, materials_cost_vnd: undefined } as never)).toBe(0);
  });
});
