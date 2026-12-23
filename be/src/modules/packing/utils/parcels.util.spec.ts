import { itemsInParcels } from './parcels.util';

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
