import type { CreateStockReceiptInput } from '../../types/warehouse-admin'
import { isReasonComplete, reasonNote, type ReasonValue } from '../../lib/reason-codes'
import type { ReceiptScan } from '../../api/receipt-evidence.api'
import { guessLine, normalizeCode, type ReceiptEvidenceState } from './receipt-evidence'

/** BE: tối đa 10.000 mỗi dòng, 200 dòng mỗi phiếu. */
export const MAX_LINE_QUANTITY = 10000
export const MAX_LINES = 200
/** Nhân viên chỉ được lùi ngày nhập chừng này; Admin lùi hơn phải chọn lý do. */
export const BACKDATE_LIMIT_DAYS = 30

export type ReceiptLine = {
  key: string
  /** null = ô chưa gán mã này (gợi ý chia ô) → BE tự gán khi lưu phiếu. */
  assignmentId: string | null
  binLocationId: string
  binCode: string
  platform: string
  shopId: string
  sellerSku: string
  /** Đang chứa / sức chứa của ô, để người nhập thấy chỗ trống. */
  onHand: number
  capacity: number | null
  inReserve?: boolean
  quantity: number
  /** Số hệ thống gợi ý khi chia ô — chỉ hiện làm gợi ý, người nhập tự đếm và gõ. */
  suggested?: number
  slipIndex: number | null
  reason: ReasonValue
}

export type ReceiptHeader = {
  receivedAt: string
  backdateReason: ReasonValue
  lotCode: string
  supplier: string
  documentNo: string
  documentNoReason: ReasonValue
  note: string
  partialReason: ReasonValue
}

export const lineSku = (line: { platform: string; shopId: string; sellerSku: string }) =>
  `${line.platform}|${line.shopId}|${line.sellerSku}`

/** Các mã đang nằm trên nhiều dòng (một lô chia ra nhiều ô). */
export function splitSkus(lines: ReceiptLine[]): Set<string> {
  const seen = new Set<string>()
  const many = new Set<string>()
  for (const line of lines) {
    const key = lineSku(line)
    if (seen.has(key)) many.add(key)
    seen.add(key)
  }
  return many
}

/**
 * Tự gắn dòng phiếu theo mã. Mã chia nhiều ô thì không gắn: BE so từng dòng nhập với dòng phiếu,
 * gắn một ô sẽ báo lệch giả. `only` = mã vừa đổi (bỏ trống = mọi dòng).
 */
export function autoLinkSlip(lines: ReceiptLine[], scan: ReceiptScan | null, only?: string): ReceiptLine[] {
  if (!scan) return lines
  const many = splitSkus(lines)
  const touched = (line: ReceiptLine) => only === undefined || lineSku(line) === only
  const cleared = lines.map((line) => (touched(line) && many.has(lineSku(line)) ? { ...line, slipIndex: null } : line))
  const used = new Set(cleared.map((line) => line.slipIndex).filter((i): i is number => i !== null))
  return cleared.map((line) => {
    if (!touched(line) || line.slipIndex !== null || many.has(lineSku(line))) return line
    const guess = guessLine(scan, [line.sellerSku])
    if (guess === null || used.has(guess)) return line
    // Dòng không in mã chỉ gắn khi phiếu và màn hình đều có một dòng.
    const code = normalizeCode(scan.lines.find((l) => l.index === guess)?.code)
    if (code ? code !== normalizeCode(line.sellerSku) : cleared.length !== 1) return line
    used.add(guess)
    return { ...line, slipIndex: guess }
  })
}

/** Bỏ dấu, khoảng trắng, ký tự ngăn cách — cùng cách BE so số phiếu. */
export function documentToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

/** Số gõ tay khác số AI đọc trên ảnh (số dưới 3 ký tự coi như không có). */
export function documentNoDiffers(typed: string, scanned: string | null | undefined): boolean {
  const a = documentToken(typed)
  const b = documentToken(scanned ?? '')
  return a.length >= 3 && b.length >= 3 && a !== b
}

export function isBackdated(receivedAt: string, now: Date = new Date()): boolean {
  if (!receivedAt) return false
  const at = new Date(receivedAt)
  if (Number.isNaN(at.getTime())) return false
  const cutoff = new Date(now)
  cutoff.setHours(0, 0, 0, 0)
  cutoff.setDate(cutoff.getDate() - BACKDATE_LIMIT_DAYS)
  return at < cutoff
}

export function slipQuantity(ev: ReceiptEvidenceState, index: number | null): number | null {
  if (index === null) return null
  return ev.scan?.lines.find((l) => l.index === index)?.quantity ?? null
}

export function isMismatch(ev: ReceiptEvidenceState, line: ReceiptLine): boolean {
  const slip = slipQuantity(ev, line.slipIndex)
  return slip !== null && line.quantity > 0 && slip !== line.quantity
}

/** Phiếu NCC còn dòng chưa gắn, hoặc có dòng nhập không gắn dòng phiếu. */
export function partialInfo(ev: ReceiptEvidenceState, lines: ReceiptLine[]) {
  if (!ev.scan || ev.scan.lines.length === 0 || lines.length === 0) return { extra: 0, unlinked: 0 }
  const used = new Set(lines.map((l) => l.slipIndex).filter((i): i is number => i !== null))
  return {
    extra: ev.scan.lines.filter((l) => !used.has(l.index)).length,
    unlinked: lines.filter((l) => l.slipIndex === null).length,
  }
}

/** Những thứ còn thiếu để lưu được (rỗng = lưu được). */
export function receiptProblems(
  ev: ReceiptEvidenceState,
  header: ReceiptHeader,
  lines: ReceiptLine[],
  options: { isAdmin: boolean; vi: boolean },
): string[] {
  const { vi, isAdmin } = options
  const t = (a: string, b: string) => (vi ? a : b)
  const out: string[] = []
  if (ev.photoUrls.length === 0) out.push(t('ảnh phiếu nhà cung cấp', 'supplier slip photo'))
  if (ev.pending) out.push(t('AI đọc xong phiếu', 'the slip to be read'))
  if (lines.length === 0) out.push(t('ít nhất 1 dòng hàng', 'at least one line'))
  if (lines.some((l) => l.quantity < 1 || l.quantity > MAX_LINE_QUANTITY)) {
    out.push(t('số đếm của mọi dòng', 'a count on every line'))
  }
  const noReason = lines.filter((l) => isMismatch(ev, l) && !isReasonComplete(l.reason)).length
  if (noReason > 0) out.push(t(`lý do lệch (${noReason} dòng)`, `mismatch reason (${noReason} lines)`))
  const partial = partialInfo(ev, lines)
  if (partial.extra + partial.unlinked > 0 && !isReasonComplete(header.partialReason)) {
    out.push(t('lý do khớp một phần', 'partial-match reason'))
  }
  if (documentNoDiffers(header.documentNo, ev.scan?.documentNo) && !isReasonComplete(header.documentNoReason)) {
    out.push(t('lý do số phiếu khác ảnh', 'document number reason'))
  }
  if (isBackdated(header.receivedAt)) {
    if (!isAdmin) out.push(t('ngày nhập trong 30 ngày gần đây', 'a date within the last 30 days'))
    else if (!isReasonComplete(header.backdateReason)) out.push(t('lý do lùi ngày nhập', 'backdate reason'))
  }
  return out
}

export function buildReceiptInput(
  ev: ReceiptEvidenceState,
  header: ReceiptHeader,
  lines: ReceiptLine[],
  clientEventId: string,
): CreateStockReceiptInput {
  const at = header.receivedAt ? new Date(header.receivedAt) : null
  const partial = partialInfo(ev, lines)
  const isPartial = partial.extra + partial.unlinked > 0
  const docDiffers = documentNoDiffers(header.documentNo, ev.scan?.documentNo)
  const backdated = isBackdated(header.receivedAt)
  return {
    document_photo_urls: ev.photoUrls,
    ocr_scan_id: ev.scan?.scanId,
    ocr_attempt_id: ev.scan ? undefined : (ev.ocrAttemptId ?? undefined),
    received_at: at && !Number.isNaN(at.getTime()) ? at.toISOString() : undefined,
    backdate_reason_code: backdated ? header.backdateReason.code : undefined,
    backdate_reason_note: backdated ? reasonNote(header.backdateReason) : undefined,
    lot_code: header.lotCode.trim() || undefined,
    supplier: header.supplier.trim() || undefined,
    supplier_document_no: header.documentNo.trim() || undefined,
    document_no_mismatch_reason_code: docDiffers ? header.documentNoReason.code : undefined,
    document_no_mismatch_reason_note: docDiffers ? reasonNote(header.documentNoReason) : undefined,
    note: header.note.trim() || undefined,
    partial_reason_code: isPartial ? header.partialReason.code : undefined,
    partial_reason_note: isPartial ? reasonNote(header.partialReason) : undefined,
    client_event_id: clientEventId,
    lines: lines.map((line) => {
      const mismatch = isMismatch(ev, line)
      return {
        ...(line.assignmentId
          ? { assignment_id: line.assignmentId }
          : {
              bin_location_id: line.binLocationId,
              platform: line.platform,
              shop_id: line.shopId,
              seller_sku: line.sellerSku,
              assign_if_missing: true,
              confirm_other_bin: true,
            }),
        quantity: line.quantity,
        ocr_line_index: line.slipIndex ?? undefined,
        mismatch_reason_code: mismatch ? line.reason.code : undefined,
        mismatch_reason_note: mismatch ? reasonNote(line.reason) : undefined,
      }
    }),
  }
}
