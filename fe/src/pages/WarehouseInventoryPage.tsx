import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { MapPin, PackageSearch, RefreshCw, Search, X } from 'lucide-react'
import {
  adjustStockAssignment,
  listSkuBinAssignments,
  listStockMovements,
  listAssignmentLots,
  listStockLots,
  listStockReceipts,
  getStockReceipt,
  createStockReceipt,
  openWarehouseDocument,
  stockReceiptDocumentPath,
  listWarehouseBinLocations,
  listWarehouseZones,
  listWarehouses,
  readStoredWarehouseId,
  transferStockAssignment,
  writeStoredWarehouseId,
} from '../api/warehouse.api'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { ReceiptEvidencePanel } from '../components/warehouse/ReceiptEvidencePanel'
import {
  EMPTY_RECEIPT_EVIDENCE,
  receiptEvidencePayload,
  receiptEvidenceProblem,
  type ReceiptEvidenceState,
} from '../components/warehouse/receipt-evidence'
import { OcrStatusBadge, PhotoSuspectBadge } from '../components/warehouse/OcrStatusBadge'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Checkbox } from '../components/ui/Choice'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { EmptyState } from '../components/ui/EmptyState'
import { Input, NumberInput } from '../components/ui/Input'
import { Select } from '../components/ui/Select'
import { Spinner } from '../components/ui/Spinner'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/Table'
import { usePortal } from '../context/use-portal'
import { cn } from '../lib/cn'
import { formatApiError, getApiErrorCode } from '../lib/api'
import { formatDateTime } from '../utils/format'
import { displayRef } from '../utils/displayRef'
import { newClientEventId } from '../utils/client-event-id'
import type {
  BinLocationRecord,
  InventoryMovementRecord,
  SkuBinAssignmentRecord,
  StockAdjustReason,
  StockLotRecord,
  StockReceiptRecord,
  WarehouseRecord,
  WarehouseZoneRecord,
} from '../types/warehouse-admin'

type StockFilter = 'all' | 'in_stock' | 'empty'
type ActionId = 'count' | 'move' | 'lots' | 'ledger'

type WarehouseData = {
  key: string
  zones: WarehouseZoneRecord[]
  bins: BinLocationRecord[]
  assignments: SkuBinAssignmentRecord[]
}

type StockRow = SkuBinAssignmentRecord & {
  binLabel: string
  zoneCode: string
  capacity: number | null
  pickSequence: number | null
}

const MOVEMENT_LABELS: Record<string, [string, string]> = {
  assign_initial: ['Gán lần đầu', 'Initial assign'],
  receive: ['Nhập hàng', 'Receive'],
  pick: ['Lấy hàng', 'Pick'],
  adjust: ['Kiểm kê', 'Count'],
  transfer_out: ['Chuyển đi', 'Moved out'],
  transfer_in: ['Chuyển đến', 'Moved in'],
  return_restock: ['Hàng hoàn nhập lại', 'Return restock'],
  sku_merge: ['Gộp tồn', 'Stock merge'],
}

function movementLabel(type: string, vi: boolean): string {
  const label = MOVEMENT_LABELS[type]
  if (!label) return type
  return vi ? label[0] : label[1]
}

export function WarehouseInventoryPage() {
  const { locale } = usePortal()
  const vi = locale === 'vi'

  const [warehouses, setWarehouses] = useState<WarehouseRecord[] | null>(null)
  const [warehousesError, setWarehousesError] = useState<string | null>(null)
  const [warehouseId, setWarehouseId] = useState(() => readStoredWarehouseId())
  const [reloadToken, setReloadToken] = useState(0)
  const [data, setData] = useState<WarehouseData | null>(null)
  const [dataError, setDataError] = useState<{ key: string; message: string } | null>(null)

  const [search, setSearch] = useState('')
  const [zoneFilter, setZoneFilter] = useState('')
  const [stockFilter, setStockFilter] = useState<StockFilter>('all')
  const [params] = useSearchParams()
  // 11/11/2026 — thông báo "lệch phiếu" mở thẳng tab Phiếu nhập (?view=receipts).
  const [stockView, setStockView] = useState<'bins' | 'lots' | 'receipts'>(
    params.get('view') === 'receipts' ? 'receipts' : 'bins',
  )
  const [selectedId, setSelectedId] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const activeWarehouseId = useMemo(() => {
    if (!warehouses || warehouses.length === 0) return ''
    if (warehouses.some((row) => row.id === warehouseId)) return warehouseId
    return warehouses[0]?.id ?? ''
  }, [warehouses, warehouseId])

  const dataKey = activeWarehouseId ? `${activeWarehouseId}:${reloadToken}` : ''

  useEffect(() => {
    let cancelled = false
    listWarehouses()
      .then((rows) => {
        if (!cancelled) setWarehouses(rows.filter((row) => row.isActive))
      })
      .catch((err: unknown) => {
        if (!cancelled) setWarehousesError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!dataKey) return
    let cancelled = false
    Promise.all([
      listWarehouseZones(activeWarehouseId),
      listWarehouseBinLocations(activeWarehouseId),
      listSkuBinAssignments(activeWarehouseId),
    ])
      .then(([zones, bins, assignments]) => {
        if (!cancelled) setData({ key: dataKey, zones, bins, assignments })
      })
      .catch((err: unknown) => {
        if (!cancelled) setDataError({ key: dataKey, message: formatApiError(err) })
      })
    return () => {
      cancelled = true
    }
  }, [dataKey, activeWarehouseId])

  const loadError = dataError?.key === dataKey ? dataError.message : null
  const current = data && data.key.startsWith(`${activeWarehouseId}:`) ? data : null
  const loading = Boolean(dataKey) && data?.key !== dataKey && !loadError

  const zoneById = useMemo(
    () => new Map((current?.zones ?? []).map((zone) => [zone.id, zone])),
    [current],
  )
  const binById = useMemo(
    () => new Map((current?.bins ?? []).map((bin) => [bin.id, bin])),
    [current],
  )

  const rows = useMemo<StockRow[]>(() => {
    if (!current) return []
    return current.assignments
      .map((row) => {
        const bin = binById.get(row.binLocationId)
        const zone = bin ? zoneById.get(bin.zoneId) : undefined
        return {
          ...row,
          binLabel: displayRef(bin?.binCode || row.binCode, vi ? 'Chưa có mã' : 'No code'),
          zoneCode: zone?.zoneCode ?? '',
          capacity: bin?.capacity ?? null,
          pickSequence: bin?.pickSequence ?? null,
        }
      })
      .sort((a, b) => {
        if (a.pickSequence !== null && b.pickSequence !== null) {
          return a.pickSequence - b.pickSequence
        }
        if (a.pickSequence !== null) return -1
        if (b.pickSequence !== null) return 1
        return a.binLabel.localeCompare(b.binLabel, 'en')
      })
  }, [current, binById, zoneById, vi])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (zoneFilter && row.zoneCode !== zoneFilter) return false
      if (stockFilter === 'in_stock' && row.quantityOnHand <= 0) return false
      if (stockFilter === 'empty' && row.quantityOnHand > 0) return false
      if (!q) return true
      return [row.sellerSku, row.masterSku ?? '', row.binLabel, row.shopId].some((value) =>
        value.toLowerCase().includes(q),
      )
    })
  }, [rows, search, zoneFilter, stockFilter])

  const totals = useMemo(
    () => ({
      units: rows.reduce((sum, row) => sum + row.quantityOnHand, 0),
      empty: rows.filter((row) => row.quantityOnHand <= 0).length,
    }),
    [rows],
  )

  const selected = rows.find((row) => row.id === selectedId) ?? null
  const zoneCodes = useMemo(
    () => [...new Set(rows.map((row) => row.zoneCode).filter(Boolean))].sort(),
    [rows],
  )

  function changeWarehouse(next: string) {
    setWarehouseId(next)
    writeStoredWarehouseId(next)
    setSelectedId('')
    setZoneFilter('')
  }

  function reload() {
    setReloadToken((value) => value + 1)
  }

  function handleDone(message: string) {
    setNotice(message)
    reload()
  }

  return (
    <>
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Vận hành kho' : 'Warehouse', to: '/app/warehouse' },
          { label: vi ? 'Tồn kho theo vị trí' : 'Stock by bin' },
        ]}
      />

      <div className="flex-1 overflow-auto bg-surface-sunken p-4 sm:p-6">
        <div className="mx-auto max-w-7xl space-y-4">
          <header className="flex flex-col gap-3 rounded-md border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-base font-semibold text-ink">
                {vi ? 'Tồn kho theo vị trí' : 'Stock by bin'}
              </h1>
              <p className="text-xs text-ink-muted">
                {vi
                  ? 'Xem hàng đang nằm ở ô nào, nhập hàng, kiểm kê và chuyển ô. Mọi thay đổi đều ghi sổ cái.'
                  : 'See what sits in each bin, receive, count and move stock. Every change is logged.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end lg:shrink-0 lg:flex-nowrap">
              <Select
                aria-label={vi ? 'Kho' : 'Warehouse'}
                placeholder={vi ? 'Chọn kho' : 'Choose warehouse'}
                className="w-full sm:w-auto sm:min-w-[220px]"
                value={activeWarehouseId}
                disabled={!warehouses || warehouses.length === 0}
                onChange={changeWarehouse}
                options={(warehouses ?? []).map((row) => ({
                  value: row.id,
                  label: `${row.warehouseCode} · ${row.warehouseName}`,
                }))}
              />
              <Tabs value={stockView} onValueChange={(next) => setStockView(next as typeof stockView)}>
                <TabsList variant="segmented">
                  <TabsTrigger value="bins">{vi ? 'Theo ô' : 'By bin'}</TabsTrigger>
                  <TabsTrigger value="lots">{vi ? 'Theo lô' : 'By lot'}</TabsTrigger>
                  <TabsTrigger value="receipts">{vi ? 'Phiếu nhập' : 'Receipts'}</TabsTrigger>
                </TabsList>
              </Tabs>
              <Button
                variant="secondary"
                icon={<RefreshCw />}
                className="shrink-0 whitespace-nowrap"
                loading={loading}
                disabled={!activeWarehouseId}
                onClick={reload}
              >
                {vi ? 'Tải lại' : 'Reload'}
              </Button>
            </div>
          </header>

          {notice ? (
            <Alert tone="success" onClose={() => setNotice(null)}>
              {notice}
            </Alert>
          ) : null}

          {warehousesError ? <ErrorBox message={warehousesError} /> : null}
          {warehouses && warehouses.length === 0 ? (
            <EmptyBox
              title={vi ? 'Chưa có kho nào đang hoạt động' : 'No active warehouse'}
              body={vi ? 'Liên hệ Admin để tạo kho.' : 'Ask an Admin to create one.'}
            />
          ) : null}
          {loadError ? <ErrorBox message={loadError} /> : null}

          {activeWarehouseId && !loadError && stockView === 'lots' ? (
            <LotCatalog
              key={activeWarehouseId}
              warehouseId={activeWarehouseId}
              vi={vi}
              binCodeOf={(id) => binById.get(id)?.binCode ?? ''}
            />
          ) : null}

          {activeWarehouseId && !loadError && stockView === 'receipts' ? (
            <ReceiptCatalog
              key={activeWarehouseId}
              warehouseId={activeWarehouseId}
              vi={vi}
              binCodeOf={(id) => binById.get(id)?.binCode ?? ''}
            />
          ) : null}

          {activeWarehouseId && !loadError && stockView === 'bins' ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <section className="rounded-md border border-line bg-surface">
                <div className="flex flex-col gap-2 border-b border-line p-3 lg:flex-row lg:items-center">
                  <Input
                    aria-label={vi ? 'Tìm dòng tồn' : 'Search stock'}
                    prefix={<Search />}
                    wrapperClassName="flex-1"
                    value={search}
                    placeholder={vi ? 'Tìm SKU sàn, SKU nội bộ, mã ô…' : 'Search SKU or bin…'}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <Select
                    aria-label={vi ? 'Lọc theo khu' : 'Filter by zone'}
                    className="lg:w-36"
                    value={zoneFilter}
                    onChange={setZoneFilter}
                    options={[
                      { value: '', label: vi ? 'Mọi khu' : 'All zones' },
                      ...zoneCodes.map((code) => ({ value: code, label: `${vi ? 'Khu' : 'Zone'} ${code}` })),
                    ]}
                  />
                  <Tabs value={stockFilter} onValueChange={(next) => setStockFilter(next as StockFilter)}>
                    <TabsList variant="segmented">
                      <TabsTrigger value="all">{vi ? 'Tất cả' : 'All'}</TabsTrigger>
                      <TabsTrigger value="in_stock">{vi ? 'Còn hàng' : 'In stock'}</TabsTrigger>
                      <TabsTrigger value="empty">{vi ? 'Hết hàng' : 'Empty'}</TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>

                <p className="px-3 pt-3 text-xs text-ink-muted">
                  {vi
                    ? `${rows.length} dòng tồn · ${totals.units.toLocaleString('vi-VN')} cái · ${totals.empty} dòng hết hàng`
                    : `${rows.length} rows · ${totals.units} units · ${totals.empty} empty`}
                </p>

                {loading && !current ? (
                  <div className="flex items-center gap-2 p-6 text-sm text-ink-muted">
                    <Spinner label="" />
                    {vi ? 'Đang tải…' : 'Loading…'}
                  </div>
                ) : rows.length === 0 ? (
                  <div className="p-3">
                    <EmptyBox
                      title={vi ? 'Kho này chưa có SKU nào được gán ô' : 'No SKU assigned to bins yet'}
                      body={
                        vi
                          ? 'Admin cần gán SKU vào ô ở màn Cấu hình kho thì hàng mới hiện ở đây.'
                          : 'An Admin must assign SKUs to bins first.'
                      }
                    />
                  </div>
                ) : (
                  <div className="p-3">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{vi ? 'Ô' : 'Bin'}</TableHead>
                          <TableHead>SKU</TableHead>
                          <TableHead className="text-right">{vi ? 'Tồn' : 'On hand'}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredRows.map((row) => (
                          <TableRow
                            key={row.id}
                            className="cursor-pointer"
                            selected={row.id === selectedId}
                            tabIndex={0}
                            onKeyDown={onRowKey(() => setSelectedId(row.id))}
                            onClick={() => setSelectedId(row.id)}
                          >
                            <TableCell>
                              <p className="font-mono text-xs font-semibold whitespace-nowrap text-ink">{row.binLabel}</p>
                              {row.zoneCode ? (
                                <p className="text-xs text-ink-muted">
                                  {vi ? 'Khu' : 'Zone'} {row.zoneCode}
                                </p>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <p className="font-medium text-ink">{row.sellerSku}</p>
                              <p className="text-xs text-ink-muted">
                                {row.platform} · {row.shopId}
                                {row.masterSku ? ` · ${row.masterSku}` : ''}
                              </p>
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge tone={row.quantityOnHand > 0 ? 'success' : 'warning'}>
                                {row.quantityOnHand}
                                {row.capacity !== null ? ` / ${row.capacity}` : ''}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {filteredRows.length === 0 ? (
                      <p className="py-6 text-center text-xs text-ink-muted">
                        {vi ? 'Không có dòng nào khớp bộ lọc.' : 'No rows match the filters.'}
                      </p>
                    ) : null}
                  </div>
                )}
              </section>

              <aside className="rounded-md border border-line bg-surface lg:sticky lg:top-4 lg:self-start">
                {selected ? (
                  <ActionPanel
                    key={selected.id}
                    vi={vi}
                    warehouseId={activeWarehouseId}
                    row={selected}
                    bins={current?.bins ?? []}
                    onClose={() => setSelectedId('')}
                    onDone={handleDone}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 p-6 text-center">
                    <MapPin className="h-5 w-5 text-ink-tertiary" />
                    <p className="text-sm font-medium text-ink">
                      {vi ? 'Chọn một dòng tồn' : 'Select a stock row'}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {vi
                        ? 'Bấm vào một dòng bên trái để nhập hàng, kiểm kê, chuyển ô hoặc xem sổ cái.'
                        : 'Click a row to receive, count, move or view the ledger.'}
                    </p>
                  </div>
                )}
              </aside>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}

function ActionPanel({
  vi,
  warehouseId,
  row,
  bins,
  onClose,
  onDone,
}: {
  vi: boolean
  warehouseId: string
  row: StockRow
  bins: BinLocationRecord[]
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [action, setAction] = useState<ActionId>('lots')
  // Mỗi loại thao tác giữ một mã tới khi thành công: bấm lại sau lỗi mạng sẽ không ghi trùng.
  const eventIds = useRef<Partial<Record<'receive' | 'count' | 'move', string>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [counted, setCounted] = useState(row.quantityOnHand)
  const [reason, setReason] = useState<StockAdjustReason>('count_correction')
  const [note, setNote] = useState('')
  const [targetBin, setTargetBin] = useState('')
  const [moveQty, setMoveQty] = useState(1)
  const [movements, setMovements] = useState<InventoryMovementRecord[] | null>(null)
  const [lots, setLots] = useState<StockLotRecord[] | null>(null)
  const [receivedAt, setReceivedAt] = useState('')
  const [lotCode, setLotCode] = useState('')
  const [supplier, setSupplier] = useState('')
  const [partialReason, setPartialReason] = useState('')
  const [receiptQty, setReceiptQty] = useState(0)
  const [evidence, setEvidence] = useState<ReceiptEvidenceState>(EMPTY_RECEIPT_EVIDENCE)
  // AOFP-328 — phiếu NCC nhiều dòng mà phiếu nhập này chỉ gắn 1 → BE ghi "khớp một phần", bắt lý do.
  const partialLines =
    evidence.scan && evidence.ocrLineIndex !== null ? evidence.scan.lines.length - 1 : 0
  const evidenceProblem =
    receiptEvidenceProblem(evidence, receiptQty, vi) ??
    (partialLines > 0 && !partialReason.trim()
      ? vi
        ? `Phiếu NCC còn ${partialLines} dòng chưa gắn — ghi lý do khớp một phần.`
        : `${partialLines} supplier slip line(s) not linked — enter a partial-match reason.`
      : null)

  // Mở bảng là vào thẳng "Lập phiếu nhập" → tải lô của ô ngay.
  useEffect(() => {
    listAssignmentLots(warehouseId, row.id)
      .then(setLots)
      .catch((err: unknown) => setError(formatApiError(err)))
  }, [warehouseId, row.id])

  function eventIdFor(kind: 'receive' | 'count' | 'move'): string {
    const current = eventIds.current[kind] ?? newClientEventId(kind)
    eventIds.current[kind] = current
    return current
  }

  async function run(task: () => Promise<string>, kind?: 'receive' | 'count' | 'move') {
    setBusy(true)
    setError(null)
    try {
      const message = await task()
      if (kind) delete eventIds.current[kind]
      onDone(message)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  const [confirmRequest, setConfirmRequest] = useState<{
    message: string
    resolve: (accepted: boolean) => void
  } | null>(null)

  function answerConfirm(accepted: boolean) {
    confirmRequest?.resolve(accepted)
    setConfirmRequest(null)
  }

  function confirmOverCapacity(err: unknown, question: string): Promise<boolean> {
    if (getApiErrorCode(err) !== 'WH_BIN_OVER_CAPACITY') return Promise.resolve(false)
    const message = `${formatApiError(err)} ${question}`
    return new Promise((resolve) => setConfirmRequest({ message, resolve }))
  }

  function count() {
    void run(async () => {
      await adjustStockAssignment(warehouseId, row.id, {
        counted_quantity: counted,
        reason_code: reason,
        note: note.trim() || undefined,
        client_event_id: eventIdFor('count'),
      })
      return vi
        ? `Đã lưu kiểm kê ô ${row.binLabel}: ${row.quantityOnHand} → ${counted}.`
        : `Count saved for ${row.binLabel}: ${row.quantityOnHand} → ${counted}.`
    }, 'count')
  }

  function move() {
    const input = {
      to_bin_location_id: targetBin,
      quantity: moveQty,
      client_event_id: eventIdFor('move'),
    }
    const target = bins.find((bin) => bin.id === targetBin)?.binCode ?? ''
    void run(async () => {
      try {
        await transferStockAssignment(warehouseId, row.id, input)
      } catch (err: unknown) {
        if (!(await confirmOverCapacity(err, vi ? 'Vẫn chuyển?' : 'Move anyway?'))) throw err
        await transferStockAssignment(warehouseId, row.id, { ...input, force: true })
      }
      return vi
        ? `Đã chuyển ${moveQty} cái từ ${row.binLabel} sang ${target}.`
        : `Moved ${moveQty} from ${row.binLabel} to ${target}.`
    }, 'move')
  }

  function openLedger() {
    setAction('ledger')
    setMovements(null)
    setError(null)
    listStockMovements(warehouseId, row.id)
      .then(setMovements)
      .catch((err: unknown) => setError(formatApiError(err)))
  }

  function openLots() {
    setAction('lots')
    setLots(null)
    setError(null)
    listAssignmentLots(warehouseId, row.id)
      .then(setLots)
      .catch((err: unknown) => setError(formatApiError(err)))
  }

  function saveReceipt() {
    if (evidenceProblem) {
      setError(evidenceProblem)
      return
    }
    const { ocr_line_index, mismatch_reason, ...header } = receiptEvidencePayload(evidence)
    const base = {
      ...header,
      received_at: toReceivedAtIso(receivedAt),
      lot_code: lotCode.trim() || undefined,
      supplier: supplier.trim() || undefined,
      note: note.trim() || undefined,
      partial_reason: partialLines > 0 ? partialReason.trim() : undefined,
      lines: [{ assignment_id: row.id, quantity: receiptQty, ocr_line_index, mismatch_reason }],
      // AOFP-328 — giữ mã tới khi lưu được: mất phản hồi rồi bấm lại thì BE trả phiếu cũ.
      client_event_id: eventIdFor('receive'),
    }
    void run(async () => {
      const code = lotCode.trim()
      let receipt: Awaited<ReturnType<typeof createStockReceipt>>
      try {
        receipt = await createStockReceipt(warehouseId, base)
      } catch (err: unknown) {
        if (!(await confirmOverCapacity(err, vi ? 'Vẫn nhập phiếu?' : 'Save the receipt anyway?'))) {
          throw err
        }
        receipt = await createStockReceipt(warehouseId, { ...base, force: true })
      }
      // Xoá form sau khi lưu; gửi lại cùng mã (mất phản hồi) đã được BE chống trùng.
      setEvidence(EMPTY_RECEIPT_EVIDENCE)
      setReceiptQty(0)
      setSupplier('')
      setPartialReason('')
      setNote('')
      setLotCode('')
      setReceivedAt('')
      listAssignmentLots(warehouseId, row.id)
        .then(setLots)
        .catch(() => {
          // Danh sách lô tải lại khi mở lại tab.
        })
      await openWarehouseDocument(stockReceiptDocumentPath(warehouseId, receipt.id)).catch(() => {
        // Phiếu đã lưu. In lại được ở tab Phiếu nhập.
      })
      const flag =
        receipt.ocrStatus === 'mismatch'
          ? vi ? ' · đã ghi LỆCH PHIẾU và báo chủ shop' : ' · flagged as MISMATCH'
          : receipt.ocrStatus === 'partial'
            ? vi ? ' · khớp một phần' : ' · partial match'
            : ''
      return vi
        ? `Đã lập phiếu nhập ${receipt.receiptCode} · ${receiptQty} cái ${row.sellerSku}${code ? ` · lô ${code}` : ''}${flag}.`
        : `Receipt ${receipt.receiptCode} saved for ${receiptQty} × ${row.sellerSku}${code ? ` · lot ${code}` : ''}${flag}.`
    }, 'receive')
  }

  const tabs: [ActionId, string][] = [
    ['lots', vi ? 'Lập phiếu nhập' : 'New receipt'],
    ['count', vi ? 'Kiểm kê' : 'Count'],
    ['move', vi ? 'Chuyển ô' : 'Move'],
    ['ledger', vi ? 'Sổ cái' : 'Ledger'],
  ]

  function switchAction(id: ActionId) {
    if (id === 'ledger') openLedger()
    else if (id === 'lots') openLots()
    else {
      setAction(id)
      setError(null)
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-2 border-b border-line p-4">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold text-ink">{row.binLabel}</p>
          <p className="truncate text-xs text-ink">{row.sellerSku}</p>
          <p className="text-xs text-ink-muted">
            {vi ? 'Đang có' : 'On hand'}: <strong className="text-ink">{row.quantityOnHand}</strong>
            {row.capacity !== null ? ` / ${row.capacity}` : ''}
            {row.masterSku ? ` · ${row.masterSku}` : ''}
          </p>
        </div>
        <Button variant="ghost" size="sm" iconOnly aria-label={vi ? 'Đóng' : 'Close'} onClick={onClose}>
          <X />
        </Button>
      </div>

      <Tabs
        value={action}
        onValueChange={(next) => switchAction(next as ActionId)}
        className="px-2"
      >
        <TabsList className="gap-3">
          {tabs.map(([id, label]) => (
            <TabsTrigger
              key={id}
              value={id}
              // Bấm lại tab đang mở: tải lại lô / sổ cái như trước.
              onMouseDown={() => {
                if (action === id) switchAction(id)
              }}
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="space-y-3 p-4">
        {action === 'lots' ? (
          <Input
            label={vi ? 'Ngày nhập (để trống = bây giờ)' : 'Received at (blank = now)'}
            type="datetime-local"
            value={receivedAt}
            onChange={(e) => setReceivedAt(e.target.value)}
          />
        ) : null}

        {action === 'lots' ? (
          <>
            <ReceiptEvidencePanel
              vi={vi}
              itemCodes={[row.sellerSku, row.masterSku ?? '']}
              quantity={receiptQty}
              onQuantityChange={setReceiptQty}
              value={evidence}
              onChange={(next) => {
                setEvidence(next)
                if (next.scan?.supplier && !supplier.trim()) setSupplier(next.scan.supplier)
              }}
            />
            {partialLines > 0 ? (
              <Input
                label={
                  vi
                    ? `Lý do khớp một phần (phiếu NCC còn ${partialLines} dòng chưa gắn)`
                    : `Partial-match reason (${partialLines} slip line(s) not linked)`
                }
                value={partialReason}
                maxLength={300}
                placeholder={vi ? 'VD: các dòng khác nhập ở ô khác' : 'e.g. other lines go to other bins'}
                onChange={(e) => setPartialReason(e.target.value)}
              />
            ) : null}
            <Input
              label={vi ? 'Nhà cung cấp' : 'Supplier'}
              value={supplier}
              maxLength={120}
              onChange={(e) => setSupplier(e.target.value)}
            />
            <Input
              label={vi ? 'Mã lô (để trống thì hệ thống tự đặt)' : 'Lot code (blank = system)'}
              value={lotCode}
              maxLength={40}
              onChange={(e) => setLotCode(e.target.value)}
            />
            <Input label={vi ? 'Ghi chú' : 'Note'} value={note} onChange={(e) => setNote(e.target.value)} />
            {lots === null && !error ? (
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <Spinner label="" />
                {vi ? 'Đang tải lô…' : 'Loading lots…'}
              </div>
            ) : lots && lots.length === 0 ? (
              <p className="text-xs text-ink-muted">
                {vi ? 'Ô này chưa có lô còn hàng.' : 'No remaining lots in this bin.'}
              </p>
            ) : (
              <ul className="max-h-40 divide-y divide-line overflow-y-auto text-xs">
                {(lots ?? []).map((lot) => (
                  <li key={lot.id} className="flex items-center justify-between py-1.5">
                    <span className="font-mono text-ink">{lot.lotCode}</span>
                    <span className="text-ink-muted">
                      {lot.quantityRemaining}/{lot.quantityReceived}
                      {lot.receivedAt ? ` · ${formatDateTime(lot.receivedAt)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}

        {action === 'count' ? (
          <>
            <NumberInput
              label={vi ? 'Số đếm thực tế' : 'Counted quantity'}
              hint={`${vi ? 'Chênh lệch' : 'Difference'}: ${counted - row.quantityOnHand > 0 ? '+' : ''}${counted - row.quantityOnHand}`}
              min={0}
              value={counted}
              onChange={(e) => setCounted(Math.max(0, Number(e.target.value) || 0))}
            />
            <Select
              label={vi ? 'Lý do' : 'Reason'}
              value={reason}
              onChange={(value) => setReason(value as StockAdjustReason)}
              options={[
                { value: 'count_correction', label: vi ? 'Đếm lại' : 'Recount' },
                { value: 'damaged', label: vi ? 'Hàng hư' : 'Damaged' },
                { value: 'lost', label: vi ? 'Thất lạc' : 'Lost' },
                { value: 'found', label: vi ? 'Tìm thấy thêm' : 'Found' },
                { value: 'other', label: vi ? 'Khác' : 'Other' },
              ]}
            />
            <Input label={vi ? 'Ghi chú' : 'Note'} value={note} onChange={(e) => setNote(e.target.value)} />
          </>
        ) : null}

        {action === 'move' ? (
          <>
            <Select
              label={vi ? 'Ô đích' : 'Destination bin'}
              placeholder={vi ? 'Chọn ô' : 'Choose bin'}
              value={targetBin}
              onChange={setTargetBin}
              options={bins
                .filter((bin) => bin.id !== row.binLocationId && bin.isActive)
                .map((bin) => ({ value: bin.id, label: bin.binCode }))}
            />
            <NumberInput
              label={vi ? 'Số lượng chuyển' : 'Quantity'}
              min={1}
              max={row.quantityOnHand}
              value={moveQty}
              onChange={(e) => setMoveQty(Math.max(1, Number(e.target.value) || 1))}
            />
          </>
        ) : null}

        {action === 'ledger' ? (
          movements === null && !error ? (
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <Spinner label="" />
              {vi ? 'Đang tải…' : 'Loading…'}
            </div>
          ) : movements && movements.length === 0 ? (
            <p className="text-xs text-ink-muted">{vi ? 'Chưa có dòng sổ.' : 'No movements yet.'}</p>
          ) : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto text-xs">
              {(movements ?? []).map((move) => (
                <li key={move.id} className="py-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink">{movementLabel(move.type, vi)}</span>
                    <span
                      className={cn(
                        'font-mono font-semibold',
                        move.delta > 0 ? 'text-success' : 'text-danger',
                      )}
                    >
                      {move.delta > 0 ? '+' : ''}
                      {move.delta}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted">
                    {move.quantityBefore} → {move.quantityAfter}
                    {move.createdAt ? ` · ${formatDateTime(move.createdAt)}` : ''}
                    {move.note ? ` · ${move.note}` : ''}
                    {move.lots.length > 0
                      ? ` · ${move.lots.map((lot) => `${lot.lotCode}×${lot.quantity}`).join(', ')}`
                      : ''}
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : null}

        {error ? <Alert tone="danger">{error}</Alert> : null}

        {action !== 'ledger' ? (
          <div className="flex justify-end border-t border-line pt-3">
            <Button
              loading={busy}
              disabled={
                busy ||
                (action === 'move' && (!targetBin || moveQty > row.quantityOnHand)) ||
                (action === 'count' && counted === row.quantityOnHand) ||
                (action === 'lots' && evidenceProblem !== null)
              }
              onClick={() => {
                if (action === 'count') count()
                else if (action === 'lots') saveReceipt()
                else move()
              }}
            >
              {action === 'lots'
                ? vi
                  ? 'Lưu phiếu nhập'
                  : 'Save receipt'
                : action === 'count'
                  ? vi
                    ? 'Lưu kiểm kê'
                    : 'Save count'
                  : vi
                    ? 'Chuyển ô'
                    : 'Move'}
            </Button>
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirmRequest !== null}
        title={vi ? 'Ô vượt sức chứa' : 'Bin over capacity'}
        description={confirmRequest?.message ?? ''}
        confirmLabel={vi ? 'Vẫn tiếp tục' : 'Continue'}
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        onConfirm={() => answerConfirm(true)}
        onCancel={() => answerConfirm(false)}
      />
    </div>
  )
}

/** Enter / Space chọn dòng như bấm chuột. */
function onRowKey(select: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    select()
  }
}

function toReceivedAtIso(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const date = new Date(trimmed)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

const LOT_SOURCE: Record<string, [string, string]> = {
  receipt: ['Phiếu nhập', 'Receipt'],
  initial: ['Tồn đầu', 'Opening'],
  opening: ['Tồn đầu kỳ', 'Opening lot'],
  count_found: ['Kiểm kê thừa', 'Count surplus'],
  return: ['Hàng hoàn', 'Return'],
  transfer: ['Chuyển ô', 'Transfer'],
}

function LotCatalog({
  warehouseId,
  vi,
  binCodeOf,
}: {
  warehouseId: string
  vi: boolean
  binCodeOf: (binId: string) => string
}) {
  const [sellerSku, setSellerSku] = useState('')
  const [masterSku, setMasterSku] = useState('')
  const [lotCode, setLotCode] = useState('')
  const [includeEmpty, setIncludeEmpty] = useState(false)
  const [query, setQuery] = useState({ seller: '', master: '', lot: '', empty: false })
  const [rows, setRows] = useState<StockLotRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    listStockLots(warehouseId, {
      seller_sku: query.seller || undefined,
      master_sku: query.master || undefined,
      lot_code: query.lot || undefined,
      include_empty: query.empty,
    })
      .then((next) => {
        if (alive) setRows(next)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setRows([])
        setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [warehouseId, query])

  return (
    <section className="rounded-md border border-line bg-surface">
      <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:items-end">
        <Input label={vi ? 'SKU sàn' : 'Seller SKU'} value={sellerSku} onChange={(e) => setSellerSku(e.target.value)} />
        <Input label={vi ? 'SKU nội bộ' : 'Master SKU'} value={masterSku} onChange={(e) => setMasterSku(e.target.value)} />
        <Input label={vi ? 'Mã lô' : 'Lot code'} value={lotCode} onChange={(e) => setLotCode(e.target.value)} />
        <div className="flex h-9 shrink-0 items-center">
          <Checkbox
            label={vi ? 'Kể cả lô đã hết' : 'Include empty lots'}
            checked={includeEmpty}
            onChange={(e) => setIncludeEmpty(e.target.checked)}
          />
        </div>
        <Button
          className="shrink-0"
          onClick={() => {
            setRows(null)
            setQuery({
              seller: sellerSku.trim(),
              master: masterSku.trim(),
              lot: lotCode.trim(),
              empty: includeEmpty,
            })
          }}
        >
          {vi ? 'Lọc' : 'Filter'}
        </Button>
      </div>
      {error ? <ErrorBox message={error} /> : null}
      {rows === null ? (
        <div className="flex items-center gap-2 p-6 text-xs text-ink-muted">
          <Spinner label="" />
          {vi ? 'Đang tải lô…' : 'Loading lots…'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{vi ? 'Mã lô' : 'Lot'}</TableHead>
                <TableHead>{vi ? 'Ngày nhập' : 'Received'}</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>{vi ? 'Ô' : 'Bin'}</TableHead>
                <TableHead className="text-right">{vi ? 'Còn / nhập' : 'Left / in'}</TableHead>
                <TableHead>{vi ? 'Nguồn' : 'Source'}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((lot) => {
                const source = LOT_SOURCE[lot.source]
                return (
                  <TableRow key={lot.id}>
                    <TableCell className="font-mono text-xs">{lot.lotCode}</TableCell>
                    <TableCell className="text-xs">
                      {lot.receivedAt ? formatDateTime(lot.receivedAt) : '—'}
                    </TableCell>
                    <TableCell>
                      <p className="text-xs font-medium text-ink">{lot.sellerSku}</p>
                      {lot.masterSku ? (
                        <p className="text-xs text-ink-muted">{lot.masterSku}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {displayRef(binCodeOf(lot.binLocationId), vi ? 'Chưa có mã' : 'No code')}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {lot.quantityRemaining}/{lot.quantityReceived}
                    </TableCell>
                    <TableCell className="text-xs text-ink-muted">
                      {source ? (vi ? source[0] : source[1]) : lot.source}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {rows.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-muted">
              {vi ? 'Không có lô nào khớp bộ lọc.' : 'No lots match the filter.'}
            </p>
          ) : null}
        </div>
      )}
    </section>
  )
}

function ReceiptCatalog({
  warehouseId,
  vi,
  binCodeOf,
}: {
  warehouseId: string
  vi: boolean
  binCodeOf: (binId: string) => string
}) {
  const [rows, setRows] = useState<StockReceiptRecord[] | null>(null)
  const [detail, setDetail] = useState<StockReceiptRecord | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [onlyMismatch, setOnlyMismatch] = useState(false)

  useEffect(() => {
    let alive = true
    listStockReceipts(warehouseId, 50, onlyMismatch ? 'mismatch' : undefined)
      .then((next) => {
        if (alive) setRows(next)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setRows([])
        setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [warehouseId, onlyMismatch])

  async function open(receiptId: string) {
    setError(null)
    try {
      setDetail(await getStockReceipt(warehouseId, receiptId))
    } catch (err: unknown) {
      setError(formatApiError(err))
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="rounded-md border border-line bg-surface">
        {error ? <ErrorBox message={error} /> : null}
        <div className="border-b border-line px-4 py-2">
          <Checkbox
            label={vi ? 'Chỉ phiếu lệch số với phiếu nhà cung cấp' : 'Only receipts that differ from the supplier slip'}
            checked={onlyMismatch}
            onChange={(e) => {
              setRows(null)
              setOnlyMismatch(e.target.checked)
            }}
          />
        </div>
        {rows === null ? (
          <div className="flex items-center gap-2 p-6 text-xs text-ink-muted">
            <Spinner label="" />
            {vi ? 'Đang tải phiếu nhập…' : 'Loading receipts…'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{vi ? 'Phiếu' : 'Receipt'}</TableHead>
                  <TableHead>{vi ? 'Ngày nhập' : 'Received'}</TableHead>
                  <TableHead>{vi ? 'Nhà cung cấp' : 'Supplier'}</TableHead>
                  <TableHead>{vi ? 'Đối chiếu phiếu' : 'Slip check'}</TableHead>
                  <TableHead className="text-right">{vi ? 'Số lượng' : 'Qty'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((receipt) => (
                  <TableRow
                    key={receipt.id}
                    className="cursor-pointer"
                    selected={detail?.id === receipt.id}
                    tabIndex={0}
                    onKeyDown={onRowKey(() => void open(receipt.id))}
                    onClick={() => void open(receipt.id)}
                  >
                    <TableCell className="font-mono text-xs">{receipt.receiptCode}</TableCell>
                    <TableCell className="text-xs">
                      {receipt.receivedAt ? formatDateTime(receipt.receivedAt) : '—'}
                    </TableCell>
                    <TableCell className="text-xs">{receipt.supplier || '—'}</TableCell>
                    <TableCell>
                      <OcrStatusBadge status={receipt.ocrStatus} vi={vi} />
                      <PhotoSuspectBadge suspect={receipt.photoSuspect} vi={vi} />
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {receipt.totalQuantity}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {rows.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-muted">
                {vi ? 'Kho này chưa có phiếu nhập.' : 'This warehouse has no receipts yet.'}
              </p>
            ) : null}
          </div>
        )}
      </section>
      <aside className="rounded-md border border-line bg-surface p-4">
        {detail ? (
          <div className="space-y-3">
            <div>
              <p className="font-mono text-sm font-semibold text-ink">{detail.receiptCode}</p>
              <p className="text-xs text-ink-muted">
                {vi ? 'Lô' : 'Lot'} {detail.lotCode}
                {detail.receivedAt ? ` · ${formatDateTime(detail.receivedAt)}` : ''}
              </p>
              {detail.note ? <p className="mt-1 text-xs text-ink">{detail.note}</p> : null}
              <div className="mt-1">
                <OcrStatusBadge status={detail.ocrStatus} vi={vi} />
                <PhotoSuspectBadge suspect={detail.photoSuspect} vi={vi} />
              </div>
            </div>
            {detail.documentPhotoUrls.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {detail.documentPhotoUrls.map((url) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    <img
                      src={url}
                      alt={vi ? 'Ảnh phiếu nhà cung cấp' : 'Supplier slip'}
                      className="h-20 w-20 rounded border border-line object-cover"
                    />
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-muted">{vi ? 'Không có ảnh phiếu (phiếu cũ / nhập nhanh).' : 'No slip photo.'}</p>
            )}
            {detail.ocrChecks.length > 0 ? (
              <Table dense className="[&_td]:px-2 [&_th]:px-2">
                <TableHeader>
                  <TableRow>
                    <TableHead>{vi ? 'Hàng' : 'Item'}</TableHead>
                    <TableHead numeric>{vi ? 'Theo phiếu' : 'Slip'}</TableHead>
                    <TableHead numeric>{vi ? 'Đã nhập' : 'Entered'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.ocrChecks.map((c) => (
                    <TableRow key={c.lineIndex} className="align-top">
                      <TableCell>
                        <span className="font-medium text-ink">{c.label}</span>
                        <span className="block text-xs text-ink-muted">{c.ocrText}</span>
                        {c.mismatchReason ? (
                          <span className="block text-xs text-danger">
                            {vi ? 'Lý do' : 'Reason'}: {c.mismatchReason}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell numeric>{c.ocrQuantity}</TableCell>
                      <TableCell
                        numeric
                        className={cn(c.quantity !== c.ocrQuantity && 'font-semibold text-danger')}
                      >
                        {c.quantity}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void openWarehouseDocument(
                  stockReceiptDocumentPath(warehouseId, detail.id),
                ).catch((err: unknown) => setError(formatApiError(err)))
              }}
            >
              {vi ? 'In phiếu nhập' : 'Print receipt'}
            </Button>
            <ul className="divide-y divide-line text-xs">
              {detail.lines.map((line) => (
                <li key={line.lotId} className="flex items-center justify-between py-2">
                  <span>
                    <span className="font-medium text-ink">{line.sellerSku}</span>
                    <span className="block font-mono text-xs text-ink-muted">
                      {displayRef(binCodeOf(line.binLocationId), vi ? 'Chưa có mã' : 'No code')}
                    </span>
                  </span>
                  <span className="tabular-nums text-ink">{line.quantity}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-xs text-ink-muted">
            {vi ? 'Chọn một phiếu để xem từng dòng, ảnh phiếu và đối chiếu.' : 'Select a receipt to see its lines, slip photo and check.'}
          </p>
        )}
      </aside>
    </div>
  )
}

function ErrorBox({ message }: { message: string }) {
  return <Alert tone="danger">{message}</Alert>
}

function EmptyBox({ title, body }: { title: string; body: string }) {
  return <EmptyState icon={<PackageSearch />} title={title} description={body} />
}

export default WarehouseInventoryPage
