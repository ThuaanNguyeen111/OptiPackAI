import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, useCallback } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { ChevronDown, MapPin, PackageSearch, Plus, RefreshCw, Search, X } from 'lucide-react'
import {
  listSkuBinAssignments,
  listStockMovements,
  listAssignmentLots,
  listBinCosts,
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
import { CountInput, Input } from '../components/ui/Input'
import { BottomSheet } from '../components/ui/Modal'
import { HelpLabel, HelpTip } from '../components/ui/HelpTip'
import { warehouseHelp } from '../components/warehouse/warehouse-help'
import { SkuBinPicker } from '../components/warehouse/bin-picker/SkuBinPicker'
import { usePickCatalog, useRefreshOnReturn } from '../components/warehouse/bin-picker/use-bin-pick'
import { Select } from '../components/ui/Select'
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
  binDisplayCode,
  binsMatchingOccupancy,
  OCCUPANCY_LABEL,
  occupancyTone,
  resolveBinOccupancy,
} from '../lib/bin-occupancy'
import { describeBinPlacementBlock, overCapacityQuestion } from '../lib/bin-placement'
import { cn } from '../lib/cn'
import { stockSkuLabel } from '../lib/stock-sku-label'
import { formatApiError, getApiErrorCode } from '../lib/api'
import { formatVnd, sumLineCosts, unitCostText } from '../lib/unit-cost'
import { formatDateTime } from '../utils/format'
import { displayRef } from '../utils/displayRef'
import { newClientEventId } from '../utils/client-event-id'
import type {
  BinCostRecord,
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
import { BinCostBreakdown, OddCost } from '../components/warehouse/BinCostBreakdown'
import { summarizeBinCost, type BinSkuCost } from '../components/warehouse/bin-cost'
import { LotCostDialog } from '../components/warehouse/LotCostDialog'
import { NewReceiptForm } from '../components/warehouse/NewReceiptForm'
import { ReceiptFlags } from '../components/warehouse/ReceiptFlags'
import { ReplenishmentPanel } from '../components/warehouse/ReplenishmentPanel'
import { ReserveStockPanel } from '../components/warehouse/ReserveStockPanel'
import { ReceiptActionsPanel } from '../components/warehouse/ReceiptActionsPanel'
import { useToast } from '../components/ui/toast-context'
import { useAuth } from '../context/use-auth'
import { UserRole } from '../types/auth'
import { platformName } from '../lib/platforms'
import { movementLabel } from '../lib/movement-labels'
import { usePagedTable, type PagedTable } from '../hooks/useLocalQueuePagination'

type LocationFilter = 'all' | BinOccupancy

const STOCK_PAGE_SIZES = [10, 20, 50]
const EMPTY_BINS: BinLocationRecord[] = []
const EMPTY_LOTS: StockLotRecord[] = []
const EMPTY_RECEIPTS: StockReceiptRecord[] = []
type ActionId = 'move' | 'lots' | 'ledger'

/** Lọc sẵn tab Lô hàng theo một mã. */
type LotSku = { label: string; master_sku?: string; seller_sku?: string }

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

type StockView = 'bins' | 'lots' | 'receipts' | 'replenish'

function viewFromParam(value: string | null): StockView {
  return value === 'receipts' || value === 'replenish' || value === 'lots' ? value : 'bins'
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
  const [locationFilter, setLocationFilter] = useState<LocationFilter>('all')
  const [occupancyBins, setOccupancyBins] = useState<{
    key: string
    bins: BinLocationRecord[]
  } | null>(null)
  const [selectedEmptyBinId, setSelectedEmptyBinId] = useState('')
  const { pathname } = useLocation()
  const reservePage = pathname === '/app/inventory/reserve'
  const [params] = useSearchParams()
  // 11/11/2026 — thông báo "lệch phiếu" mở thẳng tab Phiếu nhập (?view=receipts).
  const [pickedView, setStockView] = useState<StockView>(viewFromParam(params.get('view')))
  const [selectedId, setSelectedId] = useState(params.get('assignment') ?? '')
  /** Tab Lô hàng mở từ giá của một ô: chỉ lấy lô của mã đó. */
  const [lotSku, setLotSku] = useState<LotSku | null>(null)
  // Đang ở trang mà bấm thông báo khác: chuyển theo địa chỉ mới.
  const [seenParams, setSeenParams] = useState(params.toString())
  if (params.toString() !== seenParams) {
    setSeenParams(params.toString())
    setStockView(viewFromParam(params.get('view')))
    setLotSku(null)
    setSelectedId(params.get('assignment') ?? '')
  }
  const { session } = useAuth()
  const isAdmin = session?.role === UserRole.ADMIN
  const canReceive = isAdmin || session?.role === UserRole.WAREHOUSE_STAFF
  // Chủ cửa hàng chỉ xem: BE không cho đọc khu / ô / dòng tồn nên không có màn ô kệ.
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

  // Admin vừa thêm ô ở thẻ khác: quay lại là thấy ô mới, việc đang làm dở giữ nguyên.
  const refreshOnReturn = useRefreshOnReturn(() => {
    if (!dataKey || readOnlyOwner) return
    Promise.all([listWarehouseZones(activeWarehouseId), listWarehouseBinLocations(activeWarehouseId), listSkuBinAssignments(activeWarehouseId)])
      .then(([zones, bins, assignments]) => setData((now) => (now?.key === dataKey ? { key: dataKey, zones, bins, assignments } : now)))
      .catch(() => undefined)
  })

  const [binCosts, setBinCosts] = useState<{ warehouseId: string; byAssignment: Map<string, BinCostRecord> | null } | null>(null)
  // Chủ cửa hàng không có tab Ô kệ, nhân viên kho không được xem giá: chỉ Admin cần gọi.
  const wantCosts = isAdmin && stockView === 'bins' && !reservePage && !receiptDraft
  useEffect(() => {
    if (!dataKey || !wantCosts) return
    let cancelled = false
    listBinCosts(activeWarehouseId)
      .then((costs) => {
        if (!cancelled) setBinCosts({ warehouseId: activeWarehouseId, byAssignment: new Map(costs.map((cost) => [cost.assignmentId, cost])) })
      })
      .catch(() => {
        if (!cancelled) setBinCosts({ warehouseId: activeWarehouseId, byAssignment: null })
      })
    return () => {
      cancelled = true
    }
  }, [dataKey, activeWarehouseId, wantCosts])
  const costs = binCosts?.warehouseId === activeWarehouseId ? binCosts : null

  const occupancyKey = locationFilter !== 'all' && dataKey ? `${dataKey}:${locationFilter}` : ''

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

  const assignmentByBin = useMemo(() => {
    const map = new Map<string, { qty: number; skus: string[]; search: string }>()
    for (const row of current?.assignments ?? []) {
      const entry = map.get(row.binLocationId) ?? { qty: 0, skus: [], search: '' }
      entry.qty += row.quantityOnHand
      if (row.sellerSku) entry.skus.push(stockSkuLabel(row).primary)
      entry.search = [entry.search, row.sellerSku, row.masterSku ?? '', row.shopId].join(' ')
      map.set(row.binLocationId, entry)
    }
    return map
  }, [current])

  /** null = chưa có giá để hiện (không được xem, đang tải hoặc tải lỗi). */
  const costByBin = useMemo(() => {
    if (!isAdmin || !costs?.byAssignment) return null
    const map = new Map<string, BinSkuCost[]>()
    for (const row of current?.assignments ?? []) {
      const skus = map.get(row.binLocationId) ?? []
      skus.push({ assignmentId: row.id, label: stockSkuLabel(row).primary, quantity: row.quantityOnHand, cost: costs.byAssignment.get(row.id) ?? null })
      map.set(row.binLocationId, skus)
    }
    return map
  }, [isAdmin, costs, current])

  const binStats = useMemo(() => {
    const bins = current?.bins ?? []
    let empty = 0
    let full = 0
    for (const bin of bins) {
      const occupancy = resolveBinOccupancy(bin, assignmentByBin.get(bin.id)?.qty ?? 0)
      if (occupancy === 'empty') empty += 1
      if (occupancy === 'full') full += 1
    }
    return { bins: bins.length, empty, inUse: Math.max(0, bins.length - empty - full), full }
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
    const zoneOf = (bin: BinLocationRecord) => zoneById.get(bin.zoneId)?.zoneCode ?? ''
    return locationBins
      .filter((bin) => {
        const zone = zoneOf(bin)
        if (zoneFilter && zone !== zoneFilter) return false
        if (!q) return true
        const stock = assignmentByBin.get(bin.id)
        return [bin.binCode, zone, stock?.search ?? '', ...(stock?.skus ?? [])].some((value) =>
          value.toLowerCase().includes(q),
        )
      })
      // Luôn theo khu trước (KA, KB, …), trong khu theo thứ tự đi trong kho, rồi theo mã ô —
      // không phụ thuộc thứ tự API trả (bộ lọc Trống / Đang chứa / Đầy trả theo thứ tự khác).
      .sort((a, b) => {
        const byZone = zoneOf(a).localeCompare(zoneOf(b), 'en', { numeric: true })
        if (byZone !== 0) return byZone
        if (a.pickSequence !== null && b.pickSequence !== null && a.pickSequence !== b.pickSequence) {
          return a.pickSequence - b.pickSequence
        }
        if ((a.pickSequence === null) !== (b.pickSequence === null)) return a.pickSequence === null ? 1 : -1
        return (a.binCode ?? '').localeCompare(b.binCode ?? '', 'en', { numeric: true })
      })
  }, [locationBins, search, zoneFilter, zoneById, assignmentByBin])

  const locationPaging = usePagedTable(visibleLocationBins ?? EMPTY_BINS)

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

  function openLotsOf(assignmentId: string) {
    const row = rows.find((item) => item.id === assignmentId)
    if (!row) return
    setLotSku(row.masterSku ? { label: row.masterSku, master_sku: row.masterSku } : { label: row.sellerSku, seller_sku: row.sellerSku })
    setStockView('lots')
  }

  function reload() {
    setReloadToken((value) => value + 1)
  }

  function handleDone(message: string) {
    setNotice(message)
    reload()
  }

  if (!reservePage && params.get('view') === 'reserve') {
    return <Navigate to="/app/inventory/reserve" replace />
  }

  return (
    <>
      {confirmDialog}
      <PortalTopBar
        breadcrumbs={
          reservePage
            ? [
                { label: 'OptiPackAI', to: '/app' },
                { label: vi ? 'Vận hành kho' : 'Warehouse', to: '/app/warehouse' },
                { label: vi ? 'Tình trạng kho' : 'Inventory', to: '/app/inventory' },
                { label: vi ? 'Khu lưu trữ' : 'Reserve stock' },
              ]
            : [
                { label: 'OptiPackAI', to: '/app' },
                { label: vi ? 'Vận hành kho' : 'Warehouse', to: '/app/warehouse' },
                { label: vi ? 'Tình trạng kho' : 'Inventory' },
              ]
        }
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
            title={reservePage ? (vi ? 'Khu lưu trữ' : 'Reserve stock') : vi ? 'Tình trạng kho' : 'Inventory'}
            actions={
              <>
              {reservePage ? null : (
              <Tabs value={stockView} onValueChange={(next) => {
                setLotSku(null)
                setStockView(next as typeof stockView)
              }}>
                <TabsList variant="segmented">
                  {readOnlyOwner ? null : <TabsTrigger value="bins">{vi ? 'Ô kệ' : 'Bins'}</TabsTrigger>}
                  <TabsTrigger value="lots">{vi ? 'Lô hàng' : 'Lots'}</TabsTrigger>
                  <TabsTrigger value="receipts">{vi ? 'Phiếu nhập' : 'Receipts'}</TabsTrigger>
                  <TabsTrigger value="replenish">{vi ? 'Cần bổ sung' : 'Refill'}</TabsTrigger>
                </TabsList>
              </Tabs>
              )}
              {canReceive && !reservePage ? (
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
              onStockChanged={reload}
              onDirtyChange={trackDraft}
            />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && !reservePage && stockView === 'lots' ? (
            <LotCatalog
              canEditCost={isAdmin}
              key={`${activeWarehouseId}:${lotSku?.label ?? ''}`}
              initialSku={lotSku}
              warehouseId={activeWarehouseId}
              vi={vi}
              binCodeOf={readOnlyOwner ? undefined : (id) => binById.get(id)?.binCode ?? ''}
            />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && !reservePage && stockView === 'replenish' ? (
            <ReplenishmentPanel
              key={dataKey}
              vi={vi}
              warehouseId={activeWarehouseId}
              canMove={canReceive}
              canConfigure={isAdmin}
              onDone={handleDone}
            />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && reservePage ? (
            <ReserveStockPanel key={dataKey} vi={vi} warehouseId={activeWarehouseId} />
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && !reservePage && stockView === 'receipts' ? (
            // Chia hai cột theo bề ngang thật của khung (menu bên mở hay thu gọn), không theo màn hình.
            <div className="@container/receipts">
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
            </div>
          ) : null}

          {activeWarehouseId && !loadError && !receiptDraft && !reservePage && stockView === 'bins' ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <section className="rounded-md border border-line bg-surface">
                <div className="flex flex-col gap-2 border-b border-line p-3">
                  <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
                    <Input
                      aria-label={vi ? 'Tìm ô hoặc SKU' : 'Search bin or SKU'}
                      prefix={<Search />}
                      wrapperClassName="lg:min-w-64 lg:flex-1"
                      value={search}
                      placeholder={vi ? 'Tìm mã ô hoặc SKU…' : 'Search bin or SKU…'}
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
                  </div>
                  <div className="flex w-fit max-w-full flex-wrap rounded-md border border-hairline p-0.5 text-xs">
                    {(
                      [
                        ['all', vi ? 'Tất cả' : 'All', binStats.bins],
                        ['empty', vi ? 'Trống' : 'Empty', binStats.empty],
                        ['in_use', vi ? 'Đang chứa' : 'In use', binStats.inUse],
                        ['full', vi ? 'Đầy' : 'Full', binStats.full],
                      ] as const
                    ).map(([id, label, count]) => (
                      <Button
                        key={id}
                        variant={locationFilter === id ? 'primary' : 'ghost'}
                        size="sm"
                        aria-pressed={locationFilter === id}
                        className="h-auto px-2.5 py-1.5 text-xs whitespace-nowrap"
                        onClick={() => setLocationFilter(id)}
                      >
                        {label}
                        <span className={cn('tabular-nums', locationFilter === id ? 'opacity-80' : 'text-ink-muted')}>
                          {count}
                        </span>
                      </Button>
                    ))}
                  </div>
                </div>

                {loading && !current ? (
                  <div className="flex items-center gap-2 p-6 text-sm text-ink-muted">
                    <Spinner label="" />
                    {vi ? 'Đang tải…' : 'Loading…'}
                  </div>
                ) : (
                  <>
                    {isAdmin && costs && !costs.byAssignment ? (
                      <Alert tone="warning" className="m-3 mb-0">
                        {vi ? 'Chưa tải được giá nhập. Bấm Tải lại để thử lần nữa.' : 'Costs could not be loaded. Press Reload to try again.'}
                      </Alert>
                    ) : null}
                    <LocationBinTable
                      costByBin={costByBin}
                      onOpenLots={openLotsOf}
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
                )}
              </section>

              <aside className="flex min-h-0 max-h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-md border border-line bg-surface lg:sticky lg:top-4 lg:self-start">
                {selected ? (
                  <ActionPanel
                    initialAction={panelAction}
                    canReceive={canReceive}
                    isAdmin={isAdmin}
                    onLeave={refreshOnReturn}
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
                      {vi ? 'Chọn một ô' : 'Select a bin'}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {vi
                        ? 'Bấm một ô bên trái để xem SKU, nhập hàng, chuyển ô hoặc sổ cái.'
                        : 'Click a bin to see its SKU, receive, move, or open the ledger.'}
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
  isAdmin,
  onLeave,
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
  isAdmin: boolean
  /** Vừa mở Cấu hình kho ở thẻ mới để thêm ô. */
  onLeave: () => void
  onNewReceipt: (rowId: string) => void
}) {
  const catalog = usePickCatalog()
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
          <p className="truncate text-xs text-ink">{stockSkuLabel(row).primary}</p>
          <p className="text-xs text-ink-muted">
            {vi ? 'Đang có' : 'On hand'}: <strong className="text-ink">{row.quantityOnHand}</strong>
            {row.capacity !== null ? ` / ${row.capacity}` : ''}
            {stockSkuLabel(row).secondary ? ` · ${vi ? 'SKU sàn' : 'Marketplace SKU'} ${stockSkuLabel(row).secondary ?? ''}` : ''}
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
              <ul className="max-h-40 divide-y divide-line overflow-x-hidden overflow-y-auto pb-2 text-xs">
                {(lots ?? []).map((lot, i) => (
                  <li key={lot.id} className="py-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-ink">{lot.lotCode}</span>
                      <span className="shrink-0 text-ink tabular-nums">
                        {vi
                          ? `Còn ${lot.quantityRemaining} / nhập ${lot.quantityReceived}`
                          : `${lot.quantityRemaining} left of ${lot.quantityReceived}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap justify-between gap-x-2 text-ink-muted">
                      {lot.receivedAt ? <span>{formatDateTime(lot.receivedAt)}</span> : null}
                      {unitCostText(lot, vi) ? (
                        <span className="tabular-nums">
                          {vi ? 'Giá nhập' : 'Cost'} {unitCostText(lot, vi)}
                          {i === 0 ? <HelpTip help={warehouseHelp(vi).lotCost} /> : null}
                        </span>
                      ) : null}
                    </div>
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
              <SkuBinPicker
                aria-label={vi ? 'Ô đích' : 'Destination bin'}
                vi={vi}
                nextStep={vi ? 'Đã chọn ô. Bấm Chuyển ô để lưu.' : 'Bin chosen. Press Move to save.'}
                warehouseId={warehouseId}
                isAdmin={isAdmin}
                item={{ platform: row.platform, shopId: row.shopId, sellerSku: row.sellerSku, masterSku: row.masterSku, name: row.productName }}
                catalog={catalog}
                mode="move"
                qty={moveQty}
                sourceBinId={row.binLocationId}
                value={targetBin}
                onChange={setTargetBin}
                bins={bins}
                zones={zones}
                assignments={assignments}
                onLeave={onLeave}
              />
            </div>
            <CountInput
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
  initial: ['Nhập lúc gán ô', 'Added on bin assignment'],
  opening: ['Tồn đầu kỳ', 'Opening lot'],
  count_found: ['Kiểm kê thừa', 'Count surplus'],
  return: ['Hàng hoàn', 'Return'],
  transfer: ['Chuyển ô', 'Transfer'],
}

function LotCatalog({
  warehouseId,
  vi,
  binCodeOf,
  canEditCost,
  initialSku,
}: {
  warehouseId: string
  vi: boolean
  /** Không truyền = người xem không đọc được mã ô, ẩn chỗ hiện mã. */
  binCodeOf?: (binId: string) => string
  /** Chỉ Admin sửa được giá nhập. */
  canEditCost: boolean
  initialSku: LotSku | null
}) {
  // Máy chủ trả tối đa 500 lô: đang lọc sẵn một mã thì hỏi đúng mã đó, kho nhiều lô vẫn không thiếu.
  const [sku, setSku] = useState(initialSku)
  const { toast } = useToast()
  const [costLot, setCostLot] = useState<StockLotRecord | null>(null)
  const [version, setVersion] = useState(0)
  const [search, setSearch] = useState(initialSku?.label ?? '')
  const [includeEmpty, setIncludeEmpty] = useState(false)
  const [loaded, setLoaded] = useState<StockLotRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    listStockLots(warehouseId, { include_empty: includeEmpty, master_sku: sku?.master_sku, seller_sku: sku?.seller_sku })
      .then((next) => {
        if (alive) setLoaded(next)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setLoaded([])
        setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [warehouseId, includeEmpty, version, sku])

  // Một ô tìm cho cả mã lô, SKU nội bộ và SKU sàn (khớp một phần, không phân biệt hoa thường).
  const rows = useMemo(() => {
    if (loaded === null) return null
    const needle = search.trim().toLowerCase()
    if (!needle) return loaded
    return loaded.filter((lot) =>
      [lot.lotCode, lot.masterSku, lot.sellerSku].some((value) =>
        (value ?? '').toLowerCase().includes(needle),
      ),
    )
  }, [loaded, search])

  const paging = usePagedTable(rows ?? EMPTY_LOTS)
  const help = warehouseHelp(vi)
  // Chỉ Admin, Chủ cửa hàng nhận field giá; vai trò khác không có cột này.
  const showCost = (rows ?? []).some((lot) => lot.unitCostVnd !== undefined)

  return (
    <section className="rounded-md border border-line bg-surface">
      <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Input
            label={vi ? 'Tìm lô hàng' : 'Search lots'}
            placeholder={
              vi
                ? 'Mã lô, SKU nội bộ hoặc SKU sàn — VD: PN-261127-35L8, AOTHUN-001-BE-M'
                : 'Lot code, master SKU or marketplace SKU — e.g. PN-261127-35L8'
            }
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              if (sku) {
                setLoaded(null)
                setSku(null)
              }
            }}
          />
        </div>
        <div className="flex h-9 shrink-0 items-center">
          <Checkbox
            label={vi ? 'Kể cả lô đã hết' : 'Include empty lots'}
            checked={includeEmpty}
            onChange={(e) => {
              setLoaded(null)
              setIncludeEmpty(e.target.checked)
            }}
          />
        </div>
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
                <TableHead className="text-right"><HelpLabel help={help.leftOverReceived}>{vi ? 'Còn / nhập' : 'Left / in'}</HelpLabel></TableHead>
                {showCost ? (
                  <TableHead className="text-right"><HelpLabel help={help.lotCost}>{vi ? 'Giá nhập 1 cái' : 'Unit cost'}</HelpLabel></TableHead>
                ) : null}
                <TableHead><HelpLabel help={help.lotSource}>{vi ? 'Nguồn' : 'Source'}</HelpLabel></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paging.pagedItems.map((lot, i) => {
                const source = LOT_SOURCE[lot.source]
                // Điện thoại không có hàng tên cột: dấu "?" nằm ở thẻ đầu tiên.
                const phoneTips = i === 0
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
                        {displayRef(binDisplayCode(binCodeOf(lot.binLocationId)), '—')}
                      </TableCell>
                    ) : null}
                    <TableCell className="text-right text-xs tabular-nums">
                      {lot.quantityRemaining}/{lot.quantityReceived}
                      {phoneTips ? <span className="sm:hidden"><HelpTip help={help.leftOverReceived} /></span> : null}
                    </TableCell>
                    {showCost ? (
                      <TableCell className="text-right text-xs tabular-nums">
                        <span className="flex flex-wrap items-center gap-x-3 sm:flex-nowrap sm:justify-end">
                          <span className="whitespace-nowrap">
                            {unitCostText(lot, vi) ?? '—'}
                            {phoneTips ? <span className="sm:hidden"><HelpTip help={help.lotCost} /></span> : null}
                          </span>
                        {lot.unitCostVnd !== undefined && (canEditCost || lot.costHistory?.length) ? (
                          <Button
                            variant="link"
                            size="sm"
                            className="h-7 shrink-0 px-0 text-xs"
                            aria-haspopup="dialog"
                            aria-label={canEditCost
                              ? vi ? `Sửa giá lô ${lot.lotCode}, ${lot.masterSku || lot.sellerSku}` : `Edit price of lot ${lot.lotCode}, ${lot.masterSku || lot.sellerSku}`
                              : vi ? `Lịch sử giá lô ${lot.lotCode}` : `Price history of lot ${lot.lotCode}`}
                            onClick={() => setCostLot(lot)}
                          >
                            {canEditCost ? (vi ? 'Sửa giá' : 'Edit price') : vi ? 'Lịch sử giá' : 'History'}
                          </Button>
                        ) : null}
                        </span>
                      </TableCell>
                    ) : null}
                    <TableCell className="text-xs text-ink-muted">
                      {source ? (vi ? source[0] : source[1]) : lot.source}
                      {phoneTips ? <span className="sm:hidden"><HelpTip help={help.lotSource} /></span> : null}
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
      {costLot ? (
        <LotCostDialog
          key={costLot.id}
          lot={costLot}
          {...{ warehouseId, vi }}
          canEdit={canEditCost}
          onClose={() => setCostLot(null)}
          onSaved={(message) => {
            setCostLot(null)
            toast({ message, tone: 'success' })
            setVersion((n) => n + 1)
          }}
        />
      ) : null}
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

  const detailRef = useRef<HTMLElement>(null)
  const detailId = detail?.id
  // Màn hẹp: chi tiết nằm trên danh sách, cuộn tới để thấy ngay phiếu vừa bấm.
  useEffect(() => {
    if (detailId) detailRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [detailId])

  const [search, setSearch] = useState('')
  const shownRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!rows || !q) return rows
    return rows.filter((receipt) =>
      [
        receipt.receiptCode,
        receipt.supplierDocumentNo ?? '',
        receipt.supplier ?? '',
        receipt.lotCode,
        ...receipt.lines.flatMap((line) => [line.sellerSku, line.masterSku ?? '']),
      ].some((value) => value.toLowerCase().includes(q)),
    )
  }, [rows, search])

  const paging = usePagedTable(shownRows ?? EMPTY_RECEIPTS)
  // Nhân viên kho không nhận field giá: không có cột tiền.
  const showCost = (rows ?? []).some((receipt) => receipt.lines.some((line) => line.unitCostVnd !== undefined))
  const detailCost = detail ? sumLineCosts(detail.lines) : null

  return (
    <div className={cn('grid grid-cols-[minmax(0,1fr)] items-start gap-4', detail && '@4xl/receipts:grid-cols-[minmax(0,1fr)_22rem]')}>
      <section className="@container flex max-h-[calc(100dvh-12rem)] min-h-0 flex-col overflow-hidden rounded-md border border-line bg-surface">
        {error ? <ErrorBox message={error} /> : null}
        {notice ? (
          <Alert tone="success" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        ) : null}
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-2">
          <Input
            aria-label={vi ? 'Tìm phiếu nhập' : 'Search receipts'}
            prefix={<Search />}
            className="w-full sm:w-80"
            value={search}
            placeholder={vi ? 'Tìm mã phiếu, nhà cung cấp, SKU…' : 'Search receipt, supplier, SKU…'}
            onChange={(e) => setSearch(e.target.value)}
          />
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
            label={vi ? 'Lệch số với phiếu nhà cung cấp' : 'Differs from the supplier slip'}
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
        ) : !shownRows || shownRows.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">
            {onlyFlagged || onlyMismatch || search.trim()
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
                  <TableHead className="@max-3xl:hidden">{vi ? 'Nhà cung cấp' : 'Supplier'}</TableHead>
                  <TableHead numeric>{vi ? 'Số lượng' : 'Qty'}</TableHead>
                  {showCost ? <TableHead numeric>{vi ? 'Tổng tiền' : 'Total'}</TableHead> : null}
                  <TableHead>{vi ? 'Đối chiếu phiếu' : 'Slip check'}</TableHead>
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
                    <TableCell className="text-xs">
                      <span className="block font-mono font-medium whitespace-nowrap text-ink">{receipt.receiptCode}</span>
                      <span className="block text-ink-muted">
                        {receipt.supplierDocumentNo ? (
                          <span className="font-mono whitespace-nowrap">{receipt.supplierDocumentNo}</span>
                        ) : (
                          vi ? 'Không có số phiếu' : 'No slip number'
                        )}
                      </span>
                      {/* Khung hẹp ẩn cột nhà cung cấp; điện thoại đã có ô riêng trong thẻ. */}
                      {receipt.supplier ? (
                        <span className="block text-ink-muted max-sm:hidden @3xl:hidden">{receipt.supplier}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap tabular-nums">
                      {receipt.receivedAt ? formatDateTime(receipt.receivedAt) : '—'}
                    </TableCell>
                    <TableCell className="text-xs @max-3xl:hidden">{receipt.supplier || '—'}</TableCell>
                    <TableCell numeric className="text-xs font-medium">
                      {receipt.totalQuantity.toLocaleString(vi ? 'vi-VN' : 'en-US')}
                    </TableCell>
                    {showCost ? (
                      <TableCell numeric className="text-xs">
                        <ReceiptTotal receipt={receipt} vi={vi} />
                      </TableCell>
                    ) : null}
                    <TableCell>
                      <span className="flex flex-wrap gap-1">
                        <OcrStatusBadge status={receipt.ocrStatus} vi={vi} />
                        <PhotoSuspectBadge suspect={receipt.photoSuspect} vi={vi} />
                        <ReceiptFlags receipt={receipt} vi={vi} inline />
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
          </Table>
        )}
        {rows !== null ? <StockPager vi={vi} paging={paging} className="shrink-0" /> : null}
      </section>
      {detail ? (
        <aside
          ref={detailRef}
          aria-label={vi ? `Phiếu ${detail.receiptCode}` : `Receipt ${detail.receiptCode}`}
          className="flex max-h-[calc(100dvh-12rem)] min-h-0 flex-col overflow-hidden rounded-md border border-line bg-surface @max-4xl/receipts:order-first @max-4xl/receipts:max-h-none @4xl/receipts:sticky @4xl/receipts:top-4"
        >
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-line p-4">
            <div className="min-w-0">
              <h2 className="font-mono text-sm font-semibold text-ink">{detail.receiptCode}</h2>
              <p className="text-xs text-ink-muted">{detail.supplier || (vi ? 'Chưa ghi nhà cung cấp' : 'No supplier')}</p>
            </div>
            <Button variant="ghost" size="sm" iconOnly aria-label={vi ? 'Đóng phiếu' : 'Close receipt'} onClick={() => setDetail(null)}>
              <X />
            </Button>
          </div>
          <div className="min-h-0 space-y-4 overflow-y-auto overscroll-y-contain p-4">
            <div className="space-y-2">
              <span className="flex flex-wrap gap-1">
                <OcrStatusBadge status={detail.ocrStatus} vi={vi} />
                <PhotoSuspectBadge suspect={detail.photoSuspect} vi={vi} />
                <ReceiptFlags receipt={detail} vi={vi} inline />
              </span>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
                {(
                  [
                    [vi ? 'Số phiếu NCC' : 'Supplier no.', detail.supplierDocumentNo, true],
                    [vi ? 'Ngày nhập' : 'Received', detail.receivedAt ? formatDateTime(detail.receivedAt) : null, false],
                    [vi ? 'Mã lô' : 'Lot', detail.lotCode, true],
                    [vi ? 'Đã kiểm lúc' : 'Reviewed', detail.reviewedAt ? formatDateTime(detail.reviewedAt) : null, false],
                    [vi ? 'Ghi chú' : 'Note', detail.note, false],
                  ] as const
                ).map(([label, value, mono]) =>
                  value ? (
                    <Fragment key={label}>
                      <dt className="text-ink-muted">{label}</dt>
                      <dd className={cn('text-right break-words text-ink tabular-nums', mono && 'font-mono')}>{value}</dd>
                    </Fragment>
                  ) : null,
                )}
              </dl>
              {(
                [
                  [vi ? 'Vượt sức chứa ô' : 'Over capacity', (detail.overCapacityBins ?? []).join(', ')],
                  [vi ? 'Nhập không ảnh phiếu' : 'No slip photo', detail.noPhotoReason],
                  [vi ? 'Lùi ngày nhập' : 'Backdated', detail.backdateReason],
                  [vi ? 'Số phiếu khác ảnh' : 'Number differs', detail.documentNoMismatchReason],
                ] as const
              ).map(([label, value]) =>
                value ? (
                  <p key={label} className="text-xs text-warning">
                    {label}: {value}
                  </p>
                ) : null,
              )}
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

            <section className="space-y-1">
              <h3 className="flex items-baseline justify-between gap-2 text-xs font-semibold text-ink">
                {vi ? 'Hàng đã nhập' : 'Received items'}
                <span className="font-normal text-ink-muted tabular-nums">
                  {detail.totalQuantity.toLocaleString(vi ? 'vi-VN' : 'en-US')} {vi ? 'cái' : 'items'}
                </span>
              </h3>
              <ul className="divide-y divide-line border-t border-line text-xs">
                {detail.lines.map((line, i) => (
                  <li key={line.lotId} className="flex items-start justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block font-medium break-words text-ink">{line.masterSku || line.sellerSku}</span>
                      {binCodeOf ? (
                        <span className="block font-mono text-ink-muted">
                          {displayRef(binDisplayCode(binCodeOf(line.binLocationId)), '—')}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-right tabular-nums text-ink">
                      <span className="block">
                        {line.quantity.toLocaleString(vi ? 'vi-VN' : 'en-US')}
                        {unitCostText(line, vi) ? (
                          <span className="text-ink-muted">
                            {typeof line.unitCostVnd === 'number' ? ' × ' : ' · '}
                            {unitCostText(line, vi)}
                            {i === 0 ? <HelpTip help={warehouseHelp(vi).unitCost} /> : null}
                          </span>
                        ) : null}
                      </span>
                      {typeof line.unitCostVnd === 'number' ? (
                        <span className="block font-medium">{formatVnd(line.quantity * line.unitCostVnd)}</span>
                      ) : null}
                      {typeof line.previousUnitCostVnd === 'number' && line.previousUnitCostVnd !== line.unitCostVnd ? (
                        <span className="block text-ink-muted">
                          {vi ? 'Lần trước' : 'Last time'} {formatVnd(line.previousUnitCostVnd)}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
              {detailCost ? (
                <div className="flex items-baseline justify-between gap-3 border-t border-frame pt-2 text-sm font-semibold text-ink">
                  <span>
                    {vi ? 'Tổng tiền phiếu' : 'Receipt total'}
                    <HelpTip help={warehouseHelp(vi).receiptTotal} />
                  </span>
                  <span className="text-right tabular-nums">
                    <ReceiptTotal receipt={detail} vi={vi} />
                  </span>
                </div>
              ) : null}
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-ink">{vi ? 'Ảnh phiếu nhà cung cấp' : 'Supplier slip'}</h3>
              {detail.documentPhotoUrls.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {detail.documentPhotoUrls.map((url) => (
                    <a key={url} href={url} target="_blank" rel="noreferrer">
                      <img
                        src={url}
                        alt={vi ? 'Ảnh phiếu nhà cung cấp' : 'Supplier slip'}
                        className="h-24 w-24 rounded border border-line object-cover"
                      />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-ink-muted">{vi ? 'Không có ảnh phiếu (phiếu cũ / nhập nhanh).' : 'No slip photo.'}</p>
              )}
              {detail.ocrChecks.length > 0 ? (
                // Phiếu khớp thì bảng chỉ lặp lại số đã nhập: thu gọn, lệch mới mở sẵn.
                <details open={detail.ocrStatus !== 'matched' || detail.ocrChecks.some((c) => c.codeMismatch)} key={detail.id}>
                  <summary className="cursor-pointer rounded text-xs font-medium text-ink focus-visible:outline-2 focus-visible:outline-focus">
                    {vi ? 'Đối chiếu từng dòng' : 'Line by line check'}
                  </summary>
                  <div className="mt-2">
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
                  </div>
                </details>
              ) : null}
              {detail.ocrPartialReason || (detail.ocrExtraLines ?? []).length > 0 ? (
              <div className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning">
                <p className="font-semibold">{vi ? 'Khớp một phần' : 'Partial match'}{detail.ocrPartialReason ? `: ${detail.ocrPartialReason}` : ''}</p>
                {(detail.ocrExtraLines ?? []).map((line, i) => (
                  <p key={i}>{vi ? 'Trên phiếu chưa gắn' : 'Unused slip line'}: {line.text} × {line.quantity}</p>
                ))}
              </div>
            ) : null}
            </section>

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
          </div>
        </aside>
      ) : null}
    </div>
  )
}

/** Phiếu hủy hoặc bị từ chối không đưa hàng vào kho nên không có tiền hàng. */
function ReceiptTotal({ receipt, vi }: { receipt: StockReceiptRecord; vi: boolean }) {
  const cost = receipt.status === 'cancelled' || receipt.status === 'rejected' ? null : sumLineCosts(receipt.lines)
  if (!cost) return <span className="text-ink-muted">—</span>
  if (cost.totalVnd === null) return <span className="text-ink-muted">{vi ? 'Chưa có giá' : 'No cost'}</span>
  return (
    <>
      <span className="whitespace-nowrap">{formatVnd(cost.totalVnd)}</span>
      {cost.missing ? (
        <span className="block text-xs font-normal whitespace-nowrap text-warning">{vi ? 'chưa đủ giá nhập' : 'some costs missing'}</span>
      ) : null}
    </>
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
  costByBin,
  onOpenLots,
}: {
  vi: boolean
  bins: BinLocationRecord[] | null
  empty: boolean
  zones: Map<string, { zoneCode: string }>
  assignmentByBin: Map<string, { qty: number; skus: string[]; search: string }>
  selectedId: string
  onSelect: (bin: BinLocationRecord) => void
  /** null = không hiện cột giá nhập. */
  costByBin: Map<string, BinSkuCost[]> | null
  onOpenLots: (assignmentId: string) => void
}) {
  /** Ô đang mở bảng mức giá. `sheet`: điện thoại, mở thành ngăn từ dưới lên. */
  const [opened, setOpened] = useState<{ binId: string; sheet: boolean } | null>(null)
  const openedBin = bins?.find((bin) => bin.id === opened?.binId) ?? null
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
      <Table className={cn(costByBin && 'sm:[&>tbody>tr>td]:px-3 sm:[&>thead>tr>th]:px-3')}>
        <TableHeader>
          <TableRow>
            <TableHead>{vi ? 'Ô' : 'Bin'}</TableHead>
            <TableHead>SKU</TableHead>
            <TableHead>{vi ? 'Tình trạng' : 'Status'}</TableHead>
            <TableHead className="text-right">{vi ? 'Tồn' : 'On hand'}</TableHead>
            {costByBin ? (
              <TableHead className="text-right"><HelpLabel help={warehouseHelp(vi).binCost}>{vi ? 'Giá nhập 1 cái' : 'Unit cost'}</HelpLabel></TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {bins.map((bin) => {
            const zone = zones.get(bin.zoneId)?.zoneCode ?? ''
            const stock = assignmentByBin.get(bin.id)
            const qty = bin.quantityOnHandTotal ?? stock?.qty ?? 0
            const occupancy = resolveBinOccupancy(bin, stock?.qty ?? 0)
            const [viLabel, enLabel] = OCCUPANCY_LABEL[occupancy]
            const over = bin.capacity !== null && qty > bin.capacity
            const skuLabels = stock?.skus ?? []
            const skuCosts = costByBin?.get(bin.id) ?? []
            const cost = summarizeBinCost(skuCosts, vi)
            const expanded = opened?.binId === bin.id
            return (
              <Fragment key={bin.id}>
              <TableRow
                className={cn('cursor-pointer', selectedId === bin.id && 'bg-primary/5')}
                onClick={() => onSelect(bin)}
              >
                <TableCell>
                  <p className="font-mono text-xs font-semibold whitespace-nowrap text-ink">
                    {binCodeLabel(bin.binCode, missing)}
                  </p>
                  {zone ? (
                    <p className="text-xs text-ink-muted">
                      {vi ? 'Khu' : 'Zone'} {zone}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell>
                  {skuLabels.length === 0 ? (
                    <p className="text-xs text-ink-muted">{vi ? 'Chưa gán' : 'Unassigned'}</p>
                  ) : (
                    <>
                      <p className="font-medium text-ink">{skuLabels[0]}</p>
                      {skuLabels.length > 1 ? (
                        <p className="text-xs text-ink-muted">+{skuLabels.length - 1}</p>
                      ) : null}
                    </>
                  )}
                </TableCell>
                <TableCell>
                  <Badge tone={occupancyTone(occupancy)}>{vi ? viLabel : enLabel}</Badge>
                </TableCell>
                <TableCell
                  className={cn(
                    'text-right text-xs whitespace-nowrap tabular-nums',
                    over ? 'font-medium text-danger' : 'text-ink',
                  )}
                >
                  {qty}
                  {bin.capacity !== null ? ` / ${bin.capacity}` : ''}
                </TableCell>
                {costByBin ? (
                  <TableCell className="text-right text-xs tabular-nums">
                    {cost ? (
                      <Button
                        variant="ghost"
                        aria-expanded={expanded}
                        aria-label={`${vi ? 'Xem giá nhập ô' : 'Show costs of bin'} ${bin.binCode}: ${[cost.price, cost.note].filter(Boolean).join(', ')}`}
                        className="-mx-2 -my-1 h-auto min-h-9 gap-1.5 px-2 py-1 text-right text-xs font-normal text-ink max-sm:text-left"
                        onClick={(event) => {
                          event.stopPropagation()
                          setOpened(expanded ? null : { binId: bin.id, sheet: window.matchMedia('(max-width: 639px)').matches })
                        }}
                      >
                        <span>
                          <span className="block whitespace-nowrap">{cost.price}</span>
                          {cost.odd ? <OddCost vi={vi} /> : cost.note ? <span className="block whitespace-nowrap text-ink-muted">{cost.note}</span> : null}
                        </span>
                        <ChevronDown className={cn('size-4 shrink-0 text-ink-muted transition-transform motion-reduce:transition-none', expanded && 'rotate-180')} aria-hidden />
                      </Button>
                    ) : (
                      // Thẳng cột với chữ giá, chừa chỗ mũi tên mở bảng.
                      <span className="text-ink-muted sm:mr-5.5">—</span>
                    )}
                  </TableCell>
                ) : null}
              </TableRow>
              {expanded && !opened.sheet ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={5} className="bg-surface-alt py-3">
                    <BinCostBreakdown skus={skuCosts} vi={vi} onOpenLots={onOpenLots} />
                  </TableCell>
                </TableRow>
              ) : null}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
      <BottomSheet
        open={Boolean(openedBin && opened?.sheet)}
        onClose={() => setOpened(null)}
        title={vi ? 'Giá nhập trong ô' : 'Costs in this bin'}
        description={openedBin ? binCodeLabel(openedBin.binCode, missing) : undefined}
        closeLabel={vi ? 'Đóng' : 'Close'}
      >
        {openedBin ? <BinCostBreakdown skus={costByBin?.get(openedBin.id) ?? []} vi={vi} onOpenLots={onOpenLots} /> : null}
      </BottomSheet>
    </div>
  )
}

export default WarehouseInventoryPage
