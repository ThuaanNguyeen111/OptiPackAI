import type { CreateStockReceiptInput, RejectStockReceiptInput } from '../../types/warehouse-admin'
import { EMPTY_REASON, isReasonComplete, reasonNote, type ReasonValue } from '../../lib/reason-codes'
import { isValidUnitCost } from '../../lib/unit-cost'
import type { ReceiptScan, ReceiptScanLine } from '../../api/receipt-evidence.api'
import { normalizeCode, type ReceiptEvidenceState } from './receipt-evidence'

/** BE: tối đa 10.000 mỗi dòng, 200 dòng mỗi phiếu. */
export const MAX_LINE_QUANTITY = 10000
export const MAX_LINES = 200
/** BE `RESERVE_MAX_PER_SKU` — phần dư sang khu lưu trữ không vượt mức này. */
export const RESERVE_MAX_PER_SKU = 500

/** BE `SOFT_OVER_CAPACITY_RATIO` — hàng mềm được xếp vượt sức chứa tới +30%. */
export const SOFT_OVER_CAPACITY_RATIO = 0.3

type FillLine = Pick<ReceiptLine, 'capacity' | 'onHand' | 'quantity' | 'inReserve' | 'keepExtra'> & {
  /** Hàng cứng: bỏ qua cờ giữ dư — phần dư sang khu lưu trữ, không +30%. */
  hard?: boolean
}

/** Số trong ô và số sang khu lưu trữ sau khi lưu — cùng cách BE chia (`splitOverflowToReserve`). */
export function projectBinFill(line: FillLine): { limit: number; inBin: number; toReserve: number } | null {
  if (line.inReserve || line.capacity === null) return null
  const keepExtra = line.hard !== true && line.keepExtra === true
  const limit = keepExtra ? Math.floor(line.capacity * (1 + SOFT_OVER_CAPACITY_RATIO)) : line.capacity
  const space = Math.max(0, limit - line.onHand)
  const kept = Math.min(line.quantity, space)
  return { limit, inBin: line.onHand + kept, toReserve: line.quantity - kept }
}

/** Cảnh báo ô lấy hàng sẽ vượt sức chứa: nói số dư, không hứa lưu được nếu vượt trần khu lưu trữ. */
export function pickOverflowNote(line: FillLine, vi: boolean): string | null {
  const fill = projectBinFill(line)
  if (!fill || line.capacity === null || line.quantity < 1) return null
  if (line.onHand + line.quantity <= line.capacity) return null
  const { limit, inBin, toReserve } = fill
  const kept = line.hard !== true && line.keepExtra === true
    ? vi
      ? `Ô giữ ${inBin}/${line.capacity} (tối đa ${limit}).`
      : `Bin keeps ${inBin}/${line.capacity} (max ${limit}).`
    : vi
      ? `Ô còn chỗ ${Math.max(0, line.capacity - line.onHand)}.`
      : `Bin has room for ${Math.max(0, line.capacity - line.onHand)}.`
  if (toReserve === 0) return kept
  if (toReserve > RESERVE_MAX_PER_SKU) {
    return vi
      ? `${kept} Dư ${toReserve} cái — khu lưu trữ tối đa ${RESERVE_MAX_PER_SKU}/mã, giảm số đếm.`
      : `${kept} Overflow ${toReserve} exceeds storage max ${RESERVE_MAX_PER_SKU}. Lower the count.`
  }
  return vi
    ? `${kept} Dư ${toReserve} cái sang khu lưu trữ khi lưu.`
    : `${kept} ${toReserve} extra go to storage on save.`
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
  /** Giá nhập 1 cái (đồng). Mọi dòng cùng mã dùng chung một giá, xem `withUnitCost`. */
  unitCost?: number
  /** Số hệ thống gợi ý khi chia ô — chỉ hiện làm gợi ý, người nhập tự đếm và gõ. */
  suggested?: number
  slipIndex: number | null
  reason: ReasonValue
  /** Hàng mềm: giữ phần dư trong ô tới sức chứa +30% thay vì đưa hết sang Khu lưu trữ. */
  keepExtra?: boolean
  /** AI nhận ra mã này theo tên (phiếu không in mã khớp) — nhân viên nên kiểm lại. */
  matchedBy?: 'code' | 'name'
}

export type ReceiptHeader = {
  receivedAt: string
  backdateReason: ReasonValue
  lotCode: string
  supplier: string
  documentNo: string
  documentNoReason: ReasonValue
  note: string
  /** 11/12 — số đếm lệch phiếu mà chắc là AI đọc sai: nhận lô theo số đếm tay. */
  aiMisread: boolean
  aiMisreadNote: string
}

type SkuIdentity = {
  platform: string
  shopId: string
  sellerSku: string
  masterSku?: string | null
  /** Tên trên hồ sơ kho — phiếu không in mã thì khớp dòng theo tên này. */
  productName?: string | null
}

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

type SlipNameHint = {
  family: { prefixes: string[]; prefer: string } | null
  colors: string[]
  sizes: string[]
}

/** Cụm dài trước — "quần dài" không lẫn "quần jean". */
const FAMILY_PHRASES: { phrase: string; prefixes: string[]; prefer: string }[] = [
  { phrase: 'ao so mi', prefixes: ['SOMI', 'AOSOMI'], prefer: 'SOMI' },
  { phrase: 'ao thun', prefixes: ['ATHUN', 'AOTHUN'], prefer: 'ATHUN' },
  { phrase: 'ao khoac', prefixes: ['KHOAC', 'AOKHOAC'], prefer: 'KHOAC' },
  { phrase: 'quan jean', prefixes: ['QJEAN'], prefer: 'QJEAN' },
  { phrase: 'quan dai', prefixes: ['QUANDAI'], prefer: 'QUANDAI' },
  { phrase: 'quan dui', prefixes: ['SHORT', 'QUANDUI'], prefer: 'SHORT' },
  { phrase: 'quan short', prefixes: ['SHORT', 'QUANDUI'], prefer: 'SHORT' },
  { phrase: 'chan vay', prefixes: ['VAY', 'DAM'], prefer: 'VAY' },
  { phrase: 'mat kinh', prefixes: ['MATKINH'], prefer: 'MATKINH' },
  { phrase: 'tui xach', prefixes: ['TUIXACH', 'TUI'], prefer: 'TUIXACH' },
  { phrase: 'thun', prefixes: ['ATHUN', 'AOTHUN'], prefer: 'ATHUN' },
  { phrase: 'jean', prefixes: ['QJEAN'], prefer: 'QJEAN' },
  { phrase: 'short', prefixes: ['SHORT', 'QUANDUI'], prefer: 'SHORT' },
  { phrase: 'vay', prefixes: ['VAY', 'DAM'], prefer: 'VAY' },
  { phrase: 'dam', prefixes: ['DAM', 'VAY'], prefer: 'DAM' },
  { phrase: 'giay', prefixes: ['GIAY'], prefer: 'GIAY' },
  { phrase: 'sandal', prefixes: ['DEP', 'SANDAL', 'GUOC'], prefer: 'DEP' },
  { phrase: 'guoc', prefixes: ['GUOC', 'DEP', 'SANDAL'], prefer: 'GUOC' },
  { phrase: 'dep', prefixes: ['DEP', 'SANDAL', 'GUOC'], prefer: 'DEP' },
  { phrase: 'mu', prefixes: ['MU', 'NON'], prefer: 'MU' },
]

const COLOR_WORDS: Record<string, string[]> = {
  den: ['DEN'],
  trang: ['TRANG', 'TRA'],
  be: ['BE'],
  xanh: ['XANH'],
  do: ['DO'],
  hong: ['HONG'],
  vang: ['VANG'],
  nau: ['NAU'],
  xam: ['XAM'],
  kem: ['KEM'],
}

function foldVi(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseSlipName(text: string): SlipNameHint {
  const folded = foldVi(text)
  if (!folded) return { family: null, colors: [], sizes: [] }
  let family: SlipNameHint['family'] = null
  let rest = folded
  for (const item of FAMILY_PHRASES) {
    const re = new RegExp(`(?:^|\\s)${item.phrase}(?:\\s|$)`)
    if (!re.test(folded)) continue
    family = { prefixes: item.prefixes, prefer: item.prefer }
    rest = folded.replace(re, ' ').replace(/\s+/g, ' ').trim()
    break
  }
  const colors = rest.split(' ').filter((word) => word in COLOR_WORDS)
  const sizes: string[] = []
  const labeled = [...rest.matchAll(/\b(?:size|sz|co)\s+([a-z0-9.]+)\b/g)]
  for (const match of labeled) {
    const token = match[1]?.toUpperCase()
    if (token) sizes.push(token)
  }
  if (sizes.length === 0) {
    for (const match of rest.matchAll(/(?:^|\s)(xxx?l|xxl|xl|[sml]|[2-9]\d(?:\.\d)?)\b/g)) {
      const token = match[1]?.toUpperCase()
      if (token) sizes.push(token)
    }
  }
  return { family, colors, sizes }
}

function skuTokens(row: SkuIdentity): { category: string; color: string; size: string; blob: string } {
  for (const code of lineCodes(row)) {
    const parsed = /^([A-Z0-9]{2,12})-(\d{3})-([A-Z]{2,10})-([A-Z0-9.]{1,6})$/.exec(code.trim().toUpperCase())
    if (parsed?.[1] && parsed[3] && parsed[4]) {
      return { category: parsed[1], color: parsed[3], size: parsed[4], blob: parsed[1] }
    }
  }
  const parts = displaySku(row)
    .toUpperCase()
    .split(/[-_/]/)
    .filter(Boolean)
  return {
    category: parts[0] ?? '',
    color: parts.length >= 3 ? (parts[parts.length - 2] ?? '') : '',
    size: parts.length >= 2 ? (parts[parts.length - 1] ?? '') : '',
    blob: parts.join(''),
  }
}

function warehouseNameScore(productName: string | null | undefined, text: string): number {
  const name = foldVi(productName ?? '')
  const slip = foldVi(text)
  if (name.length < 4 || slip.length < 4) return 0
  if (name === slip) return 20
  if (slip.includes(name) || name.includes(slip)) return 12
  return 0
}

function skuNameScore(row: SkuIdentity, text: string): number {
  const hint = parseSlipName(text)
  if (!hint.family) return 0
  const sku = skuTokens(row)
  const prefixes = hint.family.prefixes
  const hit = prefixes.some((p) => sku.category === p || sku.blob.includes(p))
  if (!hit) return 0
  let score = sku.category === hint.family.prefer || prefixes[0] === sku.category ? 6 : 4
  if (hint.colors.length > 0) {
    if (!sku.color) return score
    const ok = hint.colors.some((word) => (COLOR_WORDS[word] ?? []).includes(sku.color))
    if (!ok) return 0
    score += 3
  }
  if (hint.sizes.length > 0) {
    if (!sku.size) return score
    const size = sku.size.toUpperCase()
    if (!hint.sizes.includes(size)) return 0
    score += 3
  }
  return score
}

/** Điểm > 0 = tên phiếu khớp tên kho hoặc loại+màu+size trên mã. */
export function nameMatchScore(row: SkuIdentity, text: string): number {
  return Math.max(warehouseNameScore(row.productName, text), skuNameScore(row, text))
}

function uniqueNameRow(rows: ScanStockRow[], slip: ReceiptScanLine): ScanStockRow | undefined {
  if (!slip.text.trim()) return undefined
  let bestScore = 0
  let bestSku: string | null = null
  let tie = false
  const first = new Map<string, ScanStockRow>()
  for (const row of rows) {
    const sku = lineSku(row)
    if (!first.has(sku)) first.set(sku, row)
  }
  for (const [sku, row] of first) {
    const score = nameMatchScore(row, slip.text)
    if (score <= 0) continue
    if (score > bestScore) {
      bestScore = score
      bestSku = sku
      tie = false
    } else if (score === bestScore) {
      tie = true
    }
  }
  return tie || !bestSku ? undefined : first.get(bestSku)
}

function uniqueNameSlip(slips: ReceiptScanLine[], row: SkuIdentity): ReceiptScanLine | undefined {
  let best: ReceiptScanLine | undefined
  let bestScore = 0
  let tie = false
  for (const slip of slips) {
    const score = nameMatchScore(row, slip.text)
    if (score <= 0) continue
    if (score > bestScore) {
      best = slip
      bestScore = score
      tie = false
    } else if (score === bestScore) {
      tie = true
    }
  }
  return tie ? undefined : best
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

/** Dòng tồn khớp SKU mà backend đã dò: ưu tiên đúng ô nó báo, rồi tới cùng mã. */
function rowFromBackendMatch(unused: ScanStockRow[], match: NonNullable<ReceiptScanLine['match']>): ScanStockRow | undefined {
  for (const bin of match.bins) {
    const hit = unused.find((row) => row.id === bin.assignmentId)
    if (hit) return hit
  }
  return unused.find((row) =>
    match.masterSku
      ? row.masterSku === match.masterSku
      : row.platform === match.platform && row.shopId === match.shopId && row.sellerSku === match.sellerSku,
  )
}

function pickRowForSlip(rows: ScanStockRow[], slip: ReceiptScanLine, usedSku: Set<string>): ScanStockRow | undefined {
  const unused = rows.filter((row) => !usedSku.has(lineSku(row)))
  // Backend đã dò SKU cho dòng này (mã in, không có thì tên) trên mọi SKU của hệ thống → dùng trước.
  if (slip.match) {
    const fromBackend = rowFromBackendMatch(unused, slip.match)
    if (fromBackend) return fromBackend
  }
  return unused.find((row) => rowMatchesSlip(row, slip)) ?? uniqueNameRow(unused, slip)
}

function countedFromSlip(quantity: number): number {
  if (!Number.isInteger(quantity) || quantity < 1) return 0
  return Math.min(MAX_LINE_QUANTITY, quantity)
}

/**
 * Tạo dòng nhập từ ảnh phiếu: mỗi dòng OCR khớp một mã kho → một ô (ô lấy hàng đứng trước trong `rows`).
 * Khớp khi có mã SKU (không cần tên) hoặc có tên khớp kho (không cần mã).
 * Không có cả hai thì để unmatched — FE cảnh báo, không đoán.
 */
export function seedLinesFromScan(scan: ReceiptScan, rows: ScanStockRow[]): {
  lines: ReceiptLine[]
  unmatched: ReceiptScanLine[]
} {
  const unmatched: ReceiptScanLine[] = []
  const lines: ReceiptLine[] = []
  const usedSku = new Set<string>()
  for (const slip of scan.lines) {
    const hit = pickRowForSlip(rows, slip, usedSku)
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
      unitCost: slip.unitPriceVnd ?? undefined,
      slipIndex: slip.index,
      reason: EMPTY_REASON,
      matchedBy: slip.match?.matchedBy,
    })
  }
  return { lines, unmatched }
}

/** Phần đầu phiếu lấy từ kết quả AI đọc. */
export function headerFromScan(
  scan: ReceiptScan | null,
  isAdmin: boolean,
): Pick<ReceiptHeader, 'supplier' | 'documentNo' | 'lotCode' | 'receivedAt'> {
  return {
    supplier: scan?.supplier || '',
    documentNo: primaryDocumentNo(scan?.documentNo) || '',
    lotCode: scan?.lotCode || '',
    receivedAt: ocrDateToLocal(scan?.documentDate, isAdmin),
  }
}

/** Người nhập đã sửa gì so với những gì AI điền chưa — có thì hỏi trước khi quét lại. */
export function editedSinceScan(
  scan: ReceiptScan,
  header: ReceiptHeader,
  lines: ReceiptLine[],
  rows: ScanStockRow[],
  isAdmin: boolean,
): boolean {
  const filled = headerFromScan(scan, isAdmin)
  if (
    header.supplier !== filled.supplier ||
    header.documentNo !== filled.documentNo ||
    header.lotCode !== filled.lotCode ||
    header.receivedAt !== filled.receivedAt ||
    header.aiMisread
  ) {
    return true
  }
  const brief = (list: ReceiptLine[]) =>
    JSON.stringify(list.map((l) => [l.key, l.quantity, l.unitCost ?? null, l.slipIndex, l.keepExtra ?? false]).sort())
  return brief(lines) !== brief(seedLinesFromScan(scan, rows).lines)
}

export function unmatchedScanLines(scan: ReceiptScan | null, lines: ReceiptLine[]): ReceiptScanLine[] {
  if (!scan) return []
  const used = new Set(lines.map((line) => line.slipIndex).filter((index): index is number => index !== null))
  return scan.lines.filter((slip) => !used.has(slip.index))
}

/** Dòng không khớp mã SKU cũng không khớp tên sản phẩm trong kho. */
export function unmatchedWarehouseNotice(count: number, vi: boolean): string | null {
  if (count < 1) return null
  return vi
    ? `${String(count)} dòng không có mã SKU cũng không khớp tên sản phẩm trong kho.`
    : `${String(count)} line(s) have neither a SKU nor a matching warehouse product name.`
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
  // Giá người nhập đã gõ luôn được giữ; chỉ điền khi ô giá còn trống.
  const link = (line: ReceiptLine, slipIndex: number): ReceiptLine => ({
    ...line,
    slipIndex,
    unitCost: line.unitCost ?? scan.lines.find((slip) => slip.index === slipIndex)?.unitPriceVnd ?? undefined,
  })
  return lines.map((line) => {
    const key = lineSku(line)
    if (line.slipIndex !== null || (only !== undefined && key !== only)) return line
    const linked = bySku.get(key)
    if (linked !== undefined) return link(line, linked)
    const unused = scan.lines.filter((slip) => !owner.has(slip.index))
    const codeHit = unused.find((slip) => {
      const printed = normalizeCode(slip.code)
      return printed.length > 0 && lineCodes(line).some((code) => normalizeCode(code) === printed)
    })
    const inText = unused.find((slip) => rowMatchesSlip(line, slip))
    const named = uniqueNameSlip(unused, line)
    const lone = unused[0]
    const single = unused.length === 1 && oneSku && lone && !normalizeCode(lone.code) ? lone : undefined
    const hit = codeHit ?? inText ?? named ?? single
    if (!hit) return line
    bySku.set(key, hit.index)
    owner.set(hit.index, key)
    return link(line, hit.index)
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

/** Đặt giá cho mã này ở mọi ô: BE chỉ nhận một giá cho mỗi mã trên phiếu (WH_RECEIPT_PRICE_CONFLICT). */
export function withUnitCost(lines: ReceiptLine[], sku: string, unitCost: number | undefined): ReceiptLine[] {
  return lines.map((line) => (lineSku(line) === sku ? { ...line, unitCost } : line))
}

/** Phiếu máy chủ trả về có giá khác giá đang nhập (gửi lại mã thao tác cũ sau khi sửa giá). Không được xem giá thì bỏ qua. */
export function savedCostDiffers(
  lines: ReceiptLine[],
  saved: (SkuIdentity & { unitCostVnd?: number | null })[],
): boolean {
  const typed = new Map(lines.map((line) => [lineSku(line), line.unitCost]))
  return saved.some((line) => {
    const cost = typed.get(lineSku(line))
    return typeof line.unitCostVnd === 'number' && cost !== undefined && cost !== line.unitCostVnd
  })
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

/** Lệch số đếm và dòng không khớp phiếu — BE chặn cả hai (409 WH_RECEIPT_COUNT_MISMATCH). */
export function countMismatch(ev: ReceiptEvidenceState, lines: ReceiptLine[]): { mismatched: number; unmatched: number; total: number } {
  const mismatched = mismatchGroups(ev, lines).length
  const partial = partialInfo(ev, lines)
  const unmatched = partial.extra + partial.unlinked
  return { mismatched, unmatched, total: mismatched + unmatched }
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
  if (lines.some((l) => !isValidUnitCost(l.unitCost))) {
    out.push(t('giá nhập của mọi mã', 'a unit cost on every SKU'))
  }
  // 11/12 (BE AOFP-553): số đếm phải khớp đúng số trên phiếu và phiếu phải đủ dòng; lệch thì
  // Từ chối lô hoặc chọn "AI đọc sai" (nhận theo số đếm tay).
  const countProblem = countMismatch(ev, lines)
  if (countProblem.total > 0 && !(header.aiMisread && ev.scan)) {
    const parts: string[] = []
    if (countProblem.mismatched > 0) parts.push(t(`${countProblem.mismatched} mục lệch số`, `${countProblem.mismatched} count mismatch`))
    if (countProblem.unmatched > 0) parts.push(t(`${countProblem.unmatched} dòng chưa khớp phiếu`, `${countProblem.unmatched} unmatched line(s)`))
    out.push(t(`số đếm khớp phiếu (${parts.join(', ')})`, `counts matching the slip (${parts.join(', ')})`))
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

/** Dòng bằng chứng gửi kèm "Từ chối lô": BE chỉ nhận { label, quantity, ocr_line_index } (RejectedReceiptLineDto). */
export function buildRejectLines(lines: ReceiptLine[]): NonNullable<RejectStockReceiptInput['lines']> {
  return lines
    .filter((line) => line.quantity > 0)
    .map((line) => ({
      label: (displaySku(line) || line.sellerSku).slice(0, 120),
      quantity: line.quantity,
      ocr_line_index: line.slipIndex ?? undefined,
    }))
}

export function buildReceiptInput(
  ev: ReceiptEvidenceState,
  header: ReceiptHeader,
  lines: ReceiptLine[],
  clientEventId: string,
): CreateStockReceiptInput {
  const at = header.receivedAt ? new Date(header.receivedAt) : null
  const aiMisread = header.aiMisread && Boolean(ev.scan) && countMismatch(ev, lines).total > 0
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
    ai_misread: aiMisread ? true : undefined,
    ai_misread_note: aiMisread && header.aiMisreadNote.trim() ? header.aiMisreadNote.trim() : undefined,
    client_event_id: clientEventId,
    lines: lines.map((line) => {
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
        // `receiptProblems` chặn lưu khi thiếu giá; 0 để BE từ chối nếu lọt qua.
        unit_cost_vnd: line.unitCost ?? 0,
        ocr_line_index: line.slipIndex ?? undefined,
        keep_extra_in_bin: line.keepExtra ? true : undefined,
      }
    }),
  }
}
