import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { StockAdjustReason } from './schemas/inventory-movement.schema';
import { AdjustStockDto } from './dto/stock-operations.dto';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';

//!=============================================
// 07/12/2026 (10.1, bản nhẹ) — kiểm kê: trần 10.000, tăng phải qua luật sức chứa,
// lý do khớp chiều lệch, tăng thì báo Store Owner. Ví dụ ô A-01-01 sức chứa 10, đang 5.
//!=============================================
describe('WarehouseService — kiểm kê bản nhẹ (10.1)', () => {
  const warehouseId = new Types.ObjectId();
  const assignmentId = new Types.ObjectId();
  const binId = new Types.ObjectId();
  const row = (qty: number): Record<string, unknown> => ({
    _id: assignmentId, warehouse_id: warehouseId, bin_location_id: binId, platform: 'lazada', shop_id: 's1', seller_sku: 'AO-TRANG', master_sku: null, quantity_on_hand: qty,
  });
  let onHand: number;
  let assignmentModel: { findOne: jest.Mock; findOneAndUpdate: jest.Mock; aggregate: jest.Mock };
  let notify: jest.Mock;
  let rebalanceAfterDecrease: jest.Mock;
  let service: WarehouseService;

  beforeEach(() => {
    onHand = 5;
    assignmentModel = {
      findOne: jest.fn(() => Promise.resolve(row(onHand))),
      findOneAndUpdate: jest.fn((_f: unknown, u: { $set: { quantity_on_hand: number } }) => Promise.resolve(row(u.$set.quantity_on_hand))),
      aggregate: jest.fn(() => Promise.resolve([{ total: onHand }])),
    };
    notify = jest.fn().mockResolvedValue({});
    rebalanceAfterDecrease = jest.fn().mockResolvedValue([]);
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new WarehouseService(
      { findById: jest.fn().mockResolvedValue({ _id: warehouseId, warehouse_code: 'WH', is_active: true }) } as never,
      {} as never,
      { findById: jest.fn().mockResolvedValue({ _id: binId, bin_code: 'A-01-01', capacity: 10 }) } as never,
      assignmentModel as never,
      {} as never, {} as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never,
      {} as never,
      { create: jest.fn().mockResolvedValue([{}]) } as never,
      { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) } as never,
      undefined, undefined, undefined, undefined,
      { notify } as never,
      { rebalanceAfterDecrease } as never, // 10.2
    );
  });

  const adjust = (counted: number, reason: StockAdjustReason, force?: boolean): Promise<unknown> =>
    service.adjustStock(warehouseId.toString(), assignmentId.toString(), { counted_quantity: counted, reason_code: reason, force }, 'u1', 'lan@kho.vn');

  it('gõ 1000000 → lỗi ngay "Số đếm tối đa 10.000" (kiểm ở DTO, chưa đọc tồn)', () => {
    const errors = validateSync(plainToInstance(AdjustStockDto, { counted_quantity: 1_000_000, reason_code: 'found' }));
    expect(errors.map((e) => e.property)).toContain('counted_quantity');
    expect(validateSync(plainToInstance(AdjustStockDto, { counted_quantity: 10_000, reason_code: 'found' }))).toEqual([]);
  });

  it('sửa 07/12 chiều — gõ 14 (quá 13 = 10 + 30%): KHÔNG chặn cứng; chưa xác nhận → hỏi, xác nhận → lưu 14 + báo vượt sức chứa', async () => {
    await expect(adjust(14, StockAdjustReason.FOUND)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY, details: { capacity: 10, after: 14 } });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    await adjust(14, StockAdjustReason.FOUND, true);
    expect(assignmentModel.findOneAndUpdate).toHaveBeenCalledWith(expect.anything(), { $set: { quantity_on_hand: 14 } }, expect.anything());
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({
      recipientRole: UserRole.STORE_OWNER,
      type: NotificationType.BIN_OVER_CAPACITY,
      title: 'Ô A-01-01 vượt sức chứa sau kiểm kê (14/10)',
    }));
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientRole: UserRole.ADMIN, type: NotificationType.BIN_OVER_CAPACITY }));
  });

  it('gõ 12 chưa xác nhận → 409 WH_BIN_OVER_CAPACITY (hỏi); xác nhận force → tồn 12 + báo vượt sức chứa; tăng 7 (≤ 50) không báo "tăng" ngay', async () => {
    await expect(adjust(12, StockAdjustReason.FOUND)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY });
    await adjust(12, StockAdjustReason.FOUND, true);
    expect(assignmentModel.findOneAndUpdate).toHaveBeenCalledWith(expect.anything(), { $set: { quantity_on_hand: 12 } }, expect.anything());
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.BIN_OVER_CAPACITY }));
    expect(notify).not.toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.STOCK_COUNT_INCREASED }));
  });

  it('tăng nhiều (5 → 60, +55 > 50) → báo Store Owner NGAY, kèm người làm', async () => {
    await adjust(60, StockAdjustReason.FOUND, true);
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({
      recipientRole: UserRole.STORE_OWNER,
      type: NotificationType.STOCK_COUNT_INCREASED,
      title: 'Ô A-01-01 kiểm kê tăng 5 → 60',
      message: expect.stringContaining('lan@kho.vn') as string,
    }));
  });

  it('chọn "Hư" mà gõ 50 (lớn hơn tồn 5) → 400 WH_ADJUST_REASON_DIRECTION', async () => {
    await expect(adjust(50, StockAdjustReason.DAMAGED)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.ADJUST_REASON_DIRECTION, details: { current: 5, counted: 50 } });
    await expect(adjust(5, StockAdjustReason.LOST)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.ADJUST_REASON_DIRECTION });
    await expect(adjust(3, StockAdjustReason.FOUND)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.ADJUST_REASON_DIRECTION });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('gõ 3, chọn "Hư" → lưu như cũ, không kiểm sức chứa, không báo "tăng"', async () => {
    await adjust(3, StockAdjustReason.DAMAGED);
    expect(assignmentModel.findOneAndUpdate).toHaveBeenCalledWith(expect.anything(), { $set: { quantity_on_hand: 3 } }, expect.anything());
    expect(notify).not.toHaveBeenCalled();
  });

  it('10.2 — kiểm kê giảm 5 → 2 làm 2 nhóm thiếu → 1 thông báo Store Owner liệt kê nhóm thiếu', async () => {
    rebalanceAfterDecrease.mockResolvedValue([
      { groupId: new Types.ObjectId().toString(), groupCode: 'G1', sku: 'AO-TRANG', needed: 3, reserved: 2, shortage: 1 },
      { groupId: new Types.ObjectId().toString(), groupCode: 'G2', sku: 'AO-TRANG', needed: 4, reserved: 0, shortage: 4 },
    ]);
    await adjust(2, StockAdjustReason.DAMAGED);
    expect(rebalanceAfterDecrease).toHaveBeenCalledWith(warehouseId, { master: null, platform: 'lazada', shopId: 's1', sku: 'AO-TRANG' });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({
      type: NotificationType.STOCK_SHORTAGE,
      title: 'Ô A-01-01 kiểm kê giảm 5 → 2: 2 nhóm đơn thiếu hàng',
      message: expect.stringContaining('G1 thiếu 1, G2 thiếu 4') as string,
    }));
  });

  it('10.2 — kiểm kê giảm mà tổng kho vẫn đủ → không báo', async () => {
    await adjust(4, StockAdjustReason.LOST);
    expect(rebalanceAfterDecrease).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it('"Đếm lại" tăng ít trong sức chứa (5 → 8) → lưu, không báo ngay (gộp vào tổng 18:00)', async () => {
    await adjust(8, StockAdjustReason.COUNT_CORRECTION);
    expect(assignmentModel.findOneAndUpdate).toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});
