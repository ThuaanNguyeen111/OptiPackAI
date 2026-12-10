import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';

//!=============================================
// 08/11/2026 — chống ghi trùng cho thao tác kho từ app mobile (hàng đợi ngoại tuyến gửi lại).
// Cùng client_event_id → trả kết quả cũ, không cộng/trừ tồn và không ghi sổ cái lần 2.
// Cùng mã nhưng khác thao tác → 409 WH_CLIENT_EVENT_REUSED.
//!=============================================
describe('WarehouseService — client_event_id (chuyển ô, nhập thêm)', () => {
  const warehouseId = new Types.ObjectId();
  const assignmentId = new Types.ObjectId();
  const destAssignmentId = new Types.ObjectId();
  const srcBin = new Types.ObjectId();
  const dstBin = new Types.ObjectId();
  const assignment = (qty: number, id = assignmentId, bin = srcBin): Record<string, unknown> => ({
    _id: id, warehouse_id: warehouseId, bin_location_id: bin, platform: 'lazada', shop_id: 's1', seller_sku: 'SKU-1', quantity_on_hand: qty,
  });

  let assignmentModel: { findOne: jest.Mock; findOneAndUpdate: jest.Mock; aggregate: jest.Mock; find: jest.Mock };
  let binModel: { findById: jest.Mock };
  let movementModel: { create: jest.Mock; findOne: jest.Mock };
  let service: WarehouseService;

  beforeEach(() => {
    assignmentModel = { findOne: jest.fn(), findOneAndUpdate: jest.fn(), aggregate: jest.fn().mockResolvedValue([]), find: jest.fn(() => ({ select: () => ({ session: () => ({ lean: () => Promise.resolve([]) }) }) })) }; // AOFP-368
    binModel = { findById: jest.fn() };
    movementModel = { create: jest.fn().mockResolvedValue([{}]), findOne: jest.fn().mockResolvedValue(null) };
    const warehouseModel = { findById: jest.fn().mockResolvedValue({ _id: warehouseId, warehouse_code: 'WH', is_active: true }) };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new WarehouseService(
      warehouseModel as never, { find: () => ({ select: () => ({ lean: () => Promise.resolve([]) }) }) } as never /* 10/12/2026 — chưa có khu dự trữ */, binModel as never, assignmentModel as never, {} as never, {} as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never, {} as never, movementModel as never,
      { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) } as never,
    );
  });

  const created = (i = 0): Record<string, unknown> => (movementModel.create.mock.calls[i] as [[Record<string, unknown>]])[0][0];

  it('chuyển ô gửi lại cùng mã → trả nguồn + đích của lần đã chuyển, không chuyển lần 2', async () => {
    movementModel.findOne
      .mockResolvedValueOnce({ type: 'transfer_out', assignment_id: assignmentId, ref_id: 't-1' })
      .mockResolvedValueOnce({ type: 'transfer_in', assignment_id: destAssignmentId, ref_id: 't-1' });
    assignmentModel.findOne
      .mockResolvedValueOnce(assignment(6))
      .mockResolvedValueOnce(assignment(4, destAssignmentId, dstBin));
    const { from, to } = await service.transferStock(warehouseId.toString(), assignmentId.toString(), { to_bin_location_id: dstBin.toString(), quantity: 4, client_event_id: 'evt-2' }, 'u1');
    expect(from).toMatchObject({ quantity_on_hand: 6 });
    expect(to).toMatchObject({ _id: destAssignmentId, quantity_on_hand: 4 });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(movementModel.create).not.toHaveBeenCalled();
  });

  it('chuyển ô có mã → chỉ dòng transfer_out mang mã', async () => {
    assignmentModel.findOne.mockResolvedValue(assignment(10));
    binModel.findById.mockResolvedValue({ _id: dstBin, warehouse_id: warehouseId, bin_code: 'D', capacity: 1000 /* 10.15: ô phải có sức chứa */ });
    assignmentModel.findOneAndUpdate
      .mockResolvedValueOnce(assignment(6))
      .mockResolvedValueOnce(assignment(4, destAssignmentId, dstBin));
    await service.transferStock(warehouseId.toString(), assignmentId.toString(), { to_bin_location_id: dstBin.toString(), quantity: 4, client_event_id: 'evt-3' }, 'u1');
    expect(created(0)).toMatchObject({ type: 'transfer_out', client_event_id: 'evt-3' });
    expect(created(1)).toMatchObject({ type: 'transfer_in', client_event_id: null });
  });

  it('cùng mã đã dùng cho thao tác khác → 409 WH_CLIENT_EVENT_REUSED', async () => {
    movementModel.findOne.mockResolvedValue({ type: 'receive', assignment_id: assignmentId });
    await expect(service.transferStock(warehouseId.toString(), assignmentId.toString(), { to_bin_location_id: dstBin.toString(), quantity: 1, client_event_id: 'evt-1' }, 'u1'))
      .rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.CLIENT_EVENT_REUSED });
  });

  // AOFP-328 (Q3) — nhập thêm là cộng tồn từ NCC: bắt ảnh phiếu; chỉ ADMIN nhập không ảnh và phải ghi lý do.
  it('nhân viên kho nhập thêm không ảnh phiếu → 400 WH_RECEIPT_PHOTO_REQUIRED, không cộng tồn', async () => {
    await expect(service.restockSku(warehouseId.toString(), assignmentId.toString(), 5, false, 'u1', {}))
      .rejects.toMatchObject({ errorCode: 'WH_RECEIPT_PHOTO_REQUIRED' });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('Admin nhập thêm không ảnh mà không ghi lý do → 400 WH_NO_PHOTO_REASON_REQUIRED', async () => {
    await expect(service.restockSku(warehouseId.toString(), assignmentId.toString(), 5, false, 'u1', { isAdmin: true, noPhotoReason: '  ' }))
      .rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.NO_PHOTO_REASON_REQUIRED });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('nhập thêm vào ô đã tắt → 409 WH_BIN_INACTIVE, không cộng tồn', async () => {
    assignmentModel.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(assignment(5)) });
    binModel.findById.mockReturnValue({ lean: jest.fn().mockResolvedValue({ _id: srcBin, bin_code: 'A-01', is_active: false, capacity: 1000 /* 10.15: ô phải có sức chứa */ }) });
    await expect(service.restockSku(warehouseId.toString(), assignmentId.toString(), 5, false, 'u1', { photoUrls: ['https://res.cloudinary.com/x/receipts/a.jpg'] }))
      .rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_INACTIVE });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('nhập thêm gửi lại cùng mã → không cộng tồn lần 2', async () => {
    movementModel.findOne.mockResolvedValue({ type: 'receive', assignment_id: assignmentId });
    assignmentModel.findOne.mockResolvedValue(assignment(60));
    const doc = await service.restockSku(warehouseId.toString(), assignmentId.toString(), 50, false, 'u1', { clientEventId: 'evt-4' });
    expect(doc).toMatchObject({ quantity_on_hand: 60 });
    expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
