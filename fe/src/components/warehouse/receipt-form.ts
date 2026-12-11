import type { CreateStockReceiptInput } from '../../types/warehouse-admin'
import { EMPTY_REASON, isReasonComplete, reasonNote, type ReasonValue } from '../../lib/reason-codes'
import type { ReceiptScan, ReceiptScanLine } from '../../api/receipt-evidence.api'
import { guessLine, normalizeCode, type ReceiptEvidenceState } from './receipt-evidence'

/** BE: tối đa 10.000 mỗi dòng, 200 dòng mỗi phiếu. */
export const MAX_LINE_QUANTITY = 10000
export const MAX_LINES = 200
/** BE `RESERVE_MAX_PER_SKU` — phần dư sang khu lưu trữ không vượt mức này. */
export const RESERVE_MAX_PER_SKU = 500

/** Cảnh báo ô lấy hàng sẽ vượt sức chứa: nói số dư, không hứa lưu được nếu vượt trần khu lưu trữ. */
export function pickOverflowNote(
  line: Pick<ReceiptLine, 'capacity' | 'onHand' | 'quantity' | 'inReserve'>,
  vi: boolean,
): string | null {
  if (line.inReserve || line.capacity === null || line.quantity < 1) return null
  if (line.onHand + line.quantity <= line.capacity) return null
  const room = Math.max(0, line.capacity - line.onHand)
  const extra = line.onHand + line.quantity - line.capacity
  if (extra > RESERVE_MAX_PER_SKU) {
    return vi
      ? `Ô còn chỗ ${room}. Dư ${extra} cái — khu lưu trữ tối đa ${RESERVE_MAX_PER_SKU}/mã, giảm số đếm.`
      : `Bin has room for ${room}. Overflow ${extra} exceeds storage max ${RESERVE_MAX_PER_SKU}. Lower the count.`
  }
  return vi
    ? `Ô còn chỗ ${room}. Dư ${extra} cái sang khu lưu trữ khi lưu.`
    : `Bin has room for ${room}. ${extra} extra go to storage on save.`
}
/** BE: tên nhà cung cấp 2–120 ký tự, số phiếu NCC 3–60 ký tự. */
export const MIN_SUPPLIER_LENGTH = 2
export const MIN_DOCUMENT_NO_LENGTH = 3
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
  /** SKU nội bộ đã nối: tồn dùng chung mọi sàn, nên gom và hiện theo mã này. */
  masterSku?: string | null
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

type SkuIdentity = { platform: string; shopId: string; sellerSku: string; masterSku?: string | null }

export const lineSku = (line: SkuIdentity) =>
  line.masterSku ? `master|${line.masterSku}` : `${line.platform}|${line.shopId}|${line.sellerSku}`

/** Mã hiện cho người nhập: SKU nội bộ nếu đã nối, không thì SKU sàn. */
export const displaySku = (line: SkuIdentity) => line.masterSku || line.sellerSku

export const lineCodes = (line: SkuIdentity) => (line.masterSku ? [line.masterSku, line.sellerSku] : [line.sellerSku])

/** Dòng tồn đã gán ô — đủ để tạo dòng phiếu từ ảnh OCR. */
export type ScanStockRow = SkuIdentity & {
  id: string
  binLocationId: string
  binLabel: string
  quantityOnHand: number
  capacity: number | null
}

/** Mã trên phiếu khớp SKU kho: in đúng ô mã, hoặc nằm trong tên hàng. */
export function rowMatchesSlip(row: SkuIdentity, slip: ReceiptScanLine): boolean {
  const codes = lineCodes(row).map(normalizeCode).filter((code) => code.length >= 3)
  if (codes.length === 0) return false
  const printed = normalizeCode(slip.code)
  if (printed && codes.includes(printed)) return true
  const text = normalizeCode(slip.text)
  return text.length > 0 && codes.some((code) => text.includes(code))
}

function countedFromSlip(quantity: number): number {
  if (!Number.isInteger(quantity) || quantity < 1) return 0
  return Math.min(MAX_LINE_QUANTITY, quantity)
}

/**
 * Tạo dòng nhập từ ảnh phiếu: mỗi dòng OCR khớp một mã kho → một ô (ô lấy hàng đứng trước trong `rows`).
 * Điền số lượng từ ảnh; nhân viên vẫn sửa được trước khi lưu.
 */
export function seedLinesFromScan(scan: ReceiptScan, rows: ScanStockRow[]): {
  lines: ReceiptLine[]
  unmatched: ReceiptScanLine[]
} {
  const unmatched: ReceiptScanLine[] = []
  const lines: ReceiptLine[] = []
  const usedSku = new Set<string>()
  for (const slip of scan.lines) {
    const hit = rows.find((row) => !usedSku.has(lineSku(row)) && rowMatchesSlip(row, slip))
    if (!hit) {
      unmatched.push(slip)
      continue
    }
    if (lines.length >= MAX_LINES) {
      unmatched.push(slip)
      continue
    }
    const sku = lineSku(hit)
    usedSku.add(sku)
    const quantity = countedFromSlip(slip.quantity)
    lines.push({
      key: hit.id,
      assignmentId: hit.id,
      binLocationId: hit.binLocationId,
      binCode: hit.binLabel,
      platform: hit.platform,
      shopId: hit.shopId,
      sellerSku: hit.sellerSku,
      masterSku: hit.masterSku ?? null,
      onHand: hit.quantityOnHand,
      capacity: hit.capacity,
      quantity,
      suggested: quantity || undefined,
      slipIndex: slip.index,
      reason: EMPTY_REASON,
    })
  }
  return { lines, unmatched }
}

export function unmatchedScanLines(scan: ReceiptScan | null, lines: ReceiptLine[]): ReceiptScanLine[] {
  if (!scan) return []
  const used = new Set(lines.map((line) => line.slipIndex).filter((index): index is number => index !== null))
  return scan.lines.filter((slip) => !used.has(slip.index))
}

/** Tối đa số phiếu (mỗi NCC + số tờ) đang nhập cùng lúc trên màn. */
export const MAX_RECEIPT_DRAFTS = 5

/** AI hay ghép nhiều số phiếu (PX-9101, PX-9201, …). Một lần lưu chỉ một tờ — lấy số đầu. */
export function splitDocumentNos(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter((part) => part.length >= MIN_DOCUMENT_NO_LENGTH)
}

export function primaryDocumentNo(raw: string | null | undefined): string {
  return splitDocumentNos(raw)[0] ?? (raw ?? '').trim()
}

export function extraDocumentCount(raw: string | null | undefined): number {
  return splitDocumentNos(raw).length
}

/**
 * Khoá gom ảnh thành một phiếu: CHỈ khi đủ cả NCC lẫn số tờ.
 * Hai nhà cung cấp = hai phiếu, kể cả khi số in trùng (PX-001 của xưởng A ≠ PX-001 của xưởng B).
 * Thiếu NCC thì mỗi ảnh một phiếu — không gom theo số phiếu đơn độc.
 */
export function receiptDraftKey(
  supplier: string | null | undefined,
  documentNo: string | null | undefined,
  photoUrl = '',
): string {
  const no = documentToken(primaryDocumentNo(documentNo) || '')
  const sup = documentToken(supplier ?? '')
  if (sup.length >= MIN_SUPPLIER_LENGTH && no.length >= MIN_DOCUMENT_NO_LENGTH) return `${sup}|${no}`
  return photoUrl ? `photo:${photoUrl}` : 'empty'
}

export function receiptDraftLabel(
  draft: { header: Pick<ReceiptHeader, 'supplier' | 'documentNo'>; evidence: ReceiptEvidenceState },
  vi: boolean,
): string {
  const no = draft.header.documentNo.trim() || primaryDocumentNo(draft.evidence.scan?.documentNo)
  const sup = draft.header.supplier.trim() || (draft.evidence.scan?.supplier ?? '').trim()
  if (draft.evidence.ocrErrorCode === 'WH_RECEIPT_PHOTO_REUSED') {
    return vi ? 'Ảnh đã nhập' : 'Photo already used'
  }
  if (draft.evidence.ocrErrorCode === 'WH_RECEIPT_DOCUMENT_REUSED') {
    return no ? (vi ? `${no} · đã nhập` : `${no} · used`) : vi ? 'Số phiếu đã nhập' : 'Document already used'
  }
  if (no && sup) return `${sup} · ${no}`
  if (no) return no
  if (sup) return sup
  return vi ? 'Phiếu mới' : 'New slip'
}

/** Tắt một phiếu: giữ phiếu còn lại; nếu đang đứng ở phiếu tắt thì chuyển sang phiếu kế bên. */
export function nextDraftAfterClose<T extends { id: string }>(
  drafts: T[],
  closingId: string,
  activeId: string,
): { drafts: T[]; activeId: string } | null {
  const remaining = drafts.filter((d) => d.id !== closingId)
  if (remaining.length === 0) return null
  if (remaining.some((d) => d.id === activeId)) return { drafts: remaining, activeId }
  const closedAt = drafts.findIndex((d) => d.id === closingId)
  const next = remaining[Math.min(Math.max(closedAt, 0), remaining.length - 1)]
  return next ? { drafts: remaining, activeId: next.id } : null
}

/** Ngày AI đọc → `datetime-local`. Nhân viên: bỏ nếu lùi quá 30 ngày. */
export function ocrDateToLocal(value: string | null | undefined, allowOld: boolean, now: Date = new Date()): string {
  if (!value) return ''
  const trimmed = value.trim()
  let day = ''
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/)
  const vn = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  if (iso) day = `${iso[1]}-${iso[2]}-${iso[3]}`
  else if (vn) {
    const dd = vn[1]!.padStart(2, '0')
    const mm = vn[2]!.padStart(2, '0')
    day = `${vn[3]}-${mm}-${dd}`
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return ''
  const local = `${day}T08:00`
  if (!allowOld && isBackdated(local, now)) return ''
  return local
}

/**
 * Tự gắn dòng phiếu theo mã. Một mã cất nhiều ô thì mọi ô gắn CHUNG một dòng phiếu (BE so theo tổng).
 * `only` = mã vừa đổi (bỏ trống = mọi dòng).
 */
export function autoLinkSlip(lines: ReceiptLine[], scan: ReceiptScan | null, only?: string): ReceiptLine[] {
  if (!scan) return lines
  const bySku = new Map<string, number>()
  const owner = new Map<number, string>()
  for (const line of lines) {
    if (line.slipIndex === null) continue
    bySku.set(lineSku(line), line.slipIndex)
    owner.set(line.slipIndex, lineSku(line))
  }
  const oneSku = new Set(lines.map(lineSku)).size === 1
  return lines.map((line) => {
    const key = lineSku(line)
    if (line.slipIndex !== null || (only !== undefined && key !== only)) return line
    const linked = bySku.get(key)
    if (linked !== undefined) return { ...line, slipIndex: linked }
    const guess = guessLine(scan, lineCodes(line))
    if (guess === null || owner.has(guess)) return line
    // Dòng không in mã chỉ gắn khi phiếu và màn hình đều có một mã.
    const code = normalizeCode(scan.lines.find((l) => l.index === guess)?.code)
    if (code ? !lineCodes(line).some((c) => normalizeCode(c) === code) : !oneSku) return line
    bySku.set(key, guess)
    owner.set(guess, key)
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

/** Các dòng nhập cùng gắn một dòng phiếu (dòng không gắn đứng một mình). */
export function slipGroup(lines: ReceiptLine[], line: ReceiptLine): ReceiptLine[] {
  return line.slipIndex === null ? [line] : lines.filter((l) => l.slipIndex === line.slipIndex)
}

/** Lệch theo TỔNG của nhóm, chỉ xét khi đã đếm đủ mọi ô (nhập mù). */
export function isMismatch(ev: ReceiptEvidenceState, lines: ReceiptLine[], line: ReceiptLine): boolean {
  const slip = slipQuantity(ev, line.slipIndex)
  const group = slipGroup(lines, line)
  if (slip === null || group.some((l) => l.quantity < 1)) return false
  return group.reduce((sum, l) => sum + l.quantity, 0) !== slip
}

/** Lý do lệch dùng chung cho cả nhóm, lưu ở dòng đầu nhóm. */
export function groupReason(lines: ReceiptLine[], line: ReceiptLine): ReasonValue {
  return slipGroup(lines, line)[0]?.reason ?? line.reason
}

/** Mỗi nhóm lệch tính một lần. */
export function mismatchGroups(ev: ReceiptEvidenceState, lines: ReceiptLine[]): ReceiptLine[] {
  return lines.filter((line) => slipGroup(lines, line)[0] === line && isMismatch(ev, lines, line))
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
  // BE bắt AI đọc phiếu: cần kết quả đọc, hoặc mã lần đọc lỗi (ảnh không phải phiếu thì không có mã này).
  else if (ev.photoUrls.length > 0 && !ev.scan && !ev.ocrAttemptId) {
    out.push(
      ev.ocrErrorCode === 'WH_RECEIPT_PHOTO_REUSED'
        ? t('ảnh phiếu chưa dùng cho lần nhập khác', 'a slip photo not already used')
        : ev.ocrErrorCode === 'WH_RECEIPT_DOCUMENT_REUSED'
          ? t('số phiếu nhà cung cấp chưa nhập trước đó', 'a supplier document not already received')
        : ev.ocrErrorCode === 'WH_RECEIPT_OCR_UNAVAILABLE'
          ? t('AI đọc phiếu (Admin chưa nhập API key)', 'slip reading (no API key set)')
          : t('ảnh AI đọc được là phiếu (chụp lại)', 'a photo the AI accepts as a slip'),
    )
  }
  if (header.supplier.trim().length < MIN_SUPPLIER_LENGTH) out.push(t('nhà cung cấp', 'supplier'))
  if (header.documentNo.trim().length < MIN_DOCUMENT_NO_LENGTH) out.push(t('số phiếu nhà cung cấp', 'supplier document no.'))
  if (lines.length === 0) out.push(t('ít nhất 1 dòng hàng', 'at least one line'))
  if (lines.some((l) => l.quantity < 1 || l.quantity > MAX_LINE_QUANTITY)) {
    out.push(t('số đếm của mọi dòng', 'a count on every line'))
  }
  const noReason = mismatchGroups(ev, lines).filter((l) => !isReasonComplete(l.reason)).length
  if (noReason > 0) out.push(t(`lý do lệch (${noReason} mục)`, `mismatch reason (${noReason})`))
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

/** Số cái BE chuyển sang ô dự trữ: phần một ô nhận nhiều hơn số đã gõ cho ô đó. */
export function movedToReserve(lines: ReceiptLine[], saved: { binLocationId: string; quantity: number }[]): number {
  const typed = new Map<string, number>()
  for (const line of lines) typed.set(line.binLocationId, (typed.get(line.binLocationId) ?? 0) + line.quantity)
  const received = new Map<string, number>()
  for (const line of saved) received.set(line.binLocationId, (received.get(line.binLocationId) ?? 0) + line.quantity)
  let moved = 0
  for (const [bin, quantity] of received) moved += Math.max(0, quantity - (typed.get(bin) ?? 0))
  return moved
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
      const mismatch = isMismatch(ev, lines, line)
      const reason = groupReason(lines, line)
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
        mismatch_reason_code: mismatch ? reason.code : undefined,
        mismatch_reason_note: mismatch ? reasonNote(reason) : undefined,
      }
    }),
  }
}
