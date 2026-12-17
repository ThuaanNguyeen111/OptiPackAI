/**
 * Lý do chọn từ danh sách (BE AOFP-430 — `be/src/common/reasons/reason-codes.ts`).
 * Chọn "Khác" thì ghi chú phải có nghĩa; sửa danh sách ở BE thì sửa cả đây.
 */
export type ReasonOption = { value: string; vi: string; en: string }

const OTHER: ReasonOption = { value: 'other', vi: 'Khác', en: 'Other' }

/** Số nhập khác số trên phiếu NCC. */
export const MISMATCH_REASONS: ReasonOption[] = [
  { value: 'supplier_short', vi: 'NCC giao thiếu', en: 'Supplier short' },
  { value: 'supplier_over', vi: 'NCC giao dư', en: 'Supplier over' },
  { value: 'damaged_returned', vi: 'Hàng hỏng lúc nhận, đã trả NCC', en: 'Damaged, returned to supplier' },
  { value: 'slip_wrong', vi: 'Phiếu NCC ghi sai', en: 'Slip is wrong' },
  { value: 'ai_misread_quantity', vi: 'AI đọc sai số trên phiếu', en: 'AI misread the quantity' },
  OTHER,
]

/** Từ chối cả lô khi hàng giao không khớp phiếu (BE AOFP-553). */
export const REJECT_LOT_REASONS: ReasonOption[] = [
  { value: 'count_short', vi: 'Giao thiếu so với phiếu', en: 'Short against the slip' },
  { value: 'count_over', vi: 'Giao dư so với phiếu', en: 'Over against the slip' },
  { value: 'wrong_items', vi: 'Giao sai mã hàng', en: 'Wrong items' },
  { value: 'wrong_lot', vi: 'Sai lô hàng', en: 'Wrong lot' },
  { value: 'damaged', vi: 'Hàng hỏng, không đạt', en: 'Damaged, not acceptable' },
  OTHER,
]

/** Phiếu NCC chỉ khớp một phần. */
export const PARTIAL_REASONS: ReasonOption[] = [
  { value: 'supplier_missing_item', vi: 'NCC giao thiếu mã', en: 'Supplier missed an item' },
  { value: 'ai_missed_line', vi: 'AI đọc thiếu dòng', en: 'AI missed a line' },
  { value: 'ai_extra_line', vi: 'AI đọc thừa dòng', en: 'AI added a line' },
  OTHER,
]

/** Admin nhập thêm không có ảnh phiếu. */
export const NO_PHOTO_REASONS: ReasonOption[] = [
  { value: 'opening_stock', vi: 'Nhập tồn đầu kỳ', en: 'Opening stock' },
  { value: 'slip_lost', vi: 'Phiếu NCC bị mất', en: 'Slip lost' },
  OTHER,
]

/** Admin chọn ngày nhập cũ hơn 30 ngày. */
export const BACKDATE_REASONS: ReasonOption[] = [
  { value: 'opening_stock', vi: 'Nhập tồn đầu kỳ', en: 'Opening stock' },
  { value: 'late_entry', vi: 'Nhập bù phiếu cũ', en: 'Late entry' },
  { value: 'slip_date', vi: 'Sửa ngày theo phiếu NCC', en: 'Date from the slip' },
  OTHER,
]

/** Số phiếu gõ khác số AI đọc trên ảnh. */
export const DOCUMENT_NO_MISMATCH_REASONS: ReasonOption[] = [
  { value: 'ai_misread_document_no', vi: 'AI đọc sai số phiếu', en: 'AI misread the number' },
  { value: 'slip_wrong', vi: 'Phiếu NCC ghi sai', en: 'Slip is wrong' },
  OTHER,
]

export type ReasonValue = { code: string; note: string }

export const EMPTY_REASON: ReasonValue = { code: '', note: '' }

/** Cùng luật `isMeaningfulNote` của BE: ≥ 10 ký tự và ≥ 2 từ có ≥ 2 chữ cái. */
export function isMeaningfulNote(value: string): boolean {
  const text = value.trim()
  if (text.length < 10) return false
  return text.split(/\s+/).filter((w) => (w.match(/\p{L}/gu) ?? []).length >= 2).length >= 2
}

export function isReasonComplete(reason: ReasonValue): boolean {
  if (!reason.code) return false
  return reason.code !== 'other' || isMeaningfulNote(reason.note)
}

/** Ghi chú gửi lên BE (bỏ khi trống). */
export function reasonNote(reason: ReasonValue): string | undefined {
  return reason.note.trim() || undefined
}
