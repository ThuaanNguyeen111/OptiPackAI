import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import {
  createStockReceipt,
  getPutawaySuggestion,
  openWarehouseDocument,
  stockReceiptDocumentPath,
} from '../../api/warehouse.api'
import { formatApiError, getApiErrorCode } from '../../lib/api'
import { describeBinPlacementBlock, overCapacityQuestion } from '../../lib/bin-placement'
import { platformName } from '../../lib/platforms'
import {
  BACKDATE_REASONS,
  DOCUMENT_NO_MISMATCH_REASONS,
  EMPTY_REASON,
  MISMATCH_REASONS,
  PARTIAL_REASONS,
} from '../../lib/reason-codes'
import type { CreateStockReceiptInput, StockReceiptRecord } from '../../types/warehouse-admin'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Input, NumberInput } from '../ui/Input'
import { PageHeader } from '../ui/PageHeader'
import { ReasonField } from '../ui/ReasonField'
import { Select } from '../ui/Select'
import { useConfirm } from '../ui/use-confirm'
import { ReceiptEvidencePanel } from './ReceiptEvidencePanel'
import { clearDraft, useDraft } from '../../lib/draft-store'
import { EMPTY_RECEIPT_EVIDENCE, type ReceiptEvidenceState } from './receipt-evidence'
import {
  BACKDATE_LIMIT_DAYS,
  MAX_LINES,
  MAX_LINE_QUANTITY,
  MIN_DOCUMENT_NO_LENGTH,
  MIN_SUPPLIER_LENGTH,
  autoLinkSlip,
  buildReceiptInput,
  documentNoDiffers,
  groupReason,
  isBackdated,
  isMismatch,
  displaySku,
  lineCodes,
  lineSku,
  mismatchGroups,
  movedToReserve,
  ocrDateToLocal,
  partialInfo,
  receiptProblems,
  seedLinesFromScan,
  slipGroup,
  slipQuantity,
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
  binLocationId: string
  binLabel: string
  quantityOnHand: number
  capacity: number | null
}

const EMPTY_HEADER: ReceiptHeader = {
  receivedAt: '',
  backdateReason: EMPTY_REASON,
  lotCode: '',
  supplier: '',
  documentNo: '',
  documentNoReason: EMPTY_REASON,
  note: '',
  partialReason: EMPTY_REASON,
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
  /** Báo trang đang có dữ liệu chưa lưu (để hỏi trước khi đổi kho). */
  onDirtyChange?: (dirty: boolean) => void
}) {
  // Ảnh phiếu giữ theo kho: đổi trang rồi quay lại vẫn còn, lưu xong mới xoá.
  const evidenceKey = `receipt-evidence:new-receipt:${warehouseId}`
  const [evidence, setEvidence] = useDraft<ReceiptEvidenceState>(evidenceKey, EMPTY_RECEIPT_EVIDENCE)
  const [header, setHeader] = useState<ReceiptHeader>(EMPTY_HEADER)
  const [lines, setLines] = useState<ReceiptLine[]>(() => {
    const row = rows.find((r) => r.id === initialRowId)
    return row ? [lineFromRow(row)] : []
  })
  const [splitSku, setSplitSku] = useState('')
  const [splitTotal, setSplitTotal] = useState('')
  /** warn = chia không được hết / lỗi, phải nổi hơn dòng hướng dẫn. */
  const [splitNote, setSplitNote] = useState<{ text: string; warn: boolean } | null>(null)
  const [splitting, setSplitting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const eventId = useRef(crypto.randomUUID())
  /** Bộ ảnh đang dùng — đổi tờ phiếu thì bỏ thông tin của tờ cũ. */
  const photoKey = useRef('')
  /** Đã điền dòng từ scan này — không ghi đè số nhân viên đã sửa. */
  const seededScanId = useRef('')
  const [slipPick, setSlipPick] = useState<Record<number, string>>({})
  const { confirm, confirmDialog } = useConfirm()
  const t = (a: string, b: string) => (vi ? a : b)

  const dirty = evidence.photoUrls.length > 0 || lines.some((line) => line.quantity > 0)
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange])

  const patch = (next: Partial<ReceiptHeader>) => setHeader((prev) => ({ ...prev, ...next }))
  const patchLine = (key: string, next: Partial<ReceiptLine>) =>
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...next } : line)))

  const problems = receiptProblems(evidence, header, lines, { isAdmin, vi })
  const partial = partialInfo(evidence, lines)
  const total = lines.reduce((sum, line) => sum + line.quantity, 0)
  const docDiffers = documentNoDiffers(header.documentNo, evidence.scan?.documentNo)
  const mismatchCount = mismatchGroups(evidence, lines).length

  const skuOptions = useMemo(() => {
    const map = new Map<string, ReceiptStockRow>()
    for (const row of rows) if (!map.has(lineSku(row))) map.set(lineSku(row), row)
    return [...map].map(([value, row]) => ({
      value,
      label: displaySku(row),
      hint: row.masterSku
        ? vi ? 'SKU nội bộ' : 'Master SKU'
        : `${platformName(row.platform)} · ${vi ? 'chưa nối' : 'not linked'}`,
    }))
  }, [rows, vi])

  /** AI đọc xong: điền NCC, số phiếu, ngày, và tạo dòng hàng khớp mã trên ảnh. */
  function applyEvidence(next: ReceiptEvidenceState) {
    setEvidence(next)
    const key = next.photoUrls.join('|')
    if (key !== photoKey.current) {
      if (photoKey.current) {
        // Số phiếu, nhà cung cấp và các lý do thuộc về tờ phiếu cũ.
        setHeader((prev) => ({ ...prev, supplier: '', documentNo: '', documentNoReason: EMPTY_REASON, partialReason: EMPTY_REASON, receivedAt: '' }))
        setLines((prev) => prev.map((line) => ({ ...line, reason: EMPTY_REASON })))
        seededScanId.current = ''
        setSlipPick({})
      }
      photoKey.current = key
    }
    // Đang tải / đang đọc: giữ nguyên các dòng, đợi kết quả.
    if (next.pending) return
    const scan = next.scan
    if (!scan) {
      setLines((prev) => prev.map((line) => ({ ...line, slipIndex: null })))
      return
    }
    setHeader((prev) => ({
      ...prev,
      supplier: prev.supplier || scan.supplier || '',
      documentNo: prev.documentNo || scan.documentNo || '',
      receivedAt: prev.receivedAt || ocrDateToLocal(scan.documentDate, isAdmin),
    }))
    if (scan.scanId === seededScanId.current) {
      setLines((prev) => autoLinkSlip(prev, scan))
      return
    }
    seededScanId.current = scan.scanId
    const seeded = seedLinesFromScan(scan, rows)
    setLines((prev) => {
      if (prev.length === 0) return seeded.lines
      const have = new Set(prev.map(lineSku))
      const extra = seeded.lines.filter((line) => !have.has(lineSku(line)))
      return autoLinkSlip(
        [...prev.map((line) => ({ ...line, slipIndex: null })), ...extra].slice(0, MAX_LINES),
        scan,
      )
    })
  }

  /** Một nút: có tổng số → chia vào các ô; để trống → thêm các ô mã này đang nằm. */
  async function addSku() {
    if (Number(splitTotal) > 0) {
      await split()
      return
    }
    const mine = rows.filter((r) => lineSku(r) === splitSku && !lines.some((l) => l.binLocationId === r.binLocationId && l.sellerSku === r.sellerSku))
    if (mine.length === 0) {
      setSplitNote({ text: t('Mã này chưa nằm ô nào hoặc đã có đủ trong phiếu. Gõ tổng số để hệ thống gợi ý ô.', 'No bin to add. Type a total to get suggestions.'), warn: true })
      return
    }
    setSplitNote(null)
    setLines((prev) => autoLinkSlip([...prev, ...mine.slice(0, MAX_LINES - prev.length).map(lineFromRow)], evidence.scan, splitSku))
  }

  function addFromSlip(slipIndex: number) {
    const sku = slipPick[slipIndex]
    const slip = evidence.scan?.lines.find((line) => line.index === slipIndex)
    if (!sku || !slip) return
    const mine = rows.filter(
      (row) => lineSku(row) === sku && !lines.some((line) => line.binLocationId === row.binLocationId && line.sellerSku === row.sellerSku),
    )
    const first = mine[0] ?? rows.find((row) => lineSku(row) === sku)
    if (!first) {
      setSplitNote({ text: t('Mã này chưa nằm ô nào. Gõ tổng số ở trên để hệ thống gợi ý ô.', 'This SKU has no bin yet. Type a total above to place it.'), warn: true })
      return
    }
    const qty = Math.min(MAX_LINE_QUANTITY, Math.max(0, slip.quantity))
    const next = lineFromRow(first)
    next.quantity = qty
    next.suggested = qty || undefined
    next.slipIndex = slip.index
    setSplitNote(null)
    setLines((prev) => autoLinkSlip([...prev, next].slice(0, MAX_LINES), evidence.scan, sku))
  }

  async function split() {
    const row = rows.find((r) => lineSku(r) === splitSku)
    const quantity = Number(splitTotal)
    if (!row || !Number.isInteger(quantity) || quantity < 1) {
      setSplitNote({ text: t('Chọn mã hàng và nhập tổng số cần cất.', 'Pick a SKU and the total to store.'), warn: true })
      return
    }
    if (
      lines.some((line) => lineSku(line) === splitSku && line.quantity > 0) &&
      !(await confirm({
        title: t('Chia lại mã này?', 'Split again?'),
        message: t(`Số đã đếm của ${displaySku(row)} sẽ bị xóa.`, `Counts of ${displaySku(row)} will be cleared.`),
        confirmLabel: t('Chia lại', 'Split again'),
        cancelLabel: t('Giữ số đã đếm', 'Keep counts'),
      }))
    ) {
      return
    }
    setSplitting(true)
    setSplitNote(null)
    try {
      const result = await getPutawaySuggestion(warehouseId, {
        platform: row.platform,
        shopId: row.shopId,
        sellerSku: row.sellerSku,
        quantity,
      })
      const next: ReceiptLine[] = result.allocations.map((a) => ({
        key: a.assignmentId ?? `new-${a.binLocationId}-${row.sellerSku}`,
        assignmentId: a.assignmentId,
        binLocationId: a.binLocationId,
        binCode: a.binCode,
        platform: row.platform,
        shopId: row.shopId,
        sellerSku: row.sellerSku,
        masterSku: row.masterSku ?? null,
        onHand: a.currentQuantity,
        capacity: a.capacity,
        inReserve: a.inReserve,
        quantity: 0,
        suggested: Math.min(a.quantity, MAX_LINE_QUANTITY),
        slipIndex: null,
        reason: EMPTY_REASON,
      }))
      // Chia lại mã này thì thay các dòng cũ của nó.
      setLines((prev) =>
        autoLinkSlip([...prev.filter((line) => lineSku(line) !== splitSku), ...next], evidence.scan, splitSku),
      )
      setSplitNote(
        result.shortfall > 0
          ? { text: t(`Kho thiếu chỗ cho ${result.shortfall} cái.`, `No room for ${result.shortfall} items.`), warn: true }
          : next.length === 0
            ? { text: t('Không có ô nào nhận được mã này.', 'No bin can take this SKU.'), warn: true }
            : {
                text: t(`Chia vào ${next.length} ô. Cất tới ô nào thì gõ số đếm của ô đó.`, `Split into ${next.length} bins. Type each count as you store.`),
                warn: false,
              },
      )
    } catch (err: unknown) {
      setSplitNote({ text: formatApiError(err), warn: true })
    } finally {
      setSplitting(false)
    }
  }

  async function leave() {
    if (
      dirty &&
      !(await confirm({
        title: t('Bỏ phiếu đang nhập?', 'Discard this receipt?'),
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

  /** Các ô sẽ vượt sức chứa theo số đang nhập, dạng "mã ô (sau nhập/sức chứa)". */
  const overBins = lines
    .filter((line) => line.capacity !== null && line.onHand + line.quantity > line.capacity)
    .map((line) => `${line.binCode} (${line.onHand + line.quantity}/${line.capacity})`)

  async function submit(input: CreateStockReceiptInput): Promise<StockReceiptRecord | null> {
    try {
      return await createStockReceipt(warehouseId, input)
    } catch (err: unknown) {
      const blocked = describeBinPlacementBlock(err, vi)
      if (blocked) throw new Error(blocked, { cause: err })
      const code = getApiErrorCode(err)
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
      throw err
    }
  }

  async function save() {
    if (problems.length > 0 || busy) return
    setBusy(true)
    setError(null)
    try {
      const receipt = await submit(buildReceiptInput(evidence, header, lines, eventId.current))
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
      clearDraft(evidenceKey)
      const flags = (receipt.warnings ?? []).map((code) => warningText(code, receipt, vi))
      const reserved = movedToReserve(lines, receipt.lines)
      if (reserved > 0) flags.unshift(t(`${reserved} cái dư đã vào khu dự trữ`, `${reserved} overflow items went to reserve`))
      if (receipt.ocrStatus === 'mismatch') flags.unshift(t('lệch phiếu, đã báo chủ shop', 'flagged as mismatch'))
      onSaved(
        `${t('Đã lưu phiếu', 'Saved receipt')} ${receipt.receiptCode} · ${lines.length} ${t('dòng', 'lines')} · ${total} ${t('cái', 'items')}${flags.length ? ` · ${flags.join(' · ')}` : ''}.`,
      )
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
        titleExtra={
          <Button variant="ghost" size="sm" icon={<ArrowLeft />} onClick={() => void leave()} disabled={busy}>
            {t('Về tồn kho', 'Back to stock')}
          </Button>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-3">
          <ReceiptEvidencePanel
            photosOnly
            vi={vi}
            itemCodes={lines.flatMap(lineCodes)}
            quantity={0}
            onQuantityChange={() => undefined}
            value={evidence}
            onChange={applyEvidence}
          />
          <Input
            label={t('Số phiếu nhà cung cấp', 'Supplier document no.')}
            hint={t('In trên tờ phiếu. Mỗi tờ chỉ nhập được một lần.', 'Printed on the slip; usable once.')}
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
          {evidence.scan && evidence.scan.lines.length > 0 ? (
            <div className="space-y-2 border-b border-line p-3">
              <p className="text-sm font-semibold text-ink">
                {t(
                  `Từ ảnh phiếu · ${evidence.scan.lines.length} dòng`,
                  `From the slip · ${evidence.scan.lines.length} line(s)`,
                )}
              </p>
              <ul className="space-y-2">
                {evidence.scan.lines.map((slip) => {
                  const linked = lines.filter((line) => line.slipIndex === slip.index)
                  const open = linked.length === 0
                  return (
                    <li key={slip.index} className="rounded-md bg-surface-alt px-2.5 py-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className="min-w-0 text-sm text-ink">
                          <span className="font-medium">{slip.code || slip.text}</span>
                          {slip.code && slip.text && slip.text !== slip.code ? (
                            <span className="text-ink-muted">{` · ${slip.text}`}</span>
                          ) : null}
                        </p>
                        <p className="shrink-0 text-xs tabular-nums text-ink-muted">
                          {t(`${slip.quantity} cái`, `${slip.quantity}`)}
                          {linked.length > 0
                            ? t(` · đã điền ${linked.reduce((sum, line) => sum + line.quantity, 0)}`, ` · filled ${linked.reduce((sum, line) => sum + line.quantity, 0)}`)
                            : t(' · chưa khớp mã kho', ' · no warehouse SKU yet')}
                        </p>
                      </div>
                      {open ? (
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <Select
                            label={t('Mã trong kho', 'Warehouse SKU')}
                            placeholder={t('Chọn mã khớp dòng này…', 'Match this slip line…')}
                            wrapperClassName="min-w-48 flex-1"
                            searchable
                            value={slipPick[slip.index] ?? ''}
                            onChange={(next) => setSlipPick((prev) => ({ ...prev, [slip.index]: next }))}
                            options={skuOptions}
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={<Plus />}
                            disabled={!slipPick[slip.index] || lines.length >= MAX_LINES}
                            onClick={() => addFromSlip(slip.index)}
                          >
                            {t('Thêm dòng', 'Add line')}
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : null}

          <div className="space-y-2 border-b border-line p-3">
            <p className="text-sm font-semibold text-ink">{t('Thêm hàng vào phiếu', 'Add stock to the receipt')}</p>
            <div className="flex flex-wrap items-end gap-2">
              <Select
                label={t('Mã hàng', 'SKU')}
                placeholder={t('Tìm theo mã hàng…', 'Search SKU…')}
                wrapperClassName="min-w-48 flex-1"
                searchable
                value={splitSku}
                disabled={lines.length >= MAX_LINES}
                onChange={setSplitSku}
                options={skuOptions}
              />
              <Input
                label={t('Tổng số về (nếu biết)', 'Total (optional)')}
                wrapperClassName="w-40"
                type="number"
                min={1}
                placeholder={t('VD: 120', 'e.g. 120')}
                value={splitTotal}
                onChange={(e) => setSplitTotal(e.target.value)}
              />
              <Button
                variant="secondary"
                icon={<Plus />}
                loading={splitting}
                disabled={!splitSku || lines.length >= MAX_LINES}
                onClick={() => void addSku()}
              >
                {t('Thêm', 'Add')}
              </Button>
            </div>
            <p className="text-xs text-ink-muted">
              {Number(splitTotal) > 0
                ? t('Hệ thống sẽ chia số này vào các ô còn chỗ. Bạn vẫn tự đếm và nhập số thật ở từng ô.', 'The total will be split across bins with room; you still count each bin.')
                : t('Bỏ trống: thêm các ô mã này đang nằm. Gõ tổng số: hệ thống chia vào các ô còn chỗ (kể cả ô trống). Xóa dòng không dùng bằng nút ở cuối dòng.', 'Blank: add the bins this SKU already sits in. With a total: split into bins with room.')}
            </p>
            {splitNote ? (
              <p
                role="status"
                className={splitNote.warn ? 'rounded-md bg-warning-soft px-2 py-1.5 text-xs font-medium text-warning' : 'text-xs text-ink-muted'}
              >
                {splitNote.text}
              </p>
            ) : null}
          </div>

          {lines.length === 0 ? (
            <p className="flex items-center justify-center gap-2 px-3 py-10 text-sm text-ink-muted">
              <Plus className="size-4" aria-hidden />
              {evidence.scan && evidence.scan.lines.length > 0
                ? t(
                    'Ảnh đã đọc được dòng hàng nhưng chưa khớp mã trong kho. Chọn mã kho cho từng dòng ở trên.',
                    'The slip has lines, but none match warehouse SKUs. Match each line above.',
                  )
                : t('Chưa có dòng nào. Chụp phiếu để điền, hoặc chọn mã hàng rồi bấm Thêm.', 'No lines yet. Photograph the slip, or pick a SKU and press Add.')}
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {lines.map((line) => {
                const slip = slipQuantity(evidence, line.slipIndex)
                const group = slipGroup(lines, line)
                // Kết quả đối chiếu hiện một lần, dưới ô cuối của nhóm, khi đã đếm đủ các ô.
                const showResult = slip !== null && group[group.length - 1] === line && group.every((l) => l.quantity > 0)
                const counted = group.reduce((sum, l) => sum + l.quantity, 0)
                const mismatch = isMismatch(evidence, lines, line)
                const across = group.length > 1 ? t(` (cộng ${group.length} ô)`, ` (${group.length} bins)`) : ''
                return (
                  <li key={line.key} className="space-y-2 p-3">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 @2xl:grid-cols-[minmax(0,1fr)_6.5rem_minmax(0,1.1fr)_auto]">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{displaySku(line)}</p>
                        <p className="text-xs text-ink-muted">
                          <span className="font-mono">{line.binCode}</span>
                          {` · ${t('đang chứa', 'holds')} ${line.onHand}/${line.capacity ?? '—'}`}
                          {line.assignmentId ? '' : ` · ${t('ô mới cho mã này', 'new bin for this SKU')}`}
                          {line.inReserve ? ` · ${t('khu dự trữ', 'reserve')}` : ''}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        className="@2xl:order-last @2xl:mt-6"
                        aria-label={t(`Bỏ dòng ${displaySku(line)} ở ${line.binCode}`, `Remove ${displaySku(line)}`)}
                        onClick={() =>
                          setLines((prev) => autoLinkSlip(prev.filter((l) => l.key !== line.key), evidence.scan, lineSku(line)))
                        }
                      >
                        <Trash2 />
                      </Button>
                      <NumberInput
                        wrapperClassName="col-span-2 @2xl:col-span-1"
                        label={t('Số đếm', 'Counted')}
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
                      {evidence.scan ? (
                        <Select
                          wrapperClassName="col-span-2 min-w-0 @2xl:col-span-1"
                          label={t('Dòng trên phiếu', 'Slip line')}
                          value={line.slipIndex === null ? '' : String(line.slipIndex)}
                          onChange={(next) => patchLine(line.key, { slipIndex: next === '' ? null : Number(next) })}
                          options={[
                            { value: '', label: t('— Không gắn —', '— None —') },
                            // Một dòng phiếu chia được ra nhiều ô, nhưng chỉ cho cùng một mã.
                            ...evidence.scan.lines.map((l) => ({
                              value: String(l.index),
                              label: `${l.index + 1}. ${l.text}${l.code ? ` (${l.code})` : ''}`,
                              disabled: lines.some((other) => other.slipIndex === l.index && lineSku(other) !== lineSku(line)),
                            })),
                          ]}
                        />
                      ) : (
                        <span className="hidden @2xl:block" />
                      )}
                    </div>
                    {line.capacity !== null && line.quantity > 0 && line.onHand + line.quantity > line.capacity && !line.inReserve ? (
                      <p role="status" className="text-xs font-medium text-warning">
                        {t(
                          `Ô chỉ còn chỗ cho ${Math.max(0, line.capacity - line.onHand)} cái. Khi lưu, ${line.onHand + line.quantity - Math.max(line.onHand, line.capacity)} cái dư vào khu dự trữ của mã này (ô cần có ngưỡng báo bổ sung). Kho chưa có khu dự trữ thì hệ thống hỏi xếp vượt.`,
                          `Bin has room for ${Math.max(0, line.capacity - line.onHand)}. On save the overflow goes to this SKU's reserve bin; warehouses without a reserve zone ask to overfill.`,
                        )}
                      </p>
                    ) : null}
                    {showResult ? (
                      <p className={mismatch ? 'text-xs font-semibold text-danger' : 'text-xs text-success'}>
                        {mismatch
                          ? t(
                              `Phiếu ghi ${slip}, đếm ${counted}${across}: ${counted > slip ? 'dư' : 'thiếu'} ${Math.abs(counted - slip)}`,
                              `Slip ${slip}, counted ${counted}${across}`,
                            )
                          : t(`Khớp phiếu: ${slip} cái${across}`, `Matches the slip: ${slip}${across}`)}
                      </p>
                    ) : null}
                    {showResult && mismatch ? (
                      <ReasonField
                        vi={vi}
                        label={t('Lý do lệch', 'Mismatch reason')}
                        options={MISMATCH_REASONS}
                        value={groupReason(lines, line)}
                        onChange={(reason) => patchLine((group[0] ?? line).key, { reason })}
                      />
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}

          {partial.extra + partial.unlinked > 0 ? (
            <div className="border-t border-line p-3">
              <ReasonField
                vi={vi}
                label={t(
                  `Khớp một phần: ${[
                    partial.extra > 0 ? `${partial.extra} dòng trên phiếu chưa gắn` : '',
                    partial.unlinked > 0 ? `${partial.unlinked} dòng nhập không gắn dòng phiếu` : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}`,
                  'Partial match with the slip',
                )}
                options={PARTIAL_REASONS}
                value={header.partialReason}
                onChange={(partialReason) => patch({ partialReason })}
              />
            </div>
          ) : null}

          <div className="sticky -bottom-6 space-y-2 rounded-b-lg border-t border-line bg-surface p-3">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">
                  {lines.length} {t('dòng', 'lines')} · {total} {t('cái', 'items')}
                </p>
                {mismatchCount > 0 ? (
                  <p className="text-xs font-semibold text-danger">
                    {t(
                      `${mismatchCount} mục lệch: phiếu sẽ gắn nhãn "Lệch phiếu" và báo chủ shop.`,
                      `${mismatchCount} mismatched line(s): the owner will be notified.`,
                    )}
                  </p>
                ) : null}
                {problems.length > 0 ? (
                  <p role="status" className="text-xs text-ink-muted">
                    {t('Còn thiếu: ', 'Missing: ')}
                    {problems.join(', ')}.
                  </p>
                ) : null}
              </div>
              <Button loading={busy} disabled={problems.length > 0} onClick={() => void save()}>
                {t('Lưu phiếu nhập', 'Save receipt')}
              </Button>
            </div>
          </div>
        </section>
      </div>
      {confirmDialog}
    </div>
  )
}
