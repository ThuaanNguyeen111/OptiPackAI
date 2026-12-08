import { normalizeDocumentToken, resolveSupplierDocument, supplierDocumentKey } from './supplier-document.util';

describe('supplier-document.util (06/12/2026 — số phiếu NCC)', () => {
  it('chuẩn hoá: bỏ dấu, khoảng trắng, ký tự ngăn cách, chữ HOA', () => {
    expect(normalizeDocumentToken(' px-000 123 ')).toBe('PX000123');
    expect(normalizeDocumentToken('No. 00/45')).toBe('NO0045');
    expect(normalizeDocumentToken('Xưởng Đồng Nai')).toBe('XUONGDONGNAI');
  });

  it('khoá = NCC + số phiếu; không có số → null', () => {
    expect(supplierDocumentKey('Xưởng A', 'PX-1')).toBe('XUONGA|PX1');
    expect(supplierDocumentKey(null, 'PX-1')).toBe('|PX1');
    expect(supplierDocumentKey('Xưởng A', '  ')).toBeNull();
    expect(supplierDocumentKey('Xưởng A', '---')).toBeNull();
  });

  it('nhân viên nhập ưu tiên; bỏ trống lấy số AI đọc; khác nhau → mismatch', () => {
    expect(resolveSupplierDocument(undefined, 'PX-9', 'A')).toEqual({ documentNo: 'PX-9', key: 'A|PX9', missing: false, mismatch: false });
    expect(resolveSupplierDocument('px 9', 'PX-9', 'A')).toMatchObject({ documentNo: 'px 9', mismatch: false });
    expect(resolveSupplierDocument('PX-10', 'PX-9', 'A')).toMatchObject({ documentNo: 'PX-10', mismatch: true });
    expect(resolveSupplierDocument('', null, 'A')).toEqual({ documentNo: null, key: null, missing: true, mismatch: false });
  });
  it('07/12/2026 (10.4 c) — số dưới 3 ký tự coi như không có số', () => {
    expect(resolveSupplierDocument('12', null, 'Xưởng A')).toMatchObject({ documentNo: null, missing: true });
    expect(resolveSupplierDocument(' 1-2 ', 'PX-0456', 'Xưởng A')).toMatchObject({ documentNo: 'PX-0456', mismatch: false });
    expect(resolveSupplierDocument('PX1', null, 'Xưởng A')).toMatchObject({ documentNo: 'PX1', missing: false });
  });
});
