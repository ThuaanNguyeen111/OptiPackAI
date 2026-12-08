import { Types } from 'mongoose';
import { PackagingMaterialsService } from './packaging-materials.service';
import { ReceiptOcrService } from '../receipt-ocr/receipt-ocr.service';
import { RECEIPT_OCR_ERROR_CODES } from '../receipt-ocr/receipt-ocr.errors';

function q<T>(value: T): Promise<T> & { session: jest.Mock } {
  return Object.assign(Promise.resolve(value), { session: jest.fn().mockResolvedValue(value) });
}

//!=============================================
// 11/11/2026 — mua vật liệu phải kèm ảnh phiếu NCC; OCR đối chiếu số lượng.
//!=============================================
describe('PackagingMaterialsService.purchase — ảnh phiếu + OCR', () => {
  const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/receipts/hd.jpg';
  const scanId = new Types.ObjectId();
  const scan = {
    _id: scanId, photo_urls: [photo], ai_model: 'groq/vision', supplier: 'Bao Bì SG', document_date: null, created_at: new Date(),
    lines: [{ text: 'Thùng carton M', code: 'BOX-M', quantity: 100, unit: 'cái' }],
  };
  const boxM = { _id: new Types.ObjectId(), code: 'BOX-M', kind: 'box', is_active: true, qty_new: 10, qty_reused: 0 };
  let materialModel: { findOne: jest.Mock; findOneAndUpdate: jest.Mock };
  let movementModel: { create: jest.Mock };
  let notify: jest.Mock;
  let usedDocLookup: jest.Mock;
  let sameSlipLookup: jest.Mock;
  let checkReceiptPhotos: jest.Mock;
  let markReceiptPhotosUsed: jest.Mock;
  let service: PackagingMaterialsService;

  beforeEach(() => {
    materialModel = { findOne: jest.fn().mockReturnValue(q(boxM)), findOneAndUpdate: jest.fn().mockResolvedValue({ ...boxM, qty_new: 108 }) };
    movementModel = { create: jest.fn().mockResolvedValue([{}]) };
    notify = jest.fn().mockResolvedValue({});
    usedDocLookup = jest.fn(() => ({ select: () => ({ lean: () => Promise.resolve(null) }) }));
    sameSlipLookup = jest.fn(() => ({ select: () => ({ lean: () => Promise.resolve([]) }) }));
    checkReceiptPhotos = jest.fn().mockResolvedValue({ suspect: false, similarTo: [] });
    markReceiptPhotosUsed = jest.fn().mockResolvedValue(undefined);
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    const receiptOcr = new ReceiptOcrService(
      { getProvider: jest.fn() } as never,
      { findById: jest.fn(() => ({ lean: () => Promise.resolve(scan) })) } as never,
      { notify } as never,
      { checkReceiptPhotos, markReceiptPhotosUsed } as never,
      { findOne: usedDocLookup, find: sameSlipLookup } as never, // 10.6 — tra số phiếu NCC vật tư đã nhập
    );
    service = new PackagingMaterialsService(
      materialModel as never, movementModel as never, { startSession: jest.fn().mockResolvedValue(session) } as never, undefined, receiptOcr,
    );
  });

  describe('07/12/2026 (10.6) — trần mỗi lần nhập + số phiếu NCC vật tư', () => {
    it('thùng: gõ 10000 (phiếu 100, thừa 2 số 0) → 400 PKG_INTAKE_QUANTITY_TOO_LARGE; 2000 → qua', async () => {
      await expect(service.purchase('BOX-M', { quantity: 10_000, document_photo_urls: [photo] }, 'u1')).rejects.toMatchObject({
        errorCode: RECEIPT_OCR_ERROR_CODES.MATERIAL_QUANTITY_TOO_LARGE, details: { max: 2000 },
      });
      expect(materialModel.findOneAndUpdate).not.toHaveBeenCalled();
      await service.purchase('BOX-M', { quantity: 2000, document_photo_urls: [photo] }, 'u1');
      expect(materialModel.findOneAndUpdate).toHaveBeenCalled();
    });

    it('gõ số phiếu PX-0456 đã nhập tuần trước (cùng NCC) → 409 PKG_SUPPLIER_DOCUMENT_REUSED, không cộng tồn', async () => {
      usedDocLookup.mockReturnValue({ select: () => ({ lean: () => Promise.resolve({ material_code: 'BOX-M', created_at: new Date('2026-11-30T03:00:00Z') }) }) });
      await expect(
        service.purchase('BOX-M', { quantity: 100, document_photo_urls: [photo], supplier: 'Bao Bì SG', supplier_document_no: 'px 0456' }, 'u1'),
      ).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.MATERIAL_DOCUMENT_REUSED, details: { existingMaterialCode: 'BOX-M' } });
      expect(usedDocLookup).toHaveBeenCalledWith({ type: 'purchase', supplier_document_key: 'BAOBISG|PX0456', material_code: 'BOX-M' });
      expect(materialModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('phiếu PX-0456 có thùng M + thùng L: nhập L sau M với CÙNG ảnh và cùng số → được (ảnh của cùng phiếu, mã khác không bị chặn)', async () => {
      sameSlipLookup.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([{ document_photo_urls: [photo] }]) }) });
      await service.purchase('BOX-M', { quantity: 50, document_photo_urls: [photo], supplier: 'Bao Bì SG', supplier_document_no: 'PX-0456' }, 'u1');
      expect(sameSlipLookup).toHaveBeenCalledWith({
        type: 'purchase', supplier_document_key: 'BAOBISG|PX0456', material_code: { $ne: 'BOX-M' }, document_photo_urls: { $in: [photo] },
      });
      expect(checkReceiptPhotos).toHaveBeenCalledWith([]); // ảnh đã dùng cho mã khác của cùng phiếu → không kiểm "ảnh dùng lại"
      expect(markReceiptPhotosUsed).toHaveBeenCalledWith([], expect.anything(), undefined);
      expect(materialModel.findOneAndUpdate).toHaveBeenCalled();
    });

    it('bỏ trống số phiếu → vẫn lưu, không tra trùng; có số mới → lưu kèm số + khoá', async () => {
      await service.purchase('BOX-M', { quantity: 100, document_photo_urls: [photo] }, 'u1');
      expect(usedDocLookup).not.toHaveBeenCalled();
      await service.purchase('BOX-M', { quantity: 100, document_photo_urls: [photo], supplier: 'Bao Bì SG', supplier_document_no: 'PX-0457' }, 'u1');
      const [[move]] = movementModel.create.mock.calls[1] as [[Record<string, unknown>]];
      expect(move).toMatchObject({ supplier_document_no: 'PX-0457', supplier_document_key: 'BAOBISG|PX0457' });
    });
  });

  it('không kèm ảnh phiếu → PKG_PURCHASE_PHOTO_REQUIRED, không cộng tồn', async () => {
    await expect(service.purchase('BOX-M', { quantity: 100 }, 'u1')).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.PURCHASE_PHOTO_REQUIRED });
    expect(materialModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('phiếu ghi 100, nhập 98 có lý do → cộng 98, sổ ghi ảnh + số OCR + lý do, báo lệch', async () => {
    await service.purchase(
      'BOX-M',
      { quantity: 98, document_photo_urls: [photo], ocr_scan_id: scanId.toString(), ocr_line_index: 0, mismatch_reason_code: 'damaged_returned', mismatch_reason_note: '2 thùng móp' },
      'u1',
    );
    expect(materialModel.findOneAndUpdate).toHaveBeenCalledWith({ _id: boxM._id }, { $inc: { qty_new: 98 } }, expect.anything());
    const [[move]] = movementModel.create.mock.calls[0] as [[Record<string, unknown>]];
    expect(move).toMatchObject({
      type: 'purchase', delta: 98, document_photo_urls: [photo], supplier: 'Bao Bì SG', ocr_status: 'mismatch',
      ocr_scan_id: scanId, ocr_text: 'Thùng carton M', ocr_quantity: 100, mismatch_reason: 'Hàng hỏng lúc nhận, đã trả NCC — 2 thùng móp',
    });
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('lệch không lý do → WH_RECEIPT_MISMATCH_REASON_REQUIRED; không đọc phiếu → "not_checked"', async () => {
    await expect(
      service.purchase('BOX-M', { quantity: 98, document_photo_urls: [photo], ocr_scan_id: scanId.toString(), ocr_line_index: 0 }, 'u1'),
    ).rejects.toMatchObject({ errorCode: RECEIPT_OCR_ERROR_CODES.MISMATCH_REASON_REQUIRED });
    await service.purchase('BOX-M', { quantity: 5, document_photo_urls: [photo] }, 'u1');
    const [[move]] = movementModel.create.mock.calls[0] as [[Record<string, unknown>]];
    expect(move).toMatchObject({ ocr_status: 'not_checked', ocr_quantity: null });
    expect(notify).not.toHaveBeenCalled();
  });
});
