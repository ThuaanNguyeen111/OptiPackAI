import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import {
  createStockReceipt,
  getPutawaySuggestion,
  openWarehouseDocument,
  stockReceiptDocumentPath,
} from '../../api/warehouse.api'
import { ApiError, formatApiError, getApiErrorCode } from '../../lib/api'
import { describeBinPlacementBlock, overCapacityQuestion } from '../../lib/bin-placement'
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
import { Modal } from '../ui/Modal'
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
  autoLinkSlip,
  buildReceiptInput,
  documentNoDiffers,
  groupReason,
  isBackdated,
  isMismatch,
  lineSku,
  mismatchGroups,
  partialInfo,
  receiptProblems,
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
  onTransferFromReserve,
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
  onTransferFromReserve: (sellerSku: string, binCode: string) => void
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
  /** Hỏi khi khu dự trữ còn cùng mã — Esc / nút X chỉ quay lại phiếu. */
  const [reserveAsk, setReserveAsk] = useState<{ message: string; answer: (choice: 'new' | 'move' | null) => void } | null>(null)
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
    return [...map].map(([value, row]) => ({ value, label: row.sellerSku, hint: row.platform }))
  }, [rows])

  /** AI đọc xong: điền NCC, số phiếu còn trống và đoán dòng phiếu theo mã hàng. */
  function applyEvidence(next: ReceiptEvidenceState) {
    setEvidence(next)
    const key = next.photoUrls.join('|')
    if (key !== photoKey.current) {
      if (photoKey.current) {
        // Số phiếu, nhà cung cấp và các lý do thuộc về tờ phiếu cũ.
        setHeader((prev) => ({ ...prev, supplier: '', documentNo: '', documentNoReason: EMPTY_REASON, partialReason: EMPTY_REASON }))
        setLines((prev) => prev.map((line) => ({ ...line, reason: EMPTY_REASON })))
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
    }))
    setLines((prev) => autoLinkSlip(prev.map((line) => ({ ...line, slipIndex: null })), scan))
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
        message: t(`Số đã đếm của ${row.sellerSku} sẽ bị xóa.`, `Counts of ${row.sellerSku} will be cleared.`),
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
      if (code === 'WH_RESERVE_HAS_SAME_SKU' && !input.confirm_new_stock) {
        const choice = await new Promise<'new' | 'move' | null>((resolve) => {
          setReserveAsk({ message: formatApiError(err), answer: resolve })
        })
        setReserveAsk(null)
        if (choice === 'new') return submit({ ...input, confirm_new_stock: true })
        if (choice !== 'move') return null
        const details = err instanceof ApiError ? err.details : null
        const bins = Array.isArray(details?.reserveBins) ? details.reserveBins : []
        const first = bins[0] as { binCode?: unknown } | undefined
        onTransferFromReserve(String(details?.sku ?? ''), typeof first?.binCode === 'string' ? first.binCode : '')
        return null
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
            itemCodes={lines.map((line) => line.sellerSku)}
            quantity={0}
            onQuantityChange={() => undefined}
            value={evidence}
            onChange={applyEvidence}
          />
          <Input
            label={t('Số phiếu nhà cung cấp', 'Supplier document no.')}
            hint={t('In trên tờ phiếu. Mỗi tờ chỉ nhập được một lần.', 'Printed on the slip; usable once.')}
            maxLength={60}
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
          <Input label={t('Nhà cung cấp', 'Supplier')} maxLength={120} value={header.supplier} onChange={(e) => patch({ supplier: e.target.value })} />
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
            value={header.lotCode}
            onChange={(e) => patch({ lotCode: e.target.value })}
          />
          <Input label={t('Ghi chú', 'Note')} maxLength={500} value={header.note} onChange={(e) => patch({ note: e.target.value })} />
            </div>
          </details>
        </div>

        <section className="@container min-w-0 rounded-lg border border-line bg-surface" aria-label={t('Hàng nhập', 'Lines')}>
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
              {t('Chưa có dòng nào. Chọn mã hàng ở trên rồi bấm Thêm.', 'No lines yet. Pick a SKU above and press Add.')}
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
                        <p className="truncate text-sm font-semibold text-ink">{line.sellerSku}</p>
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
                        aria-label={t(`Bỏ dòng ${line.sellerSku} ở ${line.binCode}`, `Remove ${line.sellerSku}`)}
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
                    {line.capacity !== null && line.quantity > 0 && line.onHand + line.quantity > line.capacity ? (
                      <p role="status" className="text-xs font-medium text-warning">
                        {t(
                          `Ô sẽ thành ${line.onHand + line.quantity}/${line.capacity}, vượt sức chứa. Lưu phiếu sẽ hỏi lại.`,
                          `Bin becomes ${line.onHand + line.quantity}/${line.capacity}, over capacity.`,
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
      <Modal
        open={reserveAsk !== null}
        size="lg"
        onClose={() => reserveAsk?.answer(null)}
        title={t('Khu dự trữ còn mã này', 'Reserve still holds this SKU')}
        description={reserveAsk?.message}
        footer={
          <>
            <Button variant="ghost" data-autofocus onClick={() => reserveAsk?.answer(null)}>
              {t('Xem lại', 'Go back')}
            </Button>
            <Button variant="secondary" onClick={() => reserveAsk?.answer('move')}>
              {t('Bỏ phiếu, chuyển từ khu dự trữ', 'Discard and move from reserve')}
            </Button>
            <Button onClick={() => reserveAsk?.answer('new')}>{t('Hàng mới từ NCC, lưu', 'New stock, save')}</Button>
          </>
        }
      />
    </div>
  )
}
