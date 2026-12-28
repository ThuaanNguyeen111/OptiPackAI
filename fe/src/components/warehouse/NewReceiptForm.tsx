import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import {
  createStockReceipt,
  listCategories,
  rejectStockReceipt,
  openWarehouseDocument,
  stockReceiptDocumentPath,
} from '../../api/warehouse.api'
import { hardCategoryCodes, skuIsHardCategory } from '../../lib/bin-capacity'
import { formatApiError, getApiErrorCode, getApiErrorDetailString } from '../../lib/api'
import { cn } from '../../lib/cn'
import { MAX_UNIT_COST_VND, formatVnd, isValidUnitCost } from '../../lib/unit-cost'
import { binDisplayCode } from '../../lib/bin-occupancy'
import { describeBinPlacementBlock, overCapacityQuestion } from '../../lib/bin-placement'
import {
  BACKDATE_REASONS,
  DOCUMENT_NO_MISMATCH_REASONS,
  EMPTY_REASON,
  REJECT_LOT_REASONS,
  isReasonComplete,
  reasonNote,
  type ReasonValue,
} from '../../lib/reason-codes'
import type { CreateStockReceiptInput, StockReceiptRecord } from '../../types/warehouse-admin'
import type { ReceiptScanLine } from '../../api/receipt-evidence.api'
import { usePagedTable, type PagedTable } from '../../hooks/useLocalQueuePagination'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Checkbox, Switch } from '../ui/Choice'
import { CountInput, Input, MoneyInput } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { PageHeader } from '../ui/PageHeader'
import { Pagination } from '../ui/Pagination'
import { Tabs, TabsList, TabsTrigger } from '../ui/Tabs'
import { ReasonField } from '../ui/ReasonField'
import { Select } from '../ui/Select'
import { useConfirm } from '../ui/use-confirm'
import { HelpLabel, HelpTip } from '../ui/HelpTip'
import { ReceiptEvidencePanel } from './ReceiptEvidencePanel'
import { clearDraft, useDraft } from '../../lib/draft-store'
import { EMPTY_RECEIPT_EVIDENCE, type ReceiptEvidenceState } from './receipt-evidence'
import { costChangesOf, useCostChange } from './use-cost-change'
import { warehouseHelp } from './warehouse-help'
import {
  BACKDATE_LIMIT_DAYS,
  MAX_LINES,
  MAX_LINE_QUANTITY,
  MIN_DOCUMENT_NO_LENGTH,
  MIN_SUPPLIER_LENGTH,
  autoLinkSlip,
  buildReceiptInput,
  buildRejectLines,
  countMismatch,
  documentNoDiffers,
  editedSinceScan,
  headerFromScan,
  isBackdated,
  isMismatch,
  displaySku,
  lineCodes,
  lineSku,
  movedToReserve,
  extraDocumentCount,
  MAX_RECEIPT_DRAFTS,
  nextDraftAfterClose,
  pickOverflowNote,
  projectBinFill,
  receiptDraftKey,
  receiptDraftLabel,
  receiptProblems,
  savedCostDiffers,
  seedLinesFromScan,
  slipGroup,
  slipQuantity,
  unmatchedScanLines,
  unmatchedWarehouseNotice,
  withUnitCost,
  type ReceiptHeader,
  type ReceiptLine,
} from './receipt-form'

/** Một dòng tồn đã gán (mã hàng đang nằm ở một ô). */
export type ReceiptStockRow = {
  id: string
  platform: string
  shopId: string
  sellerSku: string
  masterSku?: string | null
  productName?: string | null
  binLocationId: string
  binLabel: string
  quantityOnHand: number
  capacity: number | null
}

/** Khung rộng: hàng tiêu đề và mọi dòng dùng chung lưới này nên cột luôn thẳng. */
const LINE_GRID = '@3xl:grid-cols-[minmax(0,1fr)_7.5rem_5.5rem_8.5rem_7rem_2rem] @3xl:gap-3'
/** Khung rộng đã có tên cột: nhãn ở từng ô chỉ còn cho trình đọc màn hình, dấu "?" chuyển lên tên cột. */
const COLUMN_FIELD = '@3xl:[&>label]:sr-only @3xl:[&>div:first-child:has(label)]:sr-only @3xl:[&>div:first-child:has(label)_.help-tip]:hidden'

const RECEIPT_PAGE_SIZES = [5, 10, 20]

type WorkItem =
  | { key: string; kind: 'open-slip'; slip: ReceiptScanLine }
  | { key: string; kind: 'stock'; line: ReceiptLine }

const EMPTY_HEADER: ReceiptHeader = {
  receivedAt: '',
  backdateReason: EMPTY_REASON,
  lotCode: '',
  supplier: '',
  documentNo: '',
  documentNoReason: EMPTY_REASON,
  note: '',
  aiMisread: false,
  aiMisreadNote: '',
}

type ReceiptDraft = {
  id: string
  evidence: ReceiptEvidenceState
  header: ReceiptHeader
  lines: ReceiptLine[]
  slipPick: Record<number, string>
  eventId: string
  photoKey: string
  seededScanId: string
}

type ReceiptSession = { drafts: ReceiptDraft[]; activeId: string }

function newDraft(lines: ReceiptLine[] = []): ReceiptDraft {
  return {
    id: crypto.randomUUID(),
    evidence: EMPTY_RECEIPT_EVIDENCE,
    header: EMPTY_HEADER,
    lines,
    slipPick: {},
    eventId: crypto.randomUUID(),
    photoKey: '',
    seededScanId: '',
  }
}

function lineFromRow(row: ReceiptStockRow): ReceiptLine {
  return {
    key: row.id,
    assignmentId: row.id,
    binLocationId: row.binLocationId,
    binCode: row.binLabel,
    platform: row.platform,
    shopId: row.shopId,
    sellerSku: row.sellerSku,
    masterSku: row.masterSku ?? null,
    onHand: row.quantityOnHand,
    capacity: row.capacity,
    quantity: 0,
    slipIndex: null,
    reason: EMPTY_REASON,
  }
}

/** `datetime-local` của ngày sớm nhất nhân viên được chọn. */
function earliestLocal(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - BACKDATE_LIMIT_DAYS)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T00:00`
}

function warningText(code: string, receipt: StockReceiptRecord, vi: boolean): string {
  if (code === 'DOCUMENT_NO_MISSING') return vi ? 'phiếu không có số, chủ shop sẽ kiểm lại' : 'no document number'
  if (code === 'DOCUMENT_NO_MISMATCH') return vi ? 'số phiếu khác số trên ảnh' : 'document number differs'
  if (code === 'AI_UNVERIFIED') return vi ? 'chưa đối chiếu AI' : 'not verified by AI'
  if (code === 'AI_MISREAD') return vi ? 'nhận theo số đếm tay (AI đọc sai), Admin sẽ xem ảnh' : 'received by hand count (AI misread)'
  if (code === 'LOT_CODE_REJECTED_BEFORE') return vi ? 'mã lô này từng bị từ chối trước đó' : 'this lot code was rejected before'
  if (code === 'OVER_CAPACITY') {
    const bins = (receipt.overCapacityBins ?? []).join(', ')
    return vi ? `ô ${bins} đang vượt sức chứa` : `bins over capacity: ${bins}`
  }
  return code
}

/**
 * Phiếu nhập nhiều dòng: một tờ phiếu NCC (chụp một lần) → nhiều mã, nhiều ô.
 * Nhập mù: số đếm để trống, chỉ đối chiếu sau khi người nhập gõ số.
 */
export function NewReceiptForm({
  vi,
  isAdmin,
  warehouseId,
  rows,
  initialRowId,
  onClose,
  onSaved,
  onStockChanged,
  onDirtyChange,
}: {
  vi: boolean
  isAdmin: boolean
  warehouseId: string
  rows: ReceiptStockRow[]
  /** Mở từ một ô cụ thể: điền sẵn dòng đó. */
  initialRowId?: string
  onClose: () => void
  onSaved: (message: string) => void
  /** Lưu xong một phiếu mà còn phiếu khác đang mở: tải lại tồn để các dòng còn lại thấy số mới. */
  onStockChanged?: () => void
  /** Báo trang đang có dữ liệu chưa lưu (để hỏi trước khi đổi kho). */
  onDirtyChange?: (dirty: boolean) => void
}) {
  // Ảnh phiếu + hàng đợi nhiều tờ giữ theo kho: đổi trang rồi quay lại vẫn còn, lưu hết mới xoá.
  const sessionKey = `receipt-session:new-receipt:${warehouseId}`
  const initialSession = useRef<ReceiptSession | null>(null)
  if (!initialSession.current) {
    const first = newDraft((() => {
      const row = rows.find((r) => r.id === initialRowId)
      return row ? [lineFromRow(row)] : []
    })())
    initialSession.current = { drafts: [first], activeId: first.id }
  }
  const [session, setSession] = useDraft<ReceiptSession>(sessionKey, initialSession.current)
  const active = session.drafts.find((d) => d.id === session.activeId) ?? session.drafts[0] ?? newDraft()
  const evidence = active.evidence
  const header = active.header
  const lines = active.lines
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Mã bị BE báo có 2 giá trên cùng phiếu. */
  const [conflictSku, setConflictSku] = useState<string | null>(null)
  /** Dòng có giá khác lần nhập trước mà người nhập chọn sửa lại. */
  const [costChanged, setCostChanged] = useState<{ draftId: string; keys: string[] } | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [queueHint, setQueueHint] = useState<string | null>(null)
  const [hardCategories, setHardCategories] = useState<Set<string>>(() => new Set())
  const { confirm, confirmDialog } = useConfirm()
  const { askCostChange, costChangeDialog } = useCostChange(vi)
  const help = warehouseHelp(vi)
  const t = (a: string, b: string) => (vi ? a : b)

  const dirty = session.drafts.some((d) => d.evidence.photoUrls.length > 0 || d.lines.some((line) => line.quantity > 0))
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange])
  useEffect(() => {
    let cancelled = false
    listCategories(false)
      .then((tree) => {
        if (!cancelled) setHardCategories(hardCategoryCodes(tree))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const lineIsHard = (line: Pick<ReceiptLine, 'masterSku' | 'sellerSku'>) =>
    skuIsHardCategory(line.masterSku, hardCategories) || skuIsHardCategory(line.sellerSku, hardCategories)

  function patchDraft(id: string, next: (draft: ReceiptDraft) => ReceiptDraft) {
    setSession((prev) => ({
      ...prev,
      drafts: prev.drafts.map((draft) => (draft.id === id ? next(draft) : draft)),
    }))
  }
  function patchActive(next: (draft: ReceiptDraft) => ReceiptDraft) {
    setSession((prev) => ({
      ...prev,
      drafts: prev.drafts.map((draft) => (draft.id === prev.activeId ? next(draft) : draft)),
    }))
  }
  const setHeader = (next: ReceiptHeader | ((prev: ReceiptHeader) => ReceiptHeader)) =>
    patchActive((d) => ({ ...d, header: typeof next === 'function' ? next(d.header) : next }))
  const setLines = (next: ReceiptLine[] | ((prev: ReceiptLine[]) => ReceiptLine[])) =>
    patchActive((d) => ({ ...d, lines: typeof next === 'function' ? next(d.lines) : next }))
  const patch = (next: Partial<ReceiptHeader>) => setHeader((prev) => ({ ...prev, ...next }))
  const patchLine = (key: string, next: Partial<ReceiptLine>) =>
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...next } : line)))

  const problems = receiptProblems(evidence, header, lines, { isAdmin, vi })
  const countIssue = countMismatch(evidence, lines)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState<ReasonValue>(EMPTY_REASON)
  // Từ chối cần đủ bằng chứng như lưu phiếu: ảnh, NCC, số phiếu, và kết quả AI đọc (hoặc mã lần đọc lỗi).
  const canReject =
    evidence.photoUrls.length > 0 &&
    !evidence.pending &&
    Boolean(evidence.scan || evidence.ocrAttemptId) &&
    header.supplier.trim().length >= MIN_SUPPLIER_LENGTH &&
    header.documentNo.trim().length >= MIN_DOCUMENT_NO_LENGTH
  const totalCost = lines.reduce((sum, line) => sum + line.quantity * (line.unitCost ?? 0), 0)
  const total = lines.reduce((sum, line) => sum + line.quantity, 0)
  const docDiffers = documentNoDiffers(header.documentNo, evidence.scan?.documentNo)

  const openSlips = useMemo(() => unmatchedScanLines(evidence.scan, lines), [evidence.scan, lines])
  // Số đang có trong ô lấy theo tồn mới nhất, không theo lúc thêm dòng (phiếu khác vừa lưu vào cùng ô).
  const liveLines = useMemo(() => {
    const stock = new Map(rows.map((row) => [`${row.binLocationId}|${lineSku(row)}`, row]))
    return lines.map((line) => {
      const row = stock.get(`${line.binLocationId}|${lineSku(line)}`)
      return row ? { ...line, onHand: row.quantityOnHand, capacity: row.capacity } : line
    })
  }, [lines, rows])
  const workItems = useMemo<WorkItem[]>(
    () => [
      ...openSlips.map((slip) => ({ key: `slip-${slip.index}`, kind: 'open-slip' as const, slip })),
      ...liveLines.map((line) => ({ key: line.key, kind: 'stock' as const, line })),
    ],
    [openSlips, liveLines],
  )
  const workPaging = usePagedTable(workItems, 5)
  // Nhãn giống nhau ở mọi dòng: chỉ dòng hàng đầu của trang có dấu "?".
  const firstLineKey = workPaging.pagedItems.find((item) => item.kind === 'stock')?.key
  const slipPrice = (line: ReceiptLine) => evidence.scan?.lines.find((slip) => slip.index === line.slipIndex)?.unitPriceVnd
  const manyDocuments = extraDocumentCount(evidence.scan?.documentNo ?? header.documentNo) > 1
  function draftFromEvidence(next: ReceiptEvidenceState, keepLines: ReceiptLine[] = []): ReceiptDraft {
    const scan = next.scan
    const seeded = scan ? seedLinesFromScan(scan, rows).lines : []
    return {
      ...newDraft(keepLines.length > 0 && !scan ? keepLines : seeded),
      evidence: next,
      header: {
        ...EMPTY_HEADER,
        ...headerFromScan(scan, isAdmin),
      },
      photoKey: next.photoUrls.join('|'),
      seededScanId: scan?.scanId ?? '',
    }
  }

  /** AI đọc xong: điền NCC, số phiếu, ngày, và tạo dòng hàng khớp mã trên ảnh. */
  function applyEvidence(next: ReceiptEvidenceState) {
    // Theo đúng phiếu lúc bấm đọc: AI đọc mất vài giây, người nhập có thể đã sang tab khác.
    patchDraft(active.id, (draft) => {
      const key = next.photoUrls.join('|')
      // Quét lại cùng ảnh: kết quả mới thay hẳn kết quả cũ, chỉ giữ ghi chú và lý do lùi ngày.
      if (next.scan && draft.evidence.scan && key === draft.photoKey && next.scan.scanId !== draft.evidence.scan.scanId) {
        return {
          ...draft,
          evidence: next,
          header: {
            ...EMPTY_HEADER,
            ...headerFromScan(next.scan, isAdmin),
            note: draft.header.note,
            backdateReason: draft.header.backdateReason,
          },
          lines: seedLinesFromScan(next.scan, rows).lines,
          slipPick: {},
          seededScanId: next.scan.scanId,
        }
      }
      let headerNext = draft.header
      let linesNext = draft.lines
      let seededScanId = draft.seededScanId
      let slipPickNext = draft.slipPick
      if (key !== draft.photoKey) {
        if (draft.photoKey) {
          headerNext = { ...EMPTY_HEADER }
          linesNext = []
          seededScanId = ''
          slipPickNext = {}
        }
      }
      if (next.pending) {
        return { ...draft, evidence: next, header: headerNext, lines: linesNext, slipPick: slipPickNext, photoKey: key, seededScanId }
      }
      const scan = next.scan
      if (!scan) {
        return {
          ...draft,
          evidence: next,
          header: headerNext,
          lines: linesNext.map((line) => ({ ...line, slipIndex: null })),
          slipPick: slipPickNext,
          photoKey: key,
          seededScanId,
        }
      }
      const filled = headerFromScan(scan, isAdmin)
      headerNext = {
        ...headerNext,
        supplier: headerNext.supplier || filled.supplier,
        documentNo: headerNext.documentNo || filled.documentNo,
        lotCode: headerNext.lotCode || filled.lotCode,
        receivedAt: headerNext.receivedAt || filled.receivedAt,
      }
      if (scan.scanId === seededScanId) {
        return { ...draft, evidence: next, header: headerNext, lines: autoLinkSlip(linesNext, scan), slipPick: slipPickNext, photoKey: key, seededScanId }
      }
      const seeded = seedLinesFromScan(scan, rows)
      const merged =
        linesNext.length === 0
          ? seeded.lines
          : autoLinkSlip(
              [...linesNext.map((line) => ({ ...line, slipIndex: null })), ...seeded.lines.filter((line) => !linesNext.some((l) => lineSku(l) === lineSku(line)))].slice(0, MAX_LINES),
              scan,
            )
      return { ...draft, evidence: next, header: headerNext, lines: merged, slipPick: slipPickNext, photoKey: key, seededScanId: scan.scanId }
    })
  }

  /** Ảnh mới = tờ phiếu khác (NCC / số phiếu khác) → thêm tab, không trộn vào phiếu đang mở. */
  function enqueueEvidence(items: ReceiptEvidenceState[]) {
    if (items.length === 0) return
    const prev = session
    const drafts = [...prev.drafts]
    const keys = new Set(
      drafts.map((d) => receiptDraftKey(d.header.supplier || d.evidence.scan?.supplier, d.header.documentNo || d.evidence.scan?.documentNo, d.evidence.photoUrls[0])),
    )
    let skippedSame = 0
    let overflow = 0
    let activeId = prev.activeId
    const empty = drafts.find((d) => d.evidence.photoUrls.length === 0 && d.lines.every((l) => l.quantity < 1))
    for (const ev of items) {
      const key = receiptDraftKey(ev.scan?.supplier, ev.scan?.documentNo, ev.photoUrls[0])
      if (keys.has(key) && !key.startsWith('photo:') && key !== 'empty') {
        skippedSame += 1
        continue
      }
      if (empty && drafts.some((d) => d.id === empty.id && d.evidence.photoUrls.length === 0)) {
        const filled = { ...draftFromEvidence(ev, empty.lines), id: empty.id, eventId: empty.eventId }
        const at = drafts.findIndex((d) => d.id === empty.id)
        if (at >= 0) drafts[at] = filled
        keys.add(key)
        activeId = empty.id
        continue
      }
      if (drafts.length >= MAX_RECEIPT_DRAFTS) {
        overflow += 1
        continue
      }
      const draft = draftFromEvidence(ev)
      drafts.push(draft)
      keys.add(key)
      if (drafts.length === 2 && prev.drafts.length === 1) activeId = draft.id
      else if (items[0] === ev && empty == null) activeId = draft.id
    }
    const note = [
      skippedSame > 0
        ? t(`Bỏ ${skippedSame} ảnh trùng nhà cung cấp và số phiếu đang mở.`, `Skipped ${skippedSame} photo(s) already in this session.`)
        : '',
      overflow > 0 ? t(`Tối đa ${MAX_RECEIPT_DRAFTS} phiếu một lúc.`, `At most ${MAX_RECEIPT_DRAFTS} receipts at once.`) : '',
    ]
      .filter(Boolean)
      .join(' ')
    if (note) setError(note)
    else if (drafts.length > 1 && items.length > 1) {
      setQueueHint(
        t(
          `Đã tách ${String(items.length)} ảnh thành ${String(drafts.length)} phiếu. Mỗi nhà cung cấp lưu riêng.`,
          `Split ${String(items.length)} photos into ${String(drafts.length)} receipts. Save each supplier separately.`,
        ),
      )
    } else if (drafts.length > prev.drafts.length) {
      setQueueHint(t('Đã thêm phiếu mới. Lưu từng phiếu một.', 'Added another receipt. Save them one at a time.'))
    }
    const firstNew = drafts.find((d) => items.some((ev) => ev.photoUrls[0] && d.evidence.photoUrls[0] === ev.photoUrls[0]))
    setSession({ drafts, activeId: firstNew?.id ?? activeId })
  }

  async function confirmRescan(): Promise<boolean> {
    if (!evidence.scan || !editedSinceScan(evidence.scan, header, lines, rows, isAdmin)) return true
    return confirm({
      title: t('Quét lại phiếu này?', 'Scan this slip again?'),
      message: t(
        'Số lượng, giá và thông tin phiếu bạn đã sửa sẽ được thay bằng kết quả quét mới.',
        'The counts, prices and slip details you edited will be replaced by the new scan.',
      ),
      confirmLabel: t('Quét lại', 'Scan again'),
      cancelLabel: t('Giữ như cũ', 'Keep as is'),
    })
  }

  async function leave() {
    if (
      dirty &&
      !(await confirm({
        title:
          session.drafts.length > 1
            ? t(`Bỏ ${String(session.drafts.length)} phiếu đang nhập?`, `Discard ${String(session.drafts.length)} receipts?`)
            : t('Bỏ phiếu đang nhập?', 'Discard this receipt?'),
        message: t('Ảnh phiếu và số đã đếm sẽ không được lưu.', 'The photo and counts will be lost.'),
        confirmLabel: t('Bỏ phiếu', 'Discard'),
        cancelLabel: t('Nhập tiếp', 'Keep editing'),
        danger: true,
      }))
    ) {
      return
    }
    onClose()
  }

  function blankSession(): ReceiptSession {
    const first = newDraft((() => {
      const row = rows.find((r) => r.id === initialRowId)
      return row ? [lineFromRow(row)] : []
    })())
    return { drafts: [first], activeId: first.id }
  }

  const canReset =
    session.drafts.length > 1 ||
    session.drafts.some(
      (d) =>
        d.evidence.photoUrls.length > 0 ||
        d.lines.some((line) => line.quantity > 0) ||
        d.header.supplier.trim() !== '' ||
        d.header.documentNo.trim() !== '' ||
        d.header.note.trim() !== '' ||
        d.header.lotCode.trim() !== '',
    )

  async function resetForm(): Promise<void> {
    if (!canReset || busy) return
    if (
      !(await confirm({
        title: t('Xóa nội dung đang nhập?', 'Clear what you entered?'),
        message: t('Ảnh phiếu và số đã đếm sẽ mất. Vẫn ở trang lập phiếu.', 'Photos and counts will be lost. You stay on this page.'),
        confirmLabel: t('Xóa nội dung', 'Clear'),
        cancelLabel: t('Giữ lại', 'Keep'),
        danger: true,
      }))
    ) {
      return
    }
    setSession(blankSession())
    setError(null)
    setSavedNotice(null)
    setQueueHint(null)
  }

  async function dismissDraft(id: string): Promise<void> {
    const draft = session.drafts.find((d) => d.id === id)
    if (!draft || session.drafts.length < 2) return
    const label = receiptDraftLabel(draft, vi)
    const hasWork = draft.evidence.photoUrls.length > 0 || draft.lines.some((line) => line.quantity > 0)
    if (
      hasWork &&
      !(await confirm({
        title: t(`Tắt phiếu ${label}?`, `Close ${label}?`),
        message: t('Phiếu còn lại vẫn mở. Ảnh và số đếm của phiếu này sẽ mất.', 'The other receipts stay. This photo and counts will be lost.'),
        confirmLabel: t('Tắt phiếu này', 'Close this receipt'),
        cancelLabel: t('Giữ lại', 'Keep'),
        danger: true,
      }))
    ) {
      return
    }
    const next = nextDraftAfterClose(session.drafts, id, session.activeId)
    if (!next) return
    setError(null)
    setQueueHint(
      next.drafts.length > 1
        ? t(`Đã tắt. Còn ${String(next.drafts.length)} phiếu — bấm tab để đổi.`, `Closed. ${String(next.drafts.length)} left — use the tabs.`)
        : t(`Đã tắt. Còn phiếu ${receiptDraftLabel(next.drafts[0]!, vi)}.`, `Closed. ${receiptDraftLabel(next.drafts[0]!, false)} is still open.`),
    )
    setSession(next)
  }

  /** Các ô sẽ vượt sức chứa theo số đang nhập, dạng "mã ô (sau nhập/sức chứa)". */
  const overBins = liveLines
    .filter((line) => line.capacity !== null && line.onHand + line.quantity > line.capacity)
    .map((line) => `${line.binCode} (${line.onHand + line.quantity}/${line.capacity})`)

  async function submit(input: CreateStockReceiptInput): Promise<StockReceiptRecord | null> {
    try {
      return await createStockReceipt(warehouseId, input)
    } catch (err: unknown) {
      const blocked = describeBinPlacementBlock(err, vi)
      if (blocked) throw new Error(blocked, { cause: err })
      const code = getApiErrorCode(err)
      if (code === 'WH_RECEIPT_PRICE_CONFLICT') setConflictSku(getApiErrorDetailString(err, 'sku'))
      if (code === 'WH_BIN_OVER_CAPACITY' && !input.force) {
        const ok = await confirm({
          title: t('Ô vượt sức chứa', 'Bin over capacity'),
          message: overCapacityQuestion(
            err,
            vi,
            overBins.length > 1
              ? t(`Vẫn lưu là cho vượt cả: ${overBins.join(', ')}. Vẫn lưu phiếu?`, `This allows all of: ${overBins.join(', ')}. Save?`)
              : t('Vẫn lưu phiếu?', 'Save the receipt anyway?'),
          ),
          confirmLabel: t('Vẫn lưu', 'Save anyway'),
          cancelLabel: t('Xem lại', 'Go back'),
        })
        return ok ? submit({ ...input, force: true }) : null
      }
      const changes = costChangesOf(err)
      if (changes && !input.confirm_cost_change) {
        // `lines[]` đã gửi giữ nguyên thứ tự các dòng hàng trên form.
        const stockLines = workItems.filter((item) => item.kind === 'stock')
        const keys = changes.flatMap((change) => change.lineIndexes.flatMap((i) => stockLines[i]?.key ?? []))
        // Mở sẵn trang có dòng đầu tiên để ô giá của dòng đó nhận được con trỏ.
        const at = workItems.findIndex((item) => item.key === keys[0])
        if (at >= 0) workPaging.setPage(Math.floor(at / workPaging.pageSize) + 1)
        const ok = await askCostChange({
          changes: changes.map((change) => ({ ...change, typedUnitCostVnd: input.lines[change.lineIndexes[0] ?? -1]?.unit_cost_vnd })),
          confirmLabel: t('Giá đúng, lưu phiếu', 'Price is right, save'),
          priceFieldId: `cost-${keys[0] ?? ''}`,
        })
        if (ok) return submit({ ...input, confirm_cost_change: true })
        setCostChanged({ draftId: session.activeId, keys })
        return null
      }
      throw err
    }
  }

  /** Xong một phiếu (lưu hoặc từ chối): đóng tab này, còn phiếu khác thì mở tiếp. */
  function finishDraft(message: string) {
    const remaining = nextDraftAfterClose(session.drafts, active.id, active.id)
    if (!remaining) {
      clearDraft(sessionKey)
      onSaved(message)
      return
    }
    setSavedNotice(message)
    onStockChanged?.()
    setQueueHint(
      remaining.drafts.length > 1
        ? t(`Còn ${String(remaining.drafts.length)} phiếu. Bấm tab để đổi.`, `${String(remaining.drafts.length)} receipts left. Use the tabs.`)
        : t('Còn phiếu này.', 'This receipt is still open.'),
    )
    setError(null)
    setSession(remaining)
  }

  /** Từ chối cả lô: không nhập kho, lưu lại bằng chứng và báo Admin + chủ shop. */
  async function rejectLot() {
    if (busy || !isReasonComplete(rejectReason) || !canReject) return
    setBusy(true)
    setError(null)
    try {
      const receipt = await rejectStockReceipt(warehouseId, {
        document_photo_urls: evidence.photoUrls,
        ocr_scan_id: evidence.scan?.scanId,
        ocr_attempt_id: evidence.scan ? undefined : (evidence.ocrAttemptId ?? undefined),
        supplier: header.supplier.trim(),
        supplier_document_no: header.documentNo.trim(),
        lot_code: header.lotCode.trim() || undefined,
        reason_code: rejectReason.code,
        reason_note: reasonNote(rejectReason),
        lines: buildRejectLines(lines),
        client_event_id: active.eventId,
      })
      setRejectOpen(false)
      setRejectReason(EMPTY_REASON)
      finishDraft(
        t(
          `Đã từ chối lô ${receipt.receiptCode}, không nhập kho. Đã báo Admin và chủ cửa hàng.`,
          `Lot ${receipt.receiptCode} rejected, nothing received. Admin and owner notified.`,
        ),
      )
    } catch (err: unknown) {
      setRejectOpen(false)
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (problems.length > 0 || busy) return
    setBusy(true)
    setError(null)
    setConflictSku(null)
    setCostChanged(null)
    try {
      const receipt = await submit(
        buildReceiptInput(
          evidence,
          header,
          lines.map((line) => (lineIsHard(line) ? { ...line, keepExtra: false } : line)),
          active.eventId,
        ),
      )
      if (!receipt) return
      await openWarehouseDocument(stockReceiptDocumentPath(warehouseId, receipt.id)).catch(() => {
        // Phiếu đã lưu, in lại được ở tab Phiếu nhập.
      })
      if (receipt.totalQuantity > 0 && receipt.totalQuantity !== total) {
        setError(
          t(
            `Phiếu ${receipt.receiptCode} đã được lưu từ lần bấm trước với ${receipt.totalQuantity} cái. Số vừa sửa (${total} cái) CHƯA được ghi — về tồn kho, mở tab Phiếu nhập để kiểm tra.`,
            `Receipt ${receipt.receiptCode} was already saved with ${receipt.totalQuantity} items; your edit was not recorded.`,
          ),
        )
        return
      }
      if (savedCostDiffers(lines, receipt.lines)) {
        setError(
          t(
            `Phiếu ${receipt.receiptCode} đã được lưu từ lần bấm trước. Giá vừa sửa CHƯA được ghi — về tồn kho, mở tab Phiếu nhập để kiểm tra.`,
            `Receipt ${receipt.receiptCode} was already saved; your price edit was not recorded.`,
          ),
        )
        return
      }
      const flags = (receipt.warnings ?? []).map((code) => warningText(code, receipt, vi))
      const reserved = movedToReserve(lines, receipt.lines)
      if (reserved > 0) flags.unshift(t(`${reserved} cái dư đã vào khu dự trữ`, `${reserved} overflow items went to reserve`))
      if (receipt.ocrStatus === 'mismatch') flags.unshift(t('lệch phiếu, đã báo chủ shop', 'flagged as mismatch'))
      finishDraft(`${t('Đã lưu phiếu', 'Saved receipt')} ${receipt.receiptCode} · ${lines.length} ${t('dòng', 'lines')} · ${total} ${t('cái', 'items')}${flags.length ? ` · ${flags.join(' · ')}` : ''}.`)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Lập phiếu nhập', 'New receipt')}
        description={
          session.drafts.length > 1
            ? t(
                `${String(session.drafts.length)} phiếu đang nhập — mỗi nhà cung cấp một phiếu.`,
                `${String(session.drafts.length)} receipts in progress — one per supplier.`,
              )
            : undefined
        }
        titleExtra={
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="sm" icon={<RotateCcw />} disabled={busy || !canReset} onClick={() => void resetForm()}>
              {t('Làm lại', 'Reset')}
            </Button>
            <Button variant="ghost" size="sm" icon={<ArrowLeft />} onClick={() => void leave()} disabled={busy}>
              {t('Về tồn kho', 'Back to stock')}
            </Button>
          </div>
        }
      />

      {session.drafts.length > 1 ? (
        <Tabs
          value={active.id}
          onValueChange={(id) => {
            setError(null)
            setSession((prev) => ({ ...prev, activeId: id }))
          }}
          className="gap-1"
        >
          <TabsList aria-label={t('Các phiếu đang nhập', 'Receipts in progress')}>
            {session.drafts.map((draft, i) => {
              const label = receiptDraftLabel(draft, vi)
              return (
                <span key={draft.id} className="inline-flex max-w-[18rem] items-center">
                  <TabsTrigger value={draft.id} className="min-w-0 max-w-[14rem] truncate" title={label}>
                    {`${String(i + 1)}. ${label}`}
                  </TabsTrigger>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    className="-mb-px hover:bg-danger-soft hover:text-danger"
                    aria-label={t(`Tắt phiếu ${label}`, `Close ${label}`)}
                    disabled={busy}
                    onClick={() => void dismissDraft(draft.id)}
                  >
                    <X />
                  </Button>
                </span>
              )
            })}
          </TabsList>
          <p className="text-xs text-ink-muted">
            {t('Tab đổi phiếu. X tắt một phiếu, phiếu còn lại vẫn mở.', 'Tabs switch slips. X closes one; the others stay.')}
          </p>
        </Tabs>
      ) : null}

      {queueHint ? (
        <Alert tone="info" onClose={() => setQueueHint(null)}>
          {queueHint}
        </Alert>
      ) : null}

      {savedNotice ? (
        <Alert tone="success" onClose={() => setSavedNotice(null)}>
          {savedNotice}
        </Alert>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="space-y-3">
          <ReceiptEvidencePanel
            photosOnly
            vi={vi}
            warehouseId={warehouseId}
            itemCodes={lines.flatMap(lineCodes)}
            quantity={0}
            onQuantityChange={() => undefined}
            value={evidence}
            onChange={applyEvidence}
            confirmRescan={confirmRescan}
            onQueue={enqueueEvidence}
            queueRoom={Math.max(
              0,
              MAX_RECEIPT_DRAFTS - session.drafts.filter((d) => d.evidence.photoUrls.length > 0).length + (evidence.photoUrls.length > 0 ? 0 : 1),
            )}
          />
          <Input
            label={t('Số phiếu nhà cung cấp', 'Supplier document no.')}
            hint={
              manyDocuments
                ? t('Ảnh có nhiều số phiếu — chụp từng tờ rồi thêm phiếu. Đã lấy số đầu.', 'This photo shows several numbers. Photograph each slip. The first number was kept.')
                : t('In trên tờ phiếu. Mỗi tờ chỉ nhập được một lần.', 'Printed on the slip; usable once.')
            }
            required
            minLength={MIN_DOCUMENT_NO_LENGTH}
            maxLength={60}
            placeholder={t('VD: PX-2026-0012', 'e.g. PX-2026-0012')}
            value={header.documentNo}
            onChange={(e) => patch({ documentNo: e.target.value })}
          />
          {docDiffers ? (
            <ReasonField
              vi={vi}
              label={t(`AI đọc số "${evidence.scan?.documentNo ?? ''}" — vì sao khác?`, 'Why does the number differ?')}
              options={DOCUMENT_NO_MISMATCH_REASONS}
              value={header.documentNoReason}
              onChange={(documentNoReason) => patch({ documentNoReason })}
            />
          ) : null}
          <Input
            label={t('Nhà cung cấp', 'Supplier')}
            required
            minLength={MIN_SUPPLIER_LENGTH}
            maxLength={120}
            placeholder={t('VD: Xưởng may Bình Tân', 'e.g. Binh Tan Garment')}
            value={header.supplier}
            onChange={(e) => patch({ supplier: e.target.value })}
          />
          <details className="rounded-lg border border-line bg-surface" open={isBackdated(header.receivedAt) || undefined}>
            <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-focus">
              {t('Thông tin thêm', 'More details')}
              <span className="font-normal text-ink-muted">
                {header.receivedAt || header.lotCode || header.note
                  ? t(' · đã điền', ' · filled')
                  : t(' · ngày nhập, mã lô, ghi chú', ' · date, lot code, note')}
              </span>
            </summary>
            <div className="space-y-3 border-t border-line p-3">
          <Input
            label={t('Ngày nhập', 'Received at')}
            help={help.receivedAt}
            hint={t('Để trống là lúc lưu.', 'Blank = now.')}
            type="datetime-local"
            min={isAdmin ? undefined : earliestLocal()}
            value={header.receivedAt}
            onChange={(e) => patch({ receivedAt: e.target.value })}
          />
          {isAdmin && isBackdated(header.receivedAt) ? (
            <ReasonField
              vi={vi}
              label={t(`Vì sao lùi hơn ${BACKDATE_LIMIT_DAYS} ngày?`, 'Why backdate this far?')}
              options={BACKDATE_REASONS}
              value={header.backdateReason}
              onChange={(backdateReason) => patch({ backdateReason })}
            />
          ) : null}
          <Input
            label={t('Mã lô', 'Lot code')}
            help={help.lotCode}
            hint={t('Để trống để hệ thống tự đặt.', 'Blank = automatic.')}
            maxLength={40}
            placeholder={t('VD: LO-2026-12-A', 'e.g. LO-2026-12-A')}
            value={header.lotCode}
            onChange={(e) => patch({ lotCode: e.target.value })}
          />
          <Input
            label={t('Ghi chú', 'Note')}
            maxLength={500}
            placeholder={t('VD: Thùng số 2 móp góc', 'e.g. Box 2 dented')}
            value={header.note}
            onChange={(e) => patch({ note: e.target.value })}
          />
            </div>
          </details>
        </div>

        <section className="@container min-w-0 rounded-lg border border-line bg-surface" aria-label={t('Hàng nhập', 'Lines')}>
          <div className="border-b border-line px-3 py-2">
            <p className="text-sm font-semibold text-ink">
              {openSlips.length > 0 && lines.length === 0
                ? t('Hàng trên phiếu', 'On the slip')
                : t(
                    `Hàng · ${String(openSlips.length)} chưa khớp · ${String(lines.length)} đã thêm`,
                    `Items · ${String(openSlips.length)} unmatched · ${String(lines.length)} added`,
                  )}
            </p>
            {unmatchedWarehouseNotice(openSlips.length, vi) ? (
              <Alert tone="warning" className="mt-2" title={t('Vui lòng kiểm tra lại phiếu hàng', 'Please check the supplier slip')}>
                {unmatchedWarehouseNotice(openSlips.length, vi)}
              </Alert>
            ) : null}
          </div>

          {/* Khung hẹp có dòng rồi thì mỗi ô tự mang nhãn, không cần hàng tiêu đề. */}
          <div
            className={cn(
              'border-b border-line bg-surface-alt px-3 py-2 text-xs font-semibold text-ink @3xl:grid @3xl:items-center',
              LINE_GRID,
              workItems.length > 0 ? 'hidden' : 'flex flex-wrap gap-x-4 gap-y-1',
            )}
          >
            <span>{t('Mã hàng', 'Item')}</span>
            <span><HelpLabel help={help.binFill}>{t('Ô', 'Bin')}</HelpLabel></span>
            <span className="@3xl:text-right"><HelpLabel help={help.counted}>{t('Số đếm', 'Counted')}</HelpLabel></span>
            <span className="@3xl:text-right"><HelpLabel help={help.unitCost}>{t('Giá nhập 1 cái', 'Unit cost')}</HelpLabel></span>
            <span className="@3xl:text-right">{t('Thành tiền', 'Amount')}</span>
          </div>

          {workItems.length === 0 ? (
            <div className="space-y-1 px-3 py-10 text-center text-sm text-ink-muted">
              <p className="flex items-center justify-center gap-2">
                <Plus className="size-4" aria-hidden />
                {t('Chụp phiếu để điền hàng.', 'Photograph the slip to fill lines.')}
              </p>
              <p>{t('AI đọc được đơn giá thì điền sẵn, sửa lại được.', 'If AI can read the unit price it is filled in, and you can edit it.')}</p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {workPaging.pagedItems.map((item) => {
                if (item.kind === 'open-slip') {
                  const slip = item.slip
                  return (
                    <li key={item.key} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 px-3 py-2', LINE_GRID)}>
                      <p className="min-w-0 truncate text-sm text-ink @3xl:col-span-2">
                        <span className="font-medium">{slip.code || slip.text}</span>
                        {slip.code && slip.text && slip.text !== slip.code ? (
                          <span className="text-ink-muted">{` · ${slip.text}`}</span>
                        ) : null}
                      </p>
                      <p className="text-right text-sm tabular-nums text-ink-muted">{t(`${slip.quantity} cái`, `${slip.quantity}`)}</p>
                    </li>
                  )
                }
                const line = item.line
                const slipQty = slipQuantity(evidence, line.slipIndex)
                const group = slipGroup(lines, line)
                const showResult = slipQty !== null && group[group.length - 1] === line && group.every((l) => l.quantity > 0)
                const counted = group.reduce((sum, l) => sum + l.quantity, 0)
                const mismatch = isMismatch(evidence, lines, line)
                const across = group.length > 1 ? t(` (cộng ${group.length} ô)`, ` (${group.length} bins)`) : ''
                const slipLabel = evidence.scan?.lines.find((l) => l.index === line.slipIndex)
                const hard = lineIsHard(line)
                const overflowNote = pickOverflowNote({ ...line, hard }, vi)
                const fill = projectBinFill({ ...line, hard })
                const first = line.key === firstLineKey
                const costDiffers = costChanged?.draftId === session.activeId && costChanged.keys.includes(line.key)
                return (
                  <li key={line.key} className="space-y-2 px-3 py-2.5">
                    <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2', LINE_GRID)}>
                      <div className="min-w-0 @3xl:contents">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold break-words text-ink">{displaySku(line)}</p>
                          {slipLabel ? <p className="text-xs break-words text-ink-muted">{slipLabel.text}</p> : null}
                        </div>
                        <p className="min-w-0 text-xs text-ink-muted">
                          <span className="font-mono break-words @3xl:block">{binDisplayCode(line.binCode)}</span>
                          <span className="@3xl:hidden"> · </span>
                          <span className="whitespace-nowrap tabular-nums">
                            {fill && line.quantity > 0
                              ? `${line.onHand} → ${fill.inBin}/${line.capacity}`
                              : `${line.onHand}/${line.capacity ?? '—'}`}
                            {first ? <span className="@3xl:hidden"><HelpTip help={help.binFill} /></span> : null}
                          </span>
                          {line.inReserve ? <span className="@3xl:block"><span className="@3xl:hidden"> · </span>{t('khu lưu trữ', 'reserve')}</span> : null}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        className="@3xl:order-last"
                        aria-label={t(`Bỏ dòng ${displaySku(line)} ở ${line.binCode}`, `Remove ${displaySku(line)}`)}
                        onClick={() =>
                          setLines((prev) => autoLinkSlip(prev.filter((l) => l.key !== line.key), evidence.scan, lineSku(line)))
                        }
                      >
                        <Trash2 />
                      </Button>
                      <div className="col-span-2 grid grid-cols-2 items-start gap-2 @3xl:contents">
                      <CountInput
                        wrapperClassName={COLUMN_FIELD}
                        label={t('Số đếm', 'Counted')}
                        help={first ? help.counted : undefined}
                        hint={line.suggested ? t(`Gợi ý: ${line.suggested}`, `Suggested: ${line.suggested}`) : undefined}
                        value={line.quantity || ''}
                        min={1}
                        max={MAX_LINE_QUANTITY}
                        onChange={(e) =>
                          patchLine(line.key, {
                            quantity: Math.min(MAX_LINE_QUANTITY, Math.max(0, Number(e.target.value) || 0)),
                          })
                        }
                      />
                      <MoneyInput
                        id={`cost-${line.key}`}
                        wrapperClassName={COLUMN_FIELD}
                        label={t('Giá nhập 1 cái', 'Unit cost')}
                        help={first ? help.unitCost : undefined}
                        placeholder={t('VD: 90.000', 'e.g. 90.000')}
                        hint={slipPrice(line) ? t(`Phiếu ghi: ${formatVnd(slipPrice(line) ?? 0)}`, `On the slip: ${formatVnd(slipPrice(line) ?? 0)}`) : undefined}
                        value={line.unitCost}
                        error={
                          line.unitCost !== undefined && line.unitCost < 1
                            ? t('Phải lớn hơn 0', 'Must be above 0')
                            : (line.unitCost ?? 0) > MAX_UNIT_COST_VND
                              ? t(`Tối đa ${formatVnd(MAX_UNIT_COST_VND)}`, `Max ${formatVnd(MAX_UNIT_COST_VND)}`)
                              : conflictSku !== null && lineCodes(line).includes(conflictSku)
                                ? t('Mã này đang có 2 giá trên phiếu', 'This SKU has 2 prices')
                                : costDiffers
                                  ? t('Khác lần nhập trước', 'Differs from last time')
                                  : undefined
                        }
                        onValueChange={(unitCost) => {
                          setConflictSku(null)
                          setCostChanged(null)
                          setLines((prev) => withUnitCost(prev, lineSku(line), unitCost))
                        }}
                      />
                      <p className="col-span-2 flex items-baseline justify-between gap-3 text-sm text-ink @3xl:col-span-1 @3xl:block @3xl:text-right">
                        <span className="font-medium @3xl:sr-only">{t('Thành tiền', 'Amount')} </span>
                        <LineAmount quantity={line.quantity} unitCost={line.unitCost} />
                      </p>
                      </div>
                    </div>
                    {line.slipIndex === null && evidence.scan ? (
                      <Select
                        label={t('Dòng trên phiếu', 'Slip line')}
                        help={help.slipLine}
                        value=""
                        onChange={(next) => patchLine(line.key, { slipIndex: next === '' ? null : Number(next) })}
                        options={[
                          { value: '', label: t('— Không gắn —', '— None —') },
                          ...evidence.scan.lines.map((l) => ({
                            value: String(l.index),
                            label: `${l.index + 1}. ${l.text}${l.code ? ` (${l.code})` : ''}`,
                            disabled: lines.some((other) => other.slipIndex === l.index && lineSku(other) !== lineSku(line)),
                          })),
                        ]}
                      />
                    ) : null}
                    {line.matchedBy === 'name' ? (
                      <p role="status" className="text-xs text-ink-muted">
                        {t(
                          'AI nhận ra mã này theo tên trên phiếu (phiếu không in mã). Kiểm tra lại đúng sản phẩm.',
                          'Matched by the name on the slip (no code printed). Check it is the right product.',
                        )}
                      </p>
                    ) : null}
                    {overflowNote ? (
                      <p role="status" className="text-xs font-medium text-warning">
                        {overflowNote}
                      </p>
                    ) : null}
                    {showResult ? (
                      <p className={mismatch ? 'text-xs font-semibold text-danger' : 'text-xs text-success'}>
                        {mismatch
                          ? t(
                              `Phiếu ghi ${slipQty}, đếm ${counted}${across}: ${counted > (slipQty ?? 0) ? 'dư' : 'thiếu'} ${Math.abs(counted - (slipQty ?? 0))}`,
                              `Slip ${slipQty}, counted ${counted}${across}`,
                            )
                          : t(`Khớp phiếu: ${slipQty} cái${across}`, `Matches the slip: ${slipQty}${across}`)}
                      </p>
                    ) : null}
                    {line.capacity !== null && !line.inReserve && !hard && line.onHand + line.quantity > line.capacity ? (
                      <div className="flex items-center">
                        <Checkbox
                          checked={line.keepExtra === true}
                          onChange={(e) => patchLine(line.key, { keepExtra: e.target.checked })}
                          label={t(
                            'Giữ phần dư trong ô (tối đa sức chứa +30%, hàng mềm)',
                            'Keep the extra in the bin (up to capacity +30%, soft goods)',
                          )}
                        />
                        <span className="shrink-0">
                          <HelpTip help={help.keepExtra} />
                        </span>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
          {workPaging.total > workPaging.pageSize ? (
            <ReceiptListPager vi={vi} paging={workPaging} />
          ) : null}

          {countIssue.total > 0 ? (
            <div className="space-y-3 border-t border-line p-3">
              <Alert tone="danger" title={t('Hàng không khớp phiếu', 'The goods do not match the slip')}>
                {[
                  countIssue.mismatched > 0 ? t(`${countIssue.mismatched} mục lệch số`, `${countIssue.mismatched} count mismatch`) : '',
                  countIssue.unmatched > 0 ? t(`${countIssue.unmatched} dòng chưa khớp phiếu`, `${countIssue.unmatched} unmatched line(s)`) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {'. '}
                {t('Đếm lại cho đúng số trên phiếu, hoặc chọn một trong hai cách dưới đây.', 'Recount to match the slip, or pick one of the options below.')}
              </Alert>
              <ul className="divide-y divide-line rounded-lg border border-line bg-surface-alt">
                <li className="space-y-2 p-3">
                  <Switch
                    checked={header.aiMisread}
                    onChange={(aiMisread) => patch({ aiMisread })}
                    disabled={!evidence.scan}
                    label={<span className="font-medium">{t('AI đọc sai phiếu — nhận theo số tôi đếm', 'The AI misread the slip — receive my count')}</span>}
                  />
                  <p className="text-xs text-ink-muted">
                    {evidence.scan
                      ? t('Hàng vào kho theo số đếm tay. Phiếu gắn cờ, Admin sẽ xem lại ảnh.', 'Stock goes in by your count. The receipt is flagged for the admin to check the photo.')
                      : t('Chỉ dùng được khi AI đã đọc phiếu.', 'Only available once the AI has read the slip.')}
                  </p>
                  {header.aiMisread ? (
                    <Input
                      label={t('Ghi chú (không bắt buộc)', 'Note (optional)')}
                      value={header.aiMisreadNote}
                      maxLength={300}
                      onChange={(e) => patch({ aiMisreadNote: e.target.value })}
                    />
                  ) : null}
                </li>
                <li className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink">{t('Không nhận lô này', 'Do not receive this lot')}</p>
                    <p className="text-xs text-ink-muted">
                      {canReject
                        ? t('Hàng không nhập kho; phiếu được lưu làm bằng chứng và báo Admin.', 'Nothing is received; the slip is kept as evidence and the admin is told.')
                        : t('Cần ảnh phiếu đã đọc xong, nhà cung cấp và số phiếu.', 'Needs a slip photo that has been read, the supplier and the document number.')}
                    </p>
                  </div>
                  <Button variant="danger" size="sm" disabled={!canReject || busy} onClick={() => setRejectOpen(true)}>
                    {t('Từ chối lô', 'Reject the lot')}
                  </Button>
                </li>
              </ul>
            </div>
          ) : null}

          <div className="sticky -bottom-6 space-y-2 rounded-b-lg border-t border-line bg-surface p-3">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-5 text-sm text-ink">
                  <span className="font-semibold">
                    {openSlips.length > 0 && lines.length === 0
                      ? t('Chưa lưu được', 'Cannot save yet')
                      : total > 0
                        ? `${lines.length} ${t('dòng', 'lines')} · ${total} ${t('cái', 'items')}`
                        : t('Chưa đếm hàng', 'No count yet')}
                  </span>
                  {total > 0 && totalCost > 0 ? (
                    <span>
                      {t('Tổng tiền hàng', 'Total cost')}{' '}
                      <span className="whitespace-nowrap">
                        <strong className="font-semibold tabular-nums">{formatVnd(totalCost)}</strong>
                        <HelpTip help={help.receiptTotal} />
                      </span>
                    </span>
                  ) : null}
                </p>
                {header.aiMisread && countIssue.total > 0 ? (
                  <p className="text-xs font-semibold text-warning">
                    {t('Nhận theo số đếm tay: phiếu gắn cờ "AI đọc sai", Admin sẽ xem ảnh.', 'Received by hand count: flagged "AI misread" for the admin.')}
                  </p>
                ) : null}
                {openSlips.length > 0 ? (
                  <p role="status" className="text-xs text-ink-muted">
                    {t('Kiểm tra lại phiếu hàng trước khi lưu.', 'Check the supplier slip before saving.')}
                  </p>
                ) : problems.length > 0 ? (
                  <p role="status" className="text-xs text-ink-muted">
                    {t('Còn thiếu: ', 'Missing: ')}
                    {problems.join(', ')}.
                  </p>
                ) : null}
              </div>
              <Button loading={busy} disabled={problems.length > 0 || openSlips.length > 0} onClick={() => void save()}>
                {session.drafts.length > 1
                  ? t(`Lưu ${header.documentNo.trim() || t('phiếu này', 'this slip')}`, `Save ${header.documentNo.trim() || 'this slip'}`)
                  : t('Lưu phiếu nhập', 'Save receipt')}
              </Button>
            </div>
          </div>
        </section>
      </div>
      <Modal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        busy={busy}
        title={t('Từ chối cả lô này?', 'Reject this whole lot?')}
        description={t(
          'Hàng không được nhập kho. Phiếu được lưu làm bằng chứng, Admin và chủ cửa hàng được báo. Số phiếu này bị khoá: nhà cung cấp phải giao lại bằng phiếu mới.',
          'Nothing is received. The slip is kept as evidence and the admin and owner are notified. This slip number is locked.',
        )}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setRejectOpen(false)}>
              {t('Xem lại', 'Go back')}
            </Button>
            <Button variant="danger" loading={busy} disabled={!isReasonComplete(rejectReason)} onClick={() => void rejectLot()}>
              {t('Từ chối lô', 'Reject the lot')}
            </Button>
          </>
        }
      >
        <ReasonField
          vi={vi}
          label={t('Lý do từ chối', 'Reason')}
          options={REJECT_LOT_REASONS}
          value={rejectReason}
          onChange={setRejectReason}
        />
      </Modal>
      {confirmDialog}
      {costChangeDialog}
    </div>
  )
}

/** "40 × 90.000 = 3.600.000 đ"; cột hẹp thì xuống dòng ngay sau dấu bằng. */
function LineAmount({ quantity, unitCost }: { quantity: number; unitCost: number | undefined }) {
  if (quantity <= 0 || !isValidUnitCost(unitCost)) return <span className="text-ink-muted">—</span>
  return (
    <span className="tabular-nums">
      <span className="whitespace-nowrap text-ink-muted">
        {quantity.toLocaleString('vi-VN')} × {unitCost.toLocaleString('vi-VN')} =
      </span>{' '}
      <span className="font-medium whitespace-nowrap">{formatVnd(quantity * unitCost)}</span>
    </span>
  )
}

function ReceiptListPager({ vi, paging }: { vi: boolean; paging: PagedTable<unknown> }) {
  return (
    <Pagination
      rangeStart={paging.rangeStart}
      rangeEnd={paging.rangeEnd}
      total={paging.total}
      page={paging.page}
      totalPages={paging.totalPages}
      onPageChange={(page) => paging.setPage(page)}
      pageSize={paging.pageSize}
      pageSizes={RECEIPT_PAGE_SIZES}
      onPageSizeChange={paging.setPageSize}
      locale={vi ? 'vi' : 'en'}
      className="border-0 px-3 py-2"
    />
  )
}
