import { Types } from 'mongoose';
import { PackagingStockLedger } from './packaging-stock.ledger';
import { PACKAGING_MATERIAL_ERROR_CODES as E } from './packaging-materials.errors';
import { findMismatches, planStockRows } from '../../../scripts/migrate-packaging-stock-per-warehouse';

// AOFP-373 — tồn vật tư theo kho: trừ ở kho không đủ thì không đổi gì (kể cả tổng);
// không chọn kho chỉ được khi hệ thống có đúng 1 kho.
describe('PackagingStockLedger', () => {
  const wh = new Types.ObjectId();
  let stockModel: { updateOne: jest.Mock };
  let materialModel: { updateOne: jest.Mock };
  let warehouses: Record<string, unknown>[];
  let bagUpdate: jest.Mock;
  let ledger: PackagingStockLedger;
  const session = {} as never;

  beforeEach(() => {
    stockModel = { updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }) };
    materialModel = { updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }) };
    warehouses = [{ _id: wh }];
    bagUpdate = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    const connection = {
      collection: () => ({ find: () => ({ toArray: () => Promise.resolve(warehouses) }), updateOne: bagUpdate }),
    };
    ledger = new PackagingStockLedger(stockModel as never, materialModel as never, connection as never);
  });

  it('take: kho đủ → trừ dòng kho có điều kiện ≥ rồi trừ tổng', async () => {
    await expect(ledger.take(session, wh, 'CTN-003', 'qty_new', 2)).resolves.toBe(true);
    expect(stockModel.updateOne).toHaveBeenCalledWith(
      { warehouse_id: wh, material_code: 'CTN-003', qty_new: { $gte: 2 } }, { $inc: { qty_new: -2 } }, { session },
    );
    expect(materialModel.updateOne).toHaveBeenCalledWith({ code: 'CTN-003', qty_new: { $gte: 2 } }, { $inc: { qty_new: -2 } }, { session });
  });

  it('take: kho không đủ → false, không đụng tổng', async () => {
    stockModel.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(ledger.take(session, wh, 'CTN-003', 'qty_new', 1)).resolves.toBe(false);
    expect(materialModel.updateOne).not.toHaveBeenCalled();
  });

  it('take: tổng nhỏ hơn tồn 1 kho (chưa migrate) → ném lỗi để huỷ transaction', async () => {
    materialModel.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(ledger.take(session, wh, 'CTN-003', 'qty_new', 1)).rejects.toThrow(/lệch/);
  });

  it('put: upsert dòng kho + cộng tổng', async () => {
    await ledger.put(session, wh, 'CTN-003', 'qty_reused', 3);
    expect(stockModel.updateOne).toHaveBeenCalledWith(
      { warehouse_id: wh, material_code: 'CTN-003' }, { $inc: { qty_reused: 3 } }, { session, upsert: true },
    );
    expect(materialModel.updateOne).toHaveBeenCalledWith({ code: 'CTN-003' }, { $inc: { qty_reused: 3 } }, { session });
  });

  it('túi zip: tổng nằm ở packaging_bags.quantity_on_hand, chỉ có ngăn mới', async () => {
    await expect(ledger.take(session, wh, 'ZIP-M', 'qty_new', 2, 'bag')).resolves.toBe(true);
    expect(bagUpdate).toHaveBeenCalledWith({ code: 'ZIP-M', quantity_on_hand: { $gte: 2 } }, { $inc: { quantity_on_hand: -2 } }, { session });
    expect(materialModel.updateOne).not.toHaveBeenCalled();
    await expect(ledger.put(session, wh, 'ZIP-M', 'qty_reused', 1, 'bag')).rejects.toThrow(/ngăn mới/);
  });

  it('resolveWarehouse: không chọn + 1 kho → kho đó; nhiều kho → 400 PKG_WAREHOUSE_REQUIRED', async () => {
    await expect(ledger.resolveWarehouse(null)).resolves.toEqual(wh);
    warehouses = [{ _id: wh }, { _id: new Types.ObjectId() }];
    await expect(ledger.resolveWarehouse(undefined)).rejects.toMatchObject({ errorCode: E.WAREHOUSE_REQUIRED });
    const chosen = new Types.ObjectId();
    await expect(ledger.resolveWarehouse(chosen.toString())).resolves.toEqual(chosen);
  });
});

describe('migrate-packaging-stock-per-warehouse', () => {
  const wh = new Types.ObjectId();
  const materials = [
    { code: 'CTN-001', qty_new: 10, qty_reused: 2, qty_internal: 1 },
    { code: 'CTN-002', qty_new: 4 },
  ];

  it('tạo dòng kho = tổng danh mục cho vật tư chưa có dòng; đã có thì bỏ qua (chạy lại không cộng 2 lần)', () => {
    const rows = planStockRows(materials, new Set(['CTN-002']), wh);
    expect(rows).toEqual([{ material_code: 'CTN-001', warehouse_id: wh, qty_new: 10, qty_reused: 2, qty_internal: 1 }]);
  });

  it('kiểm tổng: tổng danh mục phải bằng tổng các dòng theo kho', () => {
    const rows = [...planStockRows(materials, new Set(), wh)];
    expect(findMismatches(materials, rows)).toEqual([]);
    expect(findMismatches(materials, [{ material_code: 'CTN-001', qty_new: 10, qty_reused: 2, qty_internal: 1 }])).toEqual(['CTN-002']);
  });
});
