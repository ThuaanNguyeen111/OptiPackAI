import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';

//!=============================================
// 09/12/2026 — phiếu "Chưa xác minh ảnh": Duyệt / Yêu cầu chụp lại ảnh / Huỷ phiếu (Admin + Store Owner).
// Huỷ chỉ khi chưa có sản phẩm nào của phiếu rời ô; đang giữ cho đơn mà chưa lấy vẫn huỷ được.
//!=============================================
describe('WarehouseService — xử lý phiếu nhập chưa xác minh ảnh', () => {
  const warehouseId = new Types.ObjectId();
  const assignmentId = new Types.ObjectId();
  const lotId = new Types.ObjectId();
  const receiptId = new Types.ObjectId();

  let receipt: Record<string, unknown>;
  let lot: { _id: Types.ObjectId; lot_code: string; received_at: Date; quantity_received: number; quantity_remaining: number };
  let assignment: Record<string, unknown>;
  let movements: Record<string, unknown>[];
  let notify: jest.Mock;
  let rebalance: jest.Mock;
  let releasePhotos: jest.Mock;
  let markPhotosUsed: jest.Mock;
  let service: WarehouseService;

  beforeEach(() => {
    receipt = {
      _id: receiptId,
      receipt_code: 'PN-261209-001',
      warehouse_id: warehouseId,
      created_by: 'staff-lan',
      status: 'active',
      reviewed_at: null,
      retake_requested_at: null,
      document_photo_urls: ['https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/old.jpg'],
      lines: [{ assignment_id: assignmentId, bin_location_id: new Types.ObjectId(), lot_id: lotId, platform: 'lazada', shop_id: 's1', seller_sku: 'QUAN-32', master_sku: 'QUAN-32', quantity: 500 }],
    };
    lot = { _id: lotId, lot_code: 'LOT-261209-AB', received_at: new Date(), quantity_received: 500, quantity_remaining: 500 };
    assignment = { _id: assignmentId, warehouse_id: warehouseId, bin_location_id: new Types.ObjectId(), platform: 'lazada', shop_id: 's1', seller_sku: 'QUAN-32', master_sku: 'QUAN-32', quantity_on_hand: 520 };
    movements = [];
    notify = jest.fn().mockResolvedValue({});
    rebalance = jest.fn().mockResolvedValue([{ groupId: 'g1', groupCode: 'NG-01', sku: 'QUAN-32', needed: 30, reserved: 20, shortage: 10 }]);
    releasePhotos = jest.fn().mockResolvedValue(undefined);
    markPhotosUsed = jest.fn().mockResolvedValue(undefined);

    const receiptModel = {
      findOne: jest.fn(() => Promise.resolve({ ...receipt })),
      findOneAndUpdate: jest.fn((_f: unknown, u: { $set: Record<string, unknown>; $push?: { previous_photo_urls: { $each: string[] } } }) => {
        receipt = { ...receipt, ...u.$set };
        if (u.$push) receipt.previous_photo_urls = u.$push.previous_photo_urls.$each;
        return Promise.resolve({ ...receipt });
      }),
    };
    const lotModel = {
      find: jest.fn(() => ({ lean: () => Promise.resolve([{ ...lot }]) })),
      findOneAndUpdate: jest.fn((f: { quantity_remaining: number }, u: { $set: { quantity_remaining: number } }) => {
        if (lot.quantity_remaining !== f.quantity_remaining) return Promise.resolve(null);
        const before = { ...lot };
        lot.quantity_remaining = u.$set.quantity_remaining;
        return Promise.resolve(before);
      }),
    };
    const assignmentModel = {
      findOneAndUpdate: jest.fn((f: { quantity_on_hand: { $gte: number } }, u: { $inc: { quantity_on_hand: number } }) => {
        if ((assignment.quantity_on_hand as number) < f.quantity_on_hand.$gte) return Promise.resolve(null);
        const before = { ...assignment };
        assignment.quantity_on_hand = (assignment.quantity_on_hand as number) + u.$inc.quantity_on_hand;
        return Promise.resolve(before);
      }),
    };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<unknown>) => fn()), endSession: jest.fn() };
    service = new WarehouseService(
      {} as never,
      {} as never,
      {} as never,
      assignmentModel as never,
      {} as never,
      {} as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never,
      {} as never,
      { create: jest.fn((d: Record<string, unknown>[]) => { movements.push(...d); return Promise.resolve(d); }) } as never,
      {} as never,
      lotModel as never,
      receiptModel as never,
      undefined,
      { releasePhotos, markPhotosUsed, checkPhotos: jest.fn().mockResolvedValue({ suspect: false }) } as never,
      { notify } as never,
      { get: jest.fn(() => ({ rebalanceAfterDecrease: rebalance })) } as never,
    );
  });

  const wh = (): string => warehouseId.toString();
  const rid = (): string => receiptId.toString();

  it('chưa xuất cái nào → hiện cả 3 nút (Duyệt / Chụp lại / Huỷ)', async () => {
    await expect(service.receiptActions(wh(), rid())).resolves.toMatchObject({ canApprove: true, canRequestRetake: true, canCancel: true, unitsOut: 0 });
  });

  it('nhập 500 đã bán (lấy) 10 → lô còn 490: không huỷ được, chỉ Duyệt / Chụp lại; gọi huỷ → 409 WH_RECEIPT_STOCK_ALREADY_OUT, tồn giữ nguyên', async () => {
    lot.quantity_remaining = 490;
    await expect(service.receiptActions(wh(), rid())).resolves.toMatchObject({ canApprove: true, canRequestRetake: true, canCancel: false, unitsOut: 10 });
    await expect(service.cancelReceipt(wh(), rid(), 'Ảnh không phải phiếu', 'owner-1')).rejects.toMatchObject({
      errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_STOCK_ALREADY_OUT,
      details: { unitsOut: 10 },
    });
    expect(assignment.quantity_on_hand).toBe(520);
  });

  it('huỷ: trừ đúng 500 của lô, sổ cái receipt_cancel, phiếu cancelled + gỡ khoá số phiếu NCC + ảnh; tính lại giữ chỗ, báo thiếu hàng + báo nhân viên lập lại', async () => {
    const result = await service.cancelReceipt(wh(), rid(), 'Ảnh không phải phiếu', 'owner-1');
    expect(assignment.quantity_on_hand).toBe(20);
    expect(lot.quantity_remaining).toBe(0);
    expect(movements).toEqual([expect.objectContaining({ type: 'receipt_cancel', delta: -500, quantity_before: 520, quantity_after: 20, note: 'Ảnh không phải phiếu', ref_id: rid() })]);
    expect(result).toMatchObject({ status: 'cancelled', cancel_reason: 'Ảnh không phải phiếu', cancelled_by: 'owner-1', supplier_document_key: null });
    expect(releasePhotos).toHaveBeenCalledWith({ kind: 'stock_receipt', ref: rid() }, expect.anything());
    expect(rebalance).toHaveBeenCalledWith(warehouseId, { master: 'QUAN-32', platform: 'lazada', shopId: 's1', sku: 'QUAN-32' });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientRole: UserRole.STORE_OWNER, type: NotificationType.STOCK_SHORTAGE }));
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: 'staff-lan', type: NotificationType.RECEIPT_CANCELLED }));
  });

  it('phiếu đã huỷ → huỷ lại / duyệt → 409 WH_RECEIPT_CANCELLED', async () => {
    receipt.status = 'cancelled';
    await expect(service.cancelReceipt(wh(), rid(), 'Lý do bất kỳ', 'owner-1')).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_CANCELLED });
    await expect(service.approveReceipt(wh(), rid(), 'owner-1')).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_CANCELLED });
  });

  it('yêu cầu chụp lại → báo đích danh nhân viên, tồn không đổi; nhân viên gửi ảnh mới → ảnh cũ vào lịch sử, báo Admin + Store Owner; Duyệt → bỏ cờ', async () => {
    const asked = await service.requestReceiptRetake(wh(), rid(), 'Ảnh mờ', 'owner-1');
    expect(asked).toMatchObject({ retake_note: 'Ảnh mờ', retake_requested_by: 'owner-1' });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: 'staff-lan', type: NotificationType.RECEIPT_RETAKE_REQUESTED }));
    expect(assignment.quantity_on_hand).toBe(520);

    const fresh = ['https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/new.jpg'];
    const resubmitted = await service.resubmitReceiptPhotos(wh(), rid(), fresh, 'staff-lan');
    expect(resubmitted).toMatchObject({ document_photo_urls: fresh, retake_requested_at: null, previous_photo_urls: [expect.stringContaining('old.jpg')] });
    expect(markPhotosUsed).toHaveBeenCalledWith(fresh, { kind: 'stock_receipt', ref: rid() }, expect.anything());
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientRole: UserRole.ADMIN, type: NotificationType.RECEIPT_PHOTO_RESUBMITTED }));

    const approved = await service.approveReceipt(wh(), rid(), 'owner-1');
    expect(approved).toMatchObject({ reviewed_by: 'owner-1' });
  });

  it('gửi ảnh mới khi chưa ai yêu cầu chụp lại → 409 WH_RECEIPT_RETAKE_NOT_REQUESTED', async () => {
    await expect(service.resubmitReceiptPhotos(wh(), rid(), ['https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/x.jpg'], 'staff-lan')).rejects.toMatchObject({
      errorCode: WAREHOUSE_ERROR_CODES.RECEIPT_RETAKE_NOT_REQUESTED,
    });
  });
});
