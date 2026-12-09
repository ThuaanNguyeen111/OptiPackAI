import { mergeTikiWarehouseQuantities } from './tiki.types';

describe('mergeTikiWarehouseQuantities', () => {
  it('đổi kho nhà bán và giữ kho khác', () => {
    expect(mergeTikiWarehouseQuantities(
      [
        { warehouse_id: 425011, quantity_available: 4 },
        { warehouse_id: 999, quantity_available: 8 },
      ],
      [425011],
      10,
    )).toEqual([
      { warehouse_id: 425011, qty_available: 10 },
      { warehouse_id: 999, qty_available: 8 },
    ]);
  });

  it('chưa có kho nhà bán thì thêm vào, không xóa kho sẵn có', () => {
    expect(mergeTikiWarehouseQuantities([{ warehouse_id: 999, quantity_available: 2 }], [425011], 6)).toEqual([
      { warehouse_id: 999, qty_available: 2 },
      { warehouse_id: 425011, qty_available: 6 },
    ]);
  });

  it('không biết kho nhà bán thì không gửi', () => {
    expect(mergeTikiWarehouseQuantities([{ warehouse_id: 999, quantity_available: 2 }], [], 6)).toBeNull();
  });
});
