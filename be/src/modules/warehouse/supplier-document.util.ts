/**
 * 06/12/2026 — SỐ PHIẾU NCC chống nhập khống.
 * Ảnh phiếu chỉ chặn được dùng lại đúng file/URL; chụp lại tờ phiếu cũ ở nền khác thì lọt.
 * Số phiếu (in sẵn trên tờ phiếu) thì không đổi theo cách chụp → 1 tờ phiếu chỉ nhập được 1 lần.
 */

/** Bỏ dấu tiếng Việt, khoảng trắng và ký tự ngăn cách, chữ HOA: "Px-000 123" = "PX000123". */
export function normalizeDocumentToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** Khoá chống trùng = NCC + số phiếu. Không có số phiếu → null (không ràng buộc). */
export function supplierDocumentKey(supplier: string | null | undefined, documentNo: string | null | undefined): string | null {
  const no = documentNo ? normalizeDocumentToken(documentNo) : '';
  if (!no) return null;
  return `${normalizeDocumentToken(supplier ?? '')}|${no}`;
}

export interface ResolvedSupplierDocument {
  /** Số phiếu lưu vào phiếu nhập (nhân viên nhập; bỏ trống thì số AI đọc). */
  documentNo: string | null;
  key: string | null;
  /** Không có số phiếu → vẫn lưu, gắn cờ. */
  missing: boolean;
  /** Nhân viên nhập số khác số AI đọc trên ảnh. */
  mismatch: boolean;
}

/** 07/12/2026 (10.4 c) — số phiếu dưới 3 ký tự (sau khi bỏ dấu cách, gạch…) coi như KHÔNG có số: "1", "12" → null. */
export const MIN_DOCUMENT_NO_LENGTH = 3;
function usableDocumentNo(value: string | null | undefined): string | null {
  const t = value?.trim() ?? '';
  return normalizeDocumentToken(t).length >= MIN_DOCUMENT_NO_LENGTH ? t : null;
}

export function resolveSupplierDocument(
  typed: string | null | undefined,
  ocrDocumentNo: string | null | undefined,
  supplier: string | null | undefined,
): ResolvedSupplierDocument {
  const typedNo = usableDocumentNo(typed);
  const ocrNo = usableDocumentNo(ocrDocumentNo);
  const documentNo = typedNo ?? ocrNo;
  const key = supplierDocumentKey(supplier, documentNo);
  const mismatch = typedNo !== null && ocrNo !== null && normalizeDocumentToken(typedNo) !== normalizeDocumentToken(ocrNo);
  return { documentNo, key, missing: key === null, mismatch };
}
