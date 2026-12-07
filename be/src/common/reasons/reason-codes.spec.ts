import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { MISMATCH_REASONS, NO_PHOTO_REASONS, isMeaningfulNote, reasonText } from './reason-codes';
import { AdjustStockDto } from '../../modules/warehouse/dto/stock-operations.dto';
import { CreateStockReceiptDto, StockReceiptLineDto } from '../../modules/warehouse/dto/stock-receipt.dto';
import { RestockSkuDto } from '../../modules/warehouse/dto/restock-sku.dto';
import { StockAdjustReason } from '../../modules/warehouse/schemas/inventory-movement.schema';

//!=============================================
// 07/12/2026 (10.5) — lý do chọn từ danh sách; "Khác" phải ghi chú có nghĩa.
//!=============================================
describe('lý do chọn từ danh sách (10.5)', () => {
  const errorsOf = (cls: new () => object, body: Record<string, unknown>): string[] =>
    validateSync(plainToInstance(cls, body)).map((e) => e.property);

  describe('isMeaningfulNote — ≥ 10 ký tự và ≥ 2 từ có ≥ 2 chữ cái', () => {
    it.each([
      ['Thùng bị ướt 5 cái', true],
      ['Hàng ở kho cũ chưa nhập', true],
      ['NCC giao bù tuần sau', true],
      ['.', false],
      ['a b c d e', false],
      ['aaaaaaaaaa', false],
      ['12345 67890', false],
      ['ab cd', false], // đủ 2 từ nhưng chưa đủ 10 ký tự
    ])('"%s" → %s', (note, ok) => {
      expect(isMeaningfulNote(note)).toBe(ok);
    });
  });

  it('reasonText: mã thường → nhãn; "other" → "Khác: <ghi chú>"; không mã → null', () => {
    expect(reasonText(MISMATCH_REASONS, 'supplier_short')).toBe('NCC giao thiếu');
    expect(reasonText(MISMATCH_REASONS, 'damaged_returned', '2 thùng móp')).toBe('Hàng hỏng lúc nhận, đã trả NCC — 2 thùng móp');
    expect(reasonText(NO_PHOTO_REASONS, 'other', 'Chuyển từ file Excel')).toBe('Khác: Chuyển từ file Excel');
    expect(reasonText(MISMATCH_REASONS, undefined)).toBeNull();
  });

  it('dòng phiếu nhập: mã lạ / gõ chữ tự do → lỗi; "other" ghi "." → lỗi; "other" ghi rõ → qua', () => {
    const line = { assignment_id: '66f0aaaaaaaaaaaaaaaaaaaa', quantity: 45 };
    expect(errorsOf(StockReceiptLineDto, { ...line, mismatch_reason_code: 'NCC giao thiếu 5' })).toContain('mismatch_reason_code');
    expect(errorsOf(StockReceiptLineDto, { ...line, mismatch_reason_code: 'other', mismatch_reason_note: '.' })).toContain('mismatch_reason_code');
    expect(errorsOf(StockReceiptLineDto, { ...line, mismatch_reason_code: 'other' })).toContain('mismatch_reason_code');
    expect(errorsOf(StockReceiptLineDto, { ...line, mismatch_reason_code: 'other', mismatch_reason_note: 'Thùng bị ướt 5 cái' })).toEqual([]);
    expect(errorsOf(StockReceiptLineDto, { ...line, mismatch_reason_code: 'supplier_short' })).toEqual([]);
  });

  it('phiếu khớp một phần + nhập không ảnh: cùng luật', () => {
    expect(errorsOf(CreateStockReceiptDto, { lines: [], partial_reason_code: 'other', partial_reason_note: 'a b c d e' })).toContain('partial_reason_code');
    expect(errorsOf(CreateStockReceiptDto, { lines: [], partial_reason_code: 'ai_missed_line' })).not.toContain('partial_reason_code');
    expect(errorsOf(RestockSkuDto, { quantity: 5, no_photo_reason_code: 'other', no_photo_reason_note: 'aaaaaaaaaa' })).toContain('no_photo_reason_code');
    expect(errorsOf(RestockSkuDto, { quantity: 5, no_photo_reason_code: 'opening_stock' })).toEqual([]);
  });

  it('kiểm kê chọn "Khác": ghi chú phải có nghĩa; lý do khác không bắt ghi chú', () => {
    expect(errorsOf(AdjustStockDto, { counted_quantity: 3, reason_code: StockAdjustReason.OTHER, note: '.' })).toContain('reason_code');
    expect(errorsOf(AdjustStockDto, { counted_quantity: 3, reason_code: StockAdjustReason.OTHER, note: 'Hàng ở kho cũ chưa nhập' })).toEqual([]);
    expect(errorsOf(AdjustStockDto, { counted_quantity: 3, reason_code: StockAdjustReason.DAMAGED })).toEqual([]);
  });
});
