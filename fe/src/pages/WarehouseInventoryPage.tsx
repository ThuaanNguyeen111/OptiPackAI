import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Loader2, MapPin, PackageSearch, RefreshCw, Search, X } from 'lucide-react'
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
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'
import { usePortal } from '../context/use-portal'
import {
  binCodeLabel,
  binsMatchingOccupancy,
  resolveBinOccupancy,
  skuLocationHint,
} from '../lib/bin-occupancy'
import { cn } from '../lib/cn'
import { formatApiError, getApiErrorCode } from '../lib/api'
import { formatDateTime } from '../utils/format'
import { newClientEventId } from '../utils/client-event-id'
import type {
  BinLocationRecord,
  BinOccupancy,
  InventoryMovementRecord,
  SkuBinAssignmentRecord,
  StockAdjustReason,
  StockLotRecord,
  StockReceiptRecord,
  WarehouseRecord,
  WarehouseZoneRecord,
} from '../types/warehouse-admin'

const fieldClass =
  'h-9 w-full rounded-md border border-hairline bg-surface-1 px-3 text-sm text-ink placeholder:text-ink-tertiary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary'

type BinView = 'location' | 'sku'
type LocationFilter = 'all' | BinOccupancy
type SkuFilter = 'all' | 'in_stock' | 'empty'
type ActionId = 'count' | 'move' | 'lots' | 'ledger'

const OCCUPANCY_LABEL: Record<BinOccupancy, [string, string]> = {
  empty: ['Trống', 'Empty'],
  in_use: ['Đang chứa', 'In use'],
  full: ['Đầy', 'Full'],
}

function occupancyTone(occupancy: BinOccupancy): 'default' | 'success' | 'warning' {
  if (occupancy === 'in_use') return 'success'
  if (occupancy === 'full') return 'warning'
  return 'default'
}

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
  const [binView, setBinView] = useState<BinView>('location')
  const [locationFilter, setLocationFilter] = useState<LocationFilter>('all')
  const [skuFilter, setSkuFilter] = useState<SkuFilter>('all')
  const [occupancyBins, setOccupancyBins] = useState<{
    key: string
    bins: BinLocationRecord[]
  } | null>(null)
  const [selectedEmptyBinId, setSelectedEmptyBinId] = useState('')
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

  const occupancyKey =
    binView === 'location' && locationFilter !== 'all' && dataKey
      ? `${dataKey}:${locationFilter}`
      : ''

  useEffect(() => {
    if (!occupancyKey || locationFilter === 'all') return
    let cancelled = false
    listWarehouseBinLocations(activeWarehouseId, { occupancy: locationFilter })
      .then((bins) => {
        if (!cancelled) setOccupancyBins({ key: occupancyKey, bins })
      })
      .catch((err: unknown) => {
        if (!cancelled) setDataError({ key: dataKey, message: formatApiError(err) })
      })
    return () => {
      cancelled = true
    }
  }, [occupancyKey, activeWarehouseId, locationFilter, dataKey])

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
          binLabel: bin?.binCode || row.binCode || '',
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
  }, [current, binById, zoneById])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (zoneFilter && row.zoneCode !== zoneFilter) return false
      if (skuFilter === 'in_stock' && row.quantityOnHand <= 0) return false
      if (skuFilter === 'empty' && row.quantityOnHand > 0) return false
      if (!q) return true
      return [row.sellerSku, row.masterSku ?? '', row.binLabel, row.shopId].some((value) =>
        value.toLowerCase().includes(q),
      )
    })
  }, [rows, search, zoneFilter, skuFilter])

  const assignmentByBin = useMemo(() => {
    const map = new Map<string, { qty: number; skus: string[] }>()
    for (const row of current?.assignments ?? []) {
      const entry = map.get(row.binLocationId) ?? { qty: 0, skus: [] }
      entry.qty += row.quantityOnHand
      if (row.sellerSku) entry.skus.push(row.sellerSku)
      map.set(row.binLocationId, entry)
    }
    return map
  }, [current])

  const binStats = useMemo(() => {
    const bins = current?.bins ?? []
    let empty = 0
    let full = 0
    for (const bin of bins) {
      const occupancy = resolveBinOccupancy(bin, assignmentByBin.get(bin.id)?.qty ?? 0)
      if (occupancy === 'empty') empty += 1
      if (occupancy === 'full') full += 1
    }
    const emptySku = (current?.assignments ?? []).filter((row) => row.quantityOnHand <= 0).length
    return { bins: bins.length, empty, full, emptySku }
  }, [current, assignmentByBin])

  const locationBins = useMemo(() => {
    const all = current?.bins ?? []
    if (locationFilter === 'all') return all
    return binsMatchingOccupancy(
      all,
      locationFilter,
      occupancyBins?.key === occupancyKey ? occupancyBins.bins : null,
      (binId) => assignmentByBin.get(binId)?.qty ?? 0,
    )
  }, [current, locationFilter, occupancyBins, occupancyKey, assignmentByBin])

  const visibleLocationBins = useMemo(() => {
    if (!locationBins) return null
    const q = search.trim().toLowerCase()
    return locationBins.filter((bin) => {
      const zone = zoneById.get(bin.zoneId)?.zoneCode ?? ''
      if (zoneFilter && zone !== zoneFilter) return false
      if (!q) return true
      const skus = assignmentByBin.get(bin.id)?.skus.join(' ') ?? ''
      return [bin.binCode, zone, skus].some((value) => value.toLowerCase().includes(q))
    })
  }, [locationBins, search, zoneFilter, zoneById, assignmentByBin])

  const selected = rows.find((row) => row.id === selectedId) ?? null
  const selectedEmptyBin =
    current?.bins.find((bin) => bin.id === selectedEmptyBinId) ?? null
  const zoneCodes = useMemo(() => {
    const codes = new Set<string>()
    for (const bin of current?.bins ?? []) {
      const code = zoneById.get(bin.zoneId)?.zoneCode
      if (code) codes.add(code)
    }
    for (const row of rows) {
      if (row.zoneCode) codes.add(row.zoneCode)
    }
    return [...codes].sort()
  }, [current, zoneById, rows])

  function changeWarehouse(next: string) {
    setWarehouseId(next)
    writeStoredWarehouseId(next)
    setSelectedId('')
    setSelectedEmptyBinId('')
    setZoneFilter('')
  }

  function selectLocationBin(bin: BinLocationRecord) {
    const assignment = rows.find((row) => row.binLocationId === bin.id)
    if (assignment) {
      setSelectedId(assignment.id)
      setSelectedEmptyBinId('')
      return
    }
    setSelectedId('')
    setSelectedEmptyBinId(bin.id)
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

      <div className="flex-1 overflow-auto bg-surface-2 p-4 sm:p-6">
        <div className="mx-auto max-w-7xl space-y-4">
          <header className="flex flex-col gap-3 rounded-xl border border-hairline bg-surface-1 p-4 sm:flex-row sm:items-center sm:justify-between">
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
            <div className="flex items-center gap-2">
              <select
                className={cn(fieldClass, 'min-w-[220px]')}
                value={activeWarehouseId}
                disabled={!warehouses || warehouses.length === 0}
                onChange={(e) => changeWarehouse(e.target.value)}
              >
                {(warehouses ?? []).map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.warehouseCode} · {row.warehouseName}
                  </option>
                ))}
              </select>
              <div className="inline-flex rounded-lg border border-hairline bg-canvas p-0.5">
                {(
                  [
                    ['bins', vi ? 'Theo ô' : 'By bin'],
                    ['lots', vi ? 'Theo lô' : 'By lot'],
                    ['receipts', vi ? 'Phiếu nhập' : 'Receipts'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={cn(
                      'cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium',
                      stockView === id ? 'bg-surface-1 text-ink shadow-sm' : 'text-ink-muted',
                    )}
                    onClick={() => setStockView(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Button
                variant="secondary"
                className="h-9 min-h-0 px-3 text-xs"
                disabled={!activeWarehouseId || loading}
                onClick={reload}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
                {vi ? 'Tải lại' : 'Reload'}
              </Button>
            </div>
          </header>

          {notice ? (
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
              <span>{notice}</span>
              <button type="button" className="cursor-pointer" onClick={() => setNotice(null)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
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
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <section className="rounded-xl border border-hairline bg-surface-1">
                <div className="flex flex-col gap-2 border-b border-hairline p-3 lg:flex-row lg:items-center">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-tertiary" />
                    <input
                      className={cn(fieldClass, 'pl-8')}
                      value={search}
                      placeholder={vi ? 'Tìm SKU sàn, SKU nội bộ, mã ô…' : 'Search SKU or bin…'}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <select
                    className={cn(fieldClass, 'lg:w-36')}
                    value={zoneFilter}
                    onChange={(e) => setZoneFilter(e.target.value)}
                  >
                    <option value="">{vi ? 'Mọi khu' : 'All zones'}</option>
                    {zoneCodes.map((code) => (
                      <option key={code} value={code}>
                        {vi ? 'Khu' : 'Zone'} {code}
                      </option>
                    ))}
                  </select>
                  <div className="flex rounded-md border border-hairline p-0.5 text-xs">
                    {(
                      [
                        ['location', vi ? 'Theo ô' : 'By bin'],
                        ['sku', vi ? 'Theo SKU' : 'By SKU'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className={cn(
                          'cursor-pointer rounded px-2.5 py-1.5 font-medium',
                          binView === id ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink',
                        )}
                        onClick={() => setBinView(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex rounded-md border border-hairline p-0.5 text-xs">
                    {binView === 'location'
                      ? (
                          [
                            ['all', vi ? 'Tất cả' : 'All'],
                            ['empty', vi ? 'Ô trống' : 'Empty bins'],
                            ['in_use', vi ? 'Ô đang chứa' : 'In use'],
                            ['full', vi ? 'Ô đầy' : 'Full'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className={cn(
                              'cursor-pointer rounded px-2.5 py-1.5 font-medium',
                              locationFilter === id
                                ? 'bg-primary text-white'
                                : 'text-ink-muted hover:text-ink',
                            )}
                            onClick={() => setLocationFilter(id)}
                          >
                            {label}
                          </button>
                        ))
                      : (
                          [
                            ['all', vi ? 'Tất cả' : 'All'],
                            ['in_stock', vi ? 'Còn hàng' : 'In stock'],
                            ['empty', vi ? 'SKU hết hàng tại ô' : 'SKU empty at bin'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className={cn(
                              'cursor-pointer rounded px-2.5 py-1.5 font-medium',
                              skuFilter === id ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink',
                            )}
                            onClick={() => setSkuFilter(id)}
                          >
                            {label}
                          </button>
                        ))}
                  </div>
                </div>

                <p className="px-3 pt-3 text-[11px] text-ink-muted">
                  {vi
                    ? `${binStats.bins} ô · ${binStats.empty} ô trống · ${binStats.full} ô đầy · ${binStats.emptySku} dòng SKU hết hàng`
                    : `${binStats.bins} bins · ${binStats.empty} empty · ${binStats.full} full · ${binStats.emptySku} empty SKU rows`}
                </p>

                {loading && !current ? (
                  <div className="flex items-center gap-2 p-6 text-sm text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {vi ? 'Đang tải…' : 'Loading…'}
                  </div>
                ) : binView === 'location' ? (
                  <LocationBinTable
                    vi={vi}
                    bins={visibleLocationBins}
                    zones={zoneById}
                    assignmentByBin={assignmentByBin}
                    selectedId={selectedEmptyBinId || selected?.binLocationId || ''}
                    onSelect={selectLocationBin}
                  />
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
                            className={cn(
                              'cursor-pointer',
                              row.id === selectedId && 'bg-primary/5',
                            )}
                            onClick={() => {
                              setSelectedId(row.id)
                              setSelectedEmptyBinId('')
                            }}
                          >
                            <TableCell>
                              <p className="font-mono text-xs font-semibold text-ink">
                                {binCodeLabel(row.binLabel, vi ? 'Chưa có mã' : 'No code')}
                              </p>
                              {row.zoneCode ? (
                                <p className="text-[11px] text-ink-muted">
                                  {vi ? 'Khu' : 'Zone'} {row.zoneCode}
                                </p>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <p className="font-medium text-ink">{row.sellerSku}</p>
                              <p className="text-[11px] text-ink-muted">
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

              <aside className="rounded-xl border border-hairline bg-surface-1 lg:sticky lg:top-4 lg:self-start">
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
                ) : selectedEmptyBin ? (
                  <div className="flex flex-col gap-2 p-4">
                    <p className="font-mono text-sm font-semibold text-ink">
                      {binCodeLabel(selectedEmptyBin.binCode, vi ? 'Chưa có mã' : 'No code')}
                    </p>
                    <p className="text-sm text-ink-muted">
                      {vi
                        ? 'Ô này chưa có SKU. Gán SKU ở màn Cấu hình kho trước khi nhập hàng.'
                        : 'This bin has no SKU yet. Assign one in warehouse setup before stocking it.'}
                    </p>
                  </div>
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

  function confirmOverCapacity(err: unknown, question: string): boolean {
    if (getApiErrorCode(err) !== 'WH_BIN_OVER_CAPACITY') return false
    return window.confirm(`${formatApiError(err)}\n\n${question}`)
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
        if (!confirmOverCapacity(err, vi ? 'Vẫn chuyển?' : 'Move anyway?')) throw err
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
        if (!confirmOverCapacity(err, vi ? 'Vẫn nhập phiếu?' : 'Save the receipt anyway?')) {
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

  return (
    <div>
      <div className="flex items-start justify-between gap-2 border-b border-hairline p-4">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold text-ink">{row.binLabel}</p>
          <p className="truncate text-xs text-ink">{row.sellerSku}</p>
          <p className="text-[11px] text-ink-muted">
            {vi ? 'Đang có' : 'On hand'}: <strong className="text-ink">{row.quantityOnHand}</strong>
            {row.capacity !== null ? ` / ${row.capacity}` : ''}
            {row.masterSku ? ` · ${row.masterSku}` : ''}
          </p>
        </div>
        <button
          type="button"
          className="cursor-pointer rounded p-1 text-ink-muted hover:bg-surface-2"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex gap-1 border-b border-hairline px-2">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={cn(
              'cursor-pointer border-b-2 px-2.5 py-2 text-xs font-medium',
              action === id
                ? 'border-primary text-ink'
                : 'border-transparent text-ink-muted hover:text-ink',
            )}
            onClick={() => {
              if (id === 'ledger') openLedger()
              else if (id === 'lots') openLots()
              else {
                setAction(id)
                setError(null)
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-3 p-4">
        {action === 'lots' ? (
          <Field label={vi ? 'Ngày nhập (để trống = bây giờ)' : 'Received at (blank = now)'}>
            <Input
              className={fieldClass}
              type="datetime-local"
              value={receivedAt}
              onChange={(e) => setReceivedAt(e.target.value)}
            />
          </Field>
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
              <Field
                label={
                  vi
                    ? `Lý do khớp một phần (phiếu NCC còn ${partialLines} dòng chưa gắn)`
                    : `Partial-match reason (${partialLines} slip line(s) not linked)`
                }
              >
                <Input
                  className={fieldClass}
                  value={partialReason}
                  maxLength={300}
                  placeholder={vi ? 'VD: các dòng khác nhập ở ô khác' : 'e.g. other lines go to other bins'}
                  onChange={(e) => setPartialReason(e.target.value)}
                />
              </Field>
            ) : null}
            <Field label={vi ? 'Nhà cung cấp' : 'Supplier'}>
              <Input
                className={fieldClass}
                value={supplier}
                maxLength={120}
                onChange={(e) => setSupplier(e.target.value)}
              />
            </Field>
            <Field label={vi ? 'Mã lô (để trống thì hệ thống tự đặt)' : 'Lot code (blank = system)'}>
              <Input
                className={fieldClass}
                value={lotCode}
                maxLength={40}
                onChange={(e) => setLotCode(e.target.value)}
              />
            </Field>
            <Field label={vi ? 'Ghi chú' : 'Note'}>
              <Input className={fieldClass} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            {lots === null && !error ? (
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {vi ? 'Đang tải lô…' : 'Loading lots…'}
              </div>
            ) : lots && lots.length === 0 ? (
              <p className="text-xs text-ink-muted">
                {vi ? 'Ô này chưa có lô còn hàng.' : 'No remaining lots in this bin.'}
              </p>
            ) : (
              <ul className="max-h-40 divide-y divide-hairline overflow-y-auto text-xs">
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
            <Field label={vi ? 'Số đếm thực tế' : 'Counted quantity'}>
              <Input
                className={fieldClass}
                type="number"
                min={0}
                value={counted}
                onChange={(e) => setCounted(Math.max(0, Number(e.target.value) || 0))}
              />
              <p className="text-[11px] text-ink-muted">
                {vi ? 'Chênh lệch' : 'Difference'}: {counted - row.quantityOnHand > 0 ? '+' : ''}
                {counted - row.quantityOnHand}
              </p>
            </Field>
            <Field label={vi ? 'Lý do' : 'Reason'}>
              <select
                className={fieldClass}
                value={reason}
                onChange={(e) => setReason(e.target.value as StockAdjustReason)}
              >
                <option value="count_correction">{vi ? 'Đếm lại' : 'Recount'}</option>
                <option value="damaged">{vi ? 'Hàng hư' : 'Damaged'}</option>
                <option value="lost">{vi ? 'Thất lạc' : 'Lost'}</option>
                <option value="found">{vi ? 'Tìm thấy thêm' : 'Found'}</option>
                <option value="other">{vi ? 'Khác' : 'Other'}</option>
              </select>
            </Field>
            <Field label={vi ? 'Ghi chú' : 'Note'}>
              <Input className={fieldClass} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </>
        ) : null}

        {action === 'move' ? (
          <>
            <Field label={vi ? 'Ô đích' : 'Destination bin'}>
              <select
                className={fieldClass}
                value={targetBin}
                onChange={(e) => setTargetBin(e.target.value)}
              >
                <option value="">{vi ? 'Chọn ô' : 'Choose bin'}</option>
                {bins
                  .filter((bin) => bin.id !== row.binLocationId && bin.isActive)
                  .map((bin) => (
                    <option key={bin.id} value={bin.id}>
                      {bin.binCode}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label={vi ? 'Số lượng chuyển' : 'Quantity'}>
              <Input
                className={fieldClass}
                type="number"
                min={1}
                max={row.quantityOnHand}
                value={moveQty}
                onChange={(e) => setMoveQty(Math.max(1, Number(e.target.value) || 1))}
              />
            </Field>
          </>
        ) : null}

        {action === 'ledger' ? (
          movements === null && !error ? (
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {vi ? 'Đang tải…' : 'Loading…'}
            </div>
          ) : movements && movements.length === 0 ? (
            <p className="text-xs text-ink-muted">{vi ? 'Chưa có dòng sổ.' : 'No movements yet.'}</p>
          ) : (
            <ul className="max-h-80 divide-y divide-hairline overflow-y-auto text-xs">
              {(movements ?? []).map((move) => (
                <li key={move.id} className="py-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink">{movementLabel(move.type, vi)}</span>
                    <span
                      className={cn(
                        'font-mono font-semibold',
                        move.delta > 0 ? 'text-emerald-600' : 'text-red-600',
                      )}
                    >
                      {move.delta > 0 ? '+' : ''}
                      {move.delta}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-muted">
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

        {error ? <p className="text-xs text-red-600">{error}</p> : null}

        {action !== 'ledger' ? (
          <div className="flex justify-end border-t border-hairline pt-3">
            <Button
              className="h-9 min-h-0 text-xs"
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
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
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
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-ink-muted">{label}</span>
      {children}
    </label>
  )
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
    <section className="rounded-xl border border-hairline bg-surface-1">
      <div className="flex flex-col gap-2 border-b border-hairline p-3 sm:flex-row sm:items-end">
        <Field label={vi ? 'SKU sàn' : 'Seller SKU'}>
          <Input className={fieldClass} value={sellerSku} onChange={(e) => setSellerSku(e.target.value)} />
        </Field>
        <Field label={vi ? 'SKU nội bộ' : 'Master SKU'}>
          <Input className={fieldClass} value={masterSku} onChange={(e) => setMasterSku(e.target.value)} />
        </Field>
        <Field label={vi ? 'Mã lô' : 'Lot code'}>
          <Input className={fieldClass} value={lotCode} onChange={(e) => setLotCode(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 pb-2 text-xs text-ink">
          <input
            type="checkbox"
            checked={includeEmpty}
            onChange={(e) => setIncludeEmpty(e.target.checked)}
          />
          {vi ? 'Kể cả lô đã hết' : 'Include empty lots'}
        </label>
        <Button
          className="h-9 px-3 text-xs"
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
          <Loader2 className="h-4 w-4 animate-spin" />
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
                        <p className="text-[11px] text-ink-muted">{lot.masterSku}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {binCodeOf(lot.binLocationId) || lot.binLocationId.slice(-8)}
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
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="rounded-xl border border-hairline bg-surface-1">
        {error ? <ErrorBox message={error} /> : null}
        <label className="flex items-center gap-2 border-b border-hairline px-4 py-2 text-xs text-ink">
          <input
            type="checkbox"
            checked={onlyMismatch}
            onChange={(e) => {
              setRows(null)
              setOnlyMismatch(e.target.checked)
            }}
          />
          {vi ? 'Chỉ phiếu lệch số với phiếu nhà cung cấp' : 'Only receipts that differ from the supplier slip'}
        </label>
        {rows === null ? (
          <div className="flex items-center gap-2 p-6 text-xs text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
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
      <aside className="rounded-xl border border-hairline bg-surface-1 p-4">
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
                      className="h-20 w-20 rounded border border-hairline object-cover"
                    />
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-muted">{vi ? 'Không có ảnh phiếu (phiếu cũ / nhập nhanh).' : 'No slip photo.'}</p>
            )}
            {detail.ocrChecks.length > 0 ? (
              <table className="w-full text-xs">
                <thead className="text-ink-muted">
                  <tr>
                    <th className="text-left font-normal">{vi ? 'Hàng' : 'Item'}</th>
                    <th className="text-right font-normal">{vi ? 'Theo phiếu' : 'Slip'}</th>
                    <th className="text-right font-normal">{vi ? 'Đã nhập' : 'Entered'}</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.ocrChecks.map((c) => (
                    <tr key={c.lineIndex} className="border-t border-hairline align-top">
                      <td className="py-1">
                        <span className="font-medium text-ink">{c.label}</span>
                        <span className="block text-ink-muted">{c.ocrText}</span>
                        {c.mismatchReason ? (
                          <span className="block text-red-600">
                            {vi ? 'Lý do' : 'Reason'}: {c.mismatchReason}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1 text-right tabular-nums">{c.ocrQuantity}</td>
                      <td
                        className={cn(
                          'py-1 text-right tabular-nums',
                          c.quantity !== c.ocrQuantity && 'font-semibold text-red-600',
                        )}
                      >
                        {c.quantity}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            <button
              type="button"
              className="inline-flex h-8 items-center rounded-md border border-hairline bg-surface px-2.5 text-xs font-semibold text-ink hover:bg-surface-sunken"
              onClick={() => {
                void openWarehouseDocument(
                  stockReceiptDocumentPath(warehouseId, detail.id),
                ).catch((err: unknown) => setError(formatApiError(err)))
              }}
            >
              {vi ? 'In phiếu nhập' : 'Print receipt'}
            </button>
            <ul className="divide-y divide-hairline text-xs">
              {detail.lines.map((line) => (
                <li key={line.lotId} className="flex items-center justify-between py-2">
                  <span>
                    <span className="font-medium text-ink">{line.sellerSku}</span>
                    <span className="block font-mono text-[11px] text-ink-muted">
                      {binCodeOf(line.binLocationId) || line.binLocationId.slice(-8)}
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
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
      {message}
    </div>
  )
}

function EmptyBox({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-hairline bg-surface-1 px-4 py-10 text-center">
      <PackageSearch className="h-5 w-5 text-ink-tertiary" />
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="text-xs text-ink-muted">{body}</p>
    </div>
  )
}

function LocationBinTable({
  vi,
  bins,
  zones,
  assignmentByBin,
  selectedId,
  onSelect,
}: {
  vi: boolean
  bins: BinLocationRecord[] | null
  zones: Map<string, { zoneCode: string }>
  assignmentByBin: Map<string, { qty: number; skus: string[] }>
  selectedId: string
  onSelect: (bin: BinLocationRecord) => void
}) {
  const missing = vi ? 'Chưa có mã' : 'No code'
  if (!bins) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-ink-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        {vi ? 'Đang tải…' : 'Loading…'}
      </div>
    )
  }
  if (bins.length === 0) {
    return (
      <div className="p-3">
        <EmptyBox
          title={vi ? 'Không có ô nào khớp bộ lọc' : 'No bins match the filter'}
          body={vi ? 'Đổi bộ lọc hoặc chọn kho khác.' : 'Change the filter or pick another warehouse.'}
        />
      </div>
    )
  }
  return (
    <div className="p-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{vi ? 'Ô' : 'Bin'}</TableHead>
            <TableHead>{vi ? 'Tình trạng' : 'Occupancy'}</TableHead>
            <TableHead className="text-right">{vi ? 'Tồn' : 'On hand'}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {bins.map((bin) => {
            const zone = zones.get(bin.zoneId)?.zoneCode ?? ''
            const stock = assignmentByBin.get(bin.id)
            const qty = bin.quantityOnHandTotal ?? stock?.qty ?? 0
            const occupancy = resolveBinOccupancy(bin, stock?.qty ?? 0)
            const [viLabel, enLabel] = OCCUPANCY_LABEL[occupancy]
            const hint =
              occupancy === 'empty' ? skuLocationHint(stock?.skus ?? [], vi) : null
            return (
              <TableRow
                key={bin.id}
                className={cn('cursor-pointer', selectedId === bin.id && 'bg-primary/5')}
                onClick={() => onSelect(bin)}
              >
                <TableCell>
                  <p className="font-mono text-xs font-semibold text-ink">
                    {binCodeLabel(bin.binCode, missing)}
                  </p>
                  {zone ? (
                    <p className="text-[11px] text-ink-muted">
                      {vi ? 'Khu' : 'Zone'} {zone}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Badge tone={occupancyTone(occupancy)}>{vi ? viLabel : enLabel}</Badge>
                  {hint ? <p className="mt-1 text-[11px] text-ink-muted">{hint}</p> : null}
                </TableCell>
                <TableCell className="text-right text-xs text-ink">
                  {vi ? 'Tồn' : 'On hand'} {qty}
                  {bin.capacity !== null ? ` / ${bin.capacity}` : ''}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

export default WarehouseInventoryPage
