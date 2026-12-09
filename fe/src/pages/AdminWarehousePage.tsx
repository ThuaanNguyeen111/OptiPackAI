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
  ScanLine,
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
  getWarehousePickingList,
  getWarehousePickingListForGroups,
  listCategories,
  openWarehouseDocument,
  binLabelsDocumentPath,
  pickingListDocumentPath,
  suggestBins,
  listStockMovements,
  reactivateCategory,
  updateCategory,
} from '../api/warehouse.api'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { formatLotReceived } from '../utils/format'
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
import { cn } from '../lib/cn'
import { useConfirm } from '../components/ui/use-confirm'
import { formatApiError, getApiErrorCode, getApiErrorDetailList } from '../lib/api'
import { describeBinPlacementBlock, overCapacityQuestion } from '../lib/bin-placement'
import { OCCUPANCY_LABEL, occupancyTone, resolveBinOccupancy } from '../lib/bin-occupancy'
import { Alert } from '../components/ui/Alert'
import { Checkbox, Switch } from '../components/ui/Choice'
import { EmptyState } from '../components/ui/EmptyState'
import { BinGridPicker } from '../components/ui/BinGridPicker'
import { toBinGridOptions } from '../lib/bin-grid-options'
import { Select } from '../components/ui/Select'
import { Spinner, LoadingSkeleton } from '../components/ui/Spinner'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { useToast } from '../components/ui/toast-context'
import type {
  AdjustStockInput,
  BinLocationRecord,
  BinOccupancy,
  CategoryRecord,
  InventoryMovementRecord,
  StockAdjustReason,
  UnassignedSku,
  WarehousePickingListItem,
  WarehouseZoneRecord,
  ZoneType,
  WarehouseRecord,
} from '../types/warehouse-admin'
import { EMPTY_REASON, NO_PHOTO_REASONS, isReasonComplete, reasonNote, type ReasonValue } from '../lib/reason-codes'
import { ReasonField } from '../components/ui/ReasonField'
import { platformName } from '../lib/platforms'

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

type StockActionId = 'receive' | 'count' | 'move' | 'retarget' | 'min' | 'ledger'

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
    quantityOnHand: number
  }>,
): string | undefined {
  const stock = assignments.find((row) => row.binLocationId === binId)
  return stock ? `${stock.sellerSku} × ${stock.quantityOnHand}` : undefined
}

type AreaId = 'catalog' | 'warehouse'
// Một danh sách cho cả kiểu lẫn chỗ đọc URL: thêm tab ở đây là mở được bằng link.
const CATALOG_TAB_IDS = ['categories', 'master', 'link', 'models'] as const
const WAREHOUSE_TAB_IDS = ['layout', 'assign', 'stock', 'picking'] as const
type CatalogTabId = (typeof CATALOG_TAB_IDS)[number]
type WarehouseTabId = (typeof WAREHOUSE_TAB_IDS)[number]

function isCatalogTab(value: string | null): value is CatalogTabId {
  return CATALOG_TAB_IDS.some((id) => id === value)
}

function isWarehouseTab(value: string | null): value is WarehouseTabId {
  return WAREHOUSE_TAB_IDS.some((id) => id === value)
}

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
  const [linkRefreshKey, setLinkRefreshKey] = useState(0)

  function showToast(message: string) {
    toast({ message })
  }

  function writeView(next: {
    area?: AreaId
    catalog?: CatalogTabId
    warehouse?: WarehouseTabId
  }) {
    const nextArea = next.area ?? area
    const nextCatalog = next.catalog ?? catalogTab
    const nextWarehouse = next.warehouse ?? warehouseTab
    const params = new URLSearchParams(searchParams)
    if (nextArea === 'warehouse') params.set('area', 'warehouse')
    else params.delete('area')
    if (nextCatalog === 'categories') params.delete('catalog')
    else params.set('catalog', nextCatalog)
    if (nextWarehouse === 'layout') params.delete('warehouse')
    else params.set('warehouse', nextWarehouse)
    setSearchParams(params, { replace: true })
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
    { id: 'picking', labelVi: 'Lộ trình lấy', labelEn: 'Picking route' },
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
                          <PanelSection
                            title={vi ? 'Khu và kệ' : 'Zones and racks'}
                            hint={vi ? 'Bấm một khu để mở danh sách kệ của khu đó ngay bên dưới; bấm lại để thu gọn.' : 'Click a zone to open its racks right below; click again to collapse.'}
                          >
                            <ZonesTab
                              vi={vi}
                              api={api}
                              onNotice={showToast}
                              onCreated={() => showToast(vi ? 'Đã tạo khu.' : 'Zone created.')}
                              expanded={
                                api.selectedZone ? (
                                  <div className="space-y-3">
                                    <h3 className="text-sm font-semibold text-ink">
                                      {vi ? `Kệ trong khu ${api.selectedZone.zoneCode}` : `Racks in zone ${api.selectedZone.zoneCode}`}
                                    </h3>
                                    <BinsTab
                                      vi={vi}
                                      api={api}
                                      onNotice={showToast}
                                      onOpenCategories={() => openCatalog('categories')}
                                      onGenerated={(created) =>
                                        showToast(vi ? `Đã tạo ${created} ô mới.` : `Created ${created} new bins.`)
                                      }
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
                        onAssigned={() =>
                            showToast(vi ? 'Đã gán SKU vào ô.' : 'SKU assigned to bin.')
                        }
                      />
                    ) : null}
                      {warehouseTab === 'stock' ? (
                      <StockTab
                        vi={vi}
                        api={api}
                        onRestocked={() =>
                          showToast(vi ? 'Đã nhập thêm hàng.' : 'Stock added.')
                        }
                      />
                    ) : null}
                      {warehouseTab === 'picking' ? (
                      <PickingTab vi={vi} warehouseId={api.selectedWarehouse.id} />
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
  const warehouse = api.selectedWarehouse
  if (!warehouse) return null

  return (
    <div className="border-b border-line px-4 py-3">
      {editing ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void api
              .updateWarehouse({
                warehouse_name: editName.trim(),
                address: editAddress.trim(),
              })
              .then(() => setEditing(false))
          }}
        >
          <Input
            wrapperClassName='sm:w-56' className='sm:w-56'
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />
          <Input
            wrapperClassName='sm:flex-1' className='sm:flex-1'
            value={editAddress}
            onChange={(e) => setEditAddress(e.target.value)}
          />
          <Button type="submit" disabled={api.mutating}>
            {vi ? 'Lưu' : 'Save'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setEditing(false)}
          >
            {vi ? 'Huỷ' : 'Cancel'}
          </Button>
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
                setEditAddress(warehouse.address)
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
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')

  async function submit() {
    if (!code.trim() || !name.trim() || !address.trim()) return
    const created = await api.createWarehouse({
      warehouse_code: code.trim(),
      warehouse_name: name.trim(),
      address: address.trim(),
    })
    setCode('')
    setName('')
    setAddress('')
    setOpen(false)
    onCreated(created)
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
            placeholder={vi ? 'Mã kho (WH-HCM-01)' : 'Code (WH-HCM-01)'}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Input
            placeholder={vi ? 'Tên kho' : 'Warehouse name'}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            placeholder={vi ? 'Địa chỉ' : 'Address'}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <Button
            type="submit"
            className="w-full"
            disabled={!code.trim() || !name.trim() || !address.trim()}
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

const ZONE_PAGE_SIZE = 5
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
}: {
  vi: boolean
  api: Api
  onCreated: () => void
  onNotice: (message: string) => void
  /** Nội dung mở ra ngay dưới dòng khu đang chọn (kệ của khu đó). */
  expanded?: ReactNode
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [zoneType, setZoneType] = useState<ZoneType>('pick')
  const [editType, setEditType] = useState<ZoneType>('pick')
  const [editId, setEditId] = useState('')
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [ghosts, setGhosts] = useState<
    Array<{ zone: WarehouseZoneRecord; index: number }>
  >([])

  const [zonePage, setZonePage] = useState(1)
  const allRows = useMemo(() => {
    const list = [...api.zones]
    const pending = [...ghosts].sort((a, b) => b.index - a.index)
    for (const ghost of pending) {
      if (list.some((zone) => zone.id === ghost.zone.id)) continue
      list.splice(Math.min(ghost.index, list.length), 0, ghost.zone)
    }
    return list
  }, [api.zones, ghosts])
  const zonePaged = pageSlice(allRows, zonePage, ZONE_PAGE_SIZE)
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
    await api.createZone({
      zone_code: code.trim(),
      zone_name: name.trim(),
      description: description.trim() || undefined,
      zone_type: zoneType,
    })
    setZoneType('pick')
    setCode('')
    setName('')
    setDescription('')
    onCreated()
  }

  return (
    <div className="space-y-4">
      <form
        className={cn(formCardClass, 'grid gap-2 sm:grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)_11rem_auto]')}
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
          placeholder={vi ? 'Tên khu' : 'Zone name'}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          placeholder={vi ? 'Mô tả (tuỳ chọn)' : 'Description (optional)'}
          value={description}
          maxLength={500}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Select
          aria-label={vi ? 'Loại khu' : 'Zone type'}
          value={zoneType}
          onChange={(next) => setZoneType(next as ZoneType)}
          options={zoneTypeOptions(vi)}
        />
        <Button
          type="submit"
          disabled={api.mutating || !code.trim() || !name.trim()}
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
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  ) : (
                    zone.zoneName
                  )}
                  {editId === zone.id ? (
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
                              zone_type: editType,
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
                            ).catch((err: unknown) => onNotice(formatApiError(err)))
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
      {allRows.length > ZONE_PAGE_SIZE ? (
        <Pagination
          rangeStart={zonePaged.start + 1}
          rangeEnd={zonePaged.end}
          total={allRows.length}
          page={zonePaged.current}
          totalPages={zonePaged.totalPages}
          onPageChange={setZonePage}
          locale={vi ? 'vi' : 'en'}
        />
      ) : null}
      {confirmDialog}
    </div>
  )
}

function parseSizeScale(raw: string): string[] {
  return [
    ...new Set(
      raw
        .toUpperCase()
        .split(/[,;\s]+/)
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    ),
  ]
}

function sizesLookValid(sizes: string[]): boolean {
  return sizes.length > 0 && sizes.every((size) => /^[A-Z0-9.]{1,6}$/.test(size))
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
  const [error, setError] = useState<string | null>(null)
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
  }, [showInactive])

  const groups = tree.filter((row) => row.level === 1 && (showInactive || row.isActive))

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
          if (!/^[A-Z0-9]{2,12}$/.test(code) || name.length < 2 || !parentCode || !sizesLookValid(sizes)) {
            return
          }
          void run(async () => {
            await createCategory({
              code,
              name,
              parent_code: parentCode,
              size_scale: sizes,
              allow_over_capacity: allowOver,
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
            placeholder="S, M, L, XL"
            value={sizeText}
            onChange={(e) => setSizeText(e.target.value.toUpperCase())}
          />
        <Switch
          checked={allowOver}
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
            !sizesLookValid(parseSizeScale(sizeText))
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
                  {(group.children ?? []).map((child) => (
                    <CategoryRow
                      key={child.code}
                      vi={vi}
                      row={child}
                      busy={busy}
                      nested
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
                        setEditAllowOver(child.allowOverCapacity)
                      }}
                      onCancel={() => setEditCode('')}
                      onSave={() => {
                        const name = editName.trim()
                        const sizes = parseSizeScale(editSizes)
                        if (name.length < 2 || !sizesLookValid(sizes)) return
                        void run(async () => {
                          await updateCategory(child.code, {
                            name,
                            size_scale: sizes,
                            allow_over_capacity: editAllowOver,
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
                  ))}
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
  return (
    <div className={cn('flex flex-wrap items-center gap-2 px-3 py-2', nested ? 'bg-surface-alt pl-6' : '')}>
      <div className="min-w-40 flex-1">
        <p className="text-sm font-medium text-ink">
          {row.code}
          <span className="ml-2 text-xs font-normal text-ink-muted">
            {row.level === 1 ? (vi ? 'Nhóm' : 'Group') : vi ? 'Loại' : 'Type'}
            {row.isActive ? '' : vi ? ' · Tắt' : ' · Off'}
          </span>
          {row.level === 2 && !row.allowOverCapacity ? (
            <Badge tone="warning" className="ml-2">{vi ? 'Hàng cứng' : 'Rigid'}</Badge>
          ) : null}
        </p>
        {editing ? (
          <div className="mt-1 flex flex-wrap gap-2">
            <Input controlSize="sm" className="w-40" value={editName} onChange={(e) => onEditName(e.target.value)} />
            {row.level === 2 ? (
              <>
                <Input
                  controlSize="sm" className="w-56"
                  value={editSizes}
                  placeholder="S, M, L"
                  onChange={(e) => onEditSizes(e.target.value.toUpperCase())}
                />
                <Switch
                  checked={editAllowOver}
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
          <Button variant="secondary" size="sm" disabled={busy} onClick={onSave}>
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
}: {
  vi: boolean
  api: Api
  onGenerated: (created: number) => void
  onNotice: (message: string) => void
  onOpenCategories: () => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [rackAisle, setRackAisle] = useState('D1')
  const [rackSide, setRackSide] = useState<'T' | 'P'>('P')
  const [rackBay, setRackBay] = useState(1)
  const [rackCells, setRackCells] = useState(3)
  const [rackCapacity, setRackCapacity] = useState('')
  const [rackCategory, setRackCategory] = useState('')
  const [tierSizes, setTierSizes] = useState<string[]>([''])
  const [colors, setColors] = useState<ColorRecord[]>([])
  const [cellColors, setCellColors] = useState<string[]>(['', '', ''])
  const [binGhosts, setBinGhosts] = useState<
    Array<{ bin: BinLocationRecord; index: number }>
  >([])
  const [editBin, setEditBin] = useState<BinLocationRecord | null>(null)
  const [editCapacity, setEditCapacity] = useState('')
  const [editCategory, setEditCategory] = useState('')
  const [editSize, setEditSize] = useState('')
  const [editColor, setEditColor] = useState('')
  const [occupancyFilter, setOccupancyFilter] = useState<'all' | BinOccupancy>('all')
  const [onlyNoCapacity, setOnlyNoCapacity] = useState(false)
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
      { sellerSku: string; quantityOnHand: number; extra: number }
    >()
    for (const row of api.assignments) {
      if (!row.binLocationId) continue
      const current = map.get(row.binLocationId)
      if (!current) {
        map.set(row.binLocationId, {
          sellerSku: row.sellerSku,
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
  const allVisibleBins = useMemo(
    () =>
      binRows.filter((bin) => {
        if (onlyNoCapacity && bin.capacity !== null) return false
        if (occupancyFilter === 'all') return true
        const stock = assignmentByBinId.get(bin.id)
        return resolveBinOccupancy(bin, stock?.quantityOnHand ?? 0) === occupancyFilter
      }),
    [binRows, occupancyFilter, onlyNoCapacity, assignmentByBinId],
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
      <form
        className={cn(formCardClass, 'space-y-4')}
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
        }}
      >
        <p className="text-xs font-medium text-ink">
          {vi ? 'Tạo kệ mới' : 'New rack'}
        </p>

        <div className="grid gap-2 sm:grid-cols-[90px_130px_90px_minmax(0,1fr)]">
        <Input
label={vi ? 'Dãy' : 'Aisle'}
              placeholder="D1"
              value={rackAisle}
              onChange={(e) => setRackAisle(e.target.value.toUpperCase())}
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
        <Input
label={vi ? 'Số kệ' : 'Bay'}
            type="number"
            min={1}
              value={rackBay}
              onChange={(e) => setRackBay(Number(e.target.value))}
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
              <Input
label={vi ? 'Số ô mỗi tầng' : 'Cells per tier'}
            type="number"
            min={1}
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
        <Input
label={vi ? 'Sức chứa mỗi ô' : 'Capacity per cell'}
            type="number"
            min={1}
            max={100000}
            required
                  placeholder={vi ? '1 – 100.000' : '1 – 100,000'}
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
              !/^D([1-9][0-9]?)$/.test(rackAisle) ||
              rackBay < 1 ||
              rackCells < 1 ||
              rackCells > 9 ||
              !tiersReady
            }
          >
            {vi ? 'Tạo kệ' : 'Create rack'}
        </Button>
        </div>
      </form>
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
              <Input
                type="number"
                min={1}
                max={100000}
                required
                label={vi ? 'Sức chứa' : 'Capacity'}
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
          <Button
            type="button"
            size="sm"
            variant={onlyNoCapacity ? 'primary' : 'secondary'}
            aria-pressed={onlyNoCapacity}
            onClick={() => {
              setOnlyNoCapacity((on) => !on)
              setBinPage(1)
            }}
          >
            {vi ? 'Chưa có sức chứa' : 'No capacity'}
          </Button>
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
                        {stock.sellerSku}
                        {stock.extra > 0 ? ` +${stock.extra}` : ''}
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
                              ).catch((err: unknown) => onNotice(formatApiError(err)))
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
  onAssigned,
}: {
  vi: boolean
  api: Api
  binId: string
  onBinIdChange: (id: string) => void
  onAssigned: () => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [sku, setSku] = useState<UnassignedSku | null>(null)
  const [skuQuery, setSkuQuery] = useState('')
  const [suggestCategory, setSuggestCategory] = useState('')
  const [suggestSize, setSuggestSize] = useState('')
  const [suggestColor, setSuggestColor] = useState('')
  const [suggestions, setSuggestions] = useState<
    Array<{ binId: string; binCode: string; match: string }>
  >([])
  const [suggestError, setSuggestError] = useState<string | null>(null)
  const [emptyOnly, setEmptyOnly] = useState(false)

  const filteredUnassigned = useMemo(() => {
    const query = skuQuery.trim().toLowerCase()
    if (!query) return api.unassigned
    return api.unassigned.filter((row) => {
      const haystack = `${row.seller_sku} ${row.shop_id} ${platformName(row.platform)}`.toLowerCase()
      return haystack.includes(query)
    })
  }, [api.unassigned, skuQuery])

  const binsByZone = useMemo(() => {
    const qtyAt = (binId: string) =>
      api.assignments
        .filter((row) => row.binLocationId === binId)
        .reduce((sum, row) => sum + row.quantityOnHand, 0)
    const keep = (bin: BinLocationRecord) =>
      !emptyOnly || resolveBinOccupancy(bin, qtyAt(bin.id)) === 'empty'
    const grouped = api.zones.map((zone) => ({
      zone,
      bins: api.allBins.filter((bin) => bin.zoneId === zone.id && keep(bin)),
    }))
    const knownZoneIds = new Set(api.zones.map((zone) => zone.id))
    const leftover = api.allBins.filter((bin) => !knownZoneIds.has(bin.zoneId) && keep(bin))
    return { grouped, leftover, qtyAt }
  }, [api.zones, api.allBins, api.assignments, emptyOnly])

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
      onAssigned()
    } catch (err: unknown) {
      if (reportPlacementBlock(err, vi, api.setError)) {
        if (getApiErrorCode(err) === 'WH_BIN_HAS_OTHER_SKU') setEmptyOnly(true)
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
            category_code: suggestCategory.trim(),
            size: suggestSize.trim() || undefined,
            color_code: suggestColor.trim() || undefined,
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
          onChange={(e) => setSuggestCategory(e.target.value)}
        />
        <Input
          placeholder="Size"
          value={suggestSize}
          onChange={(e) => setSuggestSize(e.target.value)}
        />
        <Input
          placeholder={vi ? 'Mã màu' : 'Color code'}
          value={suggestColor}
          onChange={(e) => setSuggestColor(e.target.value)}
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
            <>
            <Checkbox
              label={vi ? 'Chỉ hiện ô trống' : 'Empty bins only'}
              checked={emptyOnly}
              onChange={(e) => setEmptyOnly(e.target.checked)}
            />
            <BinGridPicker
              aria-label={vi ? 'Kệ để gán' : 'Bin to assign'}
              placeholder={vi ? 'Chọn kệ…' : 'Choose bin…'}
              title={vi ? 'Chọn ô kệ' : 'Choose a bin'}
              confirmLabel={vi ? 'Xác nhận' : 'Confirm'}
              searchPlaceholder={vi ? 'Tìm mã kệ hoặc SKU' : 'Search bin code or SKU'}
              emptyText={vi ? 'Không có ô khớp.' : 'No matching bin.'}
              closeLabel={vi ? 'Đóng' : 'Close'}
              vi={vi}
              value={binId}
              onChange={onBinIdChange}
              bins={toBinGridOptions(
                [
                  ...binsByZone.grouped.flatMap(({ bins }) => bins),
                  ...binsByZone.leftover,
                ],
                api.zones,
                api.assignments,
              )}
            />
            </>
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
      id: 'count',
      label: vi ? 'Kiểm kê' : 'Count',
      hint: vi
        ? 'Ghi số đếm được trên kệ. Chênh lệch hiện bên cạnh.'
        : 'Save the counted quantity. The difference is shown beside it.',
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
      id: 'min',
      label: vi ? 'Mức tối thiểu' : 'Minimum level',
      hint: vi
        ? 'Tồn ≤ mức này thì vào "Cần bổ sung". Để trống là không theo dõi.'
        : 'At or below this level it is listed for refilling. Blank = not tracked.',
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

const STOCK_MOVEMENT_LABELS: Record<string, [string, string]> = {
  assign_initial: ['Gán lần đầu', 'Initial assign'],
  receive: ['Nhập hàng', 'Receive'],
  pick: ['Lấy hàng', 'Pick'],
  adjust: ['Kiểm kê', 'Count'],
  transfer_out: ['Chuyển đi', 'Moved out'],
  transfer_in: ['Chuyển đến', 'Moved in'],
  return_restock: ['Hàng hoàn nhập lại', 'Return restock'],
  sku_merge: ['Gộp tồn', 'Stock merge'],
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

function stockMovementLabel(type: string, vi: boolean): string {
  const entry = STOCK_MOVEMENT_LABELS[type]
  if (!entry) return type
  return vi ? entry[0] : entry[1]
}

function BinPick({
  vi,
  bins,
  zones,
  assignments,
  value,
  emptyLabel,
  onChange,
}: {
  vi: boolean
  bins: BinLocationRecord[]
  zones: WarehouseZoneRecord[]
  assignments: ReadonlyArray<{
    binLocationId: string
    sellerSku: string
    quantityOnHand: number
  }>
  value: string
  emptyLabel: string
  onChange: (binId: string) => void
}) {
  return (
    <BinGridPicker
      aria-label={emptyLabel}
      placeholder={emptyLabel}
      title={vi ? 'Chọn ô kệ' : 'Choose a bin'}
      confirmLabel={vi ? 'Xác nhận' : 'Confirm'}
      searchPlaceholder={vi ? 'Tìm mã kệ hoặc SKU' : 'Search bin code or SKU'}
      emptyText={vi ? 'Không có ô khớp.' : 'No matching bin.'}
      closeLabel={vi ? 'Đóng' : 'Close'}
      vi={vi}
      className="min-w-[16rem] flex-1"
      value={value}
      onChange={onChange}
      bins={toBinGridOptions(bins, zones, assignments)}
    />
  )
}

/** Mức tối thiểu chỉ đặt cho ô ở khu lấy hàng và đã có sức chứa; null = ô không đặt được. */
function minLevelMax(api: Api, binLocationId: string): number | null {
  const bin = api.allBins.find((item) => item.id === binLocationId)
  const zone = api.zones.find((item) => item.id === bin?.zoneId)
  if (!bin || bin.capacity === null || !zone || zone.zoneType === 'reserve') return null
  return bin.capacity - 1
}

function MinLevelForm({ vi, api, row, max }: { vi: boolean; api: Api; row: Api['assignments'][number]; max: number }) {
  const [value, setValue] = useState(typeof row.minQuantity === 'number' ? String(row.minQuantity) : '')
  const parsed = value.trim() === '' ? null : Number(value)
  const invalid = parsed !== null && (!Number.isInteger(parsed) || parsed < 0 || parsed > max)
  const unchanged = parsed === (row.minQuantity ?? null)

  return (
    <form
      className="flex flex-wrap items-end gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalid && !unchanged) void api.setMinQuantity(row.id, parsed).catch(() => undefined)
      }}
    >
      <Input
        wrapperClassName="w-44"
        type="number"
        min={0}
        max={max}
        label={vi ? 'Mức tối thiểu' : 'Minimum level'}
        value={value}
        error={invalid ? (vi ? `Từ 0 đến ${max}.` : `0 to ${max}.`) : undefined}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button type="submit" variant="secondary" disabled={invalid || unchanged || api.mutating}>
        {vi ? 'Lưu mức' : 'Save level'}
      </Button>
    </form>
  )
}

function zoneTypeOptions(vi: boolean) {
  return [
    { value: 'pick', label: vi ? 'Khu lấy hàng' : 'Pick zone' },
    { value: 'reserve', label: vi ? 'Khu dự trữ' : 'Reserve zone' },
  ]
}

type StockFilterId = 'all' | 'low' | 'in_stock'

function StockTab({
  vi,
  api,
  onRestocked,
}: {
  vi: boolean
  api: Api
  onRestocked: () => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<StockFilterId>('all')
  const [page, setPage] = useState(1)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [qtyById, setQtyById] = useState<Record<string, number>>({})
  const [receivedAtById, setReceivedAtById] = useState<Record<string, string>>({})
  const [lotCodeById, setLotCodeById] = useState<Record<string, string>>({})
  const [noPhotoReasonById, setNoPhotoReasonById] = useState<Record<string, ReasonValue>>({})
  const [countedById, setCountedById] = useState<Record<string, number>>({})
  const [reasonById, setReasonById] = useState<Record<string, StockAdjustReason>>({})
  const [noteById, setNoteById] = useState<Record<string, string>>({})
  const [transferBinById, setTransferBinById] = useState<Record<string, string>>({})
  const [transferQtyById, setTransferQtyById] = useState<Record<string, number>>({})
  const [moveBinById, setMoveBinById] = useState<Record<string, string>>({})
  const [actionById, setActionById] = useState<Record<string, StockActionId>>({})
  const [ledgerLoadingId, setLedgerLoadingId] = useState<string | null>(null)
  const [movementsById, setMovementsById] = useState<Record<string, InventoryMovementRecord[]>>({})

  const isLowStock = (row: Api['assignments'][number]) =>
    row.quantityOnHand === 0 || (typeof row.minQuantity === 'number' && row.quantityOnHand <= row.minQuantity)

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

  async function submit(assignmentId: string, force = false) {
    const qty = qtyById[assignmentId] ?? 1
    if (qty < 1) return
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
    try {
      await api.restock(assignmentId, qty, force, extra)
      setQtyById((prev) => ({ ...prev, [assignmentId]: 1 }))
      onRestocked()
    } catch (err: unknown) {
      if (reportPlacementBlock(err, vi, api.setError)) return
      if (!force && getApiErrorCode(err) === 'WH_BIN_OVER_CAPACITY') {
        const ok = await confirm({
          title: vi ? 'Ô vượt sức chứa' : 'Bin over capacity',
          message: overCapacityQuestion(err, vi, vi ? 'Vẫn nhập?' : 'Receive anyway?'),
          confirmLabel: vi ? 'Vẫn nhập' : 'Receive anyway',
          cancelLabel: vi ? 'Hủy' : 'Cancel',
        })
        if (ok) await submit(assignmentId, true)
      }
    }
  }

  async function saveCount(assignmentId: string, input: AdjustStockInput) {
    try {
      await api.adjustStock(assignmentId, input)
    } catch (err: unknown) {
      if (reportPlacementBlock(err, vi, api.setError)) return
      if (input.force || getApiErrorCode(err) !== 'WH_BIN_OVER_CAPACITY') return
      api.setError(null)
      const ok = await confirm({
        title: vi ? 'Ô vượt sức chứa' : 'Bin over capacity',
        message: overCapacityQuestion(
          err,
          vi,
          vi ? `Vẫn lưu số đếm ${input.counted_quantity}?` : `Save the count of ${input.counted_quantity}?`,
        ),
        confirmLabel: vi ? 'Vẫn lưu' : 'Save anyway',
        cancelLabel: vi ? 'Hủy' : 'Cancel',
      })
      if (ok) await saveCount(assignmentId, { ...input, force: true })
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
              const minMax = minLevelMax(api, row.binLocationId)
              const actions = stockActionMeta(vi).filter((item) => item.id !== 'min' || minMax !== null)
              const rawAction = actionById[row.id] ?? 'receive'
              const action: StockActionId = actions.some((item) => item.id === rawAction) ? rawAction : 'receive'
              const active = actions.find((item) => item.id === action)
              const addQty = qtyById[row.id] ?? 1
              const counted = countedById[row.id] ?? row.quantityOnHand
              const delta = counted - row.quantityOnHand
              const destinations = api.allBins.filter(
                (bin) => bin.id !== row.binLocationId && bin.isActive,
              )
              const binLabel = displayRef(row.binCode, vi ? 'Chưa có mã' : 'No code')
              const low = isLowStock(row)
              const sameMaster = row.masterSku && row.masterSku === row.sellerSku
              const movements = movementsById[row.id] ?? []
              const ledgerLoading = ledgerLoadingId === row.id

              return (
                <Fragment key={row.id}>
                  <TableRow selected={expanded}>
                    <TableCell className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-medium text-ink">{row.sellerSku}</span>
                        {row.masterSku ? (
                          <Badge tone="neutral">
                            {sameMaster
                              ? vi
                                ? 'Tồn chung'
                                : 'Pooled'
                              : `${vi ? 'Tồn chung' : 'Pooled'} ${row.masterSku}`}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {platformName(row.platform)} · {row.shopId}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-mono text-sm font-medium text-ink">{binLabel}</span>
                      {typeof row.minQuantity === 'number' ? (
                        <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                          {vi ? 'Tối thiểu' : 'Min'} {row.minQuantity}
                        </p>
                      ) : null}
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
                              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                <Input
                                  type="number"
                                  min={1}
                                  label={vi ? 'Số lượng' : 'Quantity'}
                                  value={addQty}
                                  onChange={(e) =>
                                    setQtyById((prev) => ({
                                      ...prev,
                                      [row.id]: Number(e.target.value),
                                    }))
                                  }
                                />
                                <Input
                                  type="datetime-local"
                                  label={vi ? 'Ngày nhập' : 'Received at'}
                                  value={receivedAtById[row.id] ?? ''}
                                  onChange={(e) =>
                                    setReceivedAtById((prev) => ({ ...prev, [row.id]: e.target.value }))
                                  }
                                />
                                <Input
                                  label={vi ? 'Mã lô' : 'Lot code'}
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
                                <p className="text-xs text-ink-muted tabular-nums">
                                  {vi ? 'Tồn sau nhập' : 'After receive'}:{' '}
                                  <strong className="text-ink">
                                    {row.quantityOnHand + (Number.isFinite(addQty) ? addQty : 0)}
                                  </strong>
                                  {!isReasonComplete(noPhotoReasonById[row.id] ?? EMPTY_REASON)
                                    ? ` · ${vi ? 'Chọn lý do để nhập.' : 'Choose a reason to receive.'}`
                                    : ''}
                                </p>
                                <Button
                                  disabled={
                                    api.mutating ||
                                    !isReasonComplete(noPhotoReasonById[row.id] ?? EMPTY_REASON)
                                  }
                                  onClick={() => void submit(row.id)}
                                >
                                  {vi ? 'Nhập hàng' : 'Receive'}
                                </Button>
                              </div>
                            </div>
                          ) : null}

                          {action === 'min' && minMax !== null ? (
                            <MinLevelForm
                              key={`${row.id}:${row.minQuantity ?? ''}`}
                              vi={vi}
                              api={api}
                              row={row}
                              max={minMax}
                            />
                          ) : null}

                          {action === 'count' ? (
                            <div className="space-y-3">
                              <div className="grid items-end gap-3 sm:grid-cols-[8rem_10rem_minmax(0,1fr)]">
                                <Input
                                  type="number"
                                  min={0}
                                  max={10000}
                                  label={vi ? 'Số đếm' : 'Counted'}
                                  value={counted}
                                  onChange={(e) =>
                                    setCountedById((prev) => ({
                                      ...prev,
                                      [row.id]: Number(e.target.value),
                                    }))
                                  }
                                />
                                <Select
                                  label={vi ? 'Lý do' : 'Reason'}
                                  value={reasonById[row.id] ?? 'count_correction'}
                                  onChange={(value) =>
                                    setReasonById((prev) => ({
                                      ...prev,
                                      [row.id]: value as StockAdjustReason,
                                    }))
                                  }
                                  options={[
                                    { value: 'count_correction', label: vi ? 'Đếm lại' : 'Recount' },
                                    { value: 'damaged', label: vi ? 'Hư' : 'Damaged' },
                                    { value: 'lost', label: vi ? 'Mất' : 'Lost' },
                                    { value: 'found', label: vi ? 'Tìm thấy' : 'Found' },
                                    { value: 'other', label: vi ? 'Khác' : 'Other' },
                                  ]}
                                />
                                <Input
                                  label={vi ? 'Ghi chú' : 'Note'}
                                  placeholder={vi ? 'Ghi chú kiểm kê (tuỳ chọn)' : 'Optional note'}
                                  value={noteById[row.id] ?? ''}
                                  onChange={(e) =>
                                    setNoteById((prev) => ({ ...prev, [row.id]: e.target.value }))
                                  }
                                />
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                                <p className="text-xs text-ink-muted tabular-nums">
                                  {vi ? 'Chênh lệch' : 'Difference'}:{' '}
                                  <strong className="text-ink">
                                    {delta > 0 ? '+' : ''}
                                    {Number.isFinite(delta) ? delta : 0}
                                  </strong>
                                  {' · '}
                                  {vi ? 'Sức chứa ô' : 'Bin capacity'}:{' '}
                                  {api.allBins.find((bin) => bin.id === row.binLocationId)?.capacity ?? '—'}
                                </p>
                                <Button
                                  variant="secondary"
                                  disabled={api.mutating}
                                  onClick={() =>
                                    void saveCount(row.id, {
                                      counted_quantity: countedById[row.id] ?? row.quantityOnHand,
                                      reason_code: reasonById[row.id] ?? 'count_correction',
                                      note: noteById[row.id]?.trim() || undefined,
                                    })
                                  }
                                >
                                  {vi ? 'Lưu kiểm kê' : 'Save count'}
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
                                <BinPick
                                  vi={vi}
                                  bins={destinations}
                                  zones={api.zones}
                                  assignments={api.assignments}
                                  value={transferBinById[row.id] ?? ''}
                                  emptyLabel={vi ? 'Ô đích' : 'Destination bin'}
                                  onChange={(binId) =>
                                    setTransferBinById((prev) => ({ ...prev, [row.id]: binId }))
                                  }
                                />
                                <Input
                                  wrapperClassName="w-28"
                                  type="number"
                                  min={1}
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
                                  onClick={() => {
                                    const input = {
                                      to_bin_location_id: transferBinById[row.id] ?? '',
                                      quantity: transferQtyById[row.id] ?? 1,
                                    }
                                    void api.transferStock(row.id, input).catch(async (err: unknown) => {
                                      if (reportPlacementBlock(err, vi, api.setError)) return
                                      if (getApiErrorCode(err) !== 'WH_BIN_OVER_CAPACITY') return
                                      const ok = await confirm({
                                        title: vi ? 'Ô vượt sức chứa' : 'Bin over capacity',
                                        message: `${formatApiError(err)} ${vi ? 'Vẫn chuyển?' : 'Move anyway?'}`,
                                        confirmLabel: vi ? 'Vẫn chuyển' : 'Move anyway',
                                        cancelLabel: vi ? 'Hủy' : 'Cancel',
                                      })
                                      if (ok) void api.transferStock(row.id, { ...input, force: true })
                                    })
                                  }}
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
                                <BinPick
                                  vi={vi}
                                  bins={destinations}
                                  zones={api.zones}
                                  assignments={api.assignments}
                                  value={moveBinById[row.id] ?? ''}
                                  emptyLabel={vi ? 'Ô đúng' : 'Correct bin'}
                                  onChange={(binId) =>
                                    setMoveBinById((prev) => ({ ...prev, [row.id]: binId }))
                                  }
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
                                    void api.moveAssignment(row.id, input).catch(async (err: unknown) => {
                                      if (reportPlacementBlock(err, vi, api.setError)) return
                                      if (getApiErrorCode(err) !== 'WH_BIN_OVER_CAPACITY') return
                                      const force = await confirm({
                                        title: vi ? 'Ô vượt sức chứa' : 'Bin over capacity',
                                        message: `${formatApiError(err)} ${vi ? 'Vẫn chuyển?' : 'Move anyway?'}`,
                                        confirmLabel: vi ? 'Vẫn chuyển' : 'Move anyway',
                                        cancelLabel: vi ? 'Hủy' : 'Cancel',
                                      })
                                      if (force) void api.moveAssignment(row.id, { ...input, force: true })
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
                                        {stockMovementLabel(move.type, vi)}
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
    </div>
  )
}

function PickingTab({
  vi,
  warehouseId,
}: {
  vi: boolean
  warehouseId: string
}) {
  const [groupId, setGroupId] = useState('')
  const [groupIds, setGroupIds] = useState('')
  const [items, setItems] = useState<WarehousePickingListItem[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    if (!groupId.trim()) return
    setLoading(true)
    setError(null)
    try {
      setItems(await getWarehousePickingList(warehouseId, groupId.trim()))
    } catch (err: unknown) {
      setItems(null)
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void load()
        }}
      >
        <Input
          wrapperClassName='max-w-sm' className='max-w-sm'
          placeholder={vi ? 'Order group ID' : 'Order group ID'}
          value={groupId}
          onChange={(e) => setGroupId(e.target.value)}
        />
        <Button type="submit" disabled={loading || !groupId.trim()}>
          <ScanLine />
          {vi ? 'Xem lộ trình' : 'Load route'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!groupId.trim()}
          onClick={() => {
            void openWarehouseDocument(
              pickingListDocumentPath(warehouseId, groupId.trim()),
            ).catch((err: unknown) => setError(formatApiError(err)))
          }}
        >
          <Printer />
          {vi ? 'In danh sách lấy hàng' : 'Print picking list'}
        </Button>
        <Input
          wrapperClassName='min-w-64 flex-1' className='min-w-64 flex-1'
          placeholder={vi ? 'Nhiều nhóm: id1,id2' : 'Several groups: id1,id2'}
          value={groupIds}
          onChange={(e) => setGroupIds(e.target.value)}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={loading || !groupIds.trim()}
          onClick={() => {
            const ids = groupIds
              .split(',')
              .map((part) => part.trim())
              .filter(Boolean)
            if (ids.length === 0) return
            setLoading(true)
            setError(null)
            void getWarehousePickingListForGroups(warehouseId, ids)
              .then(setItems)
              .catch((err: unknown) => {
                setItems(null)
                setError(formatApiError(err))
              })
              .finally(() => setLoading(false))
          }}
        >
          {vi ? 'Lộ trình nhiều nhóm' : 'Multi-group route'}
        </Button>
      </form>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner label="" />
          {vi ? 'Đang tải…' : 'Loading…'}
        </div>
      ) : null}
      {items && items.length === 0 ? (
        <p className="text-xs text-ink-muted">
          {vi ? 'Nhóm đơn không còn hàng cần lấy.' : 'No packable items in this group.'}
        </p>
      ) : null}
      {items && items.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>SKU</TableHead>
              <TableHead className="whitespace-nowrap">{vi ? 'Số lượng' : 'Qty'}</TableHead>
              <TableHead>{vi ? 'Khu' : 'Zone'}</TableHead>
              <TableHead>{vi ? 'Ô' : 'Bin'}</TableHead>
              <TableHead>{vi ? 'Ô khác' : 'Other bins'}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={`${item.sku}-${item.bin_code}`}>
                <TableCell className="font-medium text-ink">
                  {item.sku}
                  {item.master_sku ? (
                    <p className="text-xs text-primary">{item.master_sku}</p>
                  ) : null}
                </TableCell>
                <TableCell>{item.quantity}</TableCell>
                <TableCell>{item.zone_code}</TableCell>
                <TableCell>
                  {item.bin_code === 'CHƯA GÁN VỊ TRÍ' || item.bin_code === 'Chưa gán vị trí' ? (
                    <Badge tone="warning">{item.bin_code}</Badge>
                  ) : (
                    item.bin_code
                  )}
                  {item.oldest_lot ? (
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {formatLotReceived(
                        item.oldest_lot.lot_code,
                        item.oldest_lot.received_at,
                        vi,
                      )}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="text-xs text-ink-muted">
                  {item.other_bins.length === 0
                    ? '—'
                    : item.other_bins
                        .map((bin) => `${bin.bin_code} (${bin.quantity_on_hand})`)
                        .join(', ')}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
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
