import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, Fragment } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pagination } from '../components/ui/Pagination'
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Layers,
  MapPin,
  MoreHorizontal,
  PackagePlus,
  Pencil,
  Plus,
  Power,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/DropdownMenu'
import {
  createCategory,
  deactivateCategory,
  listCategories,
  openWarehouseDocument,
  binLabelsDocumentPath,
  suggestBins,
  listStockMovements,
  reactivateCategory,
  updateCategory,
} from '../api/warehouse.api'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { CountInput, Input, MoneyInput } from '../components/ui/Input'
import { HelpLabel } from '../components/ui/HelpTip'
import { costChangesOf, useCostChange } from '../components/warehouse/use-cost-change'
import { warehouseHelp } from '../components/warehouse/warehouse-help'
import { newClientEventId } from '../utils/client-event-id'
import { createPickEventIds } from '../utils/pick-scan'
import { PageHeader } from '../components/ui/PageHeader'
import { displayRef } from '../utils/displayRef'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/Table'
import { usePortal } from '../context/use-portal'
import { listColors, type ColorRecord } from '../api/catalog.api'
import { useAdminWarehouse } from '../hooks/useAdminWarehouse'
import {
  ColorsTab,
  LinkSkuTab,
  MasterSkuTab,
  ReconcileTab,
} from './admin-warehouse/CatalogPanels'
import { ProductModelsTab } from './admin-warehouse/ProductModelsTab'
import { WarehouseLocationFields, type WarehouseLocation } from '../components/warehouse/WarehouseLocationFields'
import { nextWarehouseCode } from '../api/warehouse.api'
import { cn } from '../lib/cn'
import { stockSkuLabel } from '../lib/stock-sku-label'
import { useConfirm } from '../components/ui/use-confirm'
import { formatApiError, getApiErrorCode, getApiErrorDetailList, isUncertainWrite } from '../lib/api'
import { MAX_UNIT_COST_VND, formatVnd, isValidUnitCost } from '../lib/unit-cost'
import { describeBinPlacementBlock, overCapacityQuestion } from '../lib/bin-placement'
import { OCCUPANCY_LABEL, occupancyTone, resolveBinOccupancy } from '../lib/bin-occupancy'
import { Alert } from '../components/ui/Alert'
import { Checkbox, Switch } from '../components/ui/Choice'
import { EmptyState } from '../components/ui/EmptyState'
import { SkuBinPicker } from '../components/warehouse/bin-picker/SkuBinPicker'
import { FULL_TIER_CELLS, type BinPickSku, type SpaceAdvice } from '../components/warehouse/bin-picker/bin-rules'
import { clearSpaceParams, readSpaceParams, spaceParams, type SpaceDraft } from '../components/warehouse/bin-picker/space-link'
import { usePickCatalog } from '../components/warehouse/bin-picker/use-bin-pick'
import { AddCellsForm } from './admin-warehouse/AddCellsForm'
import { Select } from '../components/ui/Select'
import { LoadingSkeleton } from '../components/ui/Spinner'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { useToast } from '../components/ui/toast-context'
import type { NoticeTone } from '../components/ui/tone-styles'
import type {
  BinLocationRecord,
  BinOccupancy,
  CategoryRecord,
  InventoryMovementRecord,
  UnassignedSku,
  WarehouseZoneRecord,
  ZoneType,
  WarehouseRecord,
} from '../types/warehouse-admin'
import { EMPTY_REASON, NO_PHOTO_REASONS, isReasonComplete, reasonNote, type ReasonValue } from '../lib/reason-codes'
import { ReasonField } from '../components/ui/ReasonField'
import { platformName } from '../lib/platforms'
import { movementLabel } from '../lib/movement-labels'
import { PICK_BIN_MAX_CAPACITY, binFillMessage, checkBinFill, hardCategoryCodes } from '../lib/bin-capacity'
import { useActionError } from '../hooks/useActionError'
import {
  allowsOverCapacity,
  parseSizeScale,
  sizeKindForGroup,
  sizeScaleError,
  sizeScalePlaceholder,
  type SizeKind,
} from '../lib/category-size'

/** Nút thao tác phá huỷ trong bảng: đỏ khi rê chuột. */
const rowOffClass = 'hover:border-danger/40 hover:bg-danger-soft hover:text-danger'

function purgeDoneMessage(
  result: { warehouses: number; zones: number; bins: number; assignments: number },
  vi: boolean,
): string {
  const parts = [
    result.warehouses > 0 ? `${result.warehouses} ${vi ? 'kho' : 'warehouse'}` : '',
    result.zones > 0 ? `${result.zones} ${vi ? 'khu' : 'zone'}` : '',
    result.bins > 0 ? `${result.bins} ${vi ? 'ô' : 'bin'}` : '',
    result.assignments > 0 ? `${result.assignments} ${vi ? 'dòng gán' : 'assignment'}` : '',
  ].filter((part) => part.length > 0)
  const list = parts.length > 0 ? parts.join(', ') : vi ? '0 bản ghi' : '0 records'
  return vi ? `Đã xoá hẳn ${list}.` : `Permanently deleted ${list}.`
}

const formCardClass = 'rounded-lg border border-line bg-surface-alt p-3'

type StockActionId = 'receive' | 'move' | 'retarget' | 'ledger'

function reportPlacementBlock(
  err: unknown,
  vi: boolean,
  setError: (message: string | null) => void,
): boolean {
  const blocked = describeBinPlacementBlock(err, vi)
  if (!blocked) return false
  setError(blocked)
  return true
}

function binStockHint(
  binId: string,
  assignments: ReadonlyArray<{
    binLocationId: string
    sellerSku: string
    masterSku: string | null
    quantityOnHand: number
  }>,
): string | undefined {
  const stock = assignments.find((row) => row.binLocationId === binId)
  return stock ? `${stockSkuLabel(stock).primary} × ${stock.quantityOnHand}` : undefined
}

type AreaId = 'catalog' | 'warehouse'
// Một danh sách cho cả kiểu lẫn chỗ đọc URL: thêm tab ở đây là mở được bằng link.
const CATALOG_TAB_IDS = ['categories', 'master', 'link', 'models'] as const
const WAREHOUSE_TAB_IDS = ['layout', 'assign', 'stock'] as const
type CatalogTabId = (typeof CATALOG_TAB_IDS)[number]
type WarehouseTabId = (typeof WAREHOUSE_TAB_IDS)[number]

function isCatalogTab(value: string | null): value is CatalogTabId {
  return CATALOG_TAB_IDS.some((id) => id === value)
}

function isWarehouseTab(value: string | null): value is WarehouseTabId {
  return WAREHOUSE_TAB_IDS.some((id) => id === value)
}

/** Nơi đang làm dở khi phải sang tab Khu & kệ thêm ô. */
type SpaceFrom = { tab: 'assign' } | { tab: 'stock'; rowId: string; action: 'move' | 'retarget'; qty: number }

export function AdminWarehousePage() {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const api = useAdminWarehouse()
  // Tab nằm trên URL để F5 và nút Back giữ đúng chỗ đang xem.
  const [searchParams, setSearchParams] = useSearchParams()
  const area: AreaId = searchParams.get('area') === 'warehouse' ? 'warehouse' : 'catalog'
  const catalogParam = searchParams.get('catalog')
  const catalogTab: CatalogTabId = isCatalogTab(catalogParam) ? catalogParam : 'categories'
  const warehouseParam = searchParams.get('warehouse')
  const warehouseTab: WarehouseTabId = isWarehouseTab(warehouseParam) ? warehouseParam : 'layout'
  const { toast } = useToast()
  const [pickedBinId, setPickedBinId] = useState('')
  // Mã đang gán giữ ở trang, để sang tab Khu & kệ thêm ô rồi quay lại vẫn còn.
  const [pickedSku, setPickedSku] = useState<UnassignedSku | null>(null)
  /** Màn đang làm dở lúc hết ô. */
  const [spaceFrom, setSpaceFrom] = useState<SpaceFrom | null>(null)
  const [reopenPicker, setReopenPicker] = useState(false)
  // Hết ô khi đang gán: địa chỉ mang theo khu, kệ, tầng cần thêm. Thông báo hết ô chỉ mang theo khu.
  const spaceDraft = useMemo(() => readSpaceParams(searchParams), [searchParams])
  const zoneParam = warehouseTab === 'layout' ? searchParams.get('zone') : null
  const [seenZone, setSeenZone] = useState('')
  const zoneVisit = zoneParam ? `${zoneParam}|${searchParams.get('add') ?? ''}|${searchParams.get('aisle') ?? ''}` : ''
  if (zoneVisit !== seenZone && (!zoneParam || api.zones.some((zone) => zone.id === zoneParam))) {
    setSeenZone(zoneVisit)
    if (zoneParam) api.selectZone(zoneParam)
  }
  /** Kệ vừa mở có phải kệ cần thêm chỗ không. Chưa có khu thì nhận khu vừa tạo. */
  const draftHere = spaceDraft && (!spaceDraft.zoneId || spaceDraft.zoneId === api.selectedZone?.id) ? spaceDraft : null
  const [linkRefreshKey, setLinkRefreshKey] = useState(0)

  function showToast(message: string, tone?: NoticeTone) {
    toast({ message, tone, persistent: tone === 'danger' })
  }

  function writeView(next: {
    area?: AreaId
    catalog?: CatalogTabId
    warehouse?: WarehouseTabId
  }) {
    const nextArea = next.area ?? area
    const nextCatalog = next.catalog ?? catalogTab
    const nextWarehouse = next.warehouse ?? warehouseTab
    setReopenPicker(false)
    setSpaceFrom(null)
    // Rời tab Khu & kệ thì việc thêm chỗ đang dở cũng thôi.
    const params = nextArea === 'warehouse' && nextWarehouse === 'layout' ? new URLSearchParams(searchParams) : clearSpaceParams(searchParams)
    if (nextArea === 'warehouse') params.set('area', 'warehouse')
    else params.delete('area')
    if (nextCatalog === 'categories') params.delete('catalog')
    else params.set('catalog', nextCatalog)
    if (nextWarehouse === 'layout') params.delete('warehouse')
    else params.set('warehouse', nextWarehouse)
    setSearchParams(params, { replace: true })
  }

  function openAddSpace(advice: SpaceAdvice, sku: BinPickSku | null, from: SpaceFrom) {
    setSpaceFrom(from)
    setSearchParams(spaceParams(advice, sku, searchParams), { replace: true })
  }

  /** Thêm chỗ xong (hoặc thôi): về lại đúng mã đang làm, mở sẵn khung chọn ô khi vừa có ô mới. */
  function backToWork(reopen: boolean) {
    const params = clearSpaceParams(searchParams)
    params.set('warehouse', spaceFrom?.tab ?? 'assign')
    setReopenPicker(reopen)
    setSearchParams(params, { replace: true })
  }

  function spaceAdded(message: string) {
    showToast(spaceDraft && !spaceFrom ? `${message} ${vi ? 'Quay lại trang trước để chọn ô.' : 'Go back to the previous page to choose a bin.'}` : message, 'success')
    if (!spaceDraft) return
    if (spaceFrom) backToWork(true)
    else setSearchParams(clearSpaceParams(searchParams), { replace: true })
  }

  function openCatalog(next: CatalogTabId) {
    writeView({ area: 'catalog', catalog: next })
  }

  function openWarehouse(next: WarehouseTabId) {
    writeView({ area: 'warehouse', warehouse: next })
  }

  const catalogTabs: Array<{ id: CatalogTabId; labelVi: string; labelEn: string }> = [
    { id: 'categories', labelVi: 'Danh mục & màu', labelEn: 'Categories & colors' },
    { id: 'master', labelVi: 'SKU nội bộ', labelEn: 'Internal SKUs' },
    { id: 'link', labelVi: 'Nối SKU', labelEn: 'Map SKUs' },
    { id: 'models', labelVi: 'Mô hình 3D', labelEn: '3D models' },
  ]

  const warehouseTabs: Array<{ id: WarehouseTabId; labelVi: string; labelEn: string }> = [
    { id: 'layout', labelVi: 'Khu & kệ', labelEn: 'Zones & racks' },
    { id: 'assign', labelVi: 'Gán SKU vào ô', labelEn: 'Assign to bin' },
    { id: 'stock', labelVi: 'Tồn kho', labelEn: 'Stock' },
  ]

  return (
    <>
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Quản trị' : 'Admin', to: '/app/admin' },
          { label: vi ? 'Cấu hình kho' : 'Warehouse' },
        ]}
      />
      <main className="flex-1 overflow-auto bg-surface-sunken portal-gutter py-6">
        <div className="mx-auto max-w-6xl space-y-4">
          <PageHeader
            title={vi ? 'Cấu hình kho' : 'Warehouse configuration'}
            className="items-center"
            actions={
              <div className="inline-flex gap-1 rounded-lg border border-frame bg-surface p-1">
                {(
                  [
                    { id: 'catalog', labelVi: 'Sản phẩm', labelEn: 'Products' },
                    { id: 'warehouse', labelVi: 'Kho hàng', labelEn: 'Warehouses' },
                  ] as const
                ).map((item) => (
                  <Button
                    key={item.id}
                    variant="ghost"
                    size="sm"
                    aria-pressed={area === item.id}
                    onClick={() => writeView({ area: item.id })}
                    className={cn(
                      'h-auto py-1.5 text-xs',
                      area === item.id ? 'bg-primary text-on-primary hover:bg-primary hover:text-on-primary' : 'text-ink-subtle',
                    )}
                  >
                    {vi ? item.labelVi : item.labelEn}
                  </Button>
                ))}
              </div>
            }
          />

          {api.error ? (
            <Alert tone="danger" onClose={() => api.setError(null)}>
              {api.error}
            </Alert>
          ) : null}

          {area === 'catalog' ? (
            <section className="rounded-md border border-line bg-surface">
              <TabBar
                tabs={catalogTabs}
                active={catalogTab}
                vi={vi}
                onChange={(id) => writeView({ catalog: id })}
              />
              <div className="p-4">
                {catalogTab === 'categories' ? (
                  <div className="space-y-6">
                    <PanelSection title={vi ? 'Danh mục' : 'Categories'}>
                      <CategoriesTab
                        vi={vi}
                        onNotice={showToast}
                        onReadyForBins={() => openWarehouse('layout')}
                      />
                    </PanelSection>
                    <PanelSection title={vi ? 'Màu' : 'Colors'}>
                      <ColorsTab vi={vi} onNotice={showToast} />
                    </PanelSection>
                  </div>
                ) : null}
                {catalogTab === 'master' ? <MasterSkuTab vi={vi} onNotice={showToast} /> : null}
                {catalogTab === 'models' ? (
                  <PanelSection title={vi ? 'Thư viện mô hình 3D' : '3D model library'}>
                    <ProductModelsTab vi={vi} onNotice={showToast} />
                  </PanelSection>
                ) : null}
                {catalogTab === 'link' ? (
                  <LinkSkuTab
                    vi={vi}
                    focusSku={searchParams.get('sku') ?? undefined}
                    onNotice={showToast}
                    onCatalogChanged={() => setLinkRefreshKey((n) => n + 1)}
                    between={
                      <section className="border-t border-line pt-6">
                        <ReconcileTab
                          vi={vi}
                          onNotice={showToast}
                          refreshKey={linkRefreshKey}
                        />
                      </section>
                    }
                  />
                ) : null}
              </div>
            </section>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
            <WarehouseListPanel
              vi={vi}
              api={api}
              onCreated={(created) => {
                showToast(
                  created.isActive
                    ? vi
                      ? 'Đã tạo kho.'
                      : 'Warehouse created.'
                    : vi
                      ? 'Đã tạo kho ở trạng thái tắt vì mỗi lúc chỉ một kho hoạt động. Muốn dùng: chuyển hết hàng khỏi kho cũ, tắt kho cũ rồi bật kho này.'
                      : 'Created switched off: only one warehouse can be active.',
                )
                  writeView({ warehouse: 'layout' })
              }}
            />

            <section className="min-w-0 rounded-md border border-line bg-surface">
              {!api.selectedWarehouse ? (
                <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
                  <Boxes className="h-8 w-8 text-ink-tertiary" />
                  <p className="text-sm font-medium text-ink">
                    {vi ? 'Chưa có kho nào' : 'No warehouse yet'}
                  </p>
                </div>
              ) : (
                <>
                    <WarehouseHeader vi={vi} api={api} onNotice={showToast} />
                    <TabBar
                      tabs={warehouseTabs}
                      active={warehouseTab}
                      vi={vi}
                      onChange={(id) => writeView({ warehouse: id })}
                    />
                  <div className="p-4">
                      {warehouseTab === 'layout' ? (
                        <div className="space-y-6">
                          {spaceDraft ? (
                            <Alert
                              tone="info"
                              actions={spaceFrom ? (
                                <Button variant="secondary" size="sm" onClick={() => backToWork(false)}>
                                  {vi ? 'Quay lại' : 'Back'}
                                </Button>
                              ) : undefined}
                            >
                              {vi
                                ? `Đang thêm chỗ cho mã ${spaceDraft.sku}. ${spaceFrom ? 'Tạo xong, trang tự quay lại mã này.' : 'Tạo xong, quay lại trang trước để chọn ô.'}`
                                : `Adding space for ${spaceDraft.sku}. ${spaceFrom ? 'You return to it when this is done.' : 'When done, go back to the previous page to choose a bin.'}`}
                            </Alert>
                          ) : null}
                          <PanelSection title={vi ? 'Khu và kệ' : 'Zones and racks'}>
                            <ZonesTab
                              vi={vi}
                              api={api}
                              onNotice={showToast}
                              focusZoneId={zoneParam}
                              onCreated={() => showToast(vi ? 'Đã tạo khu.' : 'Zone created.', 'success')}
                              expanded={
                                api.selectedZone ? (
                                  <div className="space-y-3">
                                    <h3 className="text-sm font-semibold text-ink">
                                      {vi ? `Kệ trong khu ${api.selectedZone.zoneCode}` : `Racks in zone ${api.selectedZone.zoneCode}`}
                                    </h3>
                                    <BinsTab
                                      key={`${api.selectedZone.id}|${draftHere ? zoneVisit || draftHere.sku : ''}`}
                                      draft={draftHere}
                                      vi={vi}
                                      api={api}
                                      onNotice={showToast}
                                      onOpenCategories={() => openCatalog('categories')}
                                      onGenerated={(created) => spaceAdded(vi ? `Đã tạo ${created} ô mới.` : `Created ${created} new bins.`)}
                                    />
                                  </div>
                                ) : null
                              }
                            />
                          </PanelSection>
                        </div>
                    ) : null}
                      {warehouseTab === 'assign' ? (
                      <AssignTab
                        vi={vi}
                        api={api}
                        binId={pickedBinId}
                        onBinIdChange={setPickedBinId}
                        sku={pickedSku}
                        onSkuChange={setPickedSku}
                        openPicker={reopenPicker}
                        onPickerClosed={() => setReopenPicker(false)}
                        onAddSpace={(advice, sku) => openAddSpace(advice, sku, { tab: 'assign' })}
                        onAssigned={() =>
                            showToast(vi ? 'Đã gán SKU vào ô.' : 'SKU assigned to bin.')
                        }
                      />
                    ) : null}
                      {warehouseTab === 'stock' ? (
                      <StockTab
                        resume={spaceFrom?.tab === 'stock' ? spaceFrom : null}
                        openPicker={reopenPicker}
                        onPickerClosed={() => setReopenPicker(false)}
                        onAddSpace={openAddSpace}
                        vi={vi}
                        api={api}
                        onNotice={showToast}
                      />
                    ) : null}
                  </div>
                </>
              )}
            </section>
          </div>
          )}
        </div>
      </main>
    </>
  )
}

function TabBar<T extends string>({
  tabs,
  active,
  vi,
  onChange,
}: {
  tabs: Array<{ id: T; labelVi: string; labelEn: string }>
  active: T
  vi: boolean
  onChange: (id: T) => void
}) {
  return (
    <Tabs value={active} onValueChange={(next) => onChange(next as T)}>
      <TabsList className="px-4">
        {tabs.map((item) => (
          <TabsTrigger key={item.id} value={item.id}>
            {vi ? item.labelVi : item.labelEn}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}

function PanelSection({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {hint ? <p className="mt-0.5 text-xs text-ink-muted">{hint}</p> : null}
      </div>
      {children}
    </section>
  )
}

function WarehouseHeader({
  vi,
  api,
  onNotice,
}: {
  vi: boolean
  api: Api
  onNotice: (message: string) => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [editAddress, setEditAddress] = useState('')
  const [editLocation, setEditLocation] = useState<WarehouseLocation>({ provinceCode: '', districtCode: '' })
  const warehouse = api.selectedWarehouse
  if (!warehouse) return null
  const locationChanged =
    editLocation.provinceCode !== (warehouse.provinceCode ?? '') ||
    editLocation.districtCode !== (warehouse.districtCode ?? '')
  // Kho cũ chưa có tỉnh: để trống cả hai thì chỉ sửa tên và địa chỉ; đã chọn tỉnh thì phải chọn cả quận.
  const locationIncomplete = Boolean(editLocation.provinceCode) !== Boolean(editLocation.districtCode)
  const editReady = editName.trim().length >= 2 && editAddress.trim().length >= 5 && !locationIncomplete

  return (
    <div className="border-b border-line px-4 py-3">
      {editing ? (
        <form
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            if (!editReady) return
            void api
              .updateWarehouse({
                warehouse_name: editName.trim(),
                address: editAddress.trim(),
                ...(locationChanged && editLocation.provinceCode
                  ? { province_code: editLocation.provinceCode, district_code: editLocation.districtCode }
                  : {}),
              })
              .then(() => setEditing(false))
              .catch(() => undefined)
          }}
        >
          <Input
            label={vi ? 'Tên kho' : 'Warehouse name'}
            maxLength={120}
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />
          <WarehouseLocationFields vi={vi} value={editLocation} onChange={setEditLocation} />
          <Input
            label={vi ? 'Số nhà, đường, phường' : 'Street address'}
            placeholder={vi ? 'VD: 123 Nguyễn Thị Thập, Phường Tân Phú' : 'e.g. 123 Nguyen Thi Thap St'}
            maxLength={255}
            value={editAddress}
            onChange={(e) => setEditAddress(e.target.value)}
          />
          <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit" disabled={api.mutating || !editReady}>
            {vi ? 'Lưu' : 'Save'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setEditing(false)}
          >
            {vi ? 'Huỷ' : 'Cancel'}
          </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              {warehouse.warehouseName}
              <Badge tone={warehouse.isActive ? 'success' : 'warning'}>
                {warehouse.isActive ? (vi ? 'Đang hoạt động' : 'Active') : vi ? 'Đang tắt' : 'Inactive'}
              </Badge>
            </p>
            <p className="mt-0.5 truncate text-xs text-ink-muted">
              {warehouse.warehouseCode} · {warehouse.address}
            </p>
          </div>
          <div className="flex gap-1">
            <Button
              variant="secondary" size="sm"
              disabled={api.loading || api.mutating}
              onClick={() => {
                void api.reload()
                void api.reloadUnassigned()
              }}
            >
              <RefreshCw />
              {vi ? 'Tải lại' : 'Reload'}
            </Button>
            <Button
              variant="secondary" size="sm"
              onClick={() => {
                setEditName(warehouse.warehouseName)
                setEditAddress(warehouse.streetAddress ?? warehouse.address)
                setEditLocation({
                  provinceCode: warehouse.provinceCode ?? '',
                  districtCode: warehouse.districtCode ?? '',
                })
                setEditing(true)
              }}
            >
              {vi ? 'Sửa' : 'Edit'}
            </Button>
            <Button
              variant="secondary" size="sm" className={warehouse.isActive ? rowOffClass : undefined}
              disabled={api.mutating}
              onClick={async () => {
                const ok = await confirm({
  title: warehouse.isActive ? (vi ? 'Tắt kho' : 'Deactivate warehouse') : vi ? 'Bật kho' : 'Reactivate warehouse',
  message: warehouse.isActive
                    ? vi
                      ? 'Tắt kho sẽ tắt luôn khu và kệ. Còn hàng thì hệ thống từ chối.'
                      : 'Deactivating the warehouse also deactivates its zones and bins.'
                    : vi
                      ? 'Bật lại chỉ kho. Khu và kệ vẫn tắt — bật lại từng khu cần dùng.'
                      : 'Reactivating only turns the warehouse back on.',
  confirmLabel: warehouse.isActive ? (vi ? 'Tắt kho' : 'Deactivate') : vi ? 'Bật kho' : 'Reactivate',
  cancelLabel: vi ? 'Hủy' : 'Cancel',
  danger: warehouse.isActive,
})
                if (!ok) return
                void api.setWarehouseActive(!warehouse.isActive)
              }}
            >
              {warehouse.isActive ? (vi ? 'Tắt kho' : 'Deactivate') : vi ? 'Bật kho' : 'Reactivate'}
            </Button>
            <Button
              variant="secondary" size="sm" className={rowOffClass}
              disabled={api.mutating}
              onClick={async () => {
                const ok = await confirm({
  title: vi ? 'Xoá hẳn kho' : 'Delete warehouse',
  message: vi
                    ? 'Xoá hẳn kho này? Không hoàn tác được. Chỉ thành công khi kho chưa từng nhập–xuất. Nếu đã dùng, hãy dùng «Tắt kho».'
                    : 'Permanently delete this warehouse? This cannot be undone. If it was used, deactivate it instead.',
  confirmLabel: vi ? 'Xoá hẳn' : 'Delete',
  cancelLabel: vi ? 'Hủy' : 'Cancel',
  danger: true,
})
                if (!ok) return
                void api
                  .purgeWarehouse()
                  .then((result) => {
                    onNotice(purgeDoneMessage(result, vi))
                  })
                  .catch(() => undefined)
              }}
            >
              {vi ? 'Xoá hẳn' : 'Delete permanently'}
            </Button>
          </div>
        </div>
      )}
      {confirmDialog}
    </div>
  )
}

type Api = ReturnType<typeof useAdminWarehouse>

function WarehouseListPanel({
  vi,
  api,
  onCreated,
}: {
  vi: boolean
  api: Api
  onCreated: (created: WarehouseRecord) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [location, setLocation] = useState<WarehouseLocation>({ provinceCode: '', districtCode: '' })
  const [code, setCode] = useState('')
  const [codeNotice, setCodeNotice] = useState('')
  const [address, setAddress] = useState('')
  const ready =
    name.trim().length >= 2 && Boolean(location.provinceCode && location.districtCode) && address.trim().length >= 5

  async function previewCode(provinceCode: string): Promise<string> {
    setCode('')
    if (!provinceCode) return ''
    try {
      const next = await nextWarehouseCode(provinceCode)
      setCode(next)
      return next
    } catch {
      return ''
    }
  }

  async function submit() {
    if (!ready) return
    try {
      const created = await api.createWarehouse({
        ...(code ? { warehouse_code: code } : {}),
        warehouse_name: name.trim(),
        province_code: location.provinceCode,
        district_code: location.districtCode,
        address: address.trim(),
      })
      setName('')
      setLocation({ provinceCode: '', districtCode: '' })
      setCode('')
      setCodeNotice('')
      setAddress('')
      setOpen(false)
      onCreated(created)
    } catch (err: unknown) {
      if (getApiErrorCode(err) !== 'WH_WAREHOUSE_CODE_IN_USE') return
      const next = await previewCode(location.provinceCode)
      setCodeNotice(
        next
          ? vi
            ? `Mã ${code} vừa được kho khác lấy. Mã mới là ${next}, bấm Lưu kho lần nữa.`
            : `${code} was just taken. The new code is ${next}; save again.`
          : '',
      )
    }
  }

  return (
    <aside className="flex flex-col self-start rounded-md border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
        <p className="text-sm font-semibold text-ink">{vi ? 'Danh sách kho' : 'Warehouses'}</p>
        <Button variant="ghost" size="sm" icon={open ? <X /> : <Plus />} className="text-primary" onClick={() => setOpen((v) => !v)}>
          {open ? (vi ? 'Đóng' : 'Close') : vi ? 'Tạo kho' : 'New'}
        </Button>
      </div>

      {open ? (
        <form
          className="space-y-2 border-b border-line p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Input
            label={vi ? 'Tên kho' : 'Warehouse name'}
            placeholder={vi ? 'VD: Kho Quận 7' : 'e.g. District 7 warehouse'}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <WarehouseLocationFields
            vi={vi}
            value={location}
            onChange={(next) => {
              setCodeNotice('')
              if (next.provinceCode !== location.provinceCode) void previewCode(next.provinceCode)
              setLocation(next)
            }}
          />
          <Input
            label={vi ? 'Mã kho' : 'Warehouse code'}
            placeholder={vi ? 'Cấp theo tỉnh đã chọn' : 'Assigned from the province'}
            value={code}
            readOnly
          />
          {codeNotice ? <Alert tone="warning">{codeNotice}</Alert> : null}
          <Input
            label={vi ? 'Số nhà, đường, phường' : 'Street address'}
            placeholder={vi ? 'VD: 123 Nguyễn Thị Thập, Phường Tân Phú' : 'e.g. 123 Nguyen Thi Thap St'}
            maxLength={255}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <Button
            type="submit"
            className="w-full"
            disabled={!ready}
            loading={api.mutating}
          >
            {vi ? 'Lưu kho' : 'Save warehouse'}
          </Button>
        </form>
      ) : null}

      {api.loading && api.warehouses.length === 0 ? (
        <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={4} className="px-3 py-6" />
      ) : api.warehouses.length === 0 ? (
        <p className="px-3 py-6 text-xs text-ink-muted">
          {vi ? 'Chưa có kho. Bấm "Tạo kho" để bắt đầu.' : 'No warehouses yet.'}
        </p>
      ) : (
        <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto p-2">
          {api.warehouses.map((row) => {
            const active = row.id === api.selectedWarehouseId
            return (
              <li key={row.id}>
                <Button
                  variant="ghost"
                  onClick={() => api.selectWarehouse(row.id)}
                  aria-pressed={active}
                  className={cn(
                    'h-auto w-full flex-col items-start gap-0 px-2.5 py-2 text-left text-ink',
                    active && 'bg-primary-soft hover:bg-primary-soft',
                  )}
                >
                  <span className="block max-w-full truncate text-sm font-medium">{row.warehouseName}</span>
                  <span className="block max-w-full truncate text-xs font-normal text-ink-muted">
                    {row.warehouseCode}
                    {row.isActive ? (vi ? ' · đang hoạt động' : ' · active') : vi ? ' · đang tắt' : ' · inactive'}
                  </span>
                </Button>
              </li>
            )
          })}
        </ul>
      )}

      <div className="border-t border-line px-3 py-2">
        <Checkbox
          label={vi ? 'Hiện kho, khu, kệ đã tắt' : 'Show inactive'}
          checked={api.showInactive}
          onChange={(e) => api.setShowInactive(e.target.checked)}
        />
      </div>
    </aside>
  )
}

/** BE: mỗi khu tối đa 5 dãy (D1–D5), mỗi bên dãy tối đa 5 kệ. */
const RACK_AISLES = ['D1', 'D2', 'D3', 'D4', 'D5']
const RACK_BAYS = [1, 2, 3, 4, 5]
/** Khớp BE `PICK_BIN_MAX_CAPACITY` / `RESERVE_BIN_MAX_CAPACITY` / `PICK_REFILL_BELOW` (warehouse.service.ts). */
const RESERVE_BIN_MAX_CAPACITY = 500
const PICK_REFILL_BELOW = 5

const ZONE_PAGE_SIZE = 5
const ZONE_PAGE_SIZES = [5, 10, 20]
const BIN_PAGE_SIZE = 5
const STOCK_PAGE_SIZE = 10

/** Cắt trang đang xem; trang tự co lại khi số dòng giảm (lọc, xoá). */
function pageSlice<T>(items: T[], page: number, size: number) {
  const totalPages = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(Math.max(1, page), totalPages)
  const start = (current - 1) * size
  return { rows: items.slice(start, start + size), current, totalPages, start, end: Math.min(start + size, items.length) }
}

function ZonesTab({
  vi,
  api,
  onCreated,
  onNotice,
  expanded,
  focusZoneId,
}: {
  vi: boolean
  api: Api
  onCreated: () => void
  onNotice: (message: string, tone?: NoticeTone) => void
  /** Nội dung mở ra ngay dưới dòng khu đang chọn (kệ của khu đó). */
  expanded?: ReactNode
  /** Khu được mở từ địa chỉ: lật tới đúng trang có khu đó. */
  focusZoneId?: string | null
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [editType, setEditType] = useState<ZoneType>('pick')
  const [editId, setEditId] = useState('')
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [ghosts, setGhosts] = useState<
    Array<{ zone: WarehouseZoneRecord; index: number }>
  >([])

  const [zonePage, setZonePage] = useState(1)
  const [zonePageSize, setZonePageSize] = useState(ZONE_PAGE_SIZE)
  const allRows = useMemo(() => {
    const list = [...api.zones]
    const pending = [...ghosts].sort((a, b) => b.index - a.index)
    for (const ghost of pending) {
      if (list.some((zone) => zone.id === ghost.zone.id)) continue
      list.splice(Math.min(ghost.index, list.length), 0, ghost.zone)
    }
    return list
  }, [api.zones, ghosts])
  const [seenFocus, setSeenFocus] = useState('')
  const focusAt = focusZoneId ? allRows.findIndex((zone) => zone.id === focusZoneId) : -1
  if (focusZoneId && focusAt >= 0 && focusZoneId !== seenFocus) {
    setSeenFocus(focusZoneId)
    setZonePage(Math.floor(focusAt / zonePageSize) + 1)
  }
  const zonePaged = pageSlice(allRows, zonePage, zonePageSize)
  const rows = zonePaged.rows

  function rememberOff(zone: WarehouseZoneRecord, index: number) {
    if (api.showInactive) return
    setGhosts((prev) => [
      ...prev.filter((ghost) => ghost.zone.id !== zone.id),
      { zone: { ...zone, isActive: false }, index },
    ])
  }

  async function toggleZone(zone: WarehouseZoneRecord, index: number) {
    if (zone.isActive) {
      rememberOff(zone, index)
      try {
        await api.setZoneActive(zone.id, false)
        onNotice(
          vi
            ? `Đã tắt khu ${zone.zoneCode} · ${zone.zoneName}`
            : `Deactivated zone ${zone.zoneCode}`,
        )
        window.setTimeout(() => {
          setGhosts((prev) => prev.filter((ghost) => ghost.zone.id !== zone.id))
        }, 2800)
      } catch {
        setGhosts((prev) => prev.filter((ghost) => ghost.zone.id !== zone.id))
      }
      return
    }
    setGhosts((prev) => prev.filter((ghost) => ghost.zone.id !== zone.id))
    await api.setZoneActive(zone.id, true)
    onNotice(
      vi ? `Đã bật lại khu ${zone.zoneCode}` : `Reactivated zone ${zone.zoneCode}`,
    )
  }

  async function submit() {
    if (!code.trim() || !name.trim()) return
    try {
      await api.createZone({
        zone_code: code.trim(),
        zone_name: name.trim(),
        description: description.trim() || undefined,
      })
      setCode('')
      setName('')
      setDescription('')
      onCreated()
    } catch {
      // `createZone` đã báo lỗi (kèm gợi ý khi trùng mã khu).
    }
  }

  return (
    <div className="space-y-4">
      <form
        className={cn(formCardClass, 'grid gap-2 sm:grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)_auto]')}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Input
          placeholder={vi ? 'Mã (KA)' : 'Code (KA)'}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <Input
          placeholder={vi ? 'Tên khu (2–60 ký tự)' : 'Zone name (2–60 chars)'}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          placeholder={vi ? 'Mô tả (tuỳ chọn)' : 'Description (optional)'}
          value={description}
          maxLength={500}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Button
          type="submit"
          disabled={api.mutating || !code.trim() || name.trim().length < 2}
        >
          {vi ? 'Tạo khu' : 'Create zone'}
        </Button>
      </form>

      {allRows.length === 0 ? (
        <EmptyHint
          icon={<Layers className="h-5 w-5" />}
          title={vi ? 'Chưa có khu' : 'No zones'}
          body={
            vi
              ? 'Tạo khu trước khi sinh kệ. Bấm Tải lại nếu khu vừa tạo chưa hiện.'
              : 'Split the warehouse into zones (A, B…). Create a zone before generating bins.'
          }
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{vi ? 'Mã' : 'Code'}</TableHead>
              <TableHead>{vi ? 'Tên' : 'Name'}</TableHead>
              <TableHead className="hidden sm:table-cell">{vi ? 'Mô tả' : 'Description'}</TableHead>
              <TableHead>{vi ? 'Trạng thái' : 'Status'}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((zone, index) => {
              const justOff = ghosts.some((ghost) => ghost.zone.id === zone.id)
              const isOpen = zone.id === api.selectedZoneId
              return (
              <Fragment key={zone.id}>
              <TableRow
                aria-expanded={isOpen}
                className={cn(
                  'cursor-pointer',
                  justOff
                    ? 'bg-warning-soft'
                    : zone.id === api.selectedZoneId
                      ? 'bg-primary-soft'
                      : '',
                )}
                tabIndex={0}
                onKeyDown={onRowKey(() => api.selectZone(isOpen ? null : zone.id))}
                onClick={() => api.selectZone(isOpen ? null : zone.id)}
              >
                <TableCell className="font-medium text-ink">
                  <span className="inline-flex items-center gap-1.5">
                    {isOpen ? (
                      <ChevronDown aria-hidden className="size-4 text-primary" />
                    ) : (
                      <ChevronRight aria-hidden className="size-4 text-ink-tertiary" />
                    )}
                    {zone.zoneCode}
                  </span>
                </TableCell>
                <TableCell>
                  {editId === zone.id ? (
                    <Input
                      controlSize="sm"
                      value={editName}
                      maxLength={60}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  ) : (
                    zone.zoneName
                  )}
                  {editId === zone.id && zone.zoneType === 'reserve' ? (
                    <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                      <Select
                        aria-label={vi ? 'Loại khu' : 'Zone type'}
                        value={editType}
                        onChange={(next) => setEditType(next as ZoneType)}
                        options={zoneTypeOptions(vi)}
                      />
                    </div>
                  ) : zone.zoneType === 'reserve' ? (
                    <Badge tone="info" className="ml-2">{vi ? 'Khu dự trữ' : 'Reserve'}</Badge>
                  ) : null}
                </TableCell>
                <TableCell className="hidden text-ink-muted sm:table-cell">
                  {editId === zone.id ? (
                    <Input
                      controlSize="sm"
                      value={editDescription}
                      maxLength={500}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditDescription(e.target.value)}
                    />
                  ) : (
                    zone.description || '—'
                  )}
                </TableCell>
                <TableCell>
                  {justOff ? (
                    <Badge tone="warning">{vi ? 'Vừa tắt' : 'Just off'}</Badge>
                  ) : (
                    <Badge tone={zone.isActive ? 'success' : 'warning'}>
                      {zone.isActive ? (vi ? 'Đang dùng' : 'Active') : vi ? 'Tắt' : 'Off'}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {editId === zone.id ? (
                      <Button
                        variant="secondary" size="sm"
                        onClick={() => {
                          void api
                            .updateZone(zone.id, {
                              zone_name: editName.trim(),
                              description: editDescription.trim(),
                              ...(zone.zoneType === 'reserve' && editType === 'pick' ? { zone_type: 'pick' as const } : {}),
                            })
                            .then(() => setEditId(''))
                        }}
                      >
                        {vi ? 'Lưu' : 'Save'}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary" size="sm"
                        icon={<Pencil aria-hidden />}
                        onClick={() => {
                          setEditId(zone.id)
                          setEditName(zone.zoneName)
                          setEditDescription(zone.description)
                          setEditType(zone.zoneType ?? 'pick')
                        }}
                      >
                        {vi ? 'Sửa' : 'Edit'}
                      </Button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="secondary"
                          size="sm"
                          iconOnly
                          aria-label={vi ? `Thêm thao tác cho khu ${zone.zoneCode}` : `More actions for zone ${zone.zoneCode}`}
                        >
                          <MoreHorizontal aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-44">
                        <DropdownMenuItem onSelect={() => void toggleZone(zone, index)}>
                          <Power aria-hidden />
                          {zone.isActive ? (vi ? 'Tắt khu' : 'Turn off') : vi ? 'Bật lại khu' : 'Turn on'}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={!api.selectedWarehouse}
                          onSelect={() => {
                            const warehouseId = api.selectedWarehouse?.id
                            if (!warehouseId) return
                            void openWarehouseDocument(
                              binLabelsDocumentPath(warehouseId, { zoneId: zone.id }),
                            ).catch((err: unknown) => api.setError(formatApiError(err)))
                          }}
                        >
                          <Printer aria-hidden />
                          {vi ? 'In tem ô' : 'Print bin labels'}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          destructive
                          disabled={api.mutating}
                          onSelect={async () => {
                            const ok = await confirm({
                              title: vi ? 'Xoá hẳn khu' : 'Delete zone',
                              message: vi
                                ? `Xoá hẳn khu ${zone.zoneCode}? Không hoàn tác. Chỉ khi khu chưa từng nhập–xuất. Nếu đã dùng, hãy tắt khu.`
                                : `Permanently delete zone ${zone.zoneCode}? This cannot be undone.`,
                              confirmLabel: vi ? 'Xoá hẳn' : 'Delete',
                              cancelLabel: vi ? 'Hủy' : 'Cancel',
                              danger: true,
                            })
                            if (!ok) return
                            void api
                              .purgeZone(zone.id)
                              .then((result) => {
                                onNotice(purgeDoneMessage(result, vi))
                              })
                              .catch(() => undefined)
                          }}
                        >
                          <Trash2 aria-hidden />
                          {vi ? 'Xoá hẳn' : 'Delete'}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
              {isOpen && expanded ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={5} className="border-l-2 border-primary bg-surface-alt/40 p-4">
                    {/* w-0 + min-w-full: nội dung bên trong không làm bảng khu rộng ra, nên không phải cuộn ngang. */}
                    <div className="w-0 min-w-full">{expanded}</div>
                  </TableCell>
                </TableRow>
              ) : null}
              </Fragment>
              )
            })}
          </TableBody>
        </Table>
      )}
      {allRows.length > 0 ? (
        <Pagination
          rangeStart={zonePaged.start + 1}
          rangeEnd={zonePaged.end}
          total={allRows.length}
          page={zonePaged.current}
          totalPages={zonePaged.totalPages}
          onPageChange={setZonePage}
          pageSize={zonePageSize}
          pageSizes={ZONE_PAGE_SIZES}
          onPageSizeChange={(size) => {
            setZonePageSize(size)
            setZonePage(1)
          }}
          locale={vi ? 'vi' : 'en'}
        />
      ) : null}
      {confirmDialog}
    </div>
  )
}

function CategoriesTab({
  vi,
  onNotice,
  onReadyForBins,
}: {
  vi: boolean
  onNotice: (message: string) => void
  onReadyForBins: () => void
}) {
  const [tree, setTree] = useState<CategoryRecord[]>([])
  const [showInactive, setShowInactive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const { error, setError } = useActionError()
  const [groupCode, setGroupCode] = useState('')
  const [groupName, setGroupName] = useState('')
  const [typeCode, setTypeCode] = useState('')
  const [typeName, setTypeName] = useState('')
  const [parentCode, setParentCode] = useState('')
  const [sizeText, setSizeText] = useState('')
  const [editCode, setEditCode] = useState('')
  const [editName, setEditName] = useState('')
  const [editSizes, setEditSizes] = useState('')
  const [editAllowOver, setEditAllowOver] = useState(true)
  const [allowOver, setAllowOver] = useState(true)

  async function loadTree(includeInactive: boolean) {
    setLoading(true)
    try {
      setTree(await listCategories(includeInactive))
      setError(null)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void listCategories(showInactive)
      .then((rows) => {
        if (!cancelled) {
          setTree(rows)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [showInactive, setError])

  const groups = tree.filter((row) => row.level === 1 && (showInactive || row.isActive))
  const parentGroup = groups.find((row) => row.code === parentCode) ?? null
  const sizeKind = sizeKindForGroup(parentGroup)
  const overLocked = !allowsOverCapacity(sizeKind)
  const typedSizes = parseSizeScale(sizeText)
  const sizeError = sizeText.trim() ? sizeScaleError(typedSizes, sizeKind, vi) : null

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true)
    setError(null)
    try {
      await action()
      onNotice(done)
      await loadTree(showInactive)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {error ? <p className="text-xs text-danger">{error}</p> : null}

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <form
        className={cn(formCardClass, 'grid gap-2')}
        onSubmit={(e) => {
          e.preventDefault()
          const code = groupCode.trim().toUpperCase()
          const name = groupName.trim()
          if (!/^[A-Z0-9]{2,12}$/.test(code) || name.length < 2) return
          void run(async () => {
            await createCategory({ code, name })
            setGroupCode('')
            setGroupName('')
          }, vi ? `Đã tạo nhóm ${code}.` : `Created group ${code}.`)
        }}
      >
        <p className="text-xs font-medium text-ink">
          {vi ? 'Tạo nhóm (cấp 1)' : 'New group (level 1)'}
        </p>
        <Input
label={vi ? 'Mã nhóm' : 'Group code'}
            placeholder="AO"
            value={groupCode}
            onChange={(e) => setGroupCode(e.target.value.toUpperCase())}
          />
        <Input
label={vi ? 'Tên' : 'Name'}
            placeholder={vi ? 'Áo' : 'Tops'}
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
          />
        <Button
          type="submit"
          className="justify-self-end"
          disabled={busy || !/^[A-Z0-9]{2,12}$/.test(groupCode.trim()) || groupName.trim().length < 2}
        >
          {vi ? 'Tạo nhóm' : 'Create group'}
        </Button>
      </form>

      <form
        className={cn(formCardClass, 'grid gap-2 sm:grid-cols-2')}
        onSubmit={(e) => {
          e.preventDefault()
          const code = typeCode.trim().toUpperCase()
          const name = typeName.trim()
          const sizes = parseSizeScale(sizeText)
          if (
            !/^[A-Z0-9]{2,12}$/.test(code) ||
            name.length < 2 ||
            !parentCode ||
            sizeScaleError(sizes, sizeKind, vi) !== null
          ) {
            return
          }
          void run(async () => {
            await createCategory({
              code,
              name,
              parent_code: parentCode,
              size_scale: sizes,
              allow_over_capacity: allowsOverCapacity(sizeKind) ? allowOver : false,
            })
            setTypeCode('')
            setTypeName('')
            setSizeText('')
          }, vi ? `Đã tạo loại ${code}.` : `Created type ${code}.`)
        }}
      >
        <p className="text-xs font-medium text-ink sm:col-span-2">
          {vi ? 'Tạo loại (cấp 2)' : 'New type (level 2) — with sizes, used for racks'}
        </p>
        <Select searchable
          label={vi ? 'Nhóm' : 'Parent group'}
          placeholder={vi ? 'Chọn nhóm' : 'Choose group'}
          value={parentCode}
          onChange={setParentCode}
          options={groups
            .filter((row) => row.isActive)
            .map((row) => ({ value: row.code, label: `${row.code} · ${row.name}` }))}
        />
        <Input
label={vi ? 'Mã loại' : 'Type code'}
            placeholder="ATHUN"
            value={typeCode}
            onChange={(e) => setTypeCode(e.target.value.toUpperCase())}
          />
        <Input
label={vi ? 'Tên' : 'Name'}
            placeholder={vi ? 'Áo thun' : 'T-shirt'}
            value={typeName}
            onChange={(e) => setTypeName(e.target.value)}
          />
        <Input
          label={vi ? 'Size' : 'Sizes, comma-separated'}
          placeholder={sizeScalePlaceholder(sizeKind)}
          error={sizeError ?? undefined}
          value={sizeText}
          onChange={(e) => setSizeText(e.target.value.toUpperCase())}
        />
        <Switch
          checked={overLocked ? false : allowOver}
          disabled={overLocked}
          onChange={setAllowOver}
          label={vi ? 'Cho xếp vượt sức chứa' : 'Allow over capacity'}
        />
        <Button
          type="submit"
          className="sm:col-span-2 sm:justify-self-end"
          disabled={
            busy ||
            groups.filter((row) => row.isActive).length === 0 ||
            !parentCode ||
            !/^[A-Z0-9]{2,12}$/.test(typeCode.trim()) ||
            typeName.trim().length < 2 ||
            sizeScaleError(parseSizeScale(sizeText), sizeKind, vi) !== null
          }
        >
          {vi ? 'Tạo loại' : 'Create type'}
        </Button>
      </form>
      </div>

      <Checkbox
        label={vi ? 'Hiện danh mục đã tắt' : 'Show inactive categories'}
        checked={showInactive}
        onChange={(e) => setShowInactive(e.target.checked)}
      />

      {loading ? (
        <p className="text-xs text-ink-muted">{vi ? 'Đang tải danh mục…' : 'Loading categories…'}</p>
      ) : tree.length === 0 ? (
        <EmptyHint
          icon={<Layers className="h-5 w-5" />}
          title={vi ? 'Chưa có danh mục' : 'No categories'}
          body={
            vi
              ? 'Tạo nhóm và loại sản phẩm.'
              : 'Create a group, then a type with sizes, then open the bins tab.'
          }
        />
      ) : (
        <div className="space-y-3">
          {tree.map((group) => (
            <div key={group.code} className="rounded-lg border border-line">
              <CategoryRow
                vi={vi}
                row={group}
                busy={busy}
                sizeKind={sizeKindForGroup(group)}
                editing={editCode === group.code}
                editName={editName}
                editSizes={editSizes}
                editAllowOver={editAllowOver}
                onEditName={setEditName}
                onEditSizes={setEditSizes}
                onEditAllowOver={setEditAllowOver}
                onStartEdit={() => {
                  setEditCode(group.code)
                  setEditName(group.name)
                  setEditSizes(group.sizeScale.join(', '))
                }}
                onCancel={() => setEditCode('')}
                onSave={() => {
                  const name = editName.trim()
                  if (name.length < 2) return
                  void run(async () => {
                    await updateCategory(group.code, { name })
                    setEditCode('')
                  }, vi ? `Đã sửa nhóm ${group.code}.` : `Updated ${group.code}.`)
                }}
                onToggle={() => {
                  void run(
                    async () => {
                      if (group.isActive) await deactivateCategory(group.code)
                      else await reactivateCategory(group.code)
                    },
                    group.isActive
                      ? vi
                        ? `Đã tắt nhóm ${group.code}.`
                        : `Deactivated ${group.code}.`
                      : vi
                        ? `Đã bật lại nhóm ${group.code}.`
                        : `Reactivated ${group.code}.`,
                  )
                }}
              />
              {(group.children ?? []).length > 0 ? (
                <div className="border-t border-line">
                  {(group.children ?? []).map((child) => {
                    const childKind = sizeKindForGroup(group)
                    const childSizes = parseSizeScale(editSizes)
                    const childSizeMessage = sizeScaleError(childSizes, childKind, vi)
                    const childSizeError =
                      editCode === child.code && editSizes.trim() ? childSizeMessage : null
                    return (
                    <CategoryRow
                      key={child.code}
                      vi={vi}
                      row={child}
                      busy={busy}
                      nested
                      sizeKind={childKind}
                      sizeError={childSizeError}
                      sizeInvalid={editCode === child.code && childSizeMessage !== null}
                      editing={editCode === child.code}
                      editName={editName}
                      editSizes={editSizes}
                      editAllowOver={editAllowOver}
                      onEditName={setEditName}
                      onEditSizes={setEditSizes}
                      onEditAllowOver={setEditAllowOver}
                      onStartEdit={() => {
                        setEditCode(child.code)
                        setEditName(child.name)
                        setEditSizes(child.sizeScale.join(', '))
                        setEditAllowOver(allowsOverCapacity(childKind) ? child.allowOverCapacity : false)
                      }}
                      onCancel={() => setEditCode('')}
                      onSave={() => {
                        const name = editName.trim()
                        const sizes = parseSizeScale(editSizes)
                        if (name.length < 2 || sizeScaleError(sizes, childKind, vi) !== null) return
                        void run(async () => {
                          await updateCategory(child.code, {
                            name,
                            size_scale: sizes,
                            allow_over_capacity: allowsOverCapacity(childKind) ? editAllowOver : false,
                          })
                          setEditCode('')
                        }, vi ? `Đã sửa loại ${child.code}.` : `Updated ${child.code}.`)
                      }}
                      onToggle={() => {
                        void run(
                          async () => {
                            if (child.isActive) await deactivateCategory(child.code)
                            else await reactivateCategory(child.code)
                          },
                          child.isActive
                            ? vi
                              ? `Đã tắt loại ${child.code}.`
                              : `Deactivated ${child.code}.`
                            : vi
                              ? `Đã bật lại loại ${child.code}.`
                              : `Reactivated ${child.code}.`,
                        )
                      }}
                    />
                    )
                  })}
                </div>
              ) : null}
            </div>
          ))}
          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={onReadyForBins}>
              {vi ? 'Sang tạo kệ' : 'Done — create racks'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function CategoryRow({
  vi,
  row,
  busy,
  nested = false,
  sizeKind = 'free',
  sizeError = null,
  sizeInvalid = false,
  editing,
  editName,
  editSizes,
  editAllowOver,
  onEditName,
  onEditSizes,
  onEditAllowOver,
  onStartEdit,
  onCancel,
  onSave,
  onToggle,
}: {
  vi: boolean
  row: CategoryRecord
  busy: boolean
  nested?: boolean
  sizeKind?: SizeKind
  sizeError?: string | null
  sizeInvalid?: boolean
  editing: boolean
  editName: string
  editSizes: string
  editAllowOver: boolean
  onEditName: (value: string) => void
  onEditSizes: (value: string) => void
  onEditAllowOver: (value: boolean) => void
  onStartEdit: () => void
  onCancel: () => void
  onSave: () => void
  onToggle: () => void
}) {
  const overLocked = row.level === 2 && !allowsOverCapacity(sizeKind)
  return (
    <div className={cn('flex flex-wrap items-center gap-2 px-3 py-2', nested ? 'bg-surface-alt pl-6' : '')}>
      <div className="min-w-40 flex-1">
        <p className="text-sm font-medium text-ink">
          {row.code}
          <span className="ml-2 text-xs font-normal text-ink-muted">
            {row.level === 1 ? (vi ? 'Nhóm' : 'Group') : vi ? 'Loại' : 'Type'}
            {row.isActive ? '' : vi ? ' · Tắt' : ' · Off'}
          </span>
          {row.level === 1 && !allowsOverCapacity(sizeKind) ? (
            <Badge tone="warning" className="ml-2">{vi ? 'Hàng cứng' : 'Rigid'}</Badge>
          ) : null}
        </p>
        {editing ? (
          <div className="mt-1 flex flex-wrap gap-2">
            <Input controlSize="sm" className="w-40" value={editName} onChange={(e) => onEditName(e.target.value)} />
            {row.level === 2 ? (
              <>
                <Input
                  controlSize="sm"
                  className="w-56"
                  value={editSizes}
                  placeholder={sizeScalePlaceholder(sizeKind)}
                  error={sizeError ?? undefined}
                  onChange={(e) => onEditSizes(e.target.value.toUpperCase())}
                />
                <Switch
                  checked={overLocked ? false : editAllowOver}
                  disabled={overLocked}
                  onChange={onEditAllowOver}
                  label={vi ? 'Cho xếp vượt sức chứa' : 'Allow over capacity'}
                />
              </>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-ink-muted">
            {row.name}
            {row.level === 2 ? ` · ${row.sizeScale.join(', ') || '—'}` : ''}
          </p>
        )}
      </div>
      {editing ? (
        <>
          <Button variant="secondary" size="sm" disabled={busy || sizeInvalid} onClick={onSave}>
            {vi ? 'Lưu' : 'Save'}
          </Button>
          <Button variant="secondary" size="sm" onClick={onCancel}>
            {vi ? 'Huỷ' : 'Cancel'}
          </Button>
        </>
      ) : (
        <Button variant="secondary" size="sm" disabled={busy} onClick={onStartEdit}>
          {vi ? 'Sửa' : 'Edit'}
        </Button>
      )}
      <Button
        variant="secondary" size="sm" className={row.isActive ? rowOffClass : undefined}
        disabled={busy}
        onClick={onToggle}
      >
        {row.isActive ? (vi ? 'Tắt' : 'Off') : vi ? 'Bật lại' : 'Turn on'}
      </Button>
    </div>
  )
}

function BinsTab({
  vi,
  api,
  onGenerated,
  onNotice,
  onOpenCategories,
  draft,
}: {
  vi: boolean
  api: Api
  /** Cần thêm chỗ ở khu này: điền sẵn form, Admin chỉ kiểm lại rồi bấm tạo. */
  draft: SpaceDraft | null
  onGenerated: (created: number) => void
  onNotice: (message: string, tone?: NoticeTone) => void
  onOpenCategories: () => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [rackAisle, setRackAisle] = useState(draft?.aisle && RACK_AISLES.includes(draft.aisle) ? draft.aisle : 'D1')
  const [rackSide, setRackSide] = useState<'T' | 'P'>(draft ? (draft.side ?? 'T') : 'P')
  const [rackBay, setRackBay] = useState(draft?.bay ?? 1)
  const [rackCells, setRackCells] = useState(draft ? FULL_TIER_CELLS : 3)
  // Kệ mới cùng khu thường cùng sức chứa: lấy mức của các ô cùng loại đang có.
  const [rackCapacity, setRackCapacity] = useState(() => {
    const like = draft ? api.bins.find((bin) => bin.capacity !== null && bin.designated?.categoryCode === draft.category) : undefined
    return like?.capacity && like.capacity <= PICK_BIN_MAX_CAPACITY ? String(like.capacity) : ''
  })
  const [rackCategory, setRackCategory] = useState(draft?.category ?? '')
  const [tierSizes, setTierSizes] = useState<string[]>([draft?.size ?? ''])
  const [formKind, setFormKind] = useState<'rack' | 'cells'>(draft?.kind === 'cells' ? 'cells' : 'rack')
  const [colors, setColors] = useState<ColorRecord[]>([])
  const [cellColors, setCellColors] = useState<string[]>(() => Array.from({ length: draft ? FULL_TIER_CELLS : 3 }, () => ''))
  const [binGhosts, setBinGhosts] = useState<
    Array<{ bin: BinLocationRecord; index: number }>
  >([])
  const [editBin, setEditBin] = useState<BinLocationRecord | null>(null)
  const [editCapacity, setEditCapacity] = useState('')
  const [editCategory, setEditCategory] = useState('')
  const [editSize, setEditSize] = useState('')
  const [editColor, setEditColor] = useState('')
  const editMaxCapacity =
    api.zones.find((zone) => zone.id === editBin?.zoneId)?.zoneType === 'reserve'
      ? RESERVE_BIN_MAX_CAPACITY
      : PICK_BIN_MAX_CAPACITY
  const [occupancyFilter, setOccupancyFilter] = useState<'all' | BinOccupancy | 'no_capacity'>('all')
  const onlyNoCapacity = occupancyFilter === 'no_capacity'
  const noCapacityInWarehouse = api.allBins.filter((bin) => bin.capacity === null && bin.isActive).length

  useEffect(() => {
    let cancelled = false
    void listCategories()
      .then((rows) => {
        if (!cancelled) setCategories(rows)
      })
      .catch(() => {
        if (!cancelled) setCategories([])
      })
    void listColors()
      .then((rows) => {
        if (!cancelled) setColors(rows.filter((row) => row.isActive))
      })
      .catch(() => {
        if (!cancelled) setColors([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  const level2Categories = useMemo(
    () =>
      categories.flatMap((root) =>
        (root.children ?? []).filter(
          (child) => child.isActive && child.level === 2 && child.sizeScale.length > 0,
        ),
      ),
    [categories],
  )
  const selectedCategory = level2Categories.find((row) => row.code === rackCategory)
  const sizeScale = selectedCategory?.sizeScale ?? []
  const tiersReady =
    Boolean(selectedCategory) &&
    tierSizes.length >= 1 &&
    tierSizes.length <= 9 &&
    tierSizes.every((size) => sizeScale.includes(size))

  /** Gộp assignment đã tải theo ô — 1 ô có thể chứa nhiều SKU. */
  const assignmentByBinId = useMemo(() => {
    const map = new Map<
      string,
      { sku: string; otherSku: string | null; quantityOnHand: number; extra: number }
    >()
    for (const row of api.assignments) {
      if (!row.binLocationId) continue
      const current = map.get(row.binLocationId)
      if (!current) {
        const label = stockSkuLabel(row)
        map.set(row.binLocationId, {
          sku: label.primary,
          otherSku: label.secondary,
          quantityOnHand: row.quantityOnHand,
          extra: 0,
        })
      } else {
        current.quantityOnHand += row.quantityOnHand
        current.extra += 1
      }
    }
    return map
  }, [api.assignments])

  const binRows = useMemo(() => {
    const list = [...api.bins]
    const pending = [...binGhosts].sort((a, b) => b.index - a.index)
    for (const ghost of pending) {
      if (list.some((bin) => bin.id === ghost.bin.id)) continue
      list.splice(Math.min(ghost.index, list.length), 0, ghost.bin)
    }
    return list
  }, [api.bins, binGhosts])

  const [binPage, setBinPage] = useState(1)
  const [binQuery, setBinQuery] = useState('')
  const allVisibleBins = useMemo(
    () =>
      binRows.filter((bin) => {
        if (occupancyFilter === 'no_capacity' && bin.capacity !== null) return false
        if (occupancyFilter !== 'all' && occupancyFilter !== 'no_capacity') {
          const stock = assignmentByBinId.get(bin.id)
          if (resolveBinOccupancy(bin, stock?.quantityOnHand ?? 0) !== occupancyFilter) return false
        }
        const needle = binQuery.trim().toLowerCase()
        if (!needle) return true
        const stock = assignmentByBinId.get(bin.id)
        const hay = [
          bin.binCode,
          stock?.sku ?? '',
          stock?.otherSku ?? '',
          bin.designated?.categoryCode ?? '',
          bin.designated?.size ?? '',
          bin.designated?.colorCode ?? '',
        ]
          .join(' ')
          .toLowerCase()
        return hay.includes(needle)
      }),
    [binRows, occupancyFilter, assignmentByBinId, binQuery],
  )
  const binPaged = pageSlice(allVisibleBins, binPage, BIN_PAGE_SIZE)
  const visibleBins = binPaged.rows

  const rackGroups = useMemo(() => {
    const racks = new Map<
      string,
      { aisle: string; side: 'T' | 'P' | null; bay: number; count: number }
    >()
    const aisles = new Map<string, number>()
    for (const bin of api.bins) {
      aisles.set(bin.aisle, (aisles.get(bin.aisle) ?? 0) + 1)
      const key = `${bin.aisle}|${bin.side ?? ''}|${bin.rack}`
      const current = racks.get(key)
      if (current) current.count += 1
      else {
        racks.set(key, {
          aisle: bin.aisle,
          side: bin.side,
          bay: bin.rack,
          count: 1,
        })
      }
    }
    return {
      racks: [...racks.values()],
      aisles: [...aisles.entries()].map(([aisle, count]) => ({ aisle, count })),
    }
  }, [api.bins])

  function rememberBinOff(bin: BinLocationRecord, index: number) {
    if (api.showInactive) return
    setBinGhosts((prev) => [
      ...prev.filter((ghost) => ghost.bin.id !== bin.id),
      { bin: { ...bin, isActive: false }, index },
    ])
  }

  async function toggleBin(bin: BinLocationRecord, index: number) {
    if (bin.isActive) {
      rememberBinOff(bin, index)
      try {
        await api.setBinActive(bin.id, false)
        onNotice(vi ? `Đã tắt kệ ${bin.binCode}` : `Deactivated bin ${bin.binCode}`)
        window.setTimeout(() => {
          setBinGhosts((prev) => prev.filter((ghost) => ghost.bin.id !== bin.id))
        }, 2800)
      } catch {
        setBinGhosts((prev) => prev.filter((ghost) => ghost.bin.id !== bin.id))
      }
      return
    }
    setBinGhosts((prev) => prev.filter((ghost) => ghost.bin.id !== bin.id))
    await api.setBinActive(bin.id, true)
    onNotice(vi ? `Đã bật lại kệ ${bin.binCode}` : `Reactivated bin ${bin.binCode}`)
  }

  if (api.zones.length === 0 && api.allBins.length === 0) {
    return (
      <EmptyHint
        icon={<Boxes className="h-5 w-5" />}
        title={vi ? 'Cần tạo khu trước' : 'Create a zone first'}
        body={
          vi
            ? 'Sinh kệ theo dãy phải gắn vào 1 khu cụ thể'
            : 'Bulk bin generation is always scoped to one zone.'
        }
      />
    )
  }

  return (
    <div className="space-y-4">
      {!api.selectedZone ? (
        <p className="text-xs text-ink-muted">
          {vi ? 'Chọn một khu ở bảng trên để tạo kệ.' : 'Pick a zone above to create racks.'}
        </p>
      ) : (
      <div className={cn(formCardClass, 'space-y-4')}>
      <Tabs value={formKind} onValueChange={(next) => setFormKind(next === 'cells' ? 'cells' : 'rack')}>
        <TabsList variant="segmented" aria-label={vi ? 'Cách thêm ô' : 'How to add bins'}>
          <TabsTrigger value="rack">{vi ? 'Tạo kệ mới' : 'New rack'}</TabsTrigger>
          <TabsTrigger value="cells">{vi ? 'Thêm ô vào kệ' : 'Add bins to a rack'}</TabsTrigger>
        </TabsList>
      </Tabs>
      {formKind === 'cells' ? (
        <AddCellsForm
          vi={vi}
          zoneCode={api.selectedZone.zoneCode}
          bins={api.bins}
          categories={level2Categories}
          colors={colors}
          draft={draft}
          busy={api.mutating}
          onSubmit={(input) => api.addRackCells(input).then(onGenerated, () => undefined)}
        />
      ) : (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          const cellCount = Math.trunc(rackCells)
          if (!selectedCategory || !tiersReady || cellCount < 1 || cellCount > 9) return
          const tiers = tierSizes.map((size, index) => ({ tier: index + 1, size }))
          const chosenColors = cellColors.slice(0, cellCount)
          const colorsReady =
            chosenColors.length === cellCount && chosenColors.every((value) => value.length > 0)
          void api
            .createRack({
              aisle: rackAisle.trim(),
              side: rackSide,
              bay: rackBay,
              category_code: selectedCategory.code,
              tiers,
              cells_per_tier: cellCount,
              capacity_per_cell: Number(rackCapacity),
              ...(colorsReady ? { cell_colors: chosenColors } : {}),
            })
            .then((created) => onGenerated(created))
            .catch((err: unknown) => {
              api.setError(formatApiError(err) || (vi ? 'Không tạo được kệ.' : 'Could not create the rack.'))
            })
        }}
      >
        <div className="grid gap-2 sm:grid-cols-[90px_130px_90px_minmax(0,1fr)]">
        <Select
            label={vi ? 'Dãy' : 'Aisle'}
            value={rackAisle}
            onChange={setRackAisle}
            options={RACK_AISLES.map((aisle) => ({ value: aisle, label: aisle }))}
          />
        <Select
            label={vi ? 'Bên' : 'Side'}
            value={rackSide}
            onChange={(value) => setRackSide(value === 'T' ? 'T' : 'P')}
            options={[
              { value: 'T', label: vi ? 'Trái (T)' : 'Left (T)' },
              { value: 'P', label: vi ? 'Phải (P)' : 'Right (P)' },
            ]}
          />
        <Select
            label={vi ? 'Số kệ' : 'Bay'}
            hint={vi ? 'Mỗi bên dãy tối đa 5 kệ.' : 'Up to 5 racks per side.'}
            value={String(rackBay)}
            onChange={(value) => setRackBay(Number(value))}
            options={RACK_BAYS.map((bay) => ({ value: String(bay), label: String(bay) }))}
          />
        <div className="space-y-1">
            <span className="block text-sm font-medium text-ink">{vi ? 'Loại hàng' : 'Product type'}</span>
            {level2Categories.length === 0 ? (
              <div className="flex h-9 items-center gap-2">
                <span className="text-xs text-ink-muted">
                  {vi ? 'Chưa có loại hàng.' : 'No product type yet.'}
                </span>
                <Button variant="secondary" size="sm" onClick={onOpenCategories}>
                  {vi ? 'Tạo danh mục' : 'Create categories'}
                </Button>
              </div>
            ) : (
              <Select searchable
                aria-label={vi ? 'Loại hàng' : 'Product type'}
                placeholder={vi ? 'Chọn loại' : 'Choose type'}
                value={rackCategory}
                onChange={(value) => {
                  setRackCategory(value)
                  setTierSizes([''])
                }}
                options={level2Categories.map((row) => ({
                  value: row.code,
                  label: `${row.code} · ${row.name} (${row.sizeScale.join(', ')})`,
                }))}
              />
            )}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
          <div className="space-y-2">
            <p className="text-xs text-ink-muted">
              {vi ? 'Size theo tầng (tầng 1 sát sàn)' : 'Size per tier (tier 1 at floor)'}
            </p>
            {selectedCategory ? (
              <>
                {tierSizes.map((size, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <span className="w-14 shrink-0 text-xs text-ink">
                      {vi ? `Tầng ${index + 1}` : `Tier ${index + 1}`}
                    </span>
                    <Select
                      aria-label={vi ? `Size tầng ${index + 1}` : `Tier ${index + 1} size`}
                      placeholder={vi ? 'Chọn size' : 'Choose size'}
                      value={size}
                      onChange={(value) => {
                        const next = [...tierSizes]
                        next[index] = value
                        setTierSizes(next)
                      }}
                      options={sizeScale.map((option) => ({ value: option, label: option }))}
                    />
                    <Button
                      variant="secondary" size="sm" className={tierSizes.length > 1 ? '' : 'invisible'}
                      onClick={() => setTierSizes(tierSizes.filter((_, item) => item !== index))}
                    >
                      {vi ? 'Bỏ' : 'Remove'}
                    </Button>
                  </div>
                ))}
                <Button
                  variant="secondary" size="sm"
                  disabled={tierSizes.length >= 9}
                  onClick={() => setTierSizes([...tierSizes, ''])}
                >
                  <Plus />
                  {vi ? 'Thêm tầng' : 'Add tier'}
                </Button>
              </>
            ) : (
              <p className="text-xs text-ink-tertiary">
                {vi ? 'Chọn loại hàng trước.' : 'Choose a product type first.'}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
              <CountInput
label={vi ? 'Số ô mỗi tầng' : 'Cells per tier'}
                  max={9}
                  value={rackCells}
                  onChange={(e) => {
                    const count = Math.max(1, Math.min(9, Math.trunc(Number(e.target.value)) || 1))
                    setRackCells(count)
                    setCellColors((prev) => {
                      const next = prev.slice(0, count)
                      while (next.length < count) next.push('')
                      return next
                    })
                  }}
          />
        <CountInput
label={vi ? 'Sức chứa mỗi ô' : 'Capacity per cell'}
            max={PICK_BIN_MAX_CAPACITY}
            required
                  placeholder={`1 – ${PICK_BIN_MAX_CAPACITY}`}
                  hint={
                    vi
                      ? `Tối đa ${PICK_BIN_MAX_CAPACITY}. Hàng dư tự vào Khu lưu trữ.`
                      : `Up to ${PICK_BIN_MAX_CAPACITY}. Overflow goes to storage.`
                  }
                  error={
                    rackCapacity.trim() !== '' && !capacityInRange(rackCapacity, PICK_BIN_MAX_CAPACITY)
                      ? vi
                        ? `Từ 1 đến ${PICK_BIN_MAX_CAPACITY}.`
                        : `1 to ${PICK_BIN_MAX_CAPACITY}.`
                      : undefined
                  }
                  value={rackCapacity}
                  onChange={(e) => setRackCapacity(e.target.value)}
          />
            </div>
            {colors.length > 0 ? (
              <>
                <p className="text-xs text-ink-muted">
                  {vi ? 'Màu từng ô (tuỳ chọn, phải chọn đủ mọi ô)' : 'Cell colors (optional, all or none)'}
                </p>
                <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2">
                  {cellColors.map((value, index) => (
                    <Select
                      key={index}
                      aria-label={vi ? `Màu ô ${index + 1}` : `Cell ${index + 1} color`}
                      value={value}
                      onChange={(selected) => {
                        const next = [...cellColors]
                        next[index] = selected
                        setCellColors(next)
                      }}
                      options={[
                        { value: '', label: vi ? `Ô ${index + 1}: —` : `Cell ${index + 1}: —` },
                        ...colors.map((row) => ({
                          value: row.code,
                          label: `${vi ? 'Ô' : 'Cell'} ${index + 1}: ${row.code}`,
                        })),
                      ]}
                    />
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="text-xs text-ink-muted">
            {vi ? 'Mã ô đầu tiên: ' : 'First bin code: '}
            <span className="font-mono text-ink">
              {api.selectedZone.zoneCode}-{rackAisle || 'D?'}-{rackSide}
              {String(Math.max(1, Math.trunc(rackBay) || 1)).padStart(2, '0')}-T01-1
            </span>
          </p>
        <Button
          type="submit"
            disabled={
              api.mutating ||
              !RACK_AISLES.includes(rackAisle) ||
              !RACK_BAYS.includes(rackBay) ||
              rackCells < 1 ||
              rackCells > 9 ||
              !tiersReady ||
              !capacityInRange(rackCapacity, PICK_BIN_MAX_CAPACITY)
            }
          >
            {vi ? 'Tạo kệ' : 'Create rack'}
        </Button>
        </div>
      </form>
      )}
      </div>
      )}

      {rackGroups.racks.length > 0 ? (
        <div className="space-y-2 rounded-lg border border-line bg-surface-alt p-3">
          <p className="text-xs text-ink-muted">
            {vi
              ? 'Xoá hẳn chỉ khi cả kệ hoặc cả dãy chưa từng nhập–xuất. Một ô đã dùng thì cả cụm được giữ.'
              : 'Permanent delete only works when the whole rack or aisle was never used.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {rackGroups.aisles.map((aisle) => (
              <Button
                key={`aisle-${aisle.aisle}`}
                variant="secondary" size="sm" className={rowOffClass}
                disabled={api.mutating}
                onClick={async () => {
                  const ok = await confirm({
  title: vi ? 'Xoá hẳn dãy' : 'Delete aisle',
  message: vi
                      ? `Xoá hẳn dãy ${aisle.aisle} (${aisle.count} ô)? Không hoàn tác. Một ô đã dùng thì cả dãy được giữ.`
                      : `Permanently delete aisle ${aisle.aisle}? One used bin keeps the whole aisle.`,
  confirmLabel: vi ? 'Xoá hẳn' : 'Delete',
  cancelLabel: vi ? 'Hủy' : 'Cancel',
  danger: true,
})
                  if (!ok) return
                  void api
                    .purgeRack({ aisle: aisle.aisle })
                    .then((result) => {
                      onNotice(purgeDoneMessage(result, vi))
                    })
                    .catch(() => undefined)
                }}
              >
                {vi ? `Xoá dãy ${aisle.aisle}` : `Delete aisle ${aisle.aisle}`}
              </Button>
            ))}
            {rackGroups.racks.map((rack) => {
              const label = rack.side
                ? `${rack.aisle}-${rack.side}${String(rack.bay).padStart(2, '0')}`
                : `${rack.aisle}-${String(rack.bay).padStart(2, '0')}`
              return (
                <Button
                  key={`rack-${label}`}
                  variant="secondary" size="sm" className={rowOffClass}
                  disabled={api.mutating}
                  onClick={async () => {
                    const ok = await confirm({
  title: vi ? 'Xoá hẳn kệ' : 'Delete rack',
  message: vi
                        ? `Xoá hẳn kệ ${label} (${rack.count} ô)? Không hoàn tác. Một ô đã dùng thì cả kệ được giữ.`
                        : `Permanently delete rack ${label}? One used bin keeps the whole rack.`,
  confirmLabel: vi ? 'Xoá hẳn' : 'Delete',
  cancelLabel: vi ? 'Hủy' : 'Cancel',
  danger: true,
})
                    if (!ok) return
                    void api
                      .purgeRack({
                        aisle: rack.aisle,
                        side: rack.side ?? undefined,
                        bay: rack.bay,
                      })
                      .then((result) => {
                        onNotice(purgeDoneMessage(result, vi))
                      })
                      .catch(() => undefined)
                  }}
                >
                  {vi ? `Xoá kệ ${label}` : `Delete rack ${label}`}
                </Button>
              )
            })}
          </div>
        </div>
      ) : null}

      <div className="w-full min-w-52 sm:max-w-sm">
        <Input
          aria-label={
            api.selectedZone
              ? vi
                ? `Tìm kệ trong khu ${api.selectedZone.zoneCode}`
                : `Search racks in zone ${api.selectedZone.zoneCode}`
              : vi
                ? 'Tìm kệ'
                : 'Search racks'
          }
          placeholder={vi ? 'Tìm mã kệ hoặc SKU…' : 'Search bin code or SKU…'}
          prefix={<Search aria-hidden className="size-4" />}
          value={binQuery}
          onChange={(e) => {
            setBinQuery(e.target.value)
            setBinPage(1)
          }}
        />
      </div>

      {binRows.length === 0 ? (
        <EmptyHint
          icon={<MapPin className="h-5 w-5" />}
          title={vi ? 'Khu này chưa có kệ' : 'This zone has no bins'}
          body={
            vi
              ? 'Chọn khu rồi điền thông tin và bấm Tạo kệ'
              : 'Select a zone, fill aisle / rack / level, then Generate. The list stays after reload.'
          }
        />
      ) : (
        <div className="space-y-3">
          {editBin ? (
            <form
              className="grid items-start gap-2 rounded-lg border border-line bg-surface-alt p-3 sm:grid-cols-5"
              onSubmit={(e) => {
                e.preventDefault()
                if (!capacityInRange(editCapacity, editMaxCapacity)) return
                void api
                  .updateBin(editBin.id, {
                    capacity: Number(editCapacity),
                    ...(editCategory
                      ? { designated_category_code: editCategory }
                      : {}),
                    ...(editSize ? { designated_size: editSize } : {}),
                    designated_color_code: editColor || null,
                  })
                  .then(() => {
                    onNotice(
                      vi
                        ? `Đã sửa ô ${editBin.binCode}. Mã ô không đổi.`
                        : `Updated ${editBin.binCode}. The code stays the same.`,
                    )
                    setEditBin(null)
                  })
                  .catch(() => undefined)
              }}
            >
              <p className="text-sm font-semibold text-ink sm:col-span-5">
                {vi ? `Sửa ô ${editBin.binCode}` : `Edit bin ${editBin.binCode}`}
              </p>
              <CountInput
                max={editMaxCapacity}
                required
                label={vi ? 'Sức chứa' : 'Capacity'}
                hint={vi ? `Tối đa ${editMaxCapacity}.` : `Up to ${editMaxCapacity}.`}
                error={
                  editCapacity.trim() !== '' && !capacityInRange(editCapacity, editMaxCapacity)
                    ? vi
                      ? `Từ 1 đến ${editMaxCapacity}.`
                      : `1 to ${editMaxCapacity}.`
                    : undefined
                }
                value={editCapacity}
                onChange={(e) => setEditCapacity(e.target.value)}
              />
              <Select
                label={vi ? 'Danh mục' : 'Category'}
                value={editCategory}
                onChange={setEditCategory}
                options={[
                  { value: '', label: vi ? 'Giữ nguyên' : 'Keep' },
                  ...categories
                    .filter((row) => row.level === 2 && row.isActive)
                    .map((row) => ({ value: row.code, label: row.code })),
                ]}
              />
              <Input
                label="Size"
                value={editSize}
                onChange={(e) => setEditSize(e.target.value)}
              />
              <Select
                label={vi ? 'Màu' : 'Color'}
                value={editColor}
                onChange={setEditColor}
                options={[
                  { value: '', label: vi ? 'Không đăng ký' : 'None' },
                  ...colors.filter((row) => row.isActive).map((row) => ({ value: row.code, label: row.code })),
                ]}
              />
              <Button type="submit" className="self-end" disabled={api.mutating}>
                {vi ? 'Lưu ô' : 'Save bin'}
              </Button>
            </form>
          ) : null}
        <div className="flex flex-wrap gap-1">
          {(
            [
              ['all', vi ? 'Tất cả' : 'All'],
              ['empty', vi ? 'Ô trống' : 'Empty'],
              ['in_use', vi ? 'Đang chứa' : 'In use'],
              ['full', vi ? 'Đầy' : 'Full'],
              ['no_capacity', vi ? 'Chưa có sức chứa' : 'No capacity'],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={occupancyFilter === id ? 'primary' : 'secondary'}
              aria-pressed={occupancyFilter === id}
              onClick={() => {
                setOccupancyFilter(id)
                setBinPage(1)
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        {noCapacityInWarehouse > 0 ? (
          <p className="text-xs text-warning">
            {vi
              ? `Cả kho còn ${noCapacityInWarehouse} ô chưa có sức chứa; các ô này không nhận hàng được cho tới khi điền.`
              : `${noCapacityInWarehouse} bins have no capacity and cannot receive stock.`}
          </p>
        ) : null}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{vi ? 'Mã kệ' : 'Bin code'}</TableHead>
              <TableHead>{vi ? 'Đăng ký' : 'Designation'}</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead className="whitespace-nowrap">{vi ? 'Tồn / chứa' : 'Qty / cap.'}</TableHead>
              <TableHead>{vi ? 'Tình trạng' : 'Occupancy'}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleBins.map((bin) => {
              const stock = assignmentByBinId.get(bin.id)
              const occupancy = resolveBinOccupancy(bin, stock?.quantityOnHand ?? 0)
              const [occVi, occEn] = OCCUPANCY_LABEL[occupancy]
              const qty = bin.quantityOnHandTotal ?? stock?.quantityOnHand ?? 0
              const justOff = binGhosts.some((ghost) => ghost.bin.id === bin.id)
              return (
              <TableRow
                key={bin.id}
                  className={justOff ? 'bg-warning-soft' : undefined}
                >
                  <TableCell className="whitespace-nowrap font-medium text-ink">
                    {bin.binCode}
                    {justOff ? (
                      <span className="ml-1 text-xs font-medium text-warning">
                        {vi ? 'vừa tắt' : 'just off'}
                      </span>
                    ) : !bin.isActive ? (
                      <span className="ml-1 text-xs text-ink-muted">
                        {vi ? 'tắt' : 'off'}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-ink-muted">
                    {bin.layoutVersion === 2
                      ? `${bin.designated?.categoryCode ?? '—'} · ${bin.designated?.size ?? '—'} · ${bin.designated?.colorCode ?? '—'}`
                      : vi
                        ? 'Kệ cũ'
                        : 'Legacy'}
                  </TableCell>
                  <TableCell>
                    {stock ? (
                      <span className="whitespace-nowrap font-medium text-ink">
                        {stock.sku}
                        {stock.extra > 0 ? ` +${stock.extra}` : ''}
                        {stock.otherSku ? (
                          <span className="block text-xs font-normal text-ink-muted">
                            {vi ? 'SKU sàn' : 'Marketplace SKU'} {stock.otherSku}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-ink-muted">
                        {vi ? 'Chưa gán' : 'Unassigned'}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="whitespace-nowrap tabular-nums text-ink">
                      {qty} / {bin.capacity ?? '—'}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge tone={occupancyTone(occupancy)}>{vi ? occVi : occEn}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Pencil aria-hidden />}
                        onClick={(e) => {
                          e.stopPropagation()
                          setEditBin(bin)
                          setEditCapacity(bin.capacity == null ? '' : String(bin.capacity))
                          setEditCategory(bin.designated?.categoryCode ?? '')
                          setEditSize(bin.designated?.size ?? '')
                          setEditColor(bin.designated?.colorCode ?? '')
                        }}
                      >
                        {vi ? 'Sửa' : 'Edit'}
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="secondary"
                            size="sm"
                            iconOnly
                            aria-label={vi ? `Thêm thao tác cho ô ${bin.binCode}` : `More actions for bin ${bin.binCode}`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreHorizontal aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-44">
                          <DropdownMenuItem
                            onSelect={() => void toggleBin(bin, binRows.findIndex((row) => row.id === bin.id))}
                          >
                            <Power aria-hidden />
                            {bin.isActive ? (vi ? 'Tắt ô' : 'Turn off') : vi ? 'Bật lại ô' : 'Turn on'}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              const warehouseId = api.selectedWarehouse?.id
                              if (!warehouseId) return
                              void openWarehouseDocument(
                                binLabelsDocumentPath(warehouseId, { binId: bin.id }),
                              ).catch((err: unknown) => api.setError(formatApiError(err)))
                            }}
                          >
                            <Printer aria-hidden />
                            {vi ? 'In lại tem' : 'Reprint label'}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            destructive
                            disabled={api.mutating}
                            onSelect={async () => {
                              const ok = await confirm({
                                title: vi ? 'Xoá hẳn ô' : 'Delete bin',
                                message: vi
                                  ? `Xoá hẳn ô ${bin.binCode}? Không hoàn tác. Chỉ khi ô chưa từng nhập–xuất. Nếu đã dùng, hãy tắt ô.`
                                  : `Permanently delete bin ${bin.binCode}? This cannot be undone.`,
                                confirmLabel: vi ? 'Xoá hẳn' : 'Delete',
                                cancelLabel: vi ? 'Hủy' : 'Cancel',
                                danger: true,
                              })
                              if (!ok) return
                              void api
                                .purgeBin(bin.id)
                                .then((result) => {
                                  onNotice(purgeDoneMessage(result, vi))
                                })
                                .catch(() => undefined)
                            }}
                          >
                            <Trash2 aria-hidden />
                            {vi ? 'Xoá hẳn' : 'Delete'}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
              </TableRow>
              )
            })}
            {allVisibleBins.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-6 text-center text-sm text-ink-muted">
                  {onlyNoCapacity
                    ? vi
                      ? 'Mọi ô đã có sức chứa.'
                      : 'Every bin has a capacity.'
                    : vi
                      ? 'Không có ô nào khớp bộ lọc.'
                      : 'No bins match this filter.'}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
        {allVisibleBins.length > BIN_PAGE_SIZE ? (
          <Pagination
            rangeStart={binPaged.start + 1}
            rangeEnd={binPaged.end}
            total={allVisibleBins.length}
            page={binPaged.current}
            totalPages={binPaged.totalPages}
            onPageChange={setBinPage}
            locale={vi ? 'vi' : 'en'}
          />
        ) : null}
        </div>
      )}
      {confirmDialog}
    </div>
  )
}

function AssignTab({
  vi,
  api,
  binId,
  onBinIdChange,
  sku,
  onSkuChange: setSku,
  openPicker,
  onPickerClosed,
  onAddSpace,
  onAssigned,
}: {
  vi: boolean
  api: Api
  binId: string
  onBinIdChange: (id: string) => void
  sku: UnassignedSku | null
  onSkuChange: (sku: UnassignedSku | null) => void
  /** Vừa thêm ô xong: mở sẵn khung chọn ô để gán tiếp. */
  openPicker: boolean
  onPickerClosed: () => void
  onAddSpace: (advice: SpaceAdvice, sku: BinPickSku | null) => void
  onAssigned: () => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const catalog = usePickCatalog()
  const [skuQuery, setSkuQuery] = useState('')
  const [suggestCategory, setSuggestCategory] = useState('')
  const [suggestSize, setSuggestSize] = useState('')
  const [suggestColor, setSuggestColor] = useState('')
  const [suggestions, setSuggestions] = useState<
    Array<{ binId: string; binCode: string; match: string }>
  >([])
  const [suggestError, setSuggestError] = useState<string | null>(null)
  const { reloadUnassigned } = api

  // SKU mới thêm ở trang khác (website, đồng bộ sàn) phải hiện mà không cần bấm Tải lại.
  useEffect(() => {
    void reloadUnassigned()
    const refresh = () => {
      if (document.visibilityState === 'visible') void reloadUnassigned()
    }
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [reloadUnassigned])

  const filteredUnassigned = useMemo(() => {
    const query = skuQuery.trim().toLowerCase()
    if (!query) return api.unassigned
    return api.unassigned.filter((row) => {
      const haystack = `${row.seller_sku} ${row.shop_id} ${platformName(row.platform)}`.toLowerCase()
      return haystack.includes(query)
    })
  }, [api.unassigned, skuQuery])

  async function submit(force = false, confirmOtherBin = false) {
    if (!sku || !binId) return
    try {
      await api.assignSku({
        platform: sku.platform,
        shop_id: sku.shop_id,
        seller_sku: sku.seller_sku,
        bin_location_id: binId,
        force,
        confirm_other_bin: confirmOtherBin || undefined,
      })
      setSku(null)
      // Giữ ô cũ thì mã kế tiếp dễ bị gán trùng vào ô vừa rồi.
      onBinIdChange('')
      onAssigned()
    } catch (err: unknown) {
      if (reportPlacementBlock(err, vi, api.setError)) {
        return
      }
      if (!force && getApiErrorCode(err) === 'WH_BIN_OVER_CAPACITY') {
        api.setError(null)
        const ok = await confirm({
  title: vi ? 'Ô vượt sức chứa' : 'Bin over capacity',
  message: `${formatApiError(err)} ${vi ? 'Vẫn xếp vào ô này?' : 'Assign anyway?'}`,
  confirmLabel: vi ? 'Vẫn xếp' : 'Assign anyway',
  cancelLabel: vi ? 'Hủy' : 'Cancel',
})
        if (ok) await submit(true, confirmOtherBin)
        return
      }
      if (!confirmOtherBin && getApiErrorCode(err) === 'WH_SKU_IN_OTHER_BIN') {
        api.setError(null)
        const codes = [
          ...getApiErrorDetailList(err, 'binCodes'),
          ...getApiErrorDetailList(err, 'bin_codes'),
        ]
        const listed = codes.length > 0 ? ` (${codes.join(', ')})` : ''
        const ok = await confirm({
  title: vi ? 'SKU đã nằm ở ô khác' : 'SKU already in another bin',
  message: `${formatApiError(err)} ${
            vi
              ? `SKU đã ở ô khác${listed}. Vẫn gán vào ô này?`
              : `SKU is in another bin${listed}. Assign here anyway?`
          }`,
  confirmLabel: vi ? 'Vẫn gán' : 'Assign anyway',
  cancelLabel: vi ? 'Hủy' : 'Cancel',
})
        if (ok) await submit(force, true)
      }
    }
  }

  return (
    <div className="space-y-4">
      {api.unassigned.length > 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {vi
            ? `${api.unassigned.length} SKU trong catalog chưa có ô trong kho này (mỗi kho gán riêng).`
            : `${api.unassigned.length} catalog SKUs have no bin in this warehouse (each warehouse is separate).`}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-xs text-success">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {vi ? 'Mọi SKU trong catalog đã có ô trong kho này.' : 'Every catalog SKU has a bin in this warehouse.'}
        </div>
      )}

      <form
        className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!suggestCategory.trim() || !api.selectedWarehouse) return
          void suggestBins(api.selectedWarehouse.id, {
            category_code: suggestCategory.trim().toUpperCase(),
            size: suggestSize.trim().toUpperCase() || undefined,
            color_code: suggestColor.trim().toUpperCase() || undefined,
          })
            .then((rows) => {
              setSuggestions(
                rows.map((row) => ({
                  binId: row.bin.id,
                  binCode: row.bin.binCode,
                  match: String(row.matchLevel),
                })),
              )
              setSuggestError(null)
            })
            .catch((err: unknown) => setSuggestError(formatApiError(err)))
        }}
      >
        <Input
          required
          placeholder={vi ? 'Mã danh mục cấp 2' : 'Level-2 category code'}
          value={suggestCategory}
          onChange={(e) => setSuggestCategory(e.target.value.toUpperCase())}
        />
        <Input
          placeholder="Size"
          value={suggestSize}
          onChange={(e) => setSuggestSize(e.target.value.toUpperCase())}
        />
        <Input
          placeholder={vi ? 'Mã màu' : 'Color code'}
          value={suggestColor}
          onChange={(e) => setSuggestColor(e.target.value.toUpperCase())}
        />
        <Button type="submit" variant="secondary">
          {vi ? 'Gợi ý ô' : 'Suggest bins'}
        </Button>
        {suggestError ? (
          <p className="text-xs text-danger sm:col-span-4">{suggestError}</p>
        ) : null}
        {suggestions.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 sm:col-span-4">
            {suggestions.map((row) => (
              <Button
                key={row.binId}
                variant="secondary"
                size="sm"
                onClick={() => onBinIdChange(row.binId)}
              >
                {row.binCode} · {row.match}
              </Button>
            ))}
          </div>
        ) : null}
      </form>

      <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
            <Input
              value={skuQuery}
              onChange={(e) => setSkuQuery(e.target.value)}
              placeholder={vi ? 'Tìm mã SKU, shop hoặc sàn…' : 'Search SKU, shop, or marketplace…'}
              aria-label={vi ? 'Tìm SKU chưa gán kệ' : 'Search unassigned SKUs'}
              disabled={api.unassigned.length === 0}
              className={cn('pl-9', skuQuery ? 'pr-9' : undefined)}
            />
            {skuQuery ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                className="absolute top-1/2 right-0.5 -translate-y-1/2"
                aria-label={vi ? 'Xóa từ khóa' : 'Clear search'}
                onClick={() => setSkuQuery('')}
              >
                <X />
              </Button>
            ) : null}
          </div>
          {skuQuery.trim() && api.unassigned.length > 0 ? (
            <p className="text-xs text-ink-muted">
              {vi
                ? `${filteredUnassigned.length} / ${api.unassigned.length} SKU khớp`
                : `${filteredUnassigned.length} / ${api.unassigned.length} matching`}
            </p>
          ) : null}
        <div className="max-h-72 overflow-auto rounded-lg border border-line">
          <Table containerClassName="overflow-visible">
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>Shop</TableHead>
                <TableHead>{vi ? 'Sàn' : 'Platform'}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
                {filteredUnassigned.map((row) => {
                const key = `${row.platform}|${row.shop_id}|${row.seller_sku}`
                const selected =
                  sku?.seller_sku === row.seller_sku &&
                  sku.shop_id === row.shop_id &&
                  sku.platform === row.platform
                return (
                  <TableRow
                    key={key}
                    className={cn('cursor-pointer', selected ? 'bg-primary-soft' : '')}
                    tabIndex={0}
                    onKeyDown={onRowKey(() => setSku(row))}
                    onClick={() => setSku(row)}
                  >
                    <TableCell className="font-medium text-ink">
                      {row.seller_sku}
                    </TableCell>
                    <TableCell className="text-ink-muted">{row.shop_id}</TableCell>
                    <TableCell>{platformName(row.platform)}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {api.unassigned.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-ink-muted">
                {vi ? 'Không còn SKU chưa gán trong kho này.' : 'No unassigned SKUs in this warehouse.'}
              </p>
            ) : filteredUnassigned.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-ink-muted">
                {vi
                  ? `Không có SKU khớp «${skuQuery.trim()}».`
                  : `No SKU matches “${skuQuery.trim()}”.`}
            </p>
          ) : null}
          </div>
        </div>

        <form
          className="space-y-2 rounded-lg border border-line p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <p className="text-xs font-medium text-ink">
            {sku
              ? sku.seller_sku
              : vi
                ? 'Chọn 1 SKU bên trái'
                : 'Select a SKU on the left'}
          </p>
          {sku ? (
            <p className="text-xs text-ink-muted">
              {vi
                ? `Sàn: ${platformName(sku.platform)}`
                : `Marketplace: ${platformName(sku.platform)} (from catalog, not a picker)`}
            </p>
          ) : null}
          {api.allBins.length > 0 ? (
            <SkuBinPicker
              nextStep={vi ? 'Đã chọn ô. Bấm Gán vào kệ để lưu.' : 'Bin chosen. Press Assign to bin to save.'}
              aria-label={vi ? 'Kệ để gán' : 'Bin to assign'}
              placeholder={vi ? 'Chọn kệ…' : 'Choose bin…'}
              vi={vi}
              warehouseId={api.selectedWarehouse?.id ?? ''}
              isAdmin
              item={sku ? { platform: sku.platform, shopId: sku.shop_id, sellerSku: sku.seller_sku } : null}
              catalog={catalog}
              mode="assign"
              value={binId}
              onChange={onBinIdChange}
              bins={api.allBins}
              zones={api.zones}
              assignments={api.assignments}
              defaultOpen={openPicker}
              onClosed={onPickerClosed}
              onAddSpace={onAddSpace}
            />
          ) : (
            <p className="rounded-md border border-dashed border-line px-3 py-2 text-xs text-ink-muted">
              {vi
                ? 'Chưa có kệ. Mở tab Kệ, chọn khu, bấm Sinh kệ — rồi chọn mã kệ trong danh sách này.'
                : 'No bins yet. Open the Bins tab, pick a zone, generate bins, then choose a bin_code here.'}
            </p>
          )}
          <p className="text-xs text-ink-muted">
            {vi
              ? 'Gán xong, nhập hàng bằng "Lập phiếu nhập" (kèm ảnh phiếu NCC) ở trang Kho.'
              : 'After assigning, receive stock with "New receipt" (supplier slip photo) on the Warehouse page.'}
          </p>
          <Button
            type="submit"
            className="w-full"
            disabled={api.mutating || !sku || !binId}
          >
            <PackagePlus />
            {vi ? 'Gán vào kệ' : 'Assign to bin'}
          </Button>
        </form>
      </div>
      {confirmDialog}
    </div>
  )
}

function stockActionMeta(vi: boolean): Array<{
  id: StockActionId
  label: string
  hint: string
}> {
  return [
    {
      id: 'receive',
      label: vi ? 'Nhập thêm' : 'Receive',
      hint: vi
        ? 'Nhập không có ảnh phiếu NCC — chỉ Admin, phải chọn lý do. Hàng từ NCC thì dùng "Lập phiếu nhập" ở trang Tình trạng kho.'
        : 'Receive without a supplier slip — Admin only, choose a reason. Supplier deliveries go through "New receipt" on the Stock page.',
    },
    {
      id: 'move',
      label: vi ? 'Chuyển ô' : 'Move',
      hint: vi
        ? 'Chuyển một phần hàng sang ô khác.'
        : 'Move part of the quantity to another bin.',
    },
    {
      id: 'retarget',
      label: vi ? 'Sửa gán' : 'Retarget',
      hint: vi
        ? 'Đổi ô của cả dòng. Hàng còn lại đi theo.'
        : 'Point the whole line at another bin. Remaining stock moves with it.',
    },
    {
      id: 'ledger',
      label: vi ? 'Sổ cái' : 'Ledger',
      hint: vi
        ? 'Lịch sử biến động tồn kho của dòng này.'
        : 'Inventory movement history for this line.',
    },
  ]
}

function formatMovementTime(iso: string, vi: boolean): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function capacityInRange(raw: string, max: number): boolean {
  const value = Number(raw)
  return raw.trim() !== '' && Number.isInteger(value) && value >= 1 && value <= max
}

function zoneTypeOptions(vi: boolean) {
  return [
    { value: 'reserve', label: vi ? 'Khu dự trữ (cũ)' : 'Reserve zone (legacy)' },
    { value: 'pick', label: vi ? 'Chuyển sang khu lấy hàng' : 'Switch to pick zone' },
  ]
}

type StockFilterId = 'all' | 'low' | 'in_stock'

function StockTab({
  vi,
  api,
  onNotice,
  resume,
  openPicker,
  onPickerClosed,
  onAddSpace,
}: {
  vi: boolean
  api: Api
  /** Vừa thêm ô xong: mở lại đúng dòng, đúng thao tác đang làm dở. */
  resume: Extract<SpaceFrom, { tab: 'stock' }> | null
  openPicker: boolean
  onPickerClosed: () => void
  onAddSpace: (advice: SpaceAdvice, sku: BinPickSku | null, from: SpaceFrom) => void
  onNotice: (message: string, tone?: NoticeTone) => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const { askCostChange, costChangeDialog } = useCostChange(vi)
  const help = warehouseHelp(vi)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<StockFilterId>('all')
  const [page, setPage] = useState(() => (resume ? Math.floor(Math.max(0, api.assignments.findIndex((row) => row.id === resume.rowId)) / STOCK_PAGE_SIZE) + 1 : 1))
  const [expandedId, setExpandedId] = useState<string | null>(resume?.rowId ?? null)
  const [qtyById, setQtyById] = useState<Record<string, number>>({})
  const [unitCostById, setUnitCostById] = useState<Record<string, number | undefined>>({})
  const [receivedAtById, setReceivedAtById] = useState<Record<string, string>>({})
  const [lotCodeById, setLotCodeById] = useState<Record<string, string>>({})
  const [noPhotoReasonById, setNoPhotoReasonById] = useState<Record<string, ReasonValue>>({})
  const [transferBinById, setTransferBinById] = useState<Record<string, string>>({})
  const [transferQtyById, setTransferQtyById] = useState<Record<string, number>>(() => (resume?.action === 'move' ? { [resume.rowId]: resume.qty } : {}))
  const [moveBinById, setMoveBinById] = useState<Record<string, string>>({})
  const [actionById, setActionById] = useState<Record<string, StockActionId>>(() => (resume ? { [resume.rowId]: resume.action } : {}))
  const [ledgerLoadingId, setLedgerLoadingId] = useState<string | null>(null)
  const [movementsById, setMovementsById] = useState<Record<string, InventoryMovementRecord[]>>({})
  const [hardCategories, setHardCategories] = useState<Set<string>>(() => new Set())
  const catalog = usePickCatalog()
  const [eventIds] = useState(() => createPickEventIds(() => newClientEventId('restock')))
  /** Dòng tồn (nhập thêm, chuyển ô) có lần bấm mất phản hồi, chưa rõ đã lưu chưa → nội dung của lần đó. */
  const [unsureKeys] = useState(() => new Map<string, string>())

  useEffect(() => {
    let cancelled = false
    listCategories(false)
      .then((tree) => {
        if (!cancelled) setHardCategories(hardCategoryCodes(tree))
      })
      // Không tải được danh mục thì vẫn báo vượt sức chứa (coi như hàng mềm); BE vẫn chặn đúng khi lưu.
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  /** Kiểm sức chứa ô trước khi bấm Nhập: tính trên tổng tồn mọi mã trong ô, như BE. */
  function receiveCheck(row: Api['assignments'][number], incoming: number) {
    const bin = api.allBins.find((b) => b.id === row.binLocationId)
    const zone = api.zones.find((z) => z.id === bin?.zoneId)
    if (!bin || zone?.zoneType === 'reserve') return null
    const category = bin.designated?.categoryCode ?? row.masterSku?.split('-')[0] ?? ''
    const check = checkBinFill({
      current: bin.quantityOnHandTotal ?? row.quantityOnHand,
      incoming,
      capacity: bin.capacity,
      hard: hardCategories.has(category),
    })
    return { check, capacity: bin.capacity }
  }

  const isLowStock = (row: Api['assignments'][number]) => row.quantityOnHand < PICK_REFILL_BELOW

  const lowCount = useMemo(
    () => api.assignments.filter((row) => isLowStock(row)).length,
    [api.assignments],
  )

  const filteredRows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return api.assignments.filter((row) => {
      if (filter === 'low' && !isLowStock(row)) return false
      if (filter === 'in_stock' && row.quantityOnHand <= 0) return false
      if (!needle) return true
      const hay = [
        row.sellerSku,
        row.masterSku ?? '',
        row.binCode ?? '',
        row.shopId,
        platformName(row.platform),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(needle)
    })
  }, [api.assignments, search, filter])

  const totalOnHand = useMemo(
    () => filteredRows.reduce((sum, row) => sum + row.quantityOnHand, 0),
    [filteredRows],
  )

  const paged = pageSlice(filteredRows, page, STOCK_PAGE_SIZE)

  async function loadLedger(assignmentId: string) {
    if (!api.selectedWarehouse) return
    setLedgerLoadingId(assignmentId)
    try {
      const list = await listStockMovements(api.selectedWarehouse.id, assignmentId)
      setMovementsById((prev) => ({ ...prev, [assignmentId]: list }))
    } catch (err: unknown) {
      api.setError(formatApiError(err))
    } finally {
      setLedgerLoadingId((current) => (current === assignmentId ? null : current))
    }
  }

  function openRowAction(assignmentId: string, nextAction: StockActionId) {
    const isSame = expandedId === assignmentId && (actionById[assignmentId] ?? 'receive') === nextAction
    if (isSame) {
      setExpandedId(null)
      return
    }
    setExpandedId(assignmentId)
    setActionById((prev) => ({ ...prev, [assignmentId]: nextAction }))
    if (nextAction === 'ledger') void loadLedger(assignmentId)
  }

  function toggleRow(assignmentId: string) {
    if (expandedId === assignmentId) {
      setExpandedId(null)
      return
    }
    const nextAction = actionById[assignmentId] ?? 'receive'
    setExpandedId(assignmentId)
    if (nextAction === 'ledger') void loadLedger(assignmentId)
  }

  /** Lần bấm trước chưa rõ đã lưu chưa mà nội dung đã khác: hỏi trước khi gửi, vì đây là lệnh mới. */
  async function okAfterUnsure(slot: string, eventKey: string, ask: { title: string; message: string; confirmLabel: string }) {
    const unsure = unsureKeys.get(slot)
    if (unsure === undefined || unsure === eventKey) return true
    const ok = await confirm({ ...ask, cancelLabel: vi ? 'Để tôi xem lại' : 'Let me check' })
    if (ok) unsureKeys.delete(slot)
    return ok
  }

  async function moveStock(row: Api['assignments'][number], force = false) {
    const input = { to_bin_location_id: transferBinById[row.id] ?? '', quantity: transferQtyById[row.id] ?? 1 }
    const toBin = api.allBins.find((bin) => bin.id === input.to_bin_location_id)?.binCode ?? ''
    // Như Nhập thêm: cùng nội dung thì cùng mã thao tác tới khi lưu xong, bấm lại không chuyển lần hai.
    const slot = `move:${row.id}`
    const eventKey = JSON.stringify([slot, input])
    const go = await okAfterUnsure(slot, eventKey, {
      title: vi ? 'Lần chuyển trước chưa rõ đã lưu chưa' : 'The previous move may already be saved',
      message: vi
        ? 'Mở Sổ cái của dòng này để xem trước. Nếu lần trước đã lưu, chuyển tiếp sẽ lấy thêm hàng khỏi ô này.'
        : 'Check the ledger of this row first. If the previous move was saved, this one takes more items out of the bin.',
      confirmLabel: vi ? 'Vẫn chuyển' : 'Move anyway',
    })
    if (!go) return
    try {
      const left = await api.transferStock(row.id, { ...input, ...(force ? { force } : {}), client_event_id: eventIds.idFor(eventKey) })
      eventIds.done(eventKey)
      unsureKeys.delete(slot)
      // Ô nguồn không giảm: máy chủ nhận ra lần bấm trước đã lưu.
      if (left !== undefined && left >= row.quantityOnHand) {
        onNotice(vi ? `Lần chuyển ${input.quantity} cái này đã lưu trước đó, không chuyển thêm.` : `These ${input.quantity} were already moved, nothing more was moved.`, 'success')
      } else onNotice(vi ? `Đã chuyển ${input.quantity} cái sang ô ${toBin}.` : `Moved ${input.quantity} to ${toBin}.`, 'success')
    } catch (err: unknown) {
      if (isUncertainWrite(err)) {
        unsureKeys.set(slot, eventKey)
        api.setError(
          vi
            ? 'Mất kết nối khi đang lưu, chưa rõ đã chuyển hay chưa. Giữ nguyên các ô rồi bấm Chuyển lần nữa, hàng sẽ không bị chuyển hai lần.'
            : 'Connection lost while saving. Keep the form as is and press Move again, stock will not be moved twice.',
        )
        return
      }
      if (reportPlacementBlock(err, vi, api.setError)) return
      if (force || getApiErrorCode(err) !== 'WH_BIN_OVER_CAPACITY') return
      api.setError(null)
      const ok = await confirm({
        title: vi ? 'Ô vượt sức chứa' : 'Bin over capacity',
        message: `${formatApiError(err)} ${vi ? 'Vẫn chuyển?' : 'Move anyway?'}`,
        confirmLabel: vi ? 'Vẫn chuyển' : 'Move anyway',
        cancelLabel: vi ? 'Hủy' : 'Cancel',
      })
      if (ok) await moveStock(row, true)
    }
  }

  /** `agreed`: những gì đã đồng ý ở các hộp hỏi trước. */
  async function submit(assignmentId: string, agreed: { force?: boolean; cost?: boolean } = {}) {
    const qty = qtyById[assignmentId] ?? 1
    if (qty < 1) return
    const unitCost = unitCostById[assignmentId]
    if (!isValidUnitCost(unitCost)) return
    const received = receivedAtById[assignmentId]?.trim()
    const parsed = received ? new Date(received) : null
    const lot = lotCodeById[assignmentId]?.trim()
    const noPhotoReason = noPhotoReasonById[assignmentId] ?? EMPTY_REASON
    if (!isReasonComplete(noPhotoReason)) return
    const extra = {
      received_at:
        parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : undefined,
      lot_code: lot || undefined,
      no_photo_reason_code: noPhotoReason.code,
      no_photo_reason_note: reasonNote(noPhotoReason),
    }
    // Cùng nội dung thì cùng mã thao tác tới khi lưu xong: mất phản hồi rồi bấm lại, máy chủ không cộng lần hai.
    const eventKey = JSON.stringify([assignmentId, qty, unitCost, extra])
    const go = await okAfterUnsure(assignmentId, eventKey, {
      title: vi ? 'Lần nhập trước chưa rõ đã lưu chưa' : 'The previous entry may already be saved',
      message: vi
        ? 'Mở Sổ cái của dòng này để xem trước. Nếu lần trước đã lưu, nhập tiếp sẽ cộng thêm vào tồn.'
        : 'Check the ledger of this row first. If the previous entry was saved, this one adds on top of it.',
      confirmLabel: vi ? 'Vẫn nhập' : 'Receive anyway',
    })
    if (!go) return
    const before = api.assignments.find((row) => row.id === assignmentId)?.quantityOnHand ?? 0
    try {
      const after = await api.restock(assignmentId, qty, unitCost, agreed.force === true, {
        ...extra,
        confirm_cost_change: agreed.cost,
        client_event_id: eventIds.idFor(eventKey),
      })
      eventIds.done(eventKey)
      unsureKeys.delete(assignmentId)
      // Lô sau có thể giá khác: bắt nhập lại, không dùng lại giá cũ.
      setUnitCostById((prev) => ({ ...prev, [assignmentId]: undefined }))
      setQtyById((prev) => ({ ...prev, [assignmentId]: 1 }))
      // Tồn không tăng: máy chủ nhận ra lần bấm trước đã lưu.
      if (after !== undefined && after <= before) {
        onNotice(vi ? `Lần nhập ${qty} cái này đã lưu trước đó, tồn không cộng thêm.` : `These ${qty} were already saved, nothing was added.`, 'success')
      } else onNotice(vi ? `Đã nhập thêm ${qty} cái.` : `Added ${qty}.`, 'success')
    } catch (err: unknown) {
      if (isUncertainWrite(err)) {
        unsureKeys.set(assignmentId, eventKey)
        api.setError(
          vi
            ? 'Mất kết nối khi đang lưu, chưa rõ đã nhập hay chưa. Giữ nguyên các ô rồi bấm Nhập hàng lần nữa, tồn sẽ không bị cộng hai lần.'
            : 'Connection lost while saving. Keep the form as is and press Receive again, stock will not be added twice.',
        )
        return
      }
      if (reportPlacementBlock(err, vi, api.setError)) return
      if (!agreed.force && getApiErrorCode(err) === 'WH_BIN_OVER_CAPACITY') {
        api.setError(null)
        const ok = await confirm({
          title: vi ? 'Ô vượt sức chứa' : 'Bin over capacity',
          message: overCapacityQuestion(err, vi, vi ? 'Vẫn nhập?' : 'Receive anyway?'),
          confirmLabel: vi ? 'Vẫn nhập' : 'Receive anyway',
          cancelLabel: vi ? 'Hủy' : 'Cancel',
        })
        if (ok) await submit(assignmentId, { ...agreed, force: true })
        return
      }
      const changes = costChangesOf(err)
      if (changes && !agreed.cost) {
        api.setError(null)
        const ok = await askCostChange({
          changes: changes.map((change) => ({ ...change, typedUnitCostVnd: unitCost })),
          confirmLabel: vi ? 'Giá đúng, nhập hàng' : 'Price is right, receive',
          priceFieldId: `restock-cost-${assignmentId}`,
        })
        if (ok) await submit(assignmentId, { ...agreed, cost: true })
      }
    }
  }

  if (api.assignments.length === 0) {
    return (
      <EmptyHint
        icon={<PackagePlus className="h-5 w-5" />}
        title={vi ? 'Chưa gán SKU nào' : 'No SKU assignments'}
        body={
          vi
            ? 'Gán SKU vào kệ trước, rồi mới nhập tồn'
            : 'Assign SKUs in step 4 first, then restock (adds quantity, never overwrites).'
        }
      />
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            wrapperClassName="w-full min-w-52 sm:w-64"
            aria-label={vi ? 'Tìm SKU hoặc mã kệ' : 'Search SKU or bin'}
            placeholder={vi ? 'Tìm SKU, kệ hoặc shop…' : 'Search SKU, bin, shop…'}
            prefix={<Search aria-hidden className="size-4" />}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <Tabs
            value={filter}
            onValueChange={(next) => {
              setFilter(next as StockFilterId)
              setPage(1)
            }}
          >
            <TabsList variant="segmented" aria-label={vi ? 'Lọc trạng thái tồn' : 'Filter stock status'}>
              <TabsTrigger value="all">{vi ? 'Tất cả' : 'All'}</TabsTrigger>
              <TabsTrigger
                value="low"
                count={lowCount > 0 ? lowCount : undefined}
                countTone="warning"
                title={
                  vi
                    ? `Còn dưới ${PICK_REFILL_BELOW} cái là tự báo bổ sung`
                    : `Flagged for refill below ${PICK_REFILL_BELOW}`
                }
              >
                {vi ? 'Cần bổ sung' : 'Low / empty'}
              </TabsTrigger>
              <TabsTrigger value="in_stock">{vi ? 'Còn hàng' : 'In stock'}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <p className="text-xs text-ink-muted tabular-nums">
          {vi
            ? `${filteredRows.length} dòng · Tổng tồn ${totalOnHand}`
            : `${filteredRows.length} lines · Total ${totalOnHand}`}
        </p>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>SKU</TableHead>
            <TableHead>{vi ? 'Kệ' : 'Bin'}</TableHead>
            <TableHead numeric>{vi ? 'Tồn' : 'On hand'}</TableHead>
            <TableHead className="w-44" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {filteredRows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-xs text-ink-muted">
                {vi ? 'Không có dòng tồn kho nào khớp.' : 'No matching stock lines.'}
              </TableCell>
            </TableRow>
          ) : (
            paged.rows.map((row) => {
              const expanded = expandedId === row.id
              const actions = stockActionMeta(vi)
              const rawAction = actionById[row.id] ?? 'receive'
              const action: StockActionId = actions.some((item) => item.id === rawAction) ? rawAction : 'receive'
              const active = actions.find((item) => item.id === action)
              const addQty = qtyById[row.id] ?? 1
              const fill = expanded ? receiveCheck(row, Number.isFinite(addQty) ? addQty : 0) : null
              const fillNote = fill ? binFillMessage(fill.check, fill.capacity, vi) : null
              const receiveBlocked =
                fill !== null && (fill.check.kind === 'over_hard' || fill.check.kind === 'over_limit' || fill.check.kind === 'no_capacity')
              const destinations = api.allBins.filter(
                (bin) => bin.id !== row.binLocationId && bin.isActive,
              )
              const binLabel = displayRef(row.binCode, vi ? 'Chưa có mã' : 'No code')
              const low = isLowStock(row)
              const skuLabel = stockSkuLabel(row)
              const movements = movementsById[row.id] ?? []
              const ledgerLoading = ledgerLoadingId === row.id

              return (
                <Fragment key={row.id}>
                  <TableRow selected={expanded}>
                    <TableCell className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-medium text-ink">{skuLabel.primary}</span>
                        {row.masterSku ? (
                          <Badge tone="neutral">{vi ? 'Tồn chung' : 'Pooled'}</Badge>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {skuLabel.secondary ? `${vi ? 'SKU sàn' : 'Marketplace SKU'} ${skuLabel.secondary} · ` : ''}
                        {platformName(row.platform)} · {row.shopId}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-mono text-sm font-medium text-ink">{binLabel}</span>
                    </TableCell>
                    <TableCell numeric className="whitespace-nowrap">
                      <Badge
                        tone={row.quantityOnHand === 0 ? 'danger' : low ? 'warning' : 'success'}
                        className="tabular-nums"
                      >
                        {row.quantityOnHand}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openRowAction(row.id, 'ledger')}
                        >
                          {vi ? 'Sổ cái' : 'Ledger'}
                        </Button>
                        <Button
                          variant={expanded ? 'primary' : 'secondary'}
                          size="sm"
                          aria-expanded={expanded}
                          onClick={() => toggleRow(row.id)}
                        >
                          {expanded ? (vi ? 'Thu gọn' : 'Close') : vi ? 'Thao tác' : 'Actions'}
                          <ChevronDown
                            aria-hidden
                            className={cn('transition-transform', expanded && 'rotate-180')}
                          />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>

                  {expanded ? (
                    <TableRow className="hover:bg-surface-alt">
                      <TableCell colSpan={4} className="bg-surface-alt p-4">
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Tabs
                              value={action}
                              onValueChange={(next) => {
                                const nextAction = next as StockActionId
                                setActionById((prev) => ({ ...prev, [row.id]: nextAction }))
                                if (nextAction === 'ledger') void loadLedger(row.id)
                              }}
                            >
                              <TabsList variant="segmented">
                                {actions.map((item) => (
                                  <TabsTrigger key={item.id} value={item.id}>
                                    {item.label}
                                  </TabsTrigger>
                                ))}
                              </TabsList>
                            </Tabs>
                            <div className="flex items-center gap-1.5">
                              {row.quantityOnHand === 0 ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="text-danger hover:text-danger"
                                  disabled={api.mutating}
                                  onClick={() => void api.unassignSku(row.id)}
                                >
                                  {vi ? 'Bỏ gán' : 'Unassign'}
                                </Button>
                              ) : null}
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                aria-label={vi ? 'Đóng khung thao tác' : 'Close actions'}
                                onClick={() => setExpandedId(null)}
                              >
                                <X aria-hidden />
                              </Button>
                            </div>
                          </div>

                          {active ? (
                            <p className="text-xs leading-5 text-ink-muted">{active.hint}</p>
                          ) : null}

                          {action === 'receive' ? (
                            <div className="space-y-3">
                              <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                <CountInput
                                  label={vi ? 'Số lượng' : 'Quantity'}
                                  value={addQty}
                                  error={receiveBlocked ? (vi ? 'Vượt sức chứa ô' : 'Over bin capacity') : undefined}
                                  onChange={(e) =>
                                    setQtyById((prev) => ({
                                      ...prev,
                                      [row.id]: Number(e.target.value),
                                    }))
                                  }
                                />
                                <MoneyInput
                                  id={`restock-cost-${row.id}`}
                                  label={vi ? 'Giá nhập 1 cái' : 'Unit cost'}
                                  help={help.unitCost}
                                  placeholder={vi ? 'VD: 90.000' : 'e.g. 90.000'}
                                  value={unitCostById[row.id]}
                                  error={
                                    unitCostById[row.id] !== undefined && !isValidUnitCost(unitCostById[row.id])
                                      ? vi
                                        ? `Từ 1 đến ${formatVnd(MAX_UNIT_COST_VND)}`
                                        : `1 to ${formatVnd(MAX_UNIT_COST_VND)}`
                                      : undefined
                                  }
                                  onValueChange={(next) => setUnitCostById((prev) => ({ ...prev, [row.id]: next }))}
                                />
                                <Input
                                  type="datetime-local"
                                  label={vi ? 'Ngày nhập' : 'Received at'}
                                  help={help.receivedAt}
                                  value={receivedAtById[row.id] ?? ''}
                                  onChange={(e) =>
                                    setReceivedAtById((prev) => ({ ...prev, [row.id]: e.target.value }))
                                  }
                                />
                                <Input
                                  label={vi ? 'Mã lô' : 'Lot code'}
                                  help={help.lotCode}
                                  placeholder={vi ? 'Tự đặt' : 'Auto'}
                                  maxLength={40}
                                  value={lotCodeById[row.id] ?? ''}
                                  onChange={(e) =>
                                    setLotCodeById((prev) => ({ ...prev, [row.id]: e.target.value }))
                                  }
                                />
                                <ReasonField
                                  vi={vi}
                                  label={vi ? 'Lý do nhập không ảnh phiếu' : 'Reason (no slip photo)'}
                                  options={NO_PHOTO_REASONS}
                                  value={noPhotoReasonById[row.id] ?? EMPTY_REASON}
                                  onChange={(next) =>
                                    setNoPhotoReasonById((prev) => ({ ...prev, [row.id]: next }))
                                  }
                                />
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                                <div className="min-w-0 flex-1 space-y-1 text-xs tabular-nums">
                                  <p className="text-ink-muted">
                                    <HelpLabel help={help.afterReceive}>{vi ? 'Tồn sau nhập' : 'After receive'}</HelpLabel>{' '}
                                    <strong className={receiveBlocked ? 'text-danger' : fill?.check.kind === 'over_soft' ? 'text-warning' : 'text-ink'}>
                                      {row.quantityOnHand + (Number.isFinite(addQty) ? addQty : 0)}
                                      {fill?.capacity != null ? ` / ${fill.capacity}` : ''}
                                    </strong>
                                    {!isValidUnitCost(unitCostById[row.id])
                                      ? ` · ${vi ? 'Điền giá để nhập.' : 'Enter the unit cost to receive.'}`
                                      : ''}
                                    {!isReasonComplete(noPhotoReasonById[row.id] ?? EMPTY_REASON)
                                      ? ` · ${vi ? 'Chọn lý do để nhập.' : 'Choose a reason to receive.'}`
                                      : ''}
                                  </p>
                                  {fillNote ? (
                                    <p role={receiveBlocked ? 'alert' : undefined} className={receiveBlocked ? 'text-danger' : 'text-warning'}>
                                      {fillNote}
                                    </p>
                                  ) : null}
                                </div>
                                <Button
                                  disabled={
                                    api.mutating ||
                                    receiveBlocked ||
                                    !isValidUnitCost(unitCostById[row.id]) ||
                                    !isReasonComplete(noPhotoReasonById[row.id] ?? EMPTY_REASON)
                                  }
                                  onClick={() => void submit(row.id)}
                                >
                                  {vi ? 'Nhập hàng' : 'Receive'}
                                </Button>
                              </div>
                            </div>
                          ) : null}

                          {action === 'move' ? (
                            destinations.length === 0 ? (
                              <p className="text-xs text-ink-muted">
                                {vi ? 'Không còn ô khác để chuyển.' : 'No other active bin to move to.'}
                              </p>
                            ) : (
                              <div className="flex flex-wrap items-end gap-2.5">
                                <SkuBinPicker
                                  className="min-w-[16rem] flex-1"
                                  aria-label={vi ? 'Ô đích' : 'Destination bin'}
                                  nextStep={vi ? 'Đã chọn ô. Bấm Chuyển để lưu.' : 'Bin chosen. Press Move to save.'}
                                  placeholder={vi ? 'Ô đích' : 'Destination bin'}
                                  vi={vi}
                                  warehouseId={api.selectedWarehouse?.id ?? ''}
                                  isAdmin
                                  item={{ platform: row.platform, shopId: row.shopId, sellerSku: row.sellerSku, masterSku: row.masterSku, name: row.productName }}
                                  catalog={catalog}
                                  mode="move"
                                  qty={transferQtyById[row.id] ?? 1}
                                  sourceBinId={row.binLocationId}
                                  value={transferBinById[row.id] ?? ''}
                                  onChange={(binId) =>
                                    setTransferBinById((prev) => ({ ...prev, [row.id]: binId }))
                                  }
                                  bins={api.allBins}
                                  zones={api.zones}
                                  assignments={api.assignments}
                                  onClosed={onPickerClosed}
                                  defaultOpen={openPicker && resume?.rowId === row.id && resume.action === 'move'}
                                  onAddSpace={(advice, sku) => onAddSpace(advice, sku, { tab: 'stock', rowId: row.id, action: 'move', qty: transferQtyById[row.id] ?? 1 })}
                                />
                                <CountInput
                                  wrapperClassName="w-28"
                                  label={vi ? 'Số lượng' : 'Quantity'}
                                  value={transferQtyById[row.id] ?? 1}
                                  onChange={(e) =>
                                    setTransferQtyById((prev) => ({
                                      ...prev,
                                      [row.id]: Number(e.target.value),
                                    }))
                                  }
                                />
                                <Button
                                  variant="secondary"
                                  disabled={api.mutating || !transferBinById[row.id]}
                                  onClick={() => void moveStock(row)}
                                >
                                  {vi ? 'Chuyển' : 'Move'}
                                </Button>
                              </div>
                            )
                          ) : null}

                          {action === 'retarget' ? (
                            destinations.length === 0 ? (
                              <p className="text-xs text-ink-muted">
                                {vi ? 'Không còn ô khác để sửa gán.' : 'No other active bin to retarget.'}
                              </p>
                            ) : (
                              <div className="flex flex-wrap items-end gap-2.5">
                                <SkuBinPicker
                                  className="min-w-[16rem] flex-1"
                                  aria-label={vi ? 'Ô đúng' : 'Correct bin'}
                                  nextStep={vi ? 'Đã chọn ô. Bấm Chuyển cả dòng để lưu.' : 'Bin chosen. Press Move all to save.'}
                                  placeholder={vi ? 'Ô đúng' : 'Correct bin'}
                                  vi={vi}
                                  warehouseId={api.selectedWarehouse?.id ?? ''}
                                  isAdmin
                                  item={{ platform: row.platform, shopId: row.shopId, sellerSku: row.sellerSku, masterSku: row.masterSku, name: row.productName }}
                                  catalog={catalog}
                                  mode={row.quantityOnHand > 0 ? 'move' : 'assign'}
                                  qty={row.quantityOnHand}
                                  sourceBinId={row.binLocationId}
                                  value={moveBinById[row.id] ?? ''}
                                  onChange={(binId) =>
                                    setMoveBinById((prev) => ({ ...prev, [row.id]: binId }))
                                  }
                                  bins={api.allBins}
                                  zones={api.zones}
                                  assignments={api.assignments}
                                  onClosed={onPickerClosed}
                                  defaultOpen={openPicker && resume?.rowId === row.id && resume.action === 'retarget'}
                                  onAddSpace={(advice, sku) => onAddSpace(advice, sku, { tab: 'stock', rowId: row.id, action: 'retarget', qty: row.quantityOnHand })}
                                />
                                <Button
                                  variant="secondary"
                                  disabled={api.mutating || !moveBinById[row.id]}
                                  onClick={async () => {
                                    const destId = moveBinById[row.id] ?? ''
                                    const dest = api.allBins.find((bin) => bin.id === destId)
                                    const destHint = binStockHint(destId, api.assignments)
                                    const destLabel = destHint
                                      ? `${dest?.binCode ?? ''} · ${destHint}`
                                      : (dest?.binCode ?? '')
                                    const ok = await confirm({
                                      title: vi ? 'Sửa gán' : 'Retarget assignment',
                                      message: vi
                                        ? `Sửa gán: chuyển cả dòng sang ô ${destLabel}? Hàng còn lại cũng đi theo.`
                                        : `Move the whole assignment to ${destLabel}?`,
                                      confirmLabel: vi ? 'Chuyển cả dòng' : 'Move all',
                                      cancelLabel: vi ? 'Hủy' : 'Cancel',
                                    })
                                    if (!ok) return
                                    const input = { to_bin_location_id: destId }
                                    const moved = () =>
                                      onNotice(
                                        vi ? `Đã chuyển cả dòng sang ô ${dest?.binCode ?? ''}.` : `Moved to ${dest?.binCode ?? ''}.`,
                                        'success',
                                      )
                                    void api.moveAssignment(row.id, input).then(moved, async (err: unknown) => {
                                      if (reportPlacementBlock(err, vi, api.setError)) return
                                      if (getApiErrorCode(err) !== 'WH_BIN_OVER_CAPACITY') return
                                      api.setError(null)
                                      const force = await confirm({
                                        title: vi ? 'Ô vượt sức chứa' : 'Bin over capacity',
                                        message: `${formatApiError(err)} ${vi ? 'Vẫn chuyển?' : 'Move anyway?'}`,
                                        confirmLabel: vi ? 'Vẫn chuyển' : 'Move anyway',
                                        cancelLabel: vi ? 'Hủy' : 'Cancel',
                                      })
                                      if (force) void api.moveAssignment(row.id, { ...input, force: true }).then(moved, () => undefined)
                                    })
                                  }}
                                >
                                  {vi ? 'Chuyển cả dòng' : 'Move all'}
                                </Button>
                              </div>
                            )
                          ) : null}

                          {action === 'ledger' ? (
                            ledgerLoading ? (
                              <LoadingSkeleton label={vi ? 'Đang tải sổ cái…' : 'Loading ledger…'} rows={3} />
                            ) : movements.length === 0 ? (
                              <p className="rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink-muted">
                                {vi ? 'Chưa có biến động tồn kho nào.' : 'No movements yet.'}
                              </p>
                            ) : (
                              <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-xs">
                                {movements.map((move) => (
                                  <li
                                    key={move.id}
                                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-medium text-ink">
                                        {movementLabel(move.type, vi)}
                                      </span>
                                      {move.refType === 'sku_merge' && move.type !== 'sku_merge'
                                        ? vi
                                          ? ' · Gộp tồn'
                                          : ' · Stock merge'
                                        : ''}
                                      {move.masterSku ? (
                                        <span className="ml-1.5 font-mono text-ink-muted">
                                          {move.masterSku}
                                        </span>
                                      ) : null}
                                      {move.note ? (
                                        <span className="ml-1.5 text-ink-muted">· {move.note}</span>
                                      ) : null}
                                      {move.createdAt ? (
                                        <span className="ml-2 text-ink-tertiary tabular-nums">
                                          {formatMovementTime(move.createdAt, vi)}
                                        </span>
                                      ) : null}
                                    </div>
                                    <span className="shrink-0 tabular-nums">
                                      <strong
                                        className={
                                          move.delta > 0
                                            ? 'text-success'
                                            : move.delta < 0
                                              ? 'text-danger'
                                              : 'text-ink-muted'
                                        }
                                      >
                                        {move.delta > 0 ? '+' : ''}
                                        {move.delta}
                                      </strong>
                                      <span className="ml-2 text-ink-muted">
                                        {move.quantityBefore} → {move.quantityAfter}
                                      </span>
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              )
            })
          )}
        </TableBody>
      </Table>

      {filteredRows.length > STOCK_PAGE_SIZE ? (
        <Pagination
          rangeStart={paged.start + 1}
          rangeEnd={paged.end}
          total={filteredRows.length}
          page={paged.current}
          totalPages={paged.totalPages}
          onPageChange={(next) => {
            setPage(next)
            setExpandedId(null)
          }}
          locale={vi ? 'vi' : 'en'}
        />
      ) : null}

      {confirmDialog}
      {costChangeDialog}
    </div>
  )
}

function EmptyHint({
  icon,
  title,
  body,
}: {
  icon: ReactNode
  title: string
  body: string
}) {
  return <EmptyState icon={icon} title={title} description={body} />
}

/** Enter / Space chọn dòng như bấm chuột; phím gõ trong ô sửa nằm trên dòng thì bỏ qua. */
function onRowKey(select: () => void) {
  return (event: ReactKeyboardEvent<HTMLTableRowElement>) => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    select()
  }
}
