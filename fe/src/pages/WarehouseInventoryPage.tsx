import { useEffect, useMemo, useRef, useState, type KeyboardEvent, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { MapPin, PackageSearch, Plus, RefreshCw, Search, X } from 'lucide-react'
import {
  listSkuBinAssignments,
  listStockMovements,
  listAssignmentLots,
  listStockLots,
  listStockReceipts,
  reviewStockReceipts,
  getStockReceipt,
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
import { PageHeader } from '../components/ui/PageHeader'
import { OcrStatusBadge, PhotoSuspectBadge } from '../components/warehouse/OcrStatusBadge'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Checkbox } from '../components/ui/Choice'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { EmptyState } from '../components/ui/EmptyState'
import { Input, NumberInput } from '../components/ui/Input'
import { BinGridPicker } from '../components/ui/BinGridPicker'
import { Select } from '../components/ui/Select'
import { toBinGridOptions } from '../lib/bin-grid-options'
import { Pagination } from '../components/ui/Pagination'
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
import {
  binCodeLabel,
  binsMatchingOccupancy,
  OCCUPANCY_LABEL,
  occupancyTone,
  resolveBinOccupancy,
  skuLocationHint,
} from '../lib/bin-occupancy'
import { describeBinPlacementBlock, overCapacityQuestion } from '../lib/bin-placement'
import { cn } from '../lib/cn'
import { formatApiError, getApiErrorCode } from '../lib/api'
import { formatDateTime } from '../utils/format'
import { displayRef } from '../utils/displayRef'
import { newClientEventId } from '../utils/client-event-id'
import type {
  BinLocationRecord,
  BinOccupancy,
  InventoryMovementRecord,
  SkuBinAssignmentRecord,
  StockLotRecord,
  StockReceiptRecord,
  WarehouseRecord,
  WarehouseZoneRecord,
} from '../types/warehouse-admin'
import { useConfirm } from '../components/ui/use-confirm'
import { NewReceiptForm } from '../components/warehouse/NewReceiptForm'
import { ReceiptFlags } from '../components/warehouse/ReceiptFlags'
import { ReplenishmentPanel } from '../components/warehouse/ReplenishmentPanel'
import { ReserveStockPanel } from '../components/warehouse/ReserveStockPanel'
import { ReceiptActionsPanel } from '../components/warehouse/ReceiptActionsPanel'
import { useAuth } from '../context/use-auth'
import { UserRole } from '../types/auth'
import { platformName } from '../lib/platforms'
import { usePagedTable, type PagedTable } from '../hooks/useLocalQueuePagination'

type BinView = 'location' | 'sku'
type LocationFilter = 'all' | BinOccupancy

const STOCK_PAGE_SIZES = [10, 20, 50]
const EMPTY_BINS: BinLocationRecord[] = []
const EMPTY_LOTS: StockLotRecord[] = []
const EMPTY_RECEIPTS: StockReceiptRecord[] = []
type SkuFilter = 'all' | 'in_stock' | 'empty'
type ActionId = 'move' | 'lots' | 'ledger'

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

type StockView = 'bins' | 'lots' | 'receipts' | 'replenish' | 'reserve'

function viewFromParam(value: string | null): StockView {
  return value === 'receipts' || value === 'replenish' || value === 'lots' || value === 'reserve' ? value : 'bins'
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
  const [pickedView, setStockView] = useState<StockView>(viewFromParam(params.get('view')))
  const [selectedId, setSelectedId] = useState(params.get('assignment') ?? '')
  // Đang ở trang mà bấm thông báo khác: chuyển theo địa chỉ mới.
  const [seenParams, setSeenParams] = useState(params.toString())
  if (params.toString() !== seenParams) {
    setSeenParams(params.toString())
    setStockView(viewFromParam(params.get('view')))
    setSelectedId(params.get('assignment') ?? '')
  }
  const { session } = useAuth()
  const isAdmin = session?.role === UserRole.ADMIN
  const canReceive = isAdmin || session?.role === UserRole.WAREHOUSE_STAFF
  // Chủ cửa hàng chỉ xem: BE không cho đọc khu / ô / dòng tồn nên không có màn "Theo ô".
  const readOnlyOwner = session?.role === UserRole.STORE_OWNER
  const stockView: StockView = readOnlyOwner && pickedView === 'bins' ? 'lots' : pickedView
  /** null = không lập phiếu; rowId rỗng = phiếu mới trắng. */
  const [receiptDraft, setReceiptDraft] = useState<{ rowId: string } | null>(null)
  /** Mở khung bên phải ở tab Chuyển ô (bổ sung từ khu dự trữ). */
  const [panelAction, setPanelAction] = useState<ActionId>('lots')
  const [notice, setNotice] = useState<string | null>(null)
  const { confirm, confirmDialog } = useConfirm()
  const draftDirty = useRef(false)
  const trackDraft = useCallback((dirty: boolean) => {
    draftDirty.current = dirty
  }, [])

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
      readOnlyOwner ? Promise.resolve([]) : listWarehouseZones(activeWarehouseId),
      readOnlyOwner ? Promise.resolve([]) : listWarehouseBinLocations(activeWarehouseId),
      readOnlyOwner ? Promise.resolve([]) : listSkuBinAssignments(activeWarehouseId),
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
  }, [dataKey, activeWarehouseId, readOnlyOwner])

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

  const locationPaging = usePagedTable(visibleLocationBins ?? EMPTY_BINS)
  const skuPaging = usePagedTable(filteredRows)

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

  async function changeWarehouse(next: string) {
    if (next === activeWarehouseId) return
    if (
      receiptDraft &&
      draftDirty.current &&
      !(await confirm({
        title: vi ? 'Đổi kho và bỏ phiếu đang nhập?' : 'Switch and discard the receipt?',
        message: vi ? 'Ảnh phiếu và số đã đếm sẽ không được lưu.' : 'The photo and counts will be lost.',
        confirmLabel: vi ? 'Đổi kho' : 'Switch',
        cancelLabel: vi ? 'Nhập tiếp' : 'Keep editing',
        danger: true,
      }))
    ) {
      return
    }
    setReceiptDraft(null)
    setWarehouseId(next)
    writeStoredWarehouseId(next)
    setSelectedId('')
    setSelectedEmptyBinId('')
    setZoneFilter('')
  }

  function selectLocationBin(bin: BinLocationRecord) {
    const assignment = rows.find((row) => row.binLocationId === bin.id)
    if (assignment) {
      setPanelAction('lots')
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
      {confirmDialog}
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Vận hành kho' : 'Warehouse', to: '/app/warehouse' },
          { label: vi ? 'Tồn kho theo vị trí' : 'Stock by bin' },
        ]}
        warehouseControl={
          <Select
            aria-label={vi ? 'Kho' : 'Warehouse'}
            placeholder={vi ? 'Chọn kho' : 'Choose warehouse'}
            value={activeWarehouseId}
            disabled={!warehouses || warehouses.length === 0}
            onChange={(next) => void changeWarehouse(next)}
            options={(warehouses ?? []).map((row) => ({
              value: row.id,
              label: `${row.warehouseCode} · ${row.warehouseName}`,
            }))}
          />
        }
      />

      <div className="flex-1 overflow-auto bg-surface-sunken portal-gutter py-6">
        <div className="mx-auto max-w-7xl space-y-4">
          {receiptDraft && current && !loadError ? null : (
          <PageHeader
            className="items-center"
            title={vi ? 'Tồn kho theo vị trí' : 'Stock by bin'}
            actions={
              <>
              <Tabs value={stockView} onValueChange={(next) => setStockView(next as typeof stockView)}>
                <TabsList variant="segmented">
                  {readOnlyOwner ? null : <TabsTrigger value="bins">{vi ? 'Theo ô' : 'By bin'}</TabsTrigger>}
                  <TabsTrigger value="lots">{vi ? 'Theo lô' : 'By lot'}</TabsTrigger>
                  <TabsTrigger value="receipts">{vi ? 'Phiếu nhập' : 'Receipts'}</TabsTrigger>
                  <TabsTrigger value="replenish">{vi ? 'Cần bổ sung' : 'Refill'}</TabsTrigger>
                  <TabsTrigger value="reserve">{vi ? 'Khu dự trữ' : 'Reserve'}</TabsTrigger>
                </TabsList>
              </Tabs>
              {canReceive ? (
                <Button
                  icon={<Plus />}
                  className="shrink-0 whitespace-nowrap"
                  disabled={!activeWarehouseId}
                  onClick={() => {
                    setNotice(null)
                    setReceiptDraft({ rowId: '' })
                  }}
                >
                  {vi ? 'Lập phiếu nhập' : 'New receipt'}
                </Button>
              ) : null}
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
              </>
            }
          />
          )}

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

          {activeWarehouseId && !loadError && receiptDraft && current ? (
            <NewReceiptForm
              key={`${activeWarehouseId}:${receiptDraft.rowId}`}
              vi={vi}
              isAdmin={isAdmin}
              warehouseId={activeWarehouseId}
              rows={rows}
              initialRowId={receiptDraft.rowId}
              onClose={() => setReceiptDraft(null)}
              onSaved={(message) => {
                setReceiptDraft(null)
                handleDone(message)
              }}
              onDirtyChange={trackDraft}
            />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && stockView === 'lots' ? (
            <LotCatalog
              key={activeWarehouseId}
              warehouseId={activeWarehouseId}
              vi={vi}
              binCodeOf={readOnlyOwner ? undefined : (id) => binById.get(id)?.binCode ?? ''}
            />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && stockView === 'replenish' ? (
            <ReplenishmentPanel
              key={dataKey}
              vi={vi}
              warehouseId={activeWarehouseId}
              canMove={canReceive}
              canConfigure={isAdmin}
              onDone={handleDone}
            />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && stockView === 'reserve' ? (
            <ReserveStockPanel key={dataKey} vi={vi} warehouseId={activeWarehouseId} />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && stockView === 'receipts' ? (
            <ReceiptCatalog
              key={`${activeWarehouseId}:${params.get('flagged') ?? ''}:${params.get('receipt') ?? ''}`}
              initialReceiptId={params.get('receipt') ?? ''}
              canReview={isAdmin || session?.role === UserRole.STORE_OWNER}
              canResubmit={canReceive}
              initialFlagged={params.get('flagged') === 'true'}
              warehouseId={activeWarehouseId}
              vi={vi}
              binCodeOf={readOnlyOwner ? undefined : (id) => binById.get(id)?.binCode ?? ''}
            />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && stockView === 'bins' ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <section className="rounded-md border border-line bg-surface">
                <div className="flex flex-col gap-2 border-b border-line p-3 lg:flex-row lg:flex-wrap lg:items-center">
                  <Input
                    aria-label={vi ? 'Tìm dòng tồn' : 'Search stock'}
                    prefix={<Search />}
                    wrapperClassName="lg:min-w-64 lg:flex-1"
                    value={search}
                    placeholder={vi ? 'Tìm SKU sàn, SKU nội bộ, mã ô…' : 'Search SKU or bin…'}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <Select
                    aria-label={vi ? 'Lọc theo khu' : 'Filter by zone'}
                    className="lg:w-36"
                    placeholder={vi ? 'Mọi khu' : 'All zones'}
                    value={zoneFilter}
                    onChange={setZoneFilter}
                    options={[
                      { value: '', label: vi ? 'Mọi khu' : 'All zones' },
                      ...zoneCodes.map((code) => ({
                        value: code,
                        label: `${vi ? 'Khu' : 'Zone'} ${code}`,
                      })),
                    ]}
                  />
                  <div className="flex w-fit max-w-full flex-wrap rounded-md border border-hairline p-0.5 text-xs">
                    {(
                      [
                        ['location', vi ? 'Theo ô' : 'By bin'],
                        ['sku', vi ? 'Theo SKU' : 'By SKU'],
                      ] as const
                    ).map(([id, label]) => (
                      <Button
                        key={id}
                        variant={binView === id ? 'primary' : 'ghost'}
                        size="sm"
                        aria-pressed={binView === id}
                        className="h-auto px-2.5 py-1.5 text-xs whitespace-nowrap"
                        onClick={() => setBinView(id)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                  <div className="flex w-fit max-w-full flex-wrap rounded-md border border-hairline p-0.5 text-xs">
                    {binView === 'location'
                      ? (
                          [
                            ['all', vi ? 'Tất cả' : 'All'],
                            ['empty', vi ? 'Ô trống' : 'Empty bins'],
                            ['in_use', vi ? 'Ô đang chứa' : 'In use'],
                            ['full', vi ? 'Ô đầy' : 'Full'],
                          ] as const
                        ).map(([id, label]) => (
                          <Button
                            key={id}
                            variant={locationFilter === id ? 'primary' : 'ghost'}
                            size="sm"
                            aria-pressed={locationFilter === id}
                            className="h-auto px-2.5 py-1.5 text-xs whitespace-nowrap"
                            onClick={() => setLocationFilter(id)}
                          >
                            {label}
                          </Button>
                        ))
                      : (
                          [
                            ['all', vi ? 'Tất cả' : 'All'],
                            ['in_stock', vi ? 'Còn hàng' : 'In stock'],
                            ['empty', vi ? 'SKU hết hàng tại ô' : 'SKU empty at bin'],
                          ] as const
                        ).map(([id, label]) => (
                          <Button
                            key={id}
                            variant={skuFilter === id ? 'primary' : 'ghost'}
                            size="sm"
                            aria-pressed={skuFilter === id}
                            className="h-auto px-2.5 py-1.5 text-xs whitespace-nowrap"
                            onClick={() => setSkuFilter(id)}
                          >
                            {label}
                          </Button>
                        ))}
                  </div>
                </div>

                <p className="px-3 pt-3 text-xs text-ink-muted">
                  {vi
                    ? `${binStats.bins} ô · ${binStats.empty} ô trống · ${binStats.full} ô đầy · ${binStats.emptySku} dòng SKU hết hàng`
                    : `${binStats.bins} bins · ${binStats.empty} empty · ${binStats.full} full · ${binStats.emptySku} empty SKU rows`}
                </p>

                {loading && !current ? (
                  <div className="flex items-center gap-2 p-6 text-sm text-ink-muted">
                    <Spinner label="" />
                    {vi ? 'Đang tải…' : 'Loading…'}
                  </div>
                ) : binView === 'location' ? (
                  <>
                    <LocationBinTable
                      vi={vi}
                      bins={visibleLocationBins === null ? null : locationPaging.pagedItems}
                      empty={visibleLocationBins !== null && visibleLocationBins.length === 0}
                      zones={zoneById}
                      assignmentByBin={assignmentByBin}
                      selectedId={selectedEmptyBinId || selected?.binLocationId || ''}
                      onSelect={selectLocationBin}
                    />
                    <StockPager vi={vi} paging={locationPaging} />
                  </>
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
                  <>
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
                          {skuPaging.pagedItems.map((row) => (
                            <TableRow
                              key={row.id}
                              className={cn(
                                'cursor-pointer',
                                row.id === selectedId && 'bg-primary/5',
                              )}
                              onClick={() => {
                                setPanelAction('lots')
                                setSelectedId(row.id)
                                setSelectedEmptyBinId('')
                              }}
                            >
                              <TableCell>
                                <p className="font-mono text-xs font-semibold text-ink">
                                  {binCodeLabel(row.binLabel, vi ? 'Chưa có mã' : 'No code')}
                                </p>
                                {row.zoneCode ? (
                                  <p className="text-xs text-ink-muted">
                                    {vi ? 'Khu' : 'Zone'} {row.zoneCode}
                                  </p>
                                ) : null}
                              </TableCell>
                              <TableCell>
                                <p className="font-medium text-ink">{row.sellerSku}</p>
                                <p className="text-xs text-ink-muted">
                                  {platformName(row.platform)} · {row.shopId}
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
                    <StockPager vi={vi} paging={skuPaging} />
                  </>
                )}
              </section>

              <aside className="flex min-h-0 max-h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-md border border-line bg-surface lg:sticky lg:top-4 lg:self-start">
                {selected ? (
                  <ActionPanel
                    initialAction={panelAction}
                    canReceive={canReceive}
                    onNewReceipt={(rowId) => {
                      setNotice(null)
                      setReceiptDraft({ rowId })
                    }}
                    key={selected.id}
                    vi={vi}
                    warehouseId={activeWarehouseId}
                    row={selected}
                    bins={current?.bins ?? []}
                    zones={current?.zones ?? []}
                    assignments={current?.assignments ?? []}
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
  zones,
  assignments,
  onClose,
  onDone,
  initialAction,
  canReceive,
  onNewReceipt,
}: {
  vi: boolean
  warehouseId: string
  row: StockRow
  bins: BinLocationRecord[]
  zones: WarehouseZoneRecord[]
  assignments: SkuBinAssignmentRecord[]
  onClose: () => void
  onDone: (message: string) => void
  initialAction: ActionId
  canReceive: boolean
  onNewReceipt: (rowId: string) => void
}) {
  const [action, setAction] = useState<ActionId>(initialAction)
  // Mỗi loại thao tác giữ một mã tới khi thành công: bấm lại sau lỗi mạng sẽ không ghi trùng.
  const eventIds = useRef<Partial<Record<'move', string>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [targetBin, setTargetBin] = useState('')
  const [moveQty, setMoveQty] = useState(1)
  const [movements, setMovements] = useState<InventoryMovementRecord[] | null>(null)
  const [lots, setLots] = useState<StockLotRecord[] | null>(null)
  // Mở bảng là thấy ngay các lô đang nằm trong ô.
  useEffect(() => {
    listAssignmentLots(warehouseId, row.id)
      .then(setLots)
      .catch((err: unknown) => setError(formatApiError(err)))
  }, [warehouseId, row.id])

  function eventIdFor(kind: 'move'): string {
    const current = eventIds.current[kind] ?? newClientEventId(kind)
    eventIds.current[kind] = current
    return current
  }

  async function run(task: () => Promise<string>, kind?: 'move') {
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
    const message = overCapacityQuestion(err, vi, question)
    return new Promise((resolve) => setConfirmRequest({ message, resolve }))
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
        const blocked = describeBinPlacementBlock(err, vi)
        if (blocked) throw new Error(blocked, { cause: err })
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

  const tabs: [ActionId, string][] = [
    ['lots', vi ? 'Lô trong ô' : 'Lots'],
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
    <div className="flex min-h-0 flex-col">
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-line p-4">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold text-ink">{row.binLabel}</p>
          <p className="truncate text-xs text-ink">{row.sellerSku}</p>
          <p className="text-xs text-ink-muted">
            {vi ? 'Đang có' : 'On hand'}: <strong className="text-ink">{row.quantityOnHand}</strong>
            {row.capacity !== null ? ` / ${row.capacity}` : ''}
            {row.masterSku && row.masterSku !== row.sellerSku ? ` · ${row.masterSku}` : ''}
            {typeof row.minQuantity === 'number' ? ` · ${vi ? 'tối thiểu' : 'min'} ${row.minQuantity}` : ''}
          </p>
        </div>
        <Button variant="ghost" size="sm" iconOnly aria-label={vi ? 'Đóng' : 'Close'} onClick={onClose}>
          <X />
        </Button>
      </div>

      <Tabs
        value={action}
        onValueChange={(next) => switchAction(next as ActionId)}
        className="shrink-0 px-2"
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

      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-y-contain p-4">
        {action === 'lots' ? (
          <>
            {canReceive ? (
              <Button className="w-full" icon={<Plus />} onClick={() => onNewReceipt(row.id)}>
                {vi ? 'Lập phiếu nhập cho ô này' : 'New receipt for this bin'}
              </Button>
            ) : null}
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
                  <li key={lot.id} className="py-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-ink">{lot.lotCode}</span>
                      <span className="shrink-0 text-ink tabular-nums">
                        {vi
                          ? `Còn ${lot.quantityRemaining} / nhập ${lot.quantityReceived}`
                          : `${lot.quantityRemaining} left of ${lot.quantityReceived}`}
                      </span>
                    </div>
                    {lot.receivedAt ? <p className="text-ink-muted">{formatDateTime(lot.receivedAt)}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}

        {action === 'move' ? (
          <>
            <div className="space-y-1">
              <p className="text-sm font-medium text-ink">{vi ? 'Ô đích' : 'Destination bin'}</p>
              <BinGridPicker
                aria-label={vi ? 'Ô đích' : 'Destination bin'}
                placeholder={vi ? 'Chọn ô' : 'Choose bin'}
                title={vi ? 'Chọn ô kệ' : 'Choose a bin'}
                confirmLabel={vi ? 'Xác nhận' : 'Confirm'}
                searchPlaceholder={vi ? 'Tìm mã kệ hoặc SKU' : 'Search bin code or SKU'}
                emptyText={vi ? 'Không có ô khớp.' : 'No matching bin.'}
                closeLabel={vi ? 'Đóng' : 'Close'}
                vi={vi}
                value={targetBin}
                onChange={setTargetBin}
                bins={toBinGridOptions(
                  bins.filter((bin) => bin.id !== row.binLocationId && bin.isActive),
                  zones,
                  assignments,
                )}
              />
            </div>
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

        {action !== 'ledger' && action !== 'lots' ? (
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-3">
            <Button
              loading={busy}
              disabled={busy || !targetBin || moveQty > row.quantityOnHand}
              onClick={move}
            >
              {vi ? 'Chuyển ô' : 'Move'}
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
  /** Không truyền = người xem không đọc được mã ô, ẩn chỗ hiện mã. */
  binCodeOf?: (binId: string) => string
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

  const paging = usePagedTable(rows ?? EMPTY_LOTS)

  return (
    <section className="rounded-md border border-line bg-surface">
      <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:items-end">
        <Input
          label={vi ? 'SKU sàn' : 'Seller SKU'}
          placeholder={vi ? 'VD: DAM-004-DEN-M' : 'e.g. DAM-004-DEN-M'}
          value={sellerSku}
          onChange={(e) => setSellerSku(e.target.value)}
        />
        <Input
          label={vi ? 'SKU nội bộ' : 'Master SKU'}
          placeholder={vi ? 'VD: AOTHUN-001-BE-M' : 'e.g. AOTHUN-001-BE-M'}
          value={masterSku}
          onChange={(e) => setMasterSku(e.target.value)}
        />
        <Input
          label={vi ? 'Mã lô' : 'Lot code'}
          placeholder={vi ? 'VD: PN-261127-35L8' : 'e.g. PN-261127-35L8'}
          value={lotCode}
          onChange={(e) => setLotCode(e.target.value)}
        />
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
                {binCodeOf ? <TableHead>{vi ? 'Ô' : 'Bin'}</TableHead> : null}
                <TableHead className="text-right">{vi ? 'Còn / nhập' : 'Left / in'}</TableHead>
                <TableHead>{vi ? 'Nguồn' : 'Source'}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paging.pagedItems.map((lot) => {
                const source = LOT_SOURCE[lot.source]
                return (
                  <TableRow key={lot.id}>
                    <TableCell className="font-mono text-xs">{lot.lotCode}</TableCell>
                    <TableCell className="text-xs">
                      {lot.receivedAt ? formatDateTime(lot.receivedAt) : '—'}
                    </TableCell>
                    <TableCell>
                      <p className="text-xs font-medium text-ink">{lot.masterSku || lot.sellerSku}</p>
                      {!lot.masterSku ? (
                        <p className="text-xs text-ink-muted">
                          {platformName(lot.platform)} · {vi ? 'chưa nối SKU nội bộ' : 'not linked'}
                        </p>
                      ) : lot.masterSku !== lot.sellerSku ? (
                        <p className="text-xs text-ink-muted">
                          {vi ? 'SKU sàn' : 'Marketplace SKU'} {lot.sellerSku}
                        </p>
                      ) : null}
                    </TableCell>
                    {binCodeOf ? (
                      <TableCell className="font-mono text-xs">
                        {displayRef(binCodeOf(lot.binLocationId), '—')}
                      </TableCell>
                    ) : null}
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
      {rows !== null ? <StockPager vi={vi} paging={paging} /> : null}
    </section>
  )
}

function ReceiptCatalog({
  canReview,
  canResubmit,
  initialFlagged,
  initialReceiptId,
  warehouseId,
  vi,
  binCodeOf,
}: {
  canReview: boolean
  /** Nhân viên kho / Admin gửi ảnh mới khi bị yêu cầu chụp lại. */
  canResubmit: boolean
  initialFlagged: boolean
  /** Mở sẵn phiếu này (đi từ thông báo). */
  initialReceiptId: string
  warehouseId: string
  vi: boolean
  /** Không truyền = người xem không đọc được mã ô, ẩn chỗ hiện mã. */
  binCodeOf?: (binId: string) => string
}) {
  const [rows, setRows] = useState<StockReceiptRecord[] | null>(null)
  const [detail, setDetail] = useState<StockReceiptRecord | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [onlyMismatch, setOnlyMismatch] = useState(false)
  const [onlyFlagged, setOnlyFlagged] = useState(initialFlagged)
  const [picked, setPicked] = useState<string[]>([])
  const [reviewing, setReviewing] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let alive = true
    listStockReceipts(warehouseId, 50, onlyMismatch ? 'mismatch' : undefined, onlyFlagged)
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
  }, [warehouseId, onlyMismatch, onlyFlagged, version])

  const reviewable = (rows ?? []).filter((receipt) => !receipt.reviewedAt).map((receipt) => receipt.id)
  const allPicked = reviewable.length > 0 && reviewable.every((id) => picked.includes(id))

  async function review() {
    setReviewing(true)
    setError(null)
    try {
      await reviewStockReceipts(warehouseId, picked)
      setPicked([])
      setDetail(null)
      setVersion((v) => v + 1)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setReviewing(false)
    }
  }

  async function open(receiptId: string) {
    setError(null)
    try {
      setDetail(await getStockReceipt(warehouseId, receiptId))
    } catch (err: unknown) {
      setError(formatApiError(err))
    }
  }

  useEffect(() => {
    if (!initialReceiptId) return
    let alive = true
    getStockReceipt(warehouseId, initialReceiptId)
      .then((receipt) => {
        if (alive) setDetail(receipt)
      })
      .catch((err: unknown) => {
        if (alive) setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [warehouseId, initialReceiptId])

  const paging = usePagedTable(rows ?? EMPTY_RECEIPTS)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="flex max-h-[calc(100dvh-12rem)] min-h-0 flex-col overflow-hidden rounded-md border border-line bg-surface">
        {error ? <ErrorBox message={error} /> : null}
        {notice ? (
          <Alert tone="success" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        ) : null}
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-2">
          <Checkbox
            label={vi ? 'Cần xem lại' : 'Needs review'}
            checked={onlyFlagged}
            onChange={(e) => {
              setRows(null)
              setPicked([])
              setOnlyFlagged(e.target.checked)
            }}
          />
          <Checkbox
            label={vi ? 'Chỉ phiếu lệch số với phiếu nhà cung cấp' : 'Only receipts that differ from the supplier slip'}
            checked={onlyMismatch}
            onChange={(e) => {
              setRows(null)
              setPicked([])
              setOnlyMismatch(e.target.checked)
            }}
          />
          {canReview && picked.length > 0 ? (
            <Button size="sm" className="ml-auto" loading={reviewing} onClick={() => void review()}>
              {vi ? `Đã kiểm ${picked.length} phiếu` : `Mark ${picked.length} reviewed`}
            </Button>
          ) : null}
        </div>
        {rows === null ? (
          <div className="flex items-center gap-2 p-6 text-xs text-ink-muted">
            <Spinner label="" />
            {vi ? 'Đang tải phiếu nhập…' : 'Loading receipts…'}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">
            {onlyFlagged || onlyMismatch
              ? vi
                ? 'Không có phiếu nào khớp bộ lọc.'
                : 'No receipt matches the filter.'
              : vi
                ? 'Kho này chưa có phiếu nhập.'
                : 'This warehouse has no receipts yet.'}
          </p>
        ) : (
          <Table
            stickyHeader
            className="border-separate border-spacing-0"
            containerClassName="min-h-0 flex-1 overflow-auto overscroll-y-contain"
          >
            <TableHeader>
                <TableRow>
                  {canReview ? (
                    <TableHead className="w-8">
                      <Checkbox
                        aria-label={vi ? 'Chọn tất cả phiếu chưa kiểm' : 'Select all unreviewed receipts'}
                        title={vi ? 'Chọn tất cả phiếu chưa kiểm' : 'Select all unreviewed receipts'}
                        ref={(el) => {
                          if (el) el.indeterminate = picked.length > 0 && !allPicked
                        }}
                        checked={allPicked}
                        disabled={reviewable.length === 0}
                        onChange={(e) => setPicked(e.target.checked ? reviewable : [])}
                      />
                    </TableHead>
                  ) : null}
                  <TableHead>{vi ? 'Phiếu' : 'Receipt'}</TableHead>
                  <TableHead>{vi ? 'Ngày nhập' : 'Received'}</TableHead>
                  <TableHead>{vi ? 'Nhà cung cấp' : 'Supplier'}</TableHead>
                  <TableHead>{vi ? 'Đối chiếu phiếu' : 'Slip check'}</TableHead>
                  <TableHead className="text-right">{vi ? 'Số lượng' : 'Qty'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paging.pagedItems.map((receipt) => (
                  <TableRow
                    key={receipt.id}
                    className="cursor-pointer"
                    selected={detail?.id === receipt.id}
                    tabIndex={0}
                    onKeyDown={onRowKey(() => void open(receipt.id))}
                    onClick={() => void open(receipt.id)}
                  >
                    {canReview ? (
                      <TableCell onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={`${vi ? 'Chọn phiếu' : 'Select'} ${receipt.receiptCode}`}
                          checked={picked.includes(receipt.id)}
                          disabled={Boolean(receipt.reviewedAt)}
                          onChange={(e) =>
                            setPicked((prev) =>
                              e.target.checked ? [...prev, receipt.id] : prev.filter((id) => id !== receipt.id),
                            )
                          }
                        />
                      </TableCell>
                    ) : null}
                    <TableCell className="font-mono text-xs">
                      {receipt.receiptCode}
                      {receipt.supplierDocumentNo ? (
                        <span className="block text-ink-muted">{receipt.supplierDocumentNo}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs">
                      {receipt.receivedAt ? formatDateTime(receipt.receivedAt) : '—'}
                    </TableCell>
                    <TableCell className="text-xs">{receipt.supplier || '—'}</TableCell>
                    <TableCell>
                      <OcrStatusBadge status={receipt.ocrStatus} vi={vi} />
                      <PhotoSuspectBadge suspect={receipt.photoSuspect} vi={vi} />
                      <ReceiptFlags receipt={receipt} vi={vi} />
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {receipt.totalQuantity}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
          </Table>
        )}
        {rows !== null ? <StockPager vi={vi} paging={paging} className="shrink-0" /> : null}
      </section>
      <aside className="max-h-[calc(100dvh-12rem)] overflow-y-auto overscroll-y-contain rounded-md border border-line bg-surface p-4 lg:sticky lg:top-4">
        {detail ? (
          <div className="space-y-3">
            <div>
              <p className="font-mono text-sm font-semibold text-ink">{detail.receiptCode}</p>
              <p className="text-xs text-ink-muted">
                {vi ? 'Lô' : 'Lot'} {detail.lotCode}
                {detail.receivedAt ? ` · ${formatDateTime(detail.receivedAt)}` : ''}
              </p>
              {detail.supplierDocumentNo ? (
                <p className="text-xs text-ink-muted">
                  {vi ? 'Số phiếu NCC' : 'Supplier no.'} <span className="font-mono text-ink">{detail.supplierDocumentNo}</span>
                </p>
              ) : null}
              {detail.note ? <p className="mt-1 text-xs text-ink">{detail.note}</p> : null}
              {detail.noPhotoReason ? (
                <p className="mt-1 text-xs text-warning">{vi ? 'Nhập không ảnh phiếu' : 'No slip photo'}: {detail.noPhotoReason}</p>
              ) : null}
              {detail.backdateReason ? (
                <p className="mt-1 text-xs text-warning">{vi ? 'Lùi ngày nhập' : 'Backdated'}: {detail.backdateReason}</p>
              ) : null}
              <div className="mt-1">
                <OcrStatusBadge status={detail.ocrStatus} vi={vi} />
                <PhotoSuspectBadge suspect={detail.photoSuspect} vi={vi} />
                <ReceiptFlags receipt={detail} vi={vi} />
              </div>
              {detail.documentNoMismatchReason ? (
                <p className="mt-1 text-xs text-warning">
                  {vi ? 'Số phiếu khác ảnh' : 'Number differs'}: {detail.documentNoMismatchReason}
                </p>
              ) : null}
              {detail.reviewedAt ? (
                <p className="mt-1 text-xs text-ink-muted">
                  {vi ? 'Đã kiểm lúc' : 'Reviewed'} {formatDateTime(detail.reviewedAt)}
                </p>
              ) : null}
            </div>
            <ReceiptActionsPanel
              vi={vi}
              warehouseId={warehouseId}
              receipt={detail}
              canDecide={canReview}
              canResubmit={canResubmit}
              onChanged={(next, message) => {
                setDetail(next)
                setNotice(message)
                setVersion((v) => v + 1)
              }}
            />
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
                        {c.codeMismatch ? (
                          <span className="mt-0.5 inline-block rounded bg-warning-soft px-1.5 text-xs text-warning">
                            {vi ? 'Mã trên phiếu khác SKU' : 'Slip code differs'}
                          </span>
                        ) : null}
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
            {detail.ocrPartialReason || (detail.ocrExtraLines ?? []).length > 0 ? (
              <div className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning">
                <p className="font-semibold">{vi ? 'Khớp một phần' : 'Partial match'}{detail.ocrPartialReason ? `: ${detail.ocrPartialReason}` : ''}</p>
                {(detail.ocrExtraLines ?? []).map((line, i) => (
                  <p key={i}>{vi ? 'Trên phiếu chưa gắn' : 'Unused slip line'}: {line.text} × {line.quantity}</p>
                ))}
              </div>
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
                    {binCodeOf ? (
                      <span className="block font-mono text-xs text-ink-muted">
                        {displayRef(binCodeOf(line.binLocationId), '—')}
                      </span>
                    ) : null}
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

function StockPager({
  vi,
  paging,
  className,
}: {
  vi: boolean
  paging: PagedTable<unknown>
  className?: string
}) {
  return (
    <Pagination
      rangeStart={paging.rangeStart}
      rangeEnd={paging.rangeEnd}
      total={paging.total}
      page={paging.page}
      totalPages={paging.totalPages}
      onPageChange={(page) => paging.setPage(page)}
      pageSize={paging.pageSize}
      pageSizes={STOCK_PAGE_SIZES}
      onPageSizeChange={paging.setPageSize}
      locale={vi ? 'vi' : 'en'}
      className={className}
    />
  )
}

function LocationBinTable({
  vi,
  bins,
  empty,
  zones,
  assignmentByBin,
  selectedId,
  onSelect,
}: {
  vi: boolean
  bins: BinLocationRecord[] | null
  empty: boolean
  zones: Map<string, { zoneCode: string }>
  assignmentByBin: Map<string, { qty: number; skus: string[] }>
  selectedId: string
  onSelect: (bin: BinLocationRecord) => void
}) {
  const missing = vi ? 'Chưa có mã' : 'No code'
  if (bins === null) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-ink-muted">
        <Spinner label="" />
        {vi ? 'Đang tải…' : 'Loading…'}
      </div>
    )
  }
  if (empty) {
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
                    <p className="text-xs text-ink-muted">
                      {vi ? 'Khu' : 'Zone'} {zone}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Badge tone={occupancyTone(occupancy)}>{vi ? viLabel : enLabel}</Badge>
                  {hint ? <p className="mt-1 text-xs text-ink-muted">{hint}</p> : null}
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
