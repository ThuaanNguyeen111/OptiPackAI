import type { ReceiptEvidencePayload, ReceiptScan } from '../../api/receipt-evidence.api'
import { EMPTY_REASON, isReasonComplete, reasonNote, type ReasonValue } from '../../lib/reason-codes'

/**
 * 11/11/2026 — Ảnh phiếu nhà cung cấp (bắt buộc) + AI đọc phiếu để đối chiếu số lượng.
 * Luồng: chọn/chụp ảnh → tải lên → AI đọc → tự chọn dòng phiếu khớp mã → so số đã đếm.
 * Lệch không chặn nhưng phải chọn lý do. AI lỗi → vẫn lưu được, phiếu "chưa đối chiếu".
 */
export type ReceiptEvidenceState = {
  photoUrls: string[]
  scan: ReceiptScan | null
  ocrLineIndex: number | null
  mismatchReason: ReasonValue
  ocrError: string | null
  /** Mã lỗi BE của lần đọc gần nhất (VD `WH_RECEIPT_OCR_UNAVAILABLE` = chưa cấu hình AI). */
  ocrErrorCode?: string | null
  /** Mã lần AI đọc lỗi — gửi kèm khi lưu phiếu nhập kho nhập tay. */
  ocrAttemptId?: string | null
  /** Đang tải ảnh hoặc AI đang đọc — chưa cho lưu, kẻo phiếu không được đối chiếu. */
  pending?: boolean
}

export const EMPTY_RECEIPT_EVIDENCE: ReceiptEvidenceState = {
  photoUrls: [],
  scan: null,
  ocrLineIndex: null,
  mismatchReason: EMPTY_REASON,
  ocrError: null,
}

/** Một tờ phiếu = 1 ảnh. Nhiều tờ (NCC / số phiếu khác) = nhiều phiếu trên màn, không phải nhiều mặt. */
export const MAX_PHOTOS = 1
export const MAX_LIBRARY_PICK = 5

export function normalizeCode(value: string | null | undefined): string {
  return (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Dòng phiếu ứng với mã đang nhập: trùng mã in trên phiếu, hoặc phiếu chỉ có 1 dòng. */
export function guessLine(scan: ReceiptScan, itemCodes: string[]): number | null {
  const codes = itemCodes.map(normalizeCode).filter(Boolean)
  const hit = scan.lines.find((l) => {
    const code = normalizeCode(l.code)
    return code !== '' && codes.includes(code)
  })
  if (hit) return hit.index
  return scan.lines.length === 1 ? (scan.lines[0]?.index ?? null) : null
}

/** Hai lần đọc ra cùng nội dung (bỏ qua mã lần đọc). */
export function sameReading(a: ReceiptScan, b: ReceiptScan): boolean {
  const brief = (s: ReceiptScan) =>
    JSON.stringify([s.supplier, s.documentNo, s.documentDate, s.lotCode, s.lines.map((l) => [l.text, l.code, l.quantity, l.unitPriceVnd])])
  return brief(a) === brief(b)
}

export function selectedLine(ev: ReceiptEvidenceState) {
  if (!ev.scan || ev.ocrLineIndex === null) return null
  return ev.scan.lines.find((l) => l.index === ev.ocrLineIndex) ?? null
}

/** Lý do chưa lưu được (null = lưu được). */
export function receiptEvidenceProblem(ev: ReceiptEvidenceState, quantity: number, vi: boolean): string | null {
  if (ev.photoUrls.length === 0) {
    return vi ? 'Tải ảnh phiếu của nhà cung cấp trước khi lưu.' : 'Upload the supplier slip photo first.'
  }
  if (ev.pending) {
    return vi ? 'Chờ AI đọc xong phiếu.' : 'Wait until the slip has been read.'
  }
  if (quantity < 1) {
    return vi ? 'Nhập số lượng đếm được.' : 'Enter the counted quantity.'
  }
  const line = selectedLine(ev)
  if (line && line.quantity !== quantity && !isReasonComplete(ev.mismatchReason)) {
    return vi ? 'Số nhập khác số trên phiếu — chọn lý do lệch.' : 'Quantity differs from the slip — choose a reason.'
  }
  return null
}

export function receiptEvidencePayload(ev: ReceiptEvidenceState): ReceiptEvidencePayload {
  const line = selectedLine(ev)
  const code = line ? ev.mismatchReason.code : ''
  return {
    document_photo_urls: ev.photoUrls,
    ocr_scan_id: ev.scan && line ? ev.scan.scanId : undefined,
    ocr_line_index: line ? line.index : undefined,
    mismatch_reason_code: code || undefined,
    mismatch_reason_note: code ? reasonNote(ev.mismatchReason) : undefined,
  }
}
