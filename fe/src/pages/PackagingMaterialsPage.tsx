import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Box,
  ChevronDown,
  History,
  Upload,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { ReceiptEvidencePanel } from '../components/warehouse/ReceiptEvidencePanel'
import { FormActions } from '../components/ui/Field'
import { clearDraft, useDraft } from '../lib/draft-store'
import {
  EMPTY_RECEIPT_EVIDENCE,
  receiptEvidencePayload,
  receiptEvidenceProblem,
  type ReceiptEvidenceState,
} from '../components/warehouse/receipt-evidence'
import { OcrStatusBadge, PhotoSuspectBadge } from '../components/warehouse/OcrStatusBadge'
import type { ReceiptEvidencePayload } from '../api/receipt-evidence.api'
import {
  createPackagingMaterial,
  deactivatePackagingMaterial,
  getPackagingMaterialStockByWarehouse,
  getPackagingMaterialsSavings,
  internalUsePackagingMaterial,
  listPackagingMaterialMovements,
  DEFAULT_MATERIAL_LOOK,
  listMaterialLooks,
  listPackagingModelMap,
  setMaterialLook,
  type MaterialLook,
  setPackagingMaterialModel,
  type PackagingModelEntry,
  listPackagingMaterials,
  purchasePackagingMaterial,
  reactivatePackagingMaterial,
  transferPackagingMaterial,
  updatePackagingMaterial,
  type PackagingMaterialMovement,
  type PackagingMaterialsSavings,
  type PackagingMaterialStock,
  type StockPool,
  type WarehouseStock,
} from '../api/packaging-materials.api'
import {
  createCushionMaterial,
  createPackagingBag,
  createPackagingBox,
  getMaterialRules,
  listBoxMovements,
  listCushionMaterials,
  listCushionMovements,
  listPackagingBags,
  listPackagingBoxes,
  saveMaterialRules,
  stockInCushionMaterial,
  stockInPackagingBag,
  stockInPackagingBox,
  updateCushionMaterial,
  updatePackagingBag,
  updatePackagingBox,
  type CatalogMovement,
  type CushionMaterial,
  type CushionMaterialType,
  type MaterialRule,
  type MaterialRules,
  type PackagingBag,
  type PackagingBox,
  type StockStatus,
} from '../api/packaging-catalog.api'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { CushionFramePreview } from '../components/packing/CushionFramePreview'
import { cushionMotion } from '../components/packing/scene/material-look'
import { resetMaterialLooks, resetPackagingModels } from '../components/packing/use-packaging-models'
import { listProductModels, uploadProductModel, type MaterialModelKind, type ProductModelRow } from '../api/product-models.api'
import { BagFramePreview } from '../components/packing/BagFramePreview'
import { CartonFramePreview } from '../components/packing/CartonFramePreview'
import { Tooltip } from '../components/ui/Tooltip'
import { Alert } from '../components/ui/Alert'
import { PageHeader } from '../components/ui/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Checkbox, Switch } from '../components/ui/Choice'
import { Pagination } from '../components/ui/Pagination'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { PackagingCostsPanel } from './PackagingCostsPage'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { usePagedTable, type PagedTable } from '../hooks/useLocalQueuePagination'
import { LoadingSkeleton, Spinner } from '../components/ui/Spinner'
import { Select } from '../components/ui/Select'
import { listWarehouses } from '../api/warehouse.api'
import { Modal } from '../components/ui/Modal'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Input, MoneyInput } from '../components/ui/Input'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { formatApiError } from '../lib/api'
import { cn } from '../lib/cn'
import { UserRole } from '../types/auth'
import { formatDateTime } from '../utils/format'
import {
  cmToMm,
  formatCm,
  formatDimsCm,
  formatDimsMmAsCm,
  formatFlatMmAsCm,
  mmToCm,
  mmToCmInput,
  parseDecimal,
} from '../utils/units'

type TabId = 'boxes' | 'bags' | 'mailers' | 'cushions' | 'stock' | 'costs'

// AOFP-847 — `costs` (chi phí bao bì theo sản phẩm) chỉ hiện cho tài khoản có quyền `packaging_costs`.
const TABS: TabId[] = ['boxes', 'bags', 'mailers', 'cushions', 'stock', 'costs']
const MATERIAL_PAGE_SIZES = [10, 20, 50]

function useCatalogPaging<T extends { code: string }>(items: T[], highlightCode?: string | null) {
  const paging = usePagedTable(items)
  const setPage = paging.setPage
  const pageSize = paging.pageSize
  useEffect(() => {
    if (!highlightCode) return
    const index = items.findIndex((item) => item.code === highlightCode)
    if (index < 0) return
    setPage(Math.floor(index / pageSize) + 1)
  }, [highlightCode, items, pageSize, setPage])
  return paging
}

function MaterialPager({ vi, paging }: { vi: boolean; paging: PagedTable<unknown> }) {
  return (
    <Pagination
      rangeStart={paging.rangeStart}
      rangeEnd={paging.rangeEnd}
      total={paging.total}
      page={paging.page}
      totalPages={paging.totalPages}
      onPageChange={(page) => paging.setPage(page)}
      pageSize={paging.pageSize}
      pageSizes={MATERIAL_PAGE_SIZES}
      onPageSizeChange={paging.setPageSize}
      locale={vi ? 'vi' : 'en'}
    />
  )
}

const CUSHION_TYPES: CushionMaterialType[] = [
  'foam_corner',
  'corrugated_divider',
  'air_pillow',
  'bubble_wrap',
  'fragile_tape',
  'kraft_paper',
  'tissue_paper',
  'tamper_tape',
]

const RULE_SCOPES = ['fragile', 'shoes', 'fragile_or_shoes', 'any', 'bag', 'dress_or_bag', 'brand_box', 'sharp_edge'] as const
const RULE_BASES = ['per_unit', 'per_extra_unit', 'per_carton', 'void_band', 'void_fill'] as const
/** Ô chọn trong bảng luật. */
function RuleSelect(props: {
  label: string
  value: string
  options: { value: string; label: string }[]
  disabled: boolean
  onChange: (value: string) => void
}) {
  const current = props.options.find((option) => option.value === props.value)?.label ?? props.value
  return (
    <Select
      aria-label={`${props.label}: ${current}`}
      value={props.value}
      onChange={props.onChange}
      options={props.options}
      disabled={props.disabled}
    />
  )
}

/** Ô chọn trong form đọc bằng `FormData`: `Select` chung không có `name` nên gửi giá trị qua ô ẩn. */
function FormSelect({ name, label, defaultValue, options }: {
  name: string
  label: string
  defaultValue: string
  options: { value: string; label: string }[]
}) {
  const [value, setValue] = useState(defaultValue)
  return (
    <>
      <input type="hidden" name={name} value={value} />
      <Select aria-label={label} value={value} onChange={setValue} options={options} />
    </>
  )
}

/** Ô số nguyên gọn trong bảng luật, chữ đơn vị đứng sát hai bên để đọc thành câu ("Thùng trống ≥ 50 %"). */
function RuleNumberField(props: {
  prefix?: string
  suffix?: string
  hint: string
  value: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-ink-muted" title={props.hint}>
      {props.prefix ? <span className="whitespace-nowrap">{props.prefix}</span> : null}
      <Input
        controlSize="sm"
        className="w-16 px-2 text-right tabular-nums"
        inputMode="numeric"
        aria-label={props.hint}
        disabled={props.disabled}
        value={String(props.value)}
        onChange={(event) => props.onChange(Number(event.target.value.replace(/\D/g, '')))}
      />
      {props.suffix ? <span className="whitespace-nowrap">{props.suffix}</span> : null}
    </label>
  )
}

/** Tỉ lệ 0–1 lưu ở BE ↔ phần trăm nguyên trên màn hình. */
const toPercent = (ratio: number) => Math.round(ratio * 100)
const fromPercent = (percent: number) => Math.min(100, percent) / 100

const RULE_SCOPE_LABELS: Record<(typeof RULE_SCOPES)[number], [string, string]> = {
  fragile: ['Hàng dễ vỡ', 'Fragile items'],
  shoes: ['Giày dép', 'Shoes'],
  fragile_or_shoes: ['Dễ vỡ hoặc giày dép', 'Fragile or shoes'],
  any: ['Mọi đơn', 'Any order'],
  bag: ['Túi xách', 'Bags'],
  dress_or_bag: ['Váy đầm hoặc túi xách', 'Dresses or bags'],
  brand_box: ['Hàng có hộp hãng', 'Brand-boxed items'],
  sharp_edge: ['Hàng có cạnh sắc', 'Sharp-edged items'],
}
const RULE_BASIS_LABELS: Record<(typeof RULE_BASES)[number], [string, string]> = {
  per_unit: ['Theo mỗi món', 'Per item'],
  per_extra_unit: ['Theo mỗi món thêm', 'Per extra item'],
  per_carton: ['Theo mỗi thùng', 'Per carton'],
  void_band: ['Theo độ trống thùng', 'By void ratio'],
  void_fill: ['Chèn kín theo thể tích', 'Fill to target volume'],
}

function ruleLabel(map: Record<string, [string, string]>, code: string, vi: boolean): string {
  const pair = map[code] as [string, string] | undefined
  return pair ? tx(vi, pair[0], pair[1]) : code
}

/** AOFP-344: mặc định khi chọn void_fill — kín 90%, gối hơi 800 ml. */
const VOID_FILL_DEFAULT = { targetFillRatio: 0.9, unitFillMl: 800 }

/**
 * AOFP-373 — kho đang xem: tồn, nhập, xuất nội bộ, chuyển kho trên trang đều theo kho này.
 * `warehouseId` trống = xem tổng mọi kho (nhập/xuất khi đó BE chỉ nhận nếu hệ thống có 1 kho).
 */
type WarehouseOption = { id: string; label: string }
const WarehouseScope = createContext<{ warehouseId?: string; warehouses: WarehouseOption[] }>({ warehouses: [] })

function tx(vi: boolean, vn: string, en: string): string {
  return vi ? vn : en
}

function positiveInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

/** Trần mỗi lần nhập và giới hạn số đo, khớp DTO của BE (rà nhập bậy 07/12). */
const INTAKE_CAPS: Record<string, number> = { box: 2000, mailer: 5000, cushioning: 10000 }
const BOX_MAX_TARE_G = 5000
const BOX_MAX_LOAD_G = 50000
const CUSHION_MAX_UNIT_G = 1000

function intakeCapProblem(vi: boolean, kind: string, quantity: number | null): string | null {
  const cap = INTAKE_CAPS[kind]
  if (cap === undefined || quantity === null || quantity <= cap) return null
  const text = cap.toLocaleString('vi-VN')
  return vi ? `Tối đa ${text} mỗi lần nhập. Nhiều hơn thì nhập nhiều lần.` : `At most ${text} per intake.`
}

function nonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

/** Ô nhập cm (cho phép dấu phẩy, > 0) → mm số nguyên gửi API. */
function cmInputToMm(raw: string): number | null {
  const cm = parseDecimal(raw)
  if (cm === null || cm <= 0) return null
  const mm = cmToMm(cm)
  return mm > 0 ? mm : null
}

/** Ô nhập gam (số ≥ 0, làm tròn số nguyên) → g gửi API. Trang này nhập khối lượng bao bì bằng gam. */
function gramInputToG(raw: string): number | null {
  const g = parseDecimal(raw)
  if (g === null || g < 0) return null
  return Math.round(g)
}

/** Ô nhập kg (số ≥ 0, dấu phẩy được) → g số nguyên gửi API. Dùng cho tải tối đa (vài kg tới vài chục kg). */
function kgInputToG(raw: string): number | null {
  const kg = parseDecimal(raw)
  if (kg === null || kg < 0) return null
  return Math.round(kg * 1000)
}

/** Gợi ý đổi gam → kg dưới ô nhập, vd 50000 → "= 50 kg". Rỗng khi chưa nhập số hợp lệ. */
function gramToKgHint(raw: string, vi: boolean): string | undefined {
  const g = gramInputToG(raw)
  if (g === null || g <= 0) return undefined
  return `= ${(g / 1000).toLocaleString(vi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 3 })} kg`
}

/** Túi zip không có `stockStatus` từ BE → tự tính theo tồn và ngưỡng. */
function computeStockStatus(onHand: number, reorderLevel: number | null): StockStatus {
  if (onHand <= 0) return 'out_of_stock'
  if (reorderLevel !== null && onHand <= reorderLevel) return 'low_stock'
  return 'in_stock'
}

/** Túi niêm phong: ưu tiên trạng thái BE (tính trên tồn mới + tái sử dụng); BE bản cũ thì tự tính. */
/** Tìm theo mã hoặc tên, không phân biệt hoa thường và dấu tiếng Việt. */
function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase()
}

function matchesQuery(item: { code: string; name: string }, query: string): boolean {
  const needle = foldText(query.trim())
  return needle === '' || foldText(`${item.code} ${item.name}`).includes(needle)
}

function mailerStatus(item: PackagingMaterialStock): StockStatus {
  return item.stockStatus ?? computeStockStatus(item.qtyNew + item.qtyReused, item.reorderLevel)
}

function stockTone(status: StockStatus): 'success' | 'warning' | 'danger' {
  if (status === 'in_stock') return 'success'
  if (status === 'low_stock') return 'warning'
  return 'danger'
}

/** Nền dòng: sắp hết = vàng nhạt, hết = đỏ nhạt. */
function stockRowClass(status: StockStatus): string {
  if (status === 'low_stock') return 'bg-warning-soft'
  if (status === 'out_of_stock') return 'bg-danger-soft'
  return ''
}

const CUSHION_TYPE_LABELS: Record<CushionMaterialType, [string, string]> = {
  foam_corner: ['Góc xốp', 'Foam corner'],
  corrugated_divider: ['Vách ngăn bìa sóng', 'Corrugated divider'],
  air_pillow: ['Túi khí', 'Air pillow'],
  bubble_wrap: ['Xốp bóng khí', 'Bubble wrap'],
  fragile_tape: ['Băng keo hàng dễ vỡ', 'Fragile tape'],
  kraft_paper: ['Giấy kraft', 'Kraft paper'],
  tissue_paper: ['Giấy lụa', 'Tissue paper'],
  tamper_tape: ['Băng keo chống bóc', 'Tamper-evident tape'],
}

function cushionTypeLabel(type: string, vi: boolean): string {
  const pair = CUSHION_TYPE_LABELS[type as CushionMaterialType] as [string, string] | undefined
  return pair ? tx(vi, pair[0], pair[1]) : type
}

function stockLabel(status: StockStatus, vi: boolean): string {
  if (status === 'in_stock') return tx(vi, 'Còn hàng', 'In stock')
  if (status === 'low_stock') return tx(vi, 'Sắp hết', 'Low')
  return tx(vi, 'Hết hàng', 'Out')
}

function kindLabel(kind: string, vi: boolean): string {
  if (kind === 'box') return tx(vi, 'Thùng', 'Box')
  if (kind === 'cushioning') return tx(vi, 'Vật liệu chống sốc', 'Shock protection')
  if (kind === 'mailer') return tx(vi, 'Túi niêm phong', 'Mailer')
  return kind
}

function movementLabel(value: string, vi: boolean): string {
  const labels: Record<string, [string, string]> = {
    purchase: ['Nhập mới', 'Purchase'],
    consume: ['Xuất đóng gói', 'Packed'],
    recover: ['Thu hồi', 'Recovered'],
    internal_use: ['Xuất nội bộ', 'Internal use'],
    discard: ['Loại bỏ', 'Discarded'],
    waste: ['Hao hụt', 'Waste'],
    stock_in: ['Nhập kho', 'Stock in'],
    pack: ['Đóng gói', 'Pack'],
    pack_reused: ['Đóng gói (tái sử dụng)', 'Pack (reused)'],
    new: ['Mới', 'New'],
    reused: ['Tái sử dụng', 'Reused'],
    internal: ['Nội bộ', 'Internal'],
    discarded: ['Đã loại', 'Discarded'],
  }
  const pair = labels[value]
  return pair ? tx(vi, pair[0], pair[1]) : value
}

function useMaterialAccess(role: number | undefined) {
  const admin = role === UserRole.ADMIN
  const warehouse = role === UserRole.WAREHOUSE_STAFF
  const packaging = role === UserRole.PACKAGING_STAFF
  const owner = role === UserRole.STORE_OWNER
  return {
    canSeeSavings: admin || owner,
    // AOFP-847 — đơn giá là đầu vào của Chi phí bao bì: Admin và Chủ shop thấy ngay trong bảng, nhân viên kho thì không.
    canSeePrice: admin || owner,
    canManage: admin,
    canStock: admin || warehouse,
    canSeeEngineLedger: admin || warehouse || packaging,
  }
}

function Banner({ error, notice }: { error: string; notice: string }) {
  if (!error && !notice) return null
  return (
    <p
      className={cn(
        'rounded-md border px-3 py-2 text-sm',
        error
          ? 'border-danger/40 bg-danger-soft text-danger'
          : 'border-success/40 bg-success-soft text-success',
      )}
    >
      {error || notice}
    </p>
  )
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal open onClose={onClose} title={title} closeLabel="Đóng">
      {children}
    </Modal>
  )
}

/** Nút chỉ có icon trong dòng bảng: tên đầy đủ ở Tooltip + aria-label. */
function RowIconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip content={label}>
      <Button variant="ghost" size="sm" iconOnly aria-label={label} onClick={onClick}>
        {children}
      </Button>
    </Tooltip>
  )
}

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-ink">{label}</span>
      {children}
      {hint ? <span className="block text-xs text-ink-subtle">{hint}</span> : null}
    </label>
  )
}

export function PackagingMaterialsPage() {
  const { locale } = usePortal()
  const { session, features } = useAuth()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const vi = locale === 'vi'
  const adminShell = location.pathname.startsWith('/app/admin')
  const access = useMaterialAccess(session?.role)
  const canCosts = session?.role === UserRole.ADMIN || (features ?? []).includes('packaging_costs')
  const tabs = canCosts ? TABS : TABS.filter((id) => id !== 'costs')
  const rawTab = params.get('tab')
  const tab: TabId = tabs.includes(rawTab as TabId) ? (rawTab as TabId) : 'boxes'
  const onlyLow = params.get('low') === '1'
  const [query, setQuery] = useState('')
  const highlightCode = params.get('code')
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([])
  const whParam = params.get('wh')
  const warehouseId = whParam === 'all' ? undefined : (whParam ?? warehouses[0]?.id)

  useEffect(() => {
    let cancelled = false
    void listWarehouses()
      .then((list) => {
        if (!cancelled) setWarehouses(list.map((w) => ({ id: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` })))
      })
      .catch(() => {
        if (!cancelled) setWarehouses([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  function pickWarehouse(id: string) {
    const next = new URLSearchParams(params)
    next.set('wh', id)
    setParams(next, { replace: true })
  }

  const tabLabel: Record<TabId, string> = {
    boxes: tx(vi, 'Thùng', 'Boxes'),
    bags: tx(vi, 'Túi zip', 'Zip bags'),
    mailers: tx(vi, 'Túi niêm phong', 'Mailers'),
    cushions: tx(vi, 'Vật liệu chống sốc', 'Shock protection'),
    stock: tx(vi, 'Kho tái sử dụng', 'Reuse stock'),
    costs: tx(vi, 'Chi phí theo sản phẩm', 'Cost by product'),
  }

  function goTab(id: TabId, low = false) {
    setQuery('')
    const next = new URLSearchParams(params)
    next.set('tab', id)
    next.delete('code')
    if (low) next.set('low', '1')
    else next.delete('low')
    setParams(next, { replace: true })
  }

  return (
    <>
      <PortalTopBar
        breadcrumbs={[
          {
            label: 'OptiPackAI',
            to: adminShell ? '/app/admin' : '/app',
          },
          { label: tx(vi, 'Vật liệu đóng gói', 'Packaging materials') },
        ]}
        warehouseControl={
          <Select
            aria-label={tx(vi, 'Kho', 'Warehouse')}
            placeholder={tx(vi, 'Chọn kho', 'Choose warehouse')}
            value={warehouseId ?? 'all'}
            disabled={warehouses.length === 0}
            onChange={pickWarehouse}
            options={[
              ...warehouses.map((w) => ({ value: w.id, label: w.label })),
              ...(warehouses.length > 1 ? [{ value: 'all', label: tx(vi, 'Tất cả kho (tổng)', 'All warehouses (total)') }] : []),
            ]}
          />
        }
      />
      <div className="flex-1 overflow-auto bg-surface-sunken portal-gutter py-6">
        <div className="mx-auto max-w-7xl space-y-4">
          <PageHeader
            title={tx(vi, 'Vật liệu đóng gói', 'Packaging materials')}
            description={
              access.canSeePrice
                ? tx(
                    vi,
                    'Danh mục, tồn kho và đơn giá của thùng, túi và vật liệu chống sốc. Đơn giá ở đây là số đem ra tính ở tab Chi phí theo sản phẩm.',
                    'Catalog, stock and unit prices of boxes, bags and cushioning. These prices are what the Cost by product tab adds up.',
                  )
                : undefined
            }
          />


          <WarehouseScope.Provider value={{ warehouseId, warehouses }}>
          <Tabs value={tab} onValueChange={(next) => goTab(next as TabId)} className="gap-0">
            <TabsList>
              {tabs.map((id) => (
                // Chi phí là kết quả tính ra, không phải một loại vật liệu: đứng tách về cuối hàng tab.
                <TabsTrigger key={id} value={id} className={id === 'costs' ? 'ml-auto' : undefined}>
                  {tabLabel[id]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {/* Tab chi phí nói về sản phẩm, không về tồn kho: không hiện cảnh báo sắp hết ở đó. */}
          {tab !== 'costs' ? (
            <LowStockSummary
              vi={vi}
              refreshKey={tab}
              tabLabel={tabLabel}
              onPick={(id) => goTab(id, true)}
            />
          ) : null}
          {onlyLow && tab !== 'costs' ? (
            <p className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              {tx(vi, 'Đang lọc: chỉ vật liệu sắp hết / hết.', 'Filtered: low or out of stock only.')}
              <Button variant="link" size="sm" className="text-xs" onClick={() => goTab(tab)}>
                {tx(vi, 'Bỏ lọc', 'Clear filter')}
              </Button>
            </p>
          ) : null}

          <SearchSlot.Provider
            value={
              <div className="relative w-full sm:w-72">
                <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-tertiary" />
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="pl-9"
                  aria-label={tx(vi, 'Tìm theo mã hoặc tên', 'Search by code or name')}
                  placeholder={tx(vi, 'Tìm theo mã hoặc tên…', 'Search by code or name…')}
                />
              </div>
            }
          >
          {tab === 'boxes' ? (
            <BoxesPanel vi={vi} access={access} onlyLow={onlyLow} query={query} highlightCode={highlightCode} />
          ) : null}
          {tab === 'bags' ? (
            <BagsPanel vi={vi} access={access} onlyLow={onlyLow} query={query} highlightCode={highlightCode} />
          ) : null}
          {tab === 'mailers' ? (
            <MailersPanel vi={vi} access={access} onlyLow={onlyLow} query={query} highlightCode={highlightCode} />
          ) : null}
          {tab === 'cushions' ? (
            <CushionsPanel vi={vi} access={access} onlyLow={onlyLow} query={query} highlightCode={highlightCode} />
          ) : null}
          {tab === 'stock' ? <ReuseStockPanel vi={vi} access={access} /> : null}
          </SearchSlot.Provider>
          {tab === 'costs' ? <PackagingCostsPanel vi={vi} /> : null}
          </WarehouseScope.Provider>
        </div>
      </div>
    </>
  )
}

type Access = ReturnType<typeof useMaterialAccess>

/** Ô tìm của trang, đặt vào hàng công cụ của tab đang mở (mỗi tab tự vẽ hàng công cụ của mình). */
const SearchSlot = createContext<ReactNode>(null)

/** Số vật liệu sắp hết / hết theo từng tab. Bấm vào để mở tab đó và lọc đúng các dòng này. */
function LowStockSummary({
  vi,
  refreshKey,
  tabLabel,
  onPick,
}: {
  vi: boolean
  refreshKey: string
  tabLabel: Record<TabId, string>
  onPick: (id: TabId) => void
}) {
  const { warehouseId } = useContext(WarehouseScope)
  const [counts, setCounts] = useState<Partial<Record<TabId, { low: number; out: number }>> | null>(
    null,
  )

  useEffect(() => {
    let cancelled = false
    const tally = (list: { status: StockStatus }[]) => ({
      low: list.filter((row) => row.status === 'low_stock').length,
      out: list.filter((row) => row.status === 'out_of_stock').length,
    })
    void Promise.all([
      listPackagingBoxes(true, warehouseId),
      listPackagingBags(true, warehouseId),
      listCushionMaterials(true, warehouseId),
      listPackagingMaterials(false, warehouseId),
    ])
      .then(([boxes, bags, cushions, materials]) => {
        if (cancelled) return
        setCounts({
          boxes: tally(boxes.map((row) => ({ status: row.stockStatus }))),
          bags: tally(
            bags.map((row) => ({ status: computeStockStatus(row.quantityOnHand, row.reorderLevel) })),
          ),
          mailers: tally(
            materials
              .filter((row) => row.kind === 'mailer')
              .map((row) => ({ status: mailerStatus(row) })),
          ),
          cushions: tally(cushions.map((row) => ({ status: row.stockStatus }))),
        })
      })
      .catch(() => {
        if (!cancelled) setCounts(null)
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey, warehouseId])

  if (!counts) return null
  const entries = (Object.entries(counts) as [TabId, { low: number; out: number }][]).filter(
    ([, value]) => value.low + value.out > 0,
  )
  if (entries.length === 0) return null
  const total = entries.reduce((sum, [, value]) => sum + value.low + value.out, 0)

  return (
    <div className="flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-warning/40 bg-warning-soft px-3 py-1.5 text-sm text-warning">
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="size-4 shrink-0" aria-hidden />
        {tx(
          vi,
          `${total} vật liệu sắp hết hoặc đã hết`,
          `${total} materials are low or out of stock`,
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {entries.map(([id, value]) => (
          <Button
            key={id}
            variant="secondary"
            size="sm"
            className="h-7 border-warning/40 text-xs"
            onClick={() => onPick(id)}
          >
            {tabLabel[id]}:{' '}
            {value.out > 0 ? tx(vi, `${value.out} hết`, `${value.out} out`) : ''}
            {value.out > 0 && value.low > 0 ? ' · ' : ''}
            {value.low > 0 ? tx(vi, `${value.low} sắp hết`, `${value.low} low`) : ''}
          </Button>
        ))}
      </div>
    </div>
  )
}

/** Kho tái sử dụng: chỉ hàng hoàn được kiểm và dùng lại (thùng, vật tư có `reusable`). Tồn mới xem ở tab riêng. */
function ReuseStockPanel({ vi, access }: { vi: boolean; access: Access }) {
  const { warehouseId } = useContext(WarehouseScope)
  const [rows, setRows] = useState<PackagingMaterialStock[]>([])
  const [savings, setSavings] = useState<PackagingMaterialsSavings | null>(null)
  const [includeInactive, setIncludeInactive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<
    | { kind: 'edit' | 'internal' | 'ledger'; item: PackagingMaterialStock }
    | { kind: 'deactivate'; item: PackagingMaterialStock }
    | null
  >(null)
  const [ledger, setLedger] = useState<PackagingMaterialMovement[]>([])

  async function load() {
    setLoading(true)
    setError('')
    try {
      const list = await listPackagingMaterials(includeInactive, warehouseId)
      setRows(list)
      setSavings(access.canSeeSavings ? await getPackagingMaterialsSavings() : null)
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void listPackagingMaterials(includeInactive, warehouseId)
      .then(async (list) => {
        if (cancelled) return
        setRows(list)
        if (access.canSeeSavings) {
          const next = await getPackagingMaterialsSavings()
          if (!cancelled) setSavings(next)
        } else if (!cancelled) {
          setSavings(null)
        }
        if (!cancelled) setError('')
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
  }, [access.canSeeSavings, includeInactive, warehouseId])

  const reusableRows = useMemo(
    () => rows.filter((item) => item.reusable && item.kind !== 'mailer'),
    [rows],
  )
  const paging = usePagedTable(reusableRows)
  // Ngăn "dùng nội bộ" không còn nhận thêm từ web; chỉ hiện khi còn tồn cũ (hoặc app mobile ghi vào).
  const hasInternal = reusableRows.some((item) => item.qtyInternal > 0)
  const columns = hasInternal ? 5 : 4

  async function openLedger(item: PackagingMaterialStock) {
    setDialog({ kind: 'ledger', item })
    setLedger([])
    setBusy(true)
    setError('')
    try {
      setLedger(await listPackagingMaterialMovements(item.code, 50))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-4">
      <Banner error={error} notice={notice} />
      <p className="text-xs text-ink-muted">
        {tx(
          vi,
          'Hàng hoàn được nhân viên đánh giá dùng lại được. Số này đã tính trong cột Tồn ở tab Thùng và Vật liệu chống sốc.',
          'Returned items that staff marked as reusable. They are already counted in On hand on the Boxes and Shock protection tabs.',
        )}
      </p>
      {savings ? <SavingsCards vi={vi} savings={savings} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Checkbox checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} label={tx(vi, 'Hiện mục đã tắt', 'Show inactive')} />
        <Button variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="mr-1 size-4" />
          {tx(vi, 'Tải lại', 'Reload')}
        </Button>
      </div>
      <div className="rounded-lg border border-line bg-surface">
        <div className="overflow-auto">
        <Table className="w-full min-w-[720px] text-left text-sm">
          <TableHeader className="border-b border-line text-xs text-ink-muted">
            <TableRow>
              <TableHead className="px-3 py-2">{tx(vi, 'Mã / tên', 'Code / name')}</TableHead>
              <TableHead className="px-3 py-2">{tx(vi, 'Loại', 'Kind')}</TableHead>
              <TableHead className="px-3 py-2">{tx(vi, 'Dùng lại được', 'Reusable')}</TableHead>
              {hasInternal ? (
                <TableHead className="px-3 py-2">{tx(vi, 'Tồn cũ dùng nội bộ', 'Older internal stock')}</TableHead>
              ) : null}
              <TableHead className="px-3 py-2" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={columns} className="px-3 py-6 text-ink-muted">
                  <LoadingSkeleton label={tx(vi, 'Đang tải…', 'Loading…')} rows={4} />
                </TableCell>
              </TableRow>
            ) : null}
            {!loading && reusableRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns} className="px-3 py-6 text-ink-muted">
                  {tx(vi, 'Chưa có hàng hoàn dùng lại được.', 'No reusable returned items yet.')}
                </TableCell>
              </TableRow>
            ) : null}
            {paging.pagedItems.map((item) => (
              <TableRow key={item.code} className="border-t border-line">
                <TableCell className="px-3 py-2">
                  <div className="font-medium text-ink">
                    {item.code}{' '}
                    {!item.isActive ? (
                      <Badge tone="default">{tx(vi, 'Đã tắt', 'Off')}</Badge>
                    ) : null}
                  </div>
                  <div className="text-xs text-ink-muted">{item.name}</div>
                  {item.kind === 'box' &&
                  item.lengthCm != null &&
                  item.widthCm != null &&
                  item.heightCm != null ? (
                    <div className="text-xs text-ink-muted">
                      {formatDimsCm(item.lengthCm, item.widthCm, item.heightCm)}
                    </div>
                  ) : null}
                  {item.kind === 'cushioning' ? <div className="text-xs text-ink-muted">{cushionSizeText(item, vi)}</div> : null}
                </TableCell>
                <TableCell className="px-3 py-2">{kindLabel(item.kind, vi)}</TableCell>
                <TableCell className="px-3 py-2">{item.qtyReused}</TableCell>
                {hasInternal ? <TableCell className="px-3 py-2">{item.qtyInternal}</TableCell> : null}
                <TableCell className="px-3 py-2">
                  <div className="flex flex-wrap justify-end gap-1">
                    <Button variant="ghost" onClick={() => void openLedger(item)}>
                      {tx(vi, 'Lịch sử nhập/xuất', 'Movement history')}
                    </Button>
                    {access.canStock && item.isActive && item.qtyInternal > 0 ? (
                      <Button
                        variant="secondary"
                        onClick={() => setDialog({ kind: 'internal', item })}
                      >
                        {tx(vi, 'Xuất dùng nội bộ', 'Issue for internal use')}
                      </Button>
                    ) : null}
                    {access.canManage ? (
                      <>
                        <Button variant="ghost" onClick={() => setDialog({ kind: 'edit', item })}>
                          {tx(vi, 'Sửa', 'Edit')}
                        </Button>
                        {item.isActive ? (
                          <Button
                            variant="ghost"
                            onClick={() => setDialog({ kind: 'deactivate', item })}
                          >
                            {tx(vi, 'Tắt', 'Deactivate')}
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            disabled={busy}
                            onClick={() => {
                              setBusy(true)
                              void reactivatePackagingMaterial(item.code)
                                .then(() => {
                                  setNotice(tx(vi, 'Đã bật lại.', 'Reactivated.'))
                                  return load()
                                })
                                .catch((err: unknown) => setError(formatApiError(err)))
                                .finally(() => setBusy(false))
                            }}
                          >
                            {tx(vi, 'Bật lại', 'Reactivate')}
                          </Button>
                        )}
                      </>
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
        {!loading ? <MaterialPager vi={vi} paging={paging} /> : null}
      </div>

      {dialog?.kind === 'edit' ? (
        <EditMaterialDialog
          vi={vi}
          item={dialog.item}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog?.kind === 'internal' ? (
        <StockActionDialog
          vi={vi}
          mode="internal"
          item={dialog.item}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog?.kind === 'ledger' ? (
        <Dialog
          title={`${tx(vi, 'Lịch sử nhập/xuất', 'Movement history')} ${dialog.item.code}`}
          onClose={() => setDialog(null)}
        >
          <MovementTable vi={vi} rows={ledger} busy={busy} />
        </Dialog>
      ) : null}
      <ConfirmDialog
        open={dialog?.kind === 'deactivate'}
        title={tx(vi, 'Tắt vật liệu', 'Deactivate material')}
        description={
          dialog?.kind === 'deactivate'
            ? tx(
                vi,
                `Tắt ${dialog.item.code}? Chỉ tắt được khi không còn tồn.`,
                `Deactivate ${dialog.item.code}? Only when no stock is left.`,
              )
            : ''
        }
        confirmLabel={tx(vi, 'Tắt', 'Deactivate')}
        cancelLabel={tx(vi, 'Huỷ', 'Cancel')}
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          if (dialog?.kind !== 'deactivate') return
          setBusy(true)
          void deactivatePackagingMaterial(dialog.item.code)
            .then(() => {
              setNotice(tx(vi, 'Đã tắt.', 'Deactivated.'))
              setDialog(null)
              return load()
            })
            .catch((err: unknown) => setError(formatApiError(err)))
            .finally(() => setBusy(false))
        }}
      />
    </section>
  )
}

/** Túi niêm phong (mailer): BE lưu chung bảng vật liệu, `kind = 'mailer'`. Tồn = tồn mới. */
function MailersPanel({
  vi,
  access,
  onlyLow,
  query,
  highlightCode,
}: {
  vi: boolean
  access: Access
  onlyLow: boolean
  query: string
  highlightCode: string | null
}) {
  const { warehouseId } = useContext(WarehouseScope)
  const [transferCode, setTransferCode] = useState<string | null>(null)
  const [rows, setRows] = useState<PackagingMaterialStock[]>([])
  const [showInactive, setShowInactive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<
    | 'create'
    | { kind: 'edit' | 'purchase' | 'ledger'; item: PackagingMaterialStock }
    | null
  >(null)
  const [ledger, setLedger] = useState<PackagingMaterialMovement[]>([])

  async function load() {
    setLoading(true)
    setError('')
    try {
      setRows((await listPackagingMaterials(showInactive, warehouseId)).filter((row) => row.kind === 'mailer'))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void listPackagingMaterials(showInactive, warehouseId)
      .then((list) => {
        if (cancelled) return
        setRows(list.filter((row) => row.kind === 'mailer'))
        setError('')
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
  }, [showInactive, warehouseId])

  async function openLedger(item: PackagingMaterialStock) {
    setDialog({ kind: 'ledger', item })
    setLedger([])
    setBusy(true)
    try {
      setLedger(await listPackagingMaterialMovements(item.code, 50))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  const visible = useMemo(
    () => rows.filter((item) => (!onlyLow || mailerStatus(item) !== 'in_stock') && matchesQuery(item, query)),
    [rows, onlyLow, query],
  )
  const paging = useCatalogPaging(visible, highlightCode)

  return (
    <section className="space-y-3">
      <Banner error={error} notice={notice} />
      <Toolbar
        vi={vi}
        loading={loading}
        showInactive={showInactive}
        onToggle={setShowInactive}
        onReload={() => void load()}
        onCreate={access.canManage ? () => setDialog('create') : undefined}
        createLabel={tx(vi, 'Thêm túi niêm phong', 'Add mailer')}
      />
      <CatalogTable
        vi={vi}
        loading={loading}
        empty={tx(vi, 'Chưa có túi niêm phong.', 'No mailers yet.')}
        pager={<MaterialPager vi={vi} paging={paging} />}
        headers={[
          tx(vi, 'Mã / tên', 'Code / name'),
          tx(vi, 'Khổ trải (cm)', 'Flat size (cm)'),
          tx(vi, 'Tồn', 'On hand'),
          tx(vi, 'Trạng thái', 'Status'),
          ...(access.canSeePrice ? [tx(vi, 'Đơn giá', 'Unit price')] : []),
          '',
        ]}
      >
        {paging.pagedItems.map((item) => {
          const status = mailerStatus(item)
          return (
            <TableRow
              key={item.code}
              className={cn(
                'border-t border-line',
                stockRowClass(status),
                highlightCode === item.code && 'ring-2 ring-inset ring-primary',
              )}
            >
              <TableCell className="px-3 py-2">
                <div className="font-medium text-ink">{item.code}</div>
                <div className="text-xs text-ink-muted">
                  {item.name}
                  {!item.isActive ? ` · ${tx(vi, 'đã tắt', 'off')}` : ''}
                </div>
              </TableCell>
              <TableCell className="px-3 py-2">
                {item.widthCm != null && item.lengthCm != null
                  ? `${formatCm(item.widthCm)} × ${formatCm(item.lengthCm)} cm`
                  : '—'}
              </TableCell>
              <StockCell value={item.qtyNew + item.qtyReused} />
              <StatusCell vi={vi} status={status} reorderLevel={item.reorderLevel} />
              {access.canSeePrice ? <PriceCell vi={vi} value={item.unitCostVnd} /> : null}
              <TableCell className="px-3 py-2">
                <RowActions
                  vi={vi}
                  canStock={access.canStock}
                  canManage={access.canManage}
                  canLedger={access.canSeeEngineLedger}
                  active={item.isActive}
                  onLedger={() => void openLedger(item)}
                  onStock={() => setDialog({ kind: 'purchase', item })}
                  onTransfer={() => setTransferCode(item.code)}
                  onEdit={() => setDialog({ kind: 'edit', item })}
                  model3d={
                    <MaterialModelButton
                      vi={vi}
                      code={item.code}
                      kind="mailer"
                      canManage={access.canManage}
                      bag={{ widthMm: (item.widthCm ?? 0) * 10, lengthMm: (item.lengthCm ?? 0) * 10 }}
                    />
                  }
                />
              </TableCell>
            </TableRow>
          )
        })}
      </CatalogTable>
      {dialog === 'create' ? (
        <CreateMaterialDialog
          vi={vi}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'edit' ? (
        <EditMaterialDialog
          vi={vi}
          item={dialog.item}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {transferCode ? (
        <TransferDialog
          vi={vi}
          code={transferCode}
          onClose={() => setTransferCode(null)}
          onDone={(message) => {
            setNotice(message)
            setTransferCode(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'purchase' ? (
        <StockActionDialog
          vi={vi}
          mode="purchase"
          item={dialog.item}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'ledger' ? (
        <Dialog
          title={`${tx(vi, 'Lịch sử nhập/xuất', 'Movement history')} ${dialog.item.code}`}
          onClose={() => setDialog(null)}
        >
          <MovementTable vi={vi} rows={ledger} busy={busy} />
        </Dialog>
      ) : null}
    </section>
  )
}

function SavingsCards({
  vi,
  savings,
}: {
  vi: boolean
  savings: PackagingMaterialsSavings
}) {
  const cards = [
    [tx(vi, 'Tỷ lệ tái sử dụng', 'Reuse rate'), `${savings.reuseRate.toLocaleString('vi-VN')}%`],
    [tx(vi, 'Đã dùng mới', 'Used new'), String(savings.unitsConsumedNew)],
    [tx(vi, 'Đã dùng tái sử dụng', 'Used reused'), String(savings.unitsConsumedReused)],
    [tx(vi, 'Đã thu hồi', 'Recovered'), String(savings.unitsRecovered)],
    [tx(vi, 'Theo gợi ý', 'Followed plan'), `${savings.recommendationFollowRate.toLocaleString('vi-VN')}%`],
  ] as const
  return (
    <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {cards.map(([label, value]) => (
        <div key={label} className="rounded-lg border border-line bg-surface p-3">
          <p className="text-xs text-ink-muted">{label}</p>
          <p className="mt-1 text-sm font-semibold text-ink">{value}</p>
        </div>
      ))}
    </div>
  )
}

function MovementTable({
  vi,
  rows,
  busy,
}: {
  vi: boolean
  rows: Array<PackagingMaterialMovement | CatalogMovement>
  busy: boolean
}) {
  if (busy) {
    return <p className="text-sm text-ink-muted">{tx(vi, 'Đang tải sổ…', 'Loading ledger…')}</p>
  }
  if (rows.length === 0) {
    return <p className="text-sm text-ink-muted">{tx(vi, 'Chưa có dòng sổ.', 'No movements.')}</p>
  }
  return (
    <Table className="text-left text-xs tabular-nums [&_td]:h-auto [&_td]:px-0 [&_td]:pr-3 [&_td]:align-top [&_td]:text-xs [&_td:last-child]:pr-0 [&_th]:h-auto [&_th]:bg-transparent [&_th]:px-0 [&_th]:pr-3 [&_th:last-child]:pr-0">
      <TableHeader className="text-ink-muted">
        <TableRow>
          <TableHead className="py-1 whitespace-nowrap">{tx(vi, 'Thời điểm', 'When')}</TableHead>
          <TableHead className="py-1">{tx(vi, 'Loại', 'Type')}</TableHead>
          <TableHead className="py-1">{tx(vi, 'Lượng', 'Qty')}</TableHead>
          <TableHead className="py-1">{tx(vi, 'Ghi chú', 'Note')}</TableHead>
          <TableHead className="py-1">{tx(vi, 'Phiếu NCC', 'Supplier slip')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => {
          const isG4 = 'materialCode' in row
          const reason = isG4 ? row.type : row.reason
          return (
            <TableRow key={`${row.createdAt ?? 'row'}-${index}`} className="border-t border-line">
              <TableCell className="py-1 whitespace-nowrap">{row.createdAt ? formatDateTime(row.createdAt) : '—'}</TableCell>
              <TableCell className="py-1">
                {movementLabel(reason, vi)}
                {isG4 ? ` · ${movementLabel(row.condition, vi)}` : ''}
              </TableCell>
              <TableCell className="py-1">{row.delta}</TableCell>
              <TableCell className="py-1">{row.note ?? '—'}</TableCell>
              <TableCell className="space-y-0.5 py-1">
                <OcrStatusBadge status={row.ocrStatus} vi={vi} />
                <PhotoSuspectBadge suspect={row.photoSuspect} vi={vi} />
                {row.ocrQuantity !== null ? (
                  <span className="block text-ink-muted">
                    {tx(vi, 'Phiếu ghi', 'Slip')} {row.ocrQuantity}
                  </span>
                ) : null}
                {row.mismatchReason ? <span className="block text-danger">{row.mismatchReason}</span> : null}
                {row.documentPhotoUrls.map((url, i) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="mr-1 text-primary underline">
                    {tx(vi, 'Ảnh', 'Photo')} {i + 1}
                  </a>
                ))}
                {row.ocrStatus === null && row.documentPhotoUrls.length === 0 ? '—' : null}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

/** Thêm túi niêm phong. Thùng và vật tư chèn thêm ở tab riêng của chúng (một nơi, một đơn vị). */
function CreateMaterialDialog({
  vi,
  onClose,
  onDone,
}: {
  vi: boolean
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const code = String(data.get('code') ?? '').trim().toUpperCase()
    const name = String(data.get('name') ?? '').trim()
    if (!/^[A-Z0-9-]{2,20}$/.test(code)) {
      setError(tx(vi, 'Mã chỉ gồm A-Z, số, gạch ngang, 2–20 ký tự.', 'Code must be 2–20 letters, digits or hyphens.'))
      return
    }
    if (name.length < 2) {
      setError(tx(vi, 'Điền tên.', 'Fill the name.'))
      return
    }
    const widthMm = cmInputToMm(String(data.get('width') ?? ''))
    const lengthMm = cmInputToMm(String(data.get('length') ?? ''))
    const tareG = gramInputToG(String(data.get('tare') ?? ''))
    const maxLoadText = String(data.get('maxLoad') ?? '').trim()
    const maxLoadG = maxLoadText === '' ? null : kgInputToG(maxLoadText)
    if (widthMm === null || lengthMm === null || tareG === null) {
      setError(
        tx(
          vi,
          'Túi niêm phong cần rộng, dài (cm) và khối lượng túi (g).',
          'A mailer needs width, length (cm) and bag weight (g).',
        ),
      )
      return
    }
    if (maxLoadText !== '' && (maxLoadG === null || maxLoadG <= 0)) {
      setError(tx(vi, 'Tải tối đa (kg) phải lớn hơn 0.', 'Max load (kg) must be greater than 0.'))
      return
    }
    const price = readPrice(data, PACKAGE_MAX_PRICE_VND)
    if (price === undefined) {
      setError(priceTooHigh(vi, PACKAGE_MAX_PRICE_VND))
      return
    }
    setBusy(true)
    void createPackagingMaterial({
      code,
      name,
      kind: 'mailer',
      unitCostVnd: price ?? 0,
      maxReuseCycles: 1,
      reusable: false,
      // BE nhận cm cho kích thước túi (số thực), nên gửi lại giá trị cm đã làm tròn theo mm.
      lengthCm: mmToCm(lengthMm),
      widthCm: mmToCm(widthMm),
      tareG,
      maxLoadG: maxLoadG ?? undefined,
    })
      .then(() => onDone(tx(vi, 'Đã thêm túi niêm phong.', 'Mailer added.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={tx(vi, 'Thêm túi niêm phong', 'Add mailer')} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Mã', 'Code')}>
          <Input name="code" required maxLength={20} />
        </Field>
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" required minLength={2} maxLength={120} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Rộng khổ trải (cm)', 'Flat width (cm)')}>
            <Input name="width" inputMode="decimal" />
          </Field>
          <Field label={tx(vi, 'Dài khổ trải (cm)', 'Flat length (cm)')}>
            <Input name="length" inputMode="decimal" />
          </Field>
          <Field label={tx(vi, 'Khối lượng túi (g)', 'Bag weight (g)')}>
            <Input name="tare" inputMode="decimal" />
          </Field>
          <Field label={tx(vi, 'Tải tối đa (kg, có thể để trống)', 'Max load (kg, optional)')}>
            <Input name="maxLoad" inputMode="decimal" />
          </Field>
        </div>
        <PriceField vi={vi} />
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Lưu', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

/** Dòng kích thước của vật liệu đệm trong bảng: "40 × 30 cm · dày 5 mm"; chưa khai thì nhắc khai. */
function cushionSizeText(item: { lengthCm: number | null; widthCm: number | null; heightCm: number | null }, vi: boolean): string {
  const num = (value: number): string => value.toLocaleString(vi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 2 })
  const parts = [
    item.lengthCm != null && item.widthCm != null ? `${num(item.lengthCm)} × ${num(item.widthCm)} cm` : '',
    item.heightCm != null ? tx(vi, `dày ${num(item.heightCm * 10)} mm`, `${num(item.heightCm * 10)} mm thick`) : '',
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : tx(vi, 'Chưa khai kích thước', 'No size entered')
}

/** Ba ô Dài × Rộng × Dày của một đơn vị vật liệu đệm — hộp sửa ở tab Vật tư và ở kho chung dùng chung. */
function CushionSizeFields({ vi, item }: { vi: boolean; item: { lengthCm: number | null; widthCm: number | null; heightCm: number | null } }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-ink">{tx(vi, 'Kích thước một đơn vị (cm)', 'Size of one unit (cm)')}</legend>
      <div className="grid grid-cols-3 gap-2">
        <Field label={tx(vi, 'Dài', 'Length')}>
          <Input name="length_cm" inputMode="decimal" defaultValue={item.lengthCm ?? ''} placeholder="40" />
        </Field>
        <Field label={tx(vi, 'Rộng', 'Width')}>
          <Input name="width_cm" inputMode="decimal" defaultValue={item.widthCm ?? ''} placeholder="30" />
        </Field>
        <Field label={tx(vi, 'Dày', 'Thickness')}>
          <Input name="height_cm" inputMode="decimal" defaultValue={item.heightCm ?? ''} placeholder="0,5" />
        </Field>
      </div>
      <p className="text-xs text-ink-muted">
        {tx(
          vi,
          'Độ dày là của một lớp (một tấm, một tờ, một gối). Lớp lót đáy thùng dùng số này để tính chỗ còn lại cho hàng; để trống thì hệ thống dùng độ dày mặc định theo loại.',
          'Thickness is for one layer. The bottom layer of a box uses it to work out the room left for goods; left empty, a default per type is used.',
        )}
      </p>
    </fieldset>
  )
}

/** Đọc 3 ô kích thước của vật liệu đệm; ô trống = không gửi; số ngoài khoảng → null. */
function readCushionSize(data: FormData): { lengthCm?: number; widthCm?: number; heightCm?: number } | null {
  const out: { lengthCm?: number; widthCm?: number; heightCm?: number } = {}
  const fields = [
    ['length_cm', 'lengthCm', 1, 500],
    ['width_cm', 'widthCm', 1, 500],
    ['height_cm', 'heightCm', 0.01, 50],
  ] as const
  for (const [name, key, min, max] of fields) {
    const raw = String(data.get(name) ?? '').trim().replace(',', '.')
    if (raw === '') continue
    const value = Number(raw)
    if (!Number.isFinite(value) || value < min || value > max) return null
    out[key] = value
  }
  return out
}

function EditMaterialDialog({
  vi,
  item,
  onClose,
  onDone,
}: {
  vi: boolean
  item: PackagingMaterialStock
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    if (name.length < 2) {
      setError(tx(vi, 'Tên chưa hợp lệ.', 'Name is invalid.'))
      return
    }
    const price = readPrice(data, PACKAGE_MAX_PRICE_VND)
    if (price === undefined) {
      setError(priceTooHigh(vi, PACKAGE_MAX_PRICE_VND))
      return
    }
    // Vật liệu đệm: kích thước một đơn vị, ô nào để trống thì giữ nguyên số đang có.
    const size = item.kind === 'cushioning' ? readCushionSize(data) : {}
    if (size === null) {
      setError(tx(vi, 'Kích thước chưa hợp lệ: dài, rộng từ 1 đến 500 cm; độ dày từ 0,01 đến 50 cm.', 'Invalid size: length and width 1–500 cm; thickness 0.01–50 cm.'))
      return
    }
    setBusy(true)
    void updatePackagingMaterial(item.code, {
      name,
      unitCostVnd: price ?? 0,
      reusable: data.get('reusable') === 'on',
      ...size,
    })
      .then(() => onDone(tx(vi, 'Đã cập nhật.', 'Updated.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={`${tx(vi, 'Sửa', 'Edit')} ${item.code}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" defaultValue={item.name} required />
        </Field>
        <PriceField vi={vi} value={item.unitCostVnd || undefined} />
        {item.kind === 'cushioning' ? <CushionSizeFields vi={vi} item={item} /> : null}
        <Checkbox name="reusable" defaultChecked={item.reusable} label={tx(vi, 'Cho phép tái sử dụng', 'Reusable')} />
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Lưu', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

function StockActionDialog({
  vi,
  mode,
  item,
  onClose,
  onDone,
}: {
  vi: boolean
  mode: 'purchase' | 'internal'
  item: PackagingMaterialStock
  onClose: () => void
  onDone: (message: string) => void
}) {
  const { warehouseId } = useContext(WarehouseScope)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const internal = mode === 'internal'
  const [qtyText, setQtyText] = useState('')
  const evidenceKey = `receipt-evidence:material:${item.code}`
  const [evidence, setEvidence] = useDraft<ReceiptEvidenceState>(evidenceKey, EMPTY_RECEIPT_EVIDENCE)
  const capProblem = internal ? null : intakeCapProblem(vi, item.kind, positiveInt(qtyText))
  const evidenceProblem = internal ? null : receiptEvidenceProblem(evidence, positiveInt(qtyText) ?? 0, vi)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const quantity = positiveInt(qtyText)
    const note = String(data.get('note') ?? '').trim()
    if (quantity === null) {
      setError(tx(vi, 'Số lượng phải là số nguyên dương.', 'Quantity must be a positive integer.'))
      return
    }
    if (internal && note.length < 3) {
      setError(tx(vi, 'Mục đích xuất nội bộ cần ít nhất 3 ký tự.', 'Internal-use purpose needs at least 3 characters.'))
      return
    }
    if (capProblem ?? evidenceProblem) {
      setError(capProblem ?? evidenceProblem ?? '')
      return
    }
    setBusy(true)
    const action = internal
      ? internalUsePackagingMaterial(item.code, quantity, note, warehouseId)
      : purchasePackagingMaterial(
          item.code,
          quantity,
          note,
          { ...receiptEvidencePayload(evidence), supplier_document_no: String(data.get('documentNo') ?? '').trim() || undefined },
          warehouseId,
        )
    void action
      .then(() => {
        if (!internal) clearDraft(evidenceKey)
        onDone(
          internal
            ? tx(vi, 'Đã xuất nội bộ.', 'Issued for internal use.')
            : tx(vi, 'Đã nhập hàng mới.', 'New stock received.'),
        )
      })
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog
      title={
        internal
          ? `${tx(vi, 'Xuất nội bộ', 'Internal use')} ${item.code}`
          : `${tx(vi, 'Nhập mới', 'Receive')} ${item.code}`
      }
      onClose={onClose}
    >
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <p className="text-xs text-ink-muted">
          {internal
            ? tx(vi, `Nội bộ đang có ${item.qtyInternal}.`, `Internal stock is ${item.qtyInternal}.`)
            : tx(vi, `Tồn mới đang là ${item.qtyNew}.`, `New stock is ${item.qtyNew}.`)}
        </p>
        {internal ? (
          <Field label={tx(vi, 'Số lượng', 'Quantity')}>
            <Input
              name="quantity"
              inputMode="numeric"
              required
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value)}
            />
          </Field>
        ) : (
          <ReceiptEvidencePanel
            vi={vi}
            itemCodes={[item.code]}
            quantity={positiveInt(qtyText) ?? 0}
            onQuantityChange={(q) => setQtyText(q > 0 ? String(q) : '')}
            value={evidence}
            onChange={setEvidence}
          >
            <SlipExtras vi={vi} capProblem={capProblem} />
          </ReceiptEvidencePanel>
        )}
        <Field label={internal ? tx(vi, 'Mục đích', 'Purpose') : tx(vi, 'Ghi chú', 'Note')}>
          <Input name="note" maxLength={500} />
        </Field>
        {evidenceProblem ? (
          <p role="status" className="text-xs text-ink-muted">
            {evidenceProblem}
          </p>
        ) : null}
        <FormActions>
          <Button type="submit" disabled={busy || capProblem !== null || evidenceProblem !== null}>
            {tx(vi, 'Xác nhận', 'Confirm')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

function BoxesPanel({
  vi,
  access,
  onlyLow,
  query,
  highlightCode,
}: {
  vi: boolean
  access: Access
  onlyLow: boolean
  query: string
  highlightCode: string | null
}) {
  const { warehouseId } = useContext(WarehouseScope)
  const [transferCode, setTransferCode] = useState<string | null>(null)
  const [rows, setRows] = useState<PackagingBox[]>([])
  const [showInactive, setShowInactive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<
    | 'create'
    | { kind: 'stock' | 'edit' | 'ledger'; item: PackagingBox }
    | null
  >(null)
  const [ledger, setLedger] = useState<CatalogMovement[]>([])
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      setRows(await listPackagingBoxes(!showInactive, warehouseId))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void listPackagingBoxes(!showInactive, warehouseId)
      .then((next) => {
        if (!cancelled) {
          setRows(next)
          setError('')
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
  }, [showInactive, warehouseId])

  async function openLedger(item: PackagingBox) {
    setDialog({ kind: 'ledger', item })
    setLedger([])
    setBusy(true)
    try {
      setLedger(await listBoxMovements(item.id))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  const visible = useMemo(
    () => rows.filter((item) => (!onlyLow || item.stockStatus !== 'in_stock') && matchesQuery(item, query)),
    [rows, onlyLow, query],
  )
  const paging = useCatalogPaging(visible, highlightCode)

  return (
    <section className="space-y-3">
      <Banner error={error} notice={notice} />
      <Toolbar
        vi={vi}
        loading={loading}
        showInactive={showInactive}
        onToggle={setShowInactive}
        onReload={() => void load()}
        onCreate={access.canManage ? () => setDialog('create') : undefined}
        createLabel={tx(vi, 'Thêm thùng', 'Add box')}
      />
      <CatalogTable
        vi={vi}
        loading={loading}
        empty={tx(vi, 'Chưa có thùng.', 'No boxes yet.')}
        pager={<MaterialPager vi={vi} paging={paging} />}
        headers={[
          tx(vi, 'Mã / tên', 'Code / name'),
          tx(vi, 'Lòng thùng (cm)', 'Inner size (cm)'),
          tx(vi, 'Còn dùng được', 'Available'),
          tx(vi, 'Trạng thái', 'Status'),
          ...(access.canSeePrice ? [tx(vi, 'Đơn giá', 'Unit price')] : []),
          '',
        ]}
      >
        {paging.pagedItems.map((item) => (
          <TableRow
            key={item.id}
            className={cn(
              'border-t border-line',
              stockRowClass(item.stockStatus),
              highlightCode === item.code && 'ring-2 ring-inset ring-primary',
            )}
          >
            <TableCell className="px-3 py-2">
              <div className="font-medium text-ink">{item.code}</div>
              <div className="text-xs text-ink-muted">{item.name}</div>
            </TableCell>
            <TableCell className="px-3 py-2">
              {formatDimsMmAsCm(item.inner.lengthMm, item.inner.widthMm, item.inner.heightMm)}
            </TableCell>
            <StockCell value={item.available} detail={tx(vi, `tồn ${String(item.quantityOnHand)} · đang giữ ${String(item.reserved)}`, `on hand ${String(item.quantityOnHand)} · reserved ${String(item.reserved)}`)} />
            <StatusCell vi={vi} status={item.stockStatus} reorderLevel={item.reorderLevel} />
            {access.canSeePrice ? <PriceCell vi={vi} value={item.priceVnd} /> : null}
            <TableCell className="px-3 py-2">
              <RowActions
                vi={vi}
                canStock={access.canStock}
                canManage={access.canManage}
                canLedger={access.canSeeEngineLedger}
                active={item.isActive}
                onLedger={() => void openLedger(item)}
                onStock={() => setDialog({ kind: 'stock', item })}
                onTransfer={() => setTransferCode(item.code)}
                onEdit={() => setDialog({ kind: 'edit', item })}
                model3d={
                  <MaterialModelButton
                    vi={vi}
                    code={item.code}
                    kind="box"
                    canManage={access.canManage}
                    carton={item}
                  />
                }
              />
            </TableCell>
          </TableRow>
        ))}
      </CatalogTable>
      {dialog === 'create' ? (
        <BoxForm
          vi={vi}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {transferCode ? (
        <TransferDialog
          vi={vi}
          code={transferCode}
          onClose={() => setTransferCode(null)}
          onDone={(message) => {
            setNotice(message)
            setTransferCode(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'stock' ? (
        <QuantityDialog
          vi={vi}
          title={`${tx(vi, 'Nhập thùng', 'Receive boxes')} ${dialog.item.code}`}
          itemCode={dialog.item.code}
          kind="box"
          onClose={() => setDialog(null)}
          onSubmit={(quantity, note, evidence) => stockInPackagingBox(dialog.item.id, quantity, note, evidence, warehouseId)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'edit' ? (
        <BoxEditForm
          vi={vi}
          item={dialog.item}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'ledger' ? (
        <Dialog title={`${tx(vi, 'Lịch sử nhập/xuất', 'Movement history')} ${dialog.item.code}`} onClose={() => setDialog(null)}>
          <MovementTable vi={vi} rows={ledger} busy={busy} />
        </Dialog>
      ) : null}
    </section>
  )
}

function BagsPanel({
  vi,
  access,
  onlyLow,
  query,
  highlightCode,
}: {
  vi: boolean
  access: Access
  onlyLow: boolean
  query: string
  highlightCode: string | null
}) {
  const { warehouseId } = useContext(WarehouseScope)
  const [transferCode, setTransferCode] = useState<string | null>(null)
  const [rows, setRows] = useState<PackagingBag[]>([])
  const [showInactive, setShowInactive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<
    'create' | { kind: 'stock' | 'edit'; item: PackagingBag } | null
  >(null)

  async function load() {
    setLoading(true)
    setError('')
    try {
      setRows(await listPackagingBags(!showInactive, warehouseId))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void listPackagingBags(!showInactive, warehouseId)
      .then((next) => {
        if (!cancelled) {
          setRows(next)
          setError('')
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
  }, [showInactive, warehouseId])

  const visible = useMemo(
    () =>
      rows.filter(
        (item) =>
          (!onlyLow || computeStockStatus(item.quantityOnHand, item.reorderLevel) !== 'in_stock') &&
          matchesQuery(item, query),
      ),
    [rows, onlyLow, query],
  )
  const paging = useCatalogPaging(visible, highlightCode)

  return (
    <section className="space-y-3">
      <Banner error={error} notice={notice} />
      <Toolbar
        vi={vi}
        loading={loading}
        showInactive={showInactive}
        onToggle={setShowInactive}
        onReload={() => void load()}
        onCreate={access.canManage ? () => setDialog('create') : undefined}
        createLabel={tx(vi, 'Thêm túi', 'Add bag')}
      />
      <CatalogTable
        vi={vi}
        loading={loading}
        empty={tx(vi, 'Chưa có túi zip.', 'No zip bags yet.')}
        pager={<MaterialPager vi={vi} paging={paging} />}
        headers={[
          tx(vi, 'Mã / tên', 'Code / name'),
          tx(vi, 'Khổ trải (cm)', 'Flat size (cm)'),
          tx(vi, 'Tồn', 'On hand'),
          tx(vi, 'Trạng thái', 'Status'),
          ...(access.canSeePrice ? [tx(vi, 'Đơn giá', 'Unit price')] : []),
          '',
        ]}
      >
        {paging.pagedItems.map((item) => {
          const status = computeStockStatus(item.quantityOnHand, item.reorderLevel)
          return (
          <TableRow
            key={item.id}
            className={cn(
              'border-t border-line',
              stockRowClass(status),
              highlightCode === item.code && 'ring-2 ring-inset ring-primary',
            )}
          >
            <TableCell className="px-3 py-2">
              <div className="font-medium text-ink">{item.code}</div>
              <div className="text-xs text-ink-muted">
                {item.name}
                {!item.isActive ? ` · ${tx(vi, 'đã tắt', 'off')}` : ''}
              </div>
            </TableCell>
            <TableCell className="px-3 py-2">{formatFlatMmAsCm(item.widthMm, item.lengthMm)}</TableCell>
            <StockCell value={item.quantityOnHand} />
            <StatusCell vi={vi} status={status} reorderLevel={item.reorderLevel} />
            {access.canSeePrice ? <PriceCell vi={vi} value={item.priceVnd} /> : null}
            <TableCell className="px-3 py-2">
              <RowActions
                vi={vi}
                canStock={access.canStock}
                canManage={access.canManage}
                canLedger={false}
                active={item.isActive}
                onStock={() => setDialog({ kind: 'stock', item })}
                onTransfer={() => setTransferCode(item.code)}
                onEdit={() => setDialog({ kind: 'edit', item })}
                model3d={
                  <MaterialModelButton
                    vi={vi}
                    code={item.code}
                    kind="zip"
                    canManage={access.canManage}
                    bag={{ widthMm: item.widthMm, lengthMm: item.lengthMm }}
                  />
                }
              />
            </TableCell>
          </TableRow>
          )
        })}
      </CatalogTable>
      {dialog === 'create' ? (
        <BagForm
          vi={vi}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {transferCode ? (
        <TransferDialog
          vi={vi}
          code={transferCode}
          newOnly
          onClose={() => setTransferCode(null)}
          onDone={(message) => {
            setNotice(message)
            setTransferCode(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'stock' ? (
        <QuantityDialog
          vi={vi}
          title={`${tx(vi, 'Nhập túi', 'Receive bags')} ${dialog.item.code}`}
          itemCode={dialog.item.code}
          kind="mailer"
          onClose={() => setDialog(null)}
          onSubmit={(quantity, note, evidence) => stockInPackagingBag(dialog.item.id, quantity, note, evidence, warehouseId)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'edit' ? (
        <BagEditForm
          vi={vi}
          item={dialog.item}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
    </section>
  )
}

function CushionsPanel({
  vi,
  access,
  onlyLow,
  query,
  highlightCode,
}: {
  vi: boolean
  access: Access
  onlyLow: boolean
  query: string
  highlightCode: string | null
}) {
  const [rows, setRows] = useState<CushionMaterial[]>([])
  const [rules, setRules] = useState<MaterialRules | null>(null)
  const [showInactive, setShowInactive] = useState(false)
  const { warehouseId } = useContext(WarehouseScope)
  const [transferCode, setTransferCode] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<
    'create' | { kind: 'stock' | 'edit' | 'ledger'; item: CushionMaterial } | null
  >(null)
  const [ledger, setLedger] = useState<CatalogMovement[]>([])
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [materials, ruleSet] = await Promise.all([
        listCushionMaterials(!showInactive, warehouseId),
        getMaterialRules(),
      ])
      setRows(materials)
      setRules(ruleSet)
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([listCushionMaterials(!showInactive, warehouseId), getMaterialRules()])
      .then(([materials, ruleSet]) => {
        if (!cancelled) {
          setRows(materials)
          setRules(ruleSet)
          setError('')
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
  }, [showInactive, warehouseId])

  const visible = useMemo(
    () => rows.filter((item) => (!onlyLow || item.stockStatus !== 'in_stock') && matchesQuery(item, query)),
    [rows, onlyLow, query],
  )
  const paging = useCatalogPaging(visible, highlightCode)

  return (
    <section className="space-y-4">
      <Banner error={error} notice={notice} />
      <Toolbar
        vi={vi}
        loading={loading}
        showInactive={showInactive}
        onToggle={setShowInactive}
        onReload={() => void load()}
        onCreate={access.canManage ? () => setDialog('create') : undefined}
        createLabel={tx(vi, 'Thêm vật liệu chống sốc', 'Add shock protection')}
      />
      <CatalogTable
        vi={vi}
        loading={loading}
        empty={tx(vi, 'Chưa có vật liệu chống sốc.', 'No shock protection yet.')}
        pager={<MaterialPager vi={vi} paging={paging} />}
        headers={[
          tx(vi, 'Mã / tên', 'Code / name'),
          tx(vi, 'Loại', 'Type'),
          tx(vi, 'Tồn', 'On hand'),
          tx(vi, 'Trạng thái', 'Status'),
          ...(access.canSeePrice ? [tx(vi, 'Đơn giá', 'Unit price')] : []),
          '',
        ]}
      >
        {paging.pagedItems.map((item) => (
          <TableRow
            key={item.id}
            className={cn(
              'border-t border-line',
              stockRowClass(item.stockStatus),
              highlightCode === item.code && 'ring-2 ring-inset ring-primary',
            )}
          >
            <TableCell className="px-3 py-2">
              <div className="font-medium text-ink">{item.code}</div>
              <div className="text-xs text-ink-muted">{item.name}</div>
              <div className="text-xs text-ink-muted">{cushionSizeText(item, vi)}</div>
            </TableCell>
            <TableCell className="px-3 py-2">{cushionTypeLabel(item.type, vi)}</TableCell>
            <StockCell value={item.quantityOnHand} />
            <StatusCell vi={vi} status={item.stockStatus} reorderLevel={item.reorderLevel} />
            {access.canSeePrice ? <PriceCell vi={vi} value={item.priceVndPerUnit} unit={item.unit} /> : null}
            <TableCell className="px-3 py-2">
              <RowActions
                vi={vi}
                canStock={access.canStock}
                canManage={access.canManage}
                canLedger={access.canSeeEngineLedger}
                active={item.isActive}
                onLedger={() => {
                  setDialog({ kind: 'ledger', item })
                  setBusy(true)
                  void listCushionMovements(item.id)
                    .then(setLedger)
                    .catch((err: unknown) => setError(formatApiError(err)))
                    .finally(() => setBusy(false))
                }}
                onStock={() => setDialog({ kind: 'stock', item })}
                onTransfer={() => setTransferCode(item.code)}
                onEdit={() => setDialog({ kind: 'edit', item })}
                model3d={<MaterialModelButton vi={vi} code={item.code} kind="cushioning" canManage={access.canManage} cushionType={item.type} />}
              />
            </TableCell>
          </TableRow>
        ))}
      </CatalogTable>
      {rules ? (
        <RulesEditor
          key={`${rules.version ?? 'default'}-${rules.rules.length}`}
          vi={vi}
          canManage={access.canManage}
          rules={rules}
          onSaved={(message) => {
            setNotice(message)
            void load()
          }}
          onError={setError}
        />
      ) : null}
      {dialog === 'create' ? (
        <CushionForm
          vi={vi}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {transferCode ? (
        <TransferDialog
          vi={vi}
          code={transferCode}
          onClose={() => setTransferCode(null)}
          onDone={(message) => {
            setNotice(message)
            setTransferCode(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'stock' ? (
        <QuantityDialog
          vi={vi}
          title={`${tx(vi, 'Nhập vật liệu chống sốc', 'Receive')} ${dialog.item.code}`}
          itemCode={dialog.item.code}
          kind="cushioning"
          onClose={() => setDialog(null)}
          onSubmit={(quantity, note, evidence) => stockInCushionMaterial(dialog.item.id, quantity, note, evidence, warehouseId)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'edit' ? (
        <CushionEditForm
          vi={vi}
          item={dialog.item}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setNotice(message)
            setDialog(null)
            void load()
          }}
        />
      ) : null}
      {dialog && dialog !== 'create' && dialog.kind === 'ledger' ? (
        <Dialog title={`${tx(vi, 'Lịch sử nhập/xuất', 'Movement history')} ${dialog.item.code}`} onClose={() => setDialog(null)}>
          <MovementTable vi={vi} rows={ledger} busy={busy} />
        </Dialog>
      ) : null}
    </section>
  )
}

function Toolbar({
  vi,
  loading,
  showInactive,
  onToggle,
  onReload,
  onCreate,
  createLabel,
}: {
  vi: boolean
  loading: boolean
  showInactive: boolean
  onToggle: (value: boolean) => void
  onReload: () => void
  onCreate?: () => void
  createLabel: string
}) {
  const search = useContext(SearchSlot)
  return (
    // Một hàng công cụ ngay trên bảng: tìm và lọc bên trái, tải lại và thêm mới bên phải.
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {search}
      <Checkbox checked={showInactive} onChange={(event) => onToggle(event.target.checked)} label={tx(vi, 'Hiện mục đã tắt', 'Show inactive')} />
      <div className="ml-auto flex gap-2">
        <Button variant="secondary" onClick={onReload} disabled={loading}>
          <RefreshCw className="mr-1 size-4" />
          {tx(vi, 'Tải lại', 'Reload')}
        </Button>
        {onCreate ? (
          <Button onClick={onCreate}>
            <Plus className="mr-1 size-4" />
            {createLabel}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function CatalogTable({
  loading,
  empty,
  headers,
  children,
  vi,
  pager,
}: {
  loading: boolean
  empty: string
  headers: string[]
  children: ReactNode
  vi: boolean
  pager?: ReactNode
}) {
  const childCount = useMemo(() => {
    return Array.isArray(children) ? children.length : children ? 1 : 0
  }, [children])
  return (
    <div className="rounded-lg border border-line bg-surface">
      {/* Chỉ cột tên được xuống dòng; số, kích thước, trạng thái, nút luôn nằm một dòng. */}
      <div className="overflow-auto">
      <Table className="w-full min-w-[720px] text-left text-sm tabular-nums [&_td:not(:first-child)]:whitespace-nowrap">
        <TableHeader className="border-b border-line text-xs text-ink-muted">
          <TableRow>
            {headers.map((header) => (
              <TableHead key={header || 'actions'} className="whitespace-nowrap px-3 py-2 font-medium">
                {header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <TableRow>
              <TableCell colSpan={headers.length} className="px-3 py-6 text-ink-muted">
                <LoadingSkeleton label={tx(vi, 'Đang tải…', 'Loading…')} rows={4} />
              </TableCell>
            </TableRow>
          ) : null}
          {!loading && childCount === 0 ? (
            <TableRow>
              <TableCell colSpan={headers.length} className="px-3 py-6 text-ink-muted">
                {empty}
              </TableCell>
            </TableRow>
          ) : null}
          {children}
        </TableBody>
      </Table>
      </div>
      {!loading ? pager : null}
    </div>
  )
}

function RowActions({
  vi,
  canStock,
  canManage,
  canLedger,
  active,
  onLedger,
  onStock,
  onEdit,
  model3d,
  onTransfer,
}: {
  vi: boolean
  canStock: boolean
  canManage: boolean
  canLedger: boolean
  active: boolean
  onLedger?: () => void
  onStock: () => void
  onEdit: () => void
  /** 27/11/2026 — nút mô hình 3D của vật tư (thùng, túi niêm phong, vật liệu chống sốc). */
  model3d?: ReactNode
  /** AOFP-373 — chỉ hiện khi có từ 2 kho. */
  onTransfer?: () => void
}) {
  const { warehouses } = useContext(WarehouseScope)
  return (
    <div className="flex items-center justify-end gap-0.5">
      {canStock && active ? (
        <Button variant="secondary" size="sm" className="mr-1" icon={<Plus aria-hidden />} onClick={onStock}>
          {tx(vi, 'Nhập', 'Receive')}
        </Button>
      ) : null}
      {canStock && active && onTransfer && warehouses.length > 1 ? (
        <Button variant="ghost" size="sm" onClick={onTransfer}>
          {tx(vi, 'Chuyển kho', 'Transfer')}
        </Button>
      ) : null}
      {model3d}
      {canLedger && onLedger ? (
        <RowIconButton label={tx(vi, 'Lịch sử nhập/xuất', 'Movement history')} onClick={onLedger}>
          <History />
        </RowIconButton>
      ) : null}
      {canManage ? (
        <RowIconButton label={tx(vi, 'Sửa', 'Edit')} onClick={onEdit}>
          <Pencil />
        </RowIconButton>
      ) : null}
    </div>
  )
}

type FrameKind = 'box' | 'mailer' | 'cushioning' | 'zip'

/**
 * 27/11/2026 — hình 3D của 1 mã vật tư: khung chung theo loại, co theo số đo của mã, kèm cấu hình
 * (màu, gập, chuyển động, tốc độ) Admin lưu theo mã; hướng dẫn đóng gói 3D đọc cùng cấu hình.
 */
function MaterialModelButton({
  vi,
  code,
  kind,
  canManage,
  carton,
  bag,
  cushionType,
}: {
  vi: boolean
  code: string
  kind: FrameKind
  canManage: boolean
  carton?: PackagingBox
  /** Túi zip / túi niêm phong: khổ trải (mm). */
  bag?: { widthMm: number; lengthMm: number }
  /** Vật liệu chống sốc: loại (xốp hơi, gối hơi…) quyết định khung + cách gập. */
  cushionType?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <RowIconButton label={tx(vi, 'Mô hình 3D', '3D model')} onClick={() => setOpen(true)}>
        <Box />
      </RowIconButton>
      {open ? (
        <Modal
          open
          size="lg"
          className="max-w-4xl"
          closeLabel={tx(vi, 'Đóng', 'Close')}
          title={`${tx(vi, 'Mô hình 3D', '3D model')} · ${code}`}
          onClose={() => setOpen(false)}
        >
          <FrameModelPanel
            vi={vi}
            code={code}
            kind={kind}
            canManage={canManage}
            carton={carton}
            bag={bag}
            cushionType={cushionType}
          />
        </Modal>
      ) : null}
    </>
  )
}

/** Mô hình thư viện đang gắn đè + cấu hình đã lưu của mã (undefined = đang tải). */
function useFrameState(code: string) {
  const [override, setOverride] = useState<PackagingModelEntry | null | undefined>(undefined)
  const [tick, setTick] = useState(0)
  const [saved, setSaved] = useState<MaterialLook | undefined>(undefined)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    Promise.all([listPackagingModelMap(), listMaterialLooks()])
      .then(([map, looks]) => {
        if (!alive) return
        setOverride(map.find((m) => m.code === code) ?? null)
        const row = looks.find((l) => l.code === code)
        setSaved(row ? { color: row.color, opacity: row.opacity, fold: row.fold, animate: row.animate, speed: row.speed } : DEFAULT_MATERIAL_LOOK)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setOverride(null)
        setSaved(DEFAULT_MATERIAL_LOOK)
        setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [code, tick])

  return { override, saved, setSaved, error, setError, reload: () => setTick((t) => t + 1) }
}

function foldLabel(kind: FrameKind, cushionType: string | undefined, vi: boolean): string {
  if (kind === 'box') return tx(vi, 'Gập 4 nắp thùng', 'Close the 4 flaps')
  if (kind === 'zip') return tx(vi, 'Kéo khoá rồi gập đôi túi', 'Zip, then fold in half')
  if (kind === 'mailer') return tx(vi, 'Dán nắp + dán tem', 'Seal flap + label')
  switch (cushionMotion(cushionType ?? '')) {
    case 'inflate':
      return tx(vi, 'Bơm phồng gối hơi', 'Inflate')
    case 'crumple':
      return tx(vi, 'Vò giấy thành cục', 'Crumple')
    case 'fitCorner':
      return tx(vi, 'Lắp vào góc thùng', 'Fit on corner')
    case 'stick':
      return tx(vi, 'Dán tem lên thùng', 'Stick on')
    default:
      return tx(vi, 'Gấp đôi tấm', 'Fold in half')
  }
}

function sameLook(a: MaterialLook, b: MaterialLook): boolean {
  return a.color === b.color && a.opacity === b.opacity && a.fold === b.fold && a.animate === b.animate && a.speed === b.speed
}

function FrameModelPanel({
  vi,
  code,
  kind,
  canManage,
  carton,
  bag,
  cushionType,
}: {
  vi: boolean
  code: string
  kind: FrameKind
  canManage: boolean
  carton?: PackagingBox
  bag?: { widthMm: number; lengthMm: number }
  cushionType?: string
}) {
  const { override, saved, setSaved, error, setError, reload } = useFrameState(code)
  const [draft, setDraft] = useState<MaterialLook | null>(null)
  // Màu gốc của file đang xem — ô chọn màu hiện màu này khi chưa đổi màu.
  const [baseColor, setBaseColor] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  if (override === undefined || saved === undefined) return <Spinner className="text-ink-muted" />
  const look = draft ?? saved
  const change = (patch: Partial<MaterialLook>) => {
    setNotice('')
    setDraft({ ...look, ...patch })
  }

  async function run(task: () => Promise<void>, done: string) {
    setBusy(true)
    setError('')
    try {
      await task()
      setNotice(done)
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  const save = () =>
    void run(async () => {
      await setMaterialLook(code, look)
      resetMaterialLooks()
      setSaved(look)
      setDraft(null)
    }, tx(vi, 'Đã lưu cấu hình. Hướng dẫn đóng gói 3D dùng cấu hình này từ lần mở sau.', 'Saved.'))

  // Gắn / bỏ mô hình riêng: hướng dẫn đóng gói vẽ bằng hình này thay cho khung chung.
  const attach = (modelId: string | null, done: string) =>
    void run(async () => {
      await setPackagingMaterialModel(code, modelId)
      resetPackagingModels()
      reload()
    }, done)

  const frameName =
    kind === 'box'
      ? tx(vi, 'khung thùng', 'carton frame')
      : kind === 'zip'
        ? tx(vi, 'khung túi zip', 'zip bag frame')
        : kind === 'mailer'
          ? tx(vi, 'khung túi niêm phong', 'mailer frame')
          : tx(vi, 'khung theo loại vật liệu', 'material frame')
  const overrideUrl = override?.model.url ?? undefined
  const hasBagSize = Boolean(bag && bag.widthMm > 0 && bag.lengthMm > 0)

  let preview: ReactNode
  let specs: [string, string][]
  let note: string
  if (kind === 'box' && carton) {
    const { inner, outer } = carton
    const wallMm = Math.min(outer.lengthMm - inner.lengthMm, outer.widthMm - inner.widthMm) / 2
    preview = (
      <CartonFramePreview
        className="h-72"
        url={overrideUrl}
        innerMm={inner}
        outerMm={outer}
        look={look}
        onBaseColor={setBaseColor}
      />
    )
    specs = [
      [tx(vi, 'Kiểu thùng', 'Style'), carton.fefcoCode ? carton.fefcoCode : tx(vi, 'Chưa khai', 'Not set')],
      [tx(vi, 'Số lớp', 'Ply'), carton.ply ? tx(vi, `${carton.ply} lớp`, `${carton.ply}-ply`) : tx(vi, 'Chưa khai', 'Not set')],
      [tx(vi, 'Lòng thùng', 'Inner'), formatDimsMmAsCm(inner.lengthMm, inner.widthMm, inner.heightMm)],
      [tx(vi, 'Ngoài thùng', 'Outer'), formatDimsMmAsCm(outer.lengthMm, outer.widthMm, outer.heightMm)],
      [tx(vi, 'Vách', 'Wall'), wallMm > 0 ? `≈ ${wallMm.toLocaleString(vi ? 'vi-VN' : 'en-US')} mm` : '—'],
      [tx(vi, 'Cân thùng rỗng', 'Empty weight'), `${carton.tareG.toLocaleString(vi ? 'vi-VN' : 'en-US')} g`],
      [tx(vi, 'Tải tối đa (chỉ hàng)', 'Max load (goods only)'), `${(carton.maxLoadG / 1000).toLocaleString(vi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 3 })} kg`],
    ]
    note = tx(vi, 'Mọi mã thùng dùng chung khung thùng 4 nắp, co theo kích thước ngoài. Đổi số đo / số lớp: bấm Sửa ở dòng thùng.', 'Shared carton frame scaled to the outer size.')
  } else if ((kind === 'zip' || kind === 'mailer') && bag) {
    preview = hasBagSize ? (
      <BagFramePreview className="h-72" kind={kind} widthMm={bag.widthMm} lengthMm={bag.lengthMm} url={kind === 'mailer' ? overrideUrl : undefined} look={look} onBaseColor={setBaseColor} />
    ) : (
      <p className="rounded-md border border-dashed border-line p-4 text-sm text-ink-muted">
        {tx(vi, 'Mã này chưa có khổ trải — bấm Sửa nhập rộng × dài rồi mới dựng được hình.', 'No flat size yet — set it via Edit.')}
      </p>
    )
    specs = [
      [tx(vi, 'Loại', 'Kind'), kind === 'zip' ? tx(vi, 'Túi zip (khoá kéo)', 'Zip bag') : tx(vi, 'Túi niêm phong', 'Mailer')],
      [tx(vi, 'Khổ trải', 'Flat size'), hasBagSize ? formatFlatMmAsCm(bag.widthMm, bag.lengthMm) : '—'],
    ]
    note = tx(vi, 'Mọi mã cùng loại dùng chung một khung túi, co theo khổ rộng × dài. Đổi khổ: bấm Sửa ở dòng túi.', 'Shared bag frame scaled to the flat size.')
  } else {
    preview = <CushionFramePreview className="h-72" type={cushionType ?? ''} url={overrideUrl} look={look} onBaseColor={setBaseColor} />
    specs = [[tx(vi, 'Loại', 'Type'), cushionTypeLabel(cushionType ?? '', vi)]]
    note = tx(vi, 'Mọi mã cùng loại vật liệu dùng chung một khung; hình diễn đúng cách dùng thật của loại đó.', 'Shared frame per material type.')
  }

  const dirty = !sameLook(look, saved)
  return (
    <div className="grid gap-4 whitespace-normal text-left md:grid-cols-[minmax(0,1fr)_260px]">
      <div className="space-y-3">
        {override ? (
          <Alert tone="info">
            {tx(
                vi,
                `Mã này đang gắn mô hình «${override.model.name}» thay cho ${frameName}. Hướng dẫn 3D đang vẽ bằng hình đó.`,
                `This code uses «${override.model.name}» instead of the shared frame.`,
            )}
          </Alert>
        ) : null}
        {preview}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {specs.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-ink-muted">{label}</dt>
              <dd className="tabular-nums text-ink">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-ink-muted">{note}</p>
        {kind !== 'zip' ? (
          <MaterialModelSource
            vi={vi}
            code={code}
            kind={kind}
            frameName={frameName}
            currentId={override?.model.id ?? null}
            canManage={canManage}
            busy={busy}
            onAttach={attach}
            onError={setError}
          />
        ) : null}
      </div>
      <LookEditor
        vi={vi}
        look={look}
        foldText={foldLabel(kind, cushionType, vi)}
        showOpacity={kind === 'zip'}
        baseColor={kind === 'zip' ? ZIP_BASE_COLOR : (baseColor ?? CARTON_BASE_COLOR)}
        canManage={canManage}
        busy={busy}
        dirty={dirty}
        onChange={change}
        onSave={save}
        onReset={() => change(DEFAULT_MATERIAL_LOOK)}
      />
      {error || notice ? (
        <p className={cn('text-xs md:col-span-2', error ? 'text-danger' : 'text-success')}>{error || notice}</p>
      ) : null}
    </div>
  )
}

/**
 * Hình dùng trong hướng dẫn cho 1 mã vật tư: khung chung (mặc định) hoặc một mô hình vật tư cùng loại
 * trong thư viện. Tải GLB mới ngay tại đây thì mô hình vào thư viện (dùng cho vật tư) rồi gắn luôn.
 */
function MaterialModelSource({
  vi,
  code,
  kind,
  frameName,
  currentId,
  canManage,
  busy,
  onAttach,
  onError,
}: {
  vi: boolean
  code: string
  kind: MaterialModelKind
  frameName: string
  currentId: string | null
  canManage: boolean
  busy: boolean
  onAttach: (modelId: string | null, done: string) => void
  onError: (message: string) => void
}) {
  const [models, setModels] = useState<ProductModelRow[] | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    listProductModels({ usedFor: 'material', materialKind: kind, status: 'active' })
      .then((r) => {
        if (alive) setModels(r.items)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setModels([])
        onError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [kind, currentId, onError])

  async function upload(file: File) {
    setUploading(true)
    try {
      const created = await uploadProductModel({
        file,
        name: `${code} · ${file.name.replace(/\.glb$/i, '')}`.slice(0, 80),
        kind: 'rigid',
        credit: { type: 'self_made' },
        materialKind: kind,
      })
      onAttach(created.id, tx(vi, `Đã tải lên và gắn «${created.name}».`, 'Uploaded and attached.'))
    } catch (err) {
      onError(formatApiError(err))
    } finally {
      setUploading(false)
    }
  }

  const options = [
    { value: '', label: tx(vi, `Dùng ${frameName} (mặc định)`, 'Shared frame (default)') },
    ...(models ?? []).map((m) => ({ value: m.id, label: m.name, hint: m.version > 1 ? `v${String(m.version)}` : undefined })),
  ]
  // Mô hình đang gắn đã ngừng dùng vẫn phải hiện tên trong ô chọn.
  if (currentId && models && !models.some((m) => m.id === currentId)) options.push({ value: currentId, label: tx(vi, 'Mô hình đang gắn (đã ngừng dùng)', 'Attached (retired)'), hint: undefined })

  return (
    <section className="space-y-2 border-t border-line pt-3" aria-label={tx(vi, 'Hình dùng trong hướng dẫn', 'Model in guide')}>
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label={tx(vi, 'Hình dùng trong hướng dẫn', 'Model in packing guide')}
          wrapperClassName="min-w-56 flex-1"
          value={currentId ?? ''}
          disabled={!canManage || busy || uploading || models === null}
          onChange={(v) =>
            onAttach(v || null, v ? tx(vi, 'Đã gắn mô hình riêng cho mã này.', 'Model attached.') : tx(vi, `Đã về ${frameName}.`, 'Back to the shared frame.'))
          }
          options={options}
        />
        {canManage ? (
          <>
            <Button variant="secondary" icon={<Upload />} loading={uploading} disabled={busy} onClick={() => fileInput.current?.click()}>
              {tx(vi, 'Tải GLB mới', 'Upload GLB')}
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".glb,model/gltf-binary"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void upload(f)
              }}
            />
          </>
        ) : null}
      </div>
      <p className="text-xs text-ink-muted">
        {tx(
          vi,
          'Danh sách chỉ có mô hình vật tư cùng loại trong thư viện (Cấu hình kho → Mô hình 3D → Vật tư đóng gói). File GLB đơn vị mét, ≤ 10 MB.',
          'Lists material models of the same kind from the library. GLB in meters, ≤ 10 MB.',
        )}
      </p>
    </section>
  )
}

/** Màu nilon mặc định của túi zip dựng bằng hình cơ bản (BagFramePreview). */
// eslint-disable-next-line no-restricted-syntax -- màu mặc định của ô chọn màu (dữ liệu)
const ZIP_BASE_COLOR = '#dbeafe'
// eslint-disable-next-line no-restricted-syntax -- màu mặc định của ô chọn màu (dữ liệu)
const CARTON_BASE_COLOR = '#c8a27a'

function LookToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-ink">
      <span>{label}</span>
      <Switch checked={checked} onChange={onChange} aria-label={label} />
    </div>
  )
}

function LookEditor({
  vi,
  look,
  foldText,
  showOpacity,
  baseColor,
  canManage,
  busy,
  dirty,
  onChange,
  onSave,
  onReset,
}: {
  vi: boolean
  look: MaterialLook
  foldText: string
  showOpacity: boolean
  baseColor: string
  canManage: boolean
  busy: boolean
  dirty: boolean
  onChange: (patch: Partial<MaterialLook>) => void
  onSave: () => void
  onReset: () => void
}) {
  const speedId = useId()
  const opacityId = useId()
  return (
    <section className="space-y-4 rounded-lg border border-line bg-surface-alt p-3" aria-label={tx(vi, 'Cấu hình hình 3D', '3D look')}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{tx(vi, 'Cấu hình', 'Settings')}</h3>
      <div className="space-y-2.5">
        <LookToggle label={foldText} checked={look.fold} onChange={(fold) => onChange({ fold })} />
        <LookToggle label={tx(vi, 'Chạy chuyển động', 'Animate')} checked={look.animate} onChange={(animate) => onChange({ animate })} />
      </div>
      <div className="space-y-1">
        <div className="flex items-baseline justify-between text-sm">
          <label htmlFor={speedId} className="text-ink">
            {tx(vi, 'Tốc độ', 'Speed')}
          </label>
          <span className="tabular-nums text-ink-muted">{look.speed.toLocaleString(vi ? 'vi-VN' : 'en-US')}×</span>
        </div>
        {/* eslint-disable-next-line no-restricted-syntax -- ô trượt: components/ui chưa có Slider */}
        <input
          id={speedId}
          type="range"
          min={0.25}
          max={3}
          step={0.25}
          disabled={!look.animate}
          value={look.speed}
          onChange={(e) => onChange({ speed: Number(e.target.value) })}
          className="w-full accent-[var(--color-primary)] disabled:opacity-40"
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-ink">{tx(vi, 'Màu thân', 'Body color')}</span>
        <span className="flex items-center gap-2">
          {look.color ? (
            <Button variant="link" size="sm" className="text-xs" onClick={() => onChange({ color: null })}>
              {tx(vi, 'Màu gốc', 'Original')}
            </Button>
          ) : (
            <span className="text-xs text-ink-muted">{tx(vi, 'Màu gốc', 'Original')}</span>
          )}
          <Input
            type="color"
            aria-label={tx(vi, 'Chọn màu thân', 'Pick body color')}
            value={look.color ?? baseColor}
            onChange={(e) => onChange({ color: e.target.value })}
            className="h-8 w-10 cursor-pointer p-0.5"
          />
        </span>
      </div>
      {showOpacity ? (
        <div className="space-y-1">
          <div className="flex items-baseline justify-between text-sm">
            <label htmlFor={opacityId} className="text-ink">
              {tx(vi, 'Độ đục nilon', 'Film opacity')}
            </label>
            <span className="tabular-nums text-ink-muted">{Math.round((look.opacity ?? 0.35) * 100)}%</span>
          </div>
          {/* eslint-disable-next-line no-restricted-syntax -- ô trượt: components/ui chưa có Slider */}
          <input
            id={opacityId}
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={look.opacity ?? 0.35}
            onChange={(e) => onChange({ opacity: Number(e.target.value) })}
            className="w-full accent-[var(--color-primary)]"
          />
        </div>
      ) : null}
      {canManage ? (
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Button loading={busy} disabled={!dirty} onClick={onSave}>
            {tx(vi, 'Lưu cấu hình', 'Save')}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onReset}>
            {tx(vi, 'Về mặc định', 'Defaults')}
          </Button>
        </div>
      ) : (
        <p className="border-t border-line pt-3 text-xs text-ink-muted">
          {tx(vi, 'Chỉnh để xem thử; chỉ Admin lưu được.', 'Preview only; Admin can save.')}
        </p>
      )}
    </section>
  )
}

/** AOFP-373 — chuyển vật liệu giữa 2 kho; xem luôn tồn của mã này ở từng kho. */
function TransferDialog({
  vi,
  code,
  newOnly = false,
  onClose,
  onDone,
}: {
  vi: boolean
  code: string
  /** Túi zip chỉ có ngăn mới — ẩn ô chọn ngăn. */
  newOnly?: boolean
  onClose: () => void
  onDone: (message: string) => void
}) {
  const { warehouseId, warehouses } = useContext(WarehouseScope)
  const [stock, setStock] = useState<WarehouseStock[] | null>(null)
  const [from, setFrom] = useState(warehouseId ?? warehouses[0]?.id ?? '')
  const [to, setTo] = useState(warehouses.find((w) => w.id !== (warehouseId ?? warehouses[0]?.id))?.id ?? '')
  const [pool, setPool] = useState<StockPool>('qty_new')
  const [qtyText, setQtyText] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void getPackagingMaterialStockByWarehouse(code)
      .then((rows) => {
        if (!cancelled) setStock(rows)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [code])

  const poolLabel: Record<StockPool, string> = {
    qty_new: tx(vi, 'Mới', 'New'),
    qty_reused: tx(vi, 'Tái sử dụng', 'Reused'),
    qty_internal: tx(vi, 'Nội bộ', 'Internal'),
  }
  const poolKey: Record<StockPool, 'qtyNew' | 'qtyReused' | 'qtyInternal'> = {
    qty_new: 'qtyNew',
    qty_reused: 'qtyReused',
    qty_internal: 'qtyInternal',
  }
  const fromRow = stock?.find((row) => row.warehouseId === from)
  const available = fromRow ? fromRow[poolKey[pool]] : null
  const options = warehouses.map((w) => ({ value: w.id, label: w.label }))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const quantity = positiveInt(qtyText)
    if (quantity === null) {
      setError(tx(vi, 'Số lượng phải là số nguyên dương.', 'Quantity must be a positive integer.'))
      return
    }
    if (!from || !to || from === to) {
      setError(tx(vi, 'Chọn 2 kho khác nhau.', 'Pick two different warehouses.'))
      return
    }
    if (available !== null && quantity > available) {
      setError(tx(vi, `Kho đi chỉ còn ${available}.`, `Source warehouse only has ${available}.`))
      return
    }
    setBusy(true)
    void transferPackagingMaterial(code, { fromWarehouseId: from, toWarehouseId: to, pool, quantity, note })
      .then(() => onDone(tx(vi, `Đã chuyển ${quantity} ${code}.`, `Transferred ${quantity} ${code}.`)))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={`${tx(vi, 'Chuyển kho', 'Transfer')} ${code}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        {stock ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tx(vi, 'Kho', 'Warehouse')}</TableHead>
                <TableHead>{poolLabel.qty_new}</TableHead>
                <TableHead>{poolLabel.qty_reused}</TableHead>
                <TableHead>{poolLabel.qty_internal}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stock.map((row) => (
                <TableRow key={row.warehouseId}>
                  <TableCell>{row.warehouseCode} · {row.warehouseName}</TableCell>
                  <TableCell>{row.qtyNew}</TableCell>
                  <TableCell>{row.qtyReused}</TableCell>
                  <TableCell>{row.qtyInternal}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <LoadingSkeleton label={tx(vi, 'Đang tải tồn theo kho…', 'Loading stock by warehouse…')} />
        )}
        <Field label={tx(vi, 'Từ kho', 'From')}>
          <Select aria-label={tx(vi, 'Từ kho', 'From')} value={from} onChange={setFrom} options={options} />
        </Field>
        <Field label={tx(vi, 'Đến kho', 'To')}>
          <Select aria-label={tx(vi, 'Đến kho', 'To')} value={to} onChange={setTo} options={options} />
        </Field>
        {newOnly ? null : (
          <Field label={tx(vi, 'Ngăn', 'Stock pool')}>
            <Select
              aria-label={tx(vi, 'Ngăn', 'Stock pool')}
              value={pool}
              onChange={(value) => setPool(value as StockPool)}
              options={(Object.keys(poolLabel) as StockPool[]).map((key) => ({ value: key, label: poolLabel[key] }))}
            />
          </Field>
        )}
        <Field label={available !== null ? tx(vi, `Số lượng (còn ${available})`, `Quantity (${available} available)`) : tx(vi, 'Số lượng', 'Quantity')}>
          <Input inputMode="numeric" required value={qtyText} onChange={(e) => setQtyText(e.target.value)} />
        </Field>
        <Field label={tx(vi, 'Ghi chú', 'Note')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Chuyển', 'Transfer')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

function SlipExtras({ vi, capProblem }: { vi: boolean; capProblem: string | null }) {
  return (
    <>
      {capProblem ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {capProblem}
        </p>
      ) : null}
      <Field label={tx(vi, 'Số phiếu nhà cung cấp (không bắt buộc)', 'Supplier slip number (optional)')}>
        <Input name="documentNo" maxLength={60} />
      </Field>
    </>
  )
}

function QuantityDialog({
  vi,
  title,
  itemCode,
  kind,
  onClose,
  onSubmit,
  onDone,
}: {
  vi: boolean
  title: string
  /** Mã vật tư — để tự chọn dòng trên phiếu NCC. */
  itemCode: string
  /** Loại vật tư — quyết định trần mỗi lần nhập. */
  kind: 'box' | 'mailer' | 'cushioning'
  onClose: () => void
  onSubmit: (quantity: number, note: string | undefined, evidence: ReceiptEvidencePayload) => Promise<unknown>
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [qtyText, setQtyText] = useState('')
  const evidenceKey = `receipt-evidence:material:${itemCode}`
  const [evidence, setEvidence] = useDraft<ReceiptEvidenceState>(evidenceKey, EMPTY_RECEIPT_EVIDENCE)
  const capProblem = intakeCapProblem(vi, kind, positiveInt(qtyText))
  const evidenceProblem = receiptEvidenceProblem(evidence, positiveInt(qtyText) ?? 0, vi)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const quantity = positiveInt(qtyText)
    if (quantity === null) {
      setError(tx(vi, 'Số lượng phải là số nguyên dương.', 'Quantity must be a positive integer.'))
      return
    }
    if (capProblem ?? evidenceProblem) {
      setError(capProblem ?? evidenceProblem ?? '')
      return
    }
    setBusy(true)
    void onSubmit(quantity, String(data.get('note') ?? ''), {
      ...receiptEvidencePayload(evidence),
      supplier_document_no: String(data.get('documentNo') ?? '').trim() || undefined,
    })
      .then(() => {
        clearDraft(evidenceKey)
        onDone(tx(vi, 'Đã nhập kho.', 'Stock received.'))
      })
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <ReceiptEvidencePanel
          vi={vi}
          itemCodes={[itemCode]}
          quantity={positiveInt(qtyText) ?? 0}
          onQuantityChange={(q) => setQtyText(q > 0 ? String(q) : '')}
          value={evidence}
          onChange={setEvidence}
        >
          <SlipExtras vi={vi} capProblem={capProblem} />
        </ReceiptEvidencePanel>
        <Field label={tx(vi, 'Ghi chú', 'Note')}>
          <Input name="note" maxLength={500} />
        </Field>
        {evidenceProblem ? (
          <p role="status" className="text-xs text-ink-muted">
            {evidenceProblem}
          </p>
        ) : null}
        <FormActions>
          <Button type="submit" disabled={busy || capProblem !== null || evidenceProblem !== null}>
            {tx(vi, 'Xác nhận', 'Confirm')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

/** Form nhập cm (D×R×C); lưu API vẫn mm. */
function sizeFieldsCm(
  key: 'in' | 'out',
  label: string,
  vi: boolean,
  placeholders: [string, string, string] = ['VD: 24', 'VD: 23', 'VD: 10'],
  hint?: string,
) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs text-ink-muted">{label}</legend>
      <div className="grid grid-cols-3 gap-2">
        <Field label={tx(vi, 'Dài', 'Length')}>
          <Input name={`${key}-l`} inputMode="decimal" required placeholder={placeholders[0]} />
        </Field>
        <Field label={tx(vi, 'Rộng', 'Width')}>
          <Input name={`${key}-w`} inputMode="decimal" required placeholder={placeholders[1]} />
        </Field>
        <Field label={tx(vi, 'Cao', 'Height')}>
          <Input name={`${key}-h`} inputMode="decimal" required placeholder={placeholders[2]} />
        </Field>
      </div>
      {hint ? <p className="text-xs text-ink-subtle">{hint}</p> : null}
    </fieldset>
  )
}

/** Vách thùng 3 lớp ≈ 3 mm mỗi bên: dùng để tự tính kích thước ngoài từ kích thước trong. */
const AUTO_WALL_MM = 3

function readSizeCmAsMm(
  data: FormData,
  prefix: string,
): { lengthMm: number; widthMm: number; heightMm: number } | null {
  const lengthMm = cmInputToMm(String(data.get(`${prefix}-l`) ?? ''))
  const widthMm = cmInputToMm(String(data.get(`${prefix}-w`) ?? ''))
  const heightMm = cmInputToMm(String(data.get(`${prefix}-h`) ?? ''))
  if (lengthMm === null || widthMm === null || heightMm === null) return null
  return { lengthMm, widthMm, heightMm }
}

/** AOFP-346: ô nhập kiểu FEFCO + số lớp giấy của thùng (dùng chung form thêm/sửa). */
function CartonSpecFields({ vi, fefco, ply }: { vi: boolean; fefco: string; ply: number | null }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label={tx(vi, 'Kiểu thùng', 'Box style')}>
        <Input
          name="fefco"
          defaultValue={fefco}
          inputMode="numeric"
          pattern="\d{4}"
          maxLength={4}
          placeholder="0201"
          title={tx(vi, '4 chữ số, VD 0201 = thùng nắp gập', '4 digits, e.g. 0201 = regular slotted box')}
        />
      </Field>
      <Field label={tx(vi, 'Số lớp giấy', 'Ply')}>
        <FormSelect
          name="ply"
          label={tx(vi, 'Số lớp giấy', 'Ply')}
          defaultValue={ply === null ? '' : String(ply)}
          options={[
            { value: '', label: tx(vi, 'Chưa khai', 'Not set') },
            { value: '3', label: tx(vi, '3 lớp', '3-ply') },
            { value: '5', label: tx(vi, '5 lớp', '5-ply') },
            { value: '7', label: tx(vi, '7 lớp', '7-ply') },
          ]}
        />
      </Field>
    </div>
  )
}

/** Trần đơn giá, khớp BE (packaging catalog caps). */
const PACKAGE_MAX_PRICE_VND = 1_000_000
const CUSHION_MAX_PRICE_VND = 100_000

/** Số dùng được ngay là số chính của dòng; tồn và phần đang giữ cho đơn (nếu có) là chi tiết nhỏ bên dưới. */
function StockCell({ value, detail }: { value: number; detail?: string }) {
  return (
    <TableCell className="px-3 py-2">
      <div className="text-base font-semibold text-ink">{value}</div>
      {detail ? <div className="text-xs text-ink-muted">{detail}</div> : null}
    </TableCell>
  )
}

/** Trạng thái tồn đi cùng ngưỡng cảnh báo sinh ra nó, thay cho một cột "Ngưỡng" đứng riêng. */
function StatusCell({ vi, status, reorderLevel }: { vi: boolean; status: StockStatus; reorderLevel: number | null | undefined }) {
  return (
    <TableCell className="px-3 py-2">
      <Badge tone={stockTone(status)}>{stockLabel(status, vi)}</Badge>
      {reorderLevel != null ? <div className="mt-0.5 text-xs text-ink-muted">{tx(vi, `ngưỡng ${String(reorderLevel)}`, `reorder at ${String(reorderLevel)}`)}</div> : null}
    </TableCell>
  )
}

/**
 * AOFP-847 — đơn giá ngay trong bảng: đây là số trang Chi phí bao bì đem ra cộng. Chưa có giá thì khoản đó đang được
 * tính 0 đ, nên ghi rõ thay vì để trống.
 */
function PriceCell({ vi, value, unit }: { vi: boolean; value: number | null | undefined; unit?: string }) {
  return (
    <TableCell className="px-3 py-2">
      {value ? (
        <>
          {value.toLocaleString(vi ? 'vi-VN' : 'en-US')} đ{unit ? <span className="text-ink-muted"> / {unit}</span> : null}
        </>
      ) : (
        <Badge tone="warning">{tx(vi, 'Chưa có giá', 'No price')}</Badge>
      )}
    </TableCell>
  )
}

/** Ô đơn giá trong form đọc bằng `FormData`. */
function PriceField({ vi, value, perUnit = false }: { vi: boolean; value?: number | null; perUnit?: boolean }) {
  const [price, setPrice] = useState<number | undefined>(value ?? undefined)
  return (
    <Field
      label={perUnit ? tx(vi, 'Đơn giá / đơn vị', 'Price / unit') : tx(vi, 'Đơn giá', 'Unit price')}
      hint={tx(vi, 'Dùng để chọn thùng rẻ và tính tiền bao bì. Để trống = chưa có giá.', 'Used to pick the cheaper pack and to cost packaging. Blank = no price yet.')}
    >
      <MoneyInput name="price" value={price} onValueChange={setPrice} />
    </Field>
  )
}

/** null = để trống; undefined = vượt trần. */
function readPrice(data: FormData, max: number): number | null | undefined {
  const digits = String(data.get('price') ?? '').replace(/\D/g, '')
  if (!digits) return null
  const price = Number(digits)
  return price <= max ? price : undefined
}

function priceTooHigh(vi: boolean, max: number): string {
  return tx(vi, `Đơn giá tối đa ${max.toLocaleString('vi-VN')} đ.`, `Price up to ${max.toLocaleString('en-US')} đ.`)
}

/** Đọc 2 ô FEFCO / số lớp; chuỗi rỗng = null (xoá giá trị cũ khi sửa). */
function readCartonSpec(data: FormData): { fefcoCode: string | null; ply: number | null } | null {
  const fefco = String(data.get('fefco') ?? '').trim()
  const plyRaw = String(data.get('ply') ?? '')
  if (fefco !== '' && !/^\d{4}$/.test(fefco)) return null
  return { fefcoCode: fefco || null, ply: plyRaw === '' ? null : Number(plyRaw) }
}

function BoxForm({
  vi,
  onClose,
  onDone,
}: {
  vi: boolean
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tareText, setTareText] = useState('')
  const [loadText, setLoadText] = useState('')
  const [manualOuter, setManualOuter] = useState(false)
  const [innerPreview, setInnerPreview] = useState<ReturnType<typeof readSizeCmAsMm>>(null)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const inner = readSizeCmAsMm(data, 'in')
    const outer = manualOuter
      ? readSizeCmAsMm(data, 'out')
      : inner
        ? {
            lengthMm: inner.lengthMm + 2 * AUTO_WALL_MM,
            widthMm: inner.widthMm + 2 * AUTO_WALL_MM,
            heightMm: inner.heightMm + 2 * AUTO_WALL_MM,
          }
        : null
    const tare = gramInputToG(String(data.get('tare') ?? ''))
    const load = kgInputToG(String(data.get('load') ?? ''))
    const spec = readCartonSpec(data)
    if (!spec) {
      setError(tx(vi, 'Mã FEFCO là 4 chữ số, VD 0201.', 'FEFCO code is 4 digits, e.g. 0201.'))
      return
    }
    if (!inner || !outer || tare === null || tare <= 0 || load === null || load <= 0) {
      setError(
        tx(
          vi,
          'Kiểm tra lại kích thước (cm), khối lượng thùng rỗng (phải lớn hơn 0 g) và tải tối đa (kg).',
          'Check sizes (cm), empty box weight (must be above 0 g) and max load (kg).',
        ),
      )
      return
    }
    if (tare > BOX_MAX_TARE_G || load > BOX_MAX_LOAD_G) {
      setError(
        tx(
          vi,
          'Vỏ thùng tối đa 5.000 g, tải tối đa 50 kg.',
          'Empty box up to 5,000 g; max load up to 50 kg.',
        ),
      )
      return
    }
    const price = readPrice(data, PACKAGE_MAX_PRICE_VND)
    if (price === undefined) {
      setError(priceTooHigh(vi, PACKAGE_MAX_PRICE_VND))
      return
    }
    setBusy(true)
    void createPackagingBox({
      code: String(data.get('code') ?? ''),
      name: String(data.get('name') ?? ''),
      inner,
      outer,
      tareG: tare,
      maxLoadG: load,
      priceVnd: price,
      reorderLevel: positiveInt(String(data.get('reorder') ?? '')) ?? undefined,
      ...spec,
    })
      .then(() => onDone(tx(vi, 'Đã thêm thùng.', 'Box added.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={tx(vi, 'Thêm thùng', 'Add box')} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={submit}
        onChange={(event) => setInnerPreview(readSizeCmAsMm(new FormData(event.currentTarget), 'in'))}
      >
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Mã', 'Code')}>
          <Input name="code" required placeholder="VD: CTN-001" />
        </Field>
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" required placeholder={tx(vi, 'VD: Thùng carton 24 × 23 × 10', 'e.g. Carton 24 × 23 × 10')} />
        </Field>
        {sizeFieldsCm('in', tx(vi, 'Kích thước trong — lòng thùng (cm)', 'Inner size — inside the box (cm)'), vi)}
        {manualOuter ? (
          sizeFieldsCm('out', tx(vi, 'Kích thước ngoài (cm)', 'Outer size (cm)'), vi, ['VD: 24,6', 'VD: 23,6', 'VD: 10,6'])
        ) : (
          <p className="text-xs text-ink-subtle">
            {innerPreview
              ? tx(
                  vi,
                  `Kích thước ngoài tự tính: ${formatDimsMmAsCm(innerPreview.lengthMm + 2 * AUTO_WALL_MM, innerPreview.widthMm + 2 * AUTO_WALL_MM, innerPreview.heightMm + 2 * AUTO_WALL_MM)} (vách ${String(AUTO_WALL_MM)} mm mỗi bên).`,
                  `Outer size is calculated: ${formatDimsMmAsCm(innerPreview.lengthMm + 2 * AUTO_WALL_MM, innerPreview.widthMm + 2 * AUTO_WALL_MM, innerPreview.heightMm + 2 * AUTO_WALL_MM)} (${String(AUTO_WALL_MM)} mm walls).`,
                )
              : tx(vi, `Kích thước ngoài tự tính từ kích thước trong (vách ${String(AUTO_WALL_MM)} mm mỗi bên).`, `Outer size is calculated from the inner size (${String(AUTO_WALL_MM)} mm walls).`)}
          </p>
        )}
        <Checkbox
          checked={manualOuter}
          onChange={(event) => setManualOuter(event.target.checked)}
          label={tx(vi, 'Thùng dày hơn 3 lớp — tự nhập kích thước ngoài', 'Thicker box — enter outer size manually')}
        />
        <CartonSpecFields vi={vi} fefco="0201" ply={null} />
        <div className="grid grid-cols-2 gap-2">
          <Field
            label={tx(vi, 'Khối lượng thùng rỗng (g)', 'Empty box weight (g)')}
            hint={gramToKgHint(tareText, vi) ?? tx(vi, 'Cân thùng rỗng thực tế', 'Weigh an empty box')}
          >
            <Input name="tare" inputMode="decimal" required placeholder="VD: 60" value={tareText} onChange={(event) => setTareText(event.target.value)} />
          </Field>
          <Field
            label={tx(vi, 'Tải tối đa (kg)', 'Max load (kg)')}
            hint={tx(vi, 'Chỉ hàng, không gồm vỏ', 'Goods only, no box')}
          >
            <Input name="load" inputMode="decimal" required placeholder="VD: 20" value={loadText} onChange={(event) => setLoadText(event.target.value)} />
          </Field>
        </div>
        <PriceField vi={vi} />
        <Field label={tx(vi, 'Ngưỡng cảnh báo', 'Reorder level')}>
          <Input name="reorder" defaultValue="10" />
        </Field>
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Lưu', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

function BoxEditForm({
  vi,
  item,
  onClose,
  onDone,
}: {
  vi: boolean
  item: PackagingBox
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const reorder = nonNegativeInt(String(data.get('reorder') ?? '0'))
    if (reorder === null) {
      setError(tx(vi, 'Ngưỡng chưa hợp lệ.', 'Reorder level is invalid.'))
      return
    }
    const spec = readCartonSpec(data)
    if (!spec) {
      setError(tx(vi, 'Mã FEFCO là 4 chữ số, VD 0201.', 'FEFCO code is 4 digits, e.g. 0201.'))
      return
    }
    const price = readPrice(data, PACKAGE_MAX_PRICE_VND)
    if (price === undefined) {
      setError(priceTooHigh(vi, PACKAGE_MAX_PRICE_VND))
      return
    }
    setBusy(true)
    void updatePackagingBox(item.id, {
      ...spec,
      name: String(data.get('name') ?? ''),
      priceVnd: price,
      reorderLevel: reorder,
      isActive: data.get('active') === 'on',
    })
      .then(() => onDone(tx(vi, 'Đã cập nhật thùng.', 'Box updated.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={`${tx(vi, 'Sửa thùng', 'Edit box')} ${item.code}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" defaultValue={item.name} required />
        </Field>
        <CartonSpecFields vi={vi} fefco={item.fefcoCode ?? ''} ply={item.ply} />
        <PriceField vi={vi} value={item.priceVnd} />
        <Field label={tx(vi, 'Ngưỡng cảnh báo', 'Reorder level')}>
          <Input name="reorder" defaultValue={String(item.reorderLevel)} />
        </Field>
        <Checkbox name="active" defaultChecked={item.isActive} label={tx(vi, 'Đang dùng', 'Active')} />
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Lưu', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

function BagForm({
  vi,
  onClose,
  onDone,
}: {
  vi: boolean
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const width = cmInputToMm(String(data.get('width') ?? ''))
    const length = cmInputToMm(String(data.get('length') ?? ''))
    if (width === null || length === null) {
      setError(
        tx(vi, 'Rộng, dài (cm) chưa hợp lệ.', 'Width or length (cm) is invalid.'),
      )
      return
    }
    const price = readPrice(data, PACKAGE_MAX_PRICE_VND)
    if (price === undefined) {
      setError(priceTooHigh(vi, PACKAGE_MAX_PRICE_VND))
      return
    }
    setBusy(true)
    void createPackagingBag({
      code: String(data.get('code') ?? ''),
      name: String(data.get('name') ?? ''),
      widthMm: width,
      lengthMm: length,
      priceVnd: price,
      reorderLevel: positiveInt(String(data.get('reorder') ?? '')) ?? undefined,
    })
      .then(() => onDone(tx(vi, 'Đã thêm túi.', 'Bag added.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={tx(vi, 'Thêm túi zip', 'Add zip bag')} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Mã', 'Code')}>
          <Input name="code" required />
        </Field>
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" required />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Rộng (cm)', 'Width (cm)')}>
            <Input name="width" required />
          </Field>
          <Field label={tx(vi, 'Dài (cm)', 'Length (cm)')}>
            <Input name="length" required />
          </Field>
        </div>
        <PriceField vi={vi} />
        <Field label={tx(vi, 'Ngưỡng cảnh báo', 'Reorder level')}>
          <Input name="reorder" defaultValue="10" />
        </Field>
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Lưu', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

function BagEditForm({
  vi,
  item,
  onClose,
  onDone,
}: {
  vi: boolean
  item: PackagingBag
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const width = cmInputToMm(String(data.get('width') ?? ''))
    const length = cmInputToMm(String(data.get('length') ?? ''))
    const reorder = nonNegativeInt(String(data.get('reorder') ?? '0'))
    if (width === null || length === null || reorder === null) {
      setError(
        tx(vi, 'Kích thước (cm) hoặc ngưỡng chưa hợp lệ.', 'Size (cm) or reorder level is invalid.'),
      )
      return
    }
    const price = readPrice(data, PACKAGE_MAX_PRICE_VND)
    if (price === undefined) {
      setError(priceTooHigh(vi, PACKAGE_MAX_PRICE_VND))
      return
    }
    setBusy(true)
    void updatePackagingBag(item.id, {
      name: String(data.get('name') ?? ''),
      widthMm: width,
      lengthMm: length,
      priceVnd: price,
      reorderLevel: reorder,
      isActive: data.get('active') === 'on',
    })
      .then(() => onDone(tx(vi, 'Đã cập nhật túi.', 'Bag updated.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={`${tx(vi, 'Sửa túi', 'Edit bag')} ${item.code}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" defaultValue={item.name} required />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Rộng (cm)', 'Width (cm)')}>
            <Input
              name="width"
              defaultValue={mmToCmInput(item.widthMm)}
            />
          </Field>
          <Field label={tx(vi, 'Dài (cm)', 'Length (cm)')}>
            <Input
              name="length"
              defaultValue={mmToCmInput(item.lengthMm)}
            />
          </Field>
        </div>
        <PriceField vi={vi} value={item.priceVnd} />
        <Field label={tx(vi, 'Ngưỡng', 'Reorder')}>
          <Input name="reorder" defaultValue={String(item.reorderLevel)} />
        </Field>
        <Checkbox name="active" defaultChecked={item.isActive} label={tx(vi, 'Đang dùng', 'Active')} />
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Lưu', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

function CushionForm({
  vi,
  onClose,
  onDone,
}: {
  vi: boolean
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const weight = gramInputToG(String(data.get('weight') ?? '0') || '0')
    const type = String(data.get('type') ?? '') as CushionMaterialType
    if (weight === null || weight > CUSHION_MAX_UNIT_G || !CUSHION_TYPES.includes(type)) {
      setError(tx(vi, 'Khối lượng mỗi đơn vị tối đa 1.000 g; kiểm lại loại.', 'Unit weight up to 1,000 g; check the type.'))
      return
    }
    const price = readPrice(data, CUSHION_MAX_PRICE_VND)
    if (price === undefined) {
      setError(priceTooHigh(vi, CUSHION_MAX_PRICE_VND))
      return
    }
    setBusy(true)
    void createCushionMaterial({
      code: String(data.get('code') ?? ''),
      name: String(data.get('name') ?? ''),
      type,
      unit: String(data.get('unit') ?? 'cái'),
      weightGPerUnit: weight,
      priceVndPerUnit: price ?? 0,
      reorderLevel: positiveInt(String(data.get('reorder') ?? '')) ?? undefined,
      reusable: data.get('reusable') === 'on',
    })
      .then(() => onDone(tx(vi, 'Đã thêm vật liệu chống sốc.', 'Shock protection added.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={tx(vi, 'Thêm vật liệu chống sốc', 'Add shock protection')} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Mã', 'Code')}>
          <Input name="code" required />
        </Field>
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" required />
        </Field>
        <Field label={tx(vi, 'Loại', 'Type')}>
          <FormSelect
            name="type"
            label={tx(vi, 'Loại', 'Type')}
            defaultValue="bubble_wrap"
            options={CUSHION_TYPES.map((type) => ({ value: type, label: cushionTypeLabel(type, vi) }))}
          />
        </Field>
        <Field label={tx(vi, 'Đơn vị', 'Unit')}>
          <Input name="unit" defaultValue="cái" required />
        </Field>
        <Field label={tx(vi, 'Khối lượng / đơn vị (g)', 'Weight / unit (g)')}>
          <Input name="weight" inputMode="decimal" defaultValue="0,001" />
        </Field>
        <PriceField vi={vi} perUnit />
        <Field label={tx(vi, 'Ngưỡng', 'Reorder')}>
          <Input name="reorder" defaultValue="10" />
        </Field>
        <Checkbox name="reusable" label={tx(vi, 'Thu hồi được khi kiểm hàng hoàn', 'Recoverable on return inspection')} />
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Lưu', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

function CushionEditForm({
  vi,
  item,
  onClose,
  onDone,
}: {
  vi: boolean
  item: CushionMaterial
  onClose: () => void
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const weight = gramInputToG(String(data.get('weight') ?? '0') || '0')
    const reorder = nonNegativeInt(String(data.get('reorder') ?? '0'))
    if (weight === null || weight > CUSHION_MAX_UNIT_G || reorder === null) {
      setError(tx(vi, 'Số liệu chưa hợp lệ. Khối lượng mỗi đơn vị tối đa 1.000 g.', 'Numbers are invalid. Unit weight up to 1,000 g.'))
      return
    }
    const price = readPrice(data, CUSHION_MAX_PRICE_VND)
    if (price === undefined) {
      setError(priceTooHigh(vi, CUSHION_MAX_PRICE_VND))
      return
    }
    // Kích thước một đơn vị: ô nào để trống thì giữ nguyên số đang có.
    const size = readCushionSize(data)
    if (size === null) {
      setError(tx(vi, 'Kích thước chưa hợp lệ: dài, rộng từ 1 đến 500 cm; độ dày từ 0,01 đến 50 cm.', 'Invalid size: length and width 1–500 cm; thickness 0.01–50 cm.'))
      return
    }
    setBusy(true)
    void updateCushionMaterial(item.id, {
      ...size,
      name: String(data.get('name') ?? ''),
      unit: String(data.get('unit') ?? ''),
      weightGPerUnit: weight,
      priceVndPerUnit: price ?? 0,
      reorderLevel: reorder,
      reusable: data.get('reusable') === 'on',
      isActive: data.get('active') === 'on',
    })
      .then(() => onDone(tx(vi, 'Đã cập nhật vật liệu chống sốc.', 'Shock protection updated.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={`${tx(vi, 'Sửa', 'Edit')} ${item.code}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" defaultValue={item.name} required />
        </Field>
        <Field label={tx(vi, 'Đơn vị', 'Unit')}>
          <Input name="unit" defaultValue={item.unit} required />
        </Field>
        <Field label={tx(vi, 'Khối lượng / đơn vị (g)', 'Weight / unit (g)')}>
          <Input
            name="weight"
            inputMode="decimal"
            defaultValue={String(item.weightGPerUnit)}
          />
        </Field>
        <PriceField vi={vi} perUnit value={item.priceVndPerUnit || undefined} />
        <CushionSizeFields vi={vi} item={item} />
        <Field label={tx(vi, 'Ngưỡng', 'Reorder')}>
          <Input name="reorder" defaultValue={String(item.reorderLevel)} />
        </Field>
        <Checkbox name="reusable" defaultChecked={item.reusable} label={tx(vi, 'Thu hồi được', 'Recoverable')} />
        <Checkbox name="active" defaultChecked={item.isActive} label={tx(vi, 'Đang dùng', 'Active')} />
        <FormActions>
          <Button type="submit" disabled={busy}>
            {tx(vi, 'Lưu', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

const RULE_SCOPE_NOUNS: Record<(typeof RULE_SCOPES)[number], [string, string]> = {
  fragile: ['hàng dễ vỡ', 'fragile item'],
  shoes: ['giày dép', 'pair of shoes'],
  fragile_or_shoes: ['hàng dễ vỡ hoặc giày dép', 'fragile item or shoes'],
  any: ['hàng', 'item'],
  bag: ['túi xách', 'bag'],
  dress_or_bag: ['váy đầm hoặc túi xách', 'dress or bag'],
  brand_box: ['hàng có hộp hãng', 'brand-boxed item'],
  sharp_edge: ['hàng có cạnh sắc', 'sharp-edged item'],
}

/** Diễn giải 1 dòng luật thành câu, khớp đúng ruleQuantity ở BE (material-selector.ts). */
function describeRule(rule: MaterialRule, vi: boolean): string {
  const material = cushionTypeLabel(rule.materialType, vi).toLocaleLowerCase(vi ? 'vi' : 'en')
  const noun = ruleLabel(RULE_SCOPE_NOUNS, rule.appliesTo, vi)
  const anyScope = rule.appliesTo === 'any'
  const parcel = anyScope ? tx(vi, 'Mỗi kiện', 'Each parcel') : tx(vi, `Kiện có ${noun}`, `A parcel with a ${noun}`)
  let text: string
  switch (rule.basis) {
    case 'per_unit':
      text = tx(vi, `Mỗi món ${noun} dùng ${String(rule.quantity)} ${material}.`, `Each ${noun} gets ${String(rule.quantity)} ${material}.`)
      break
    case 'per_extra_unit':
      text = tx(vi, `Từ món ${noun} thứ 2 trở đi, mỗi món thêm ${String(rule.quantity)} ${material}.`, `From the 2nd ${noun} on, add ${String(rule.quantity)} ${material} each.`)
      break
    case 'per_carton':
      text = tx(vi, `${parcel} dùng ${String(rule.quantity)} ${material}.`, `${parcel} gets ${String(rule.quantity)} ${material}.`)
      break
    case 'void_band': {
      const bands = [...rule.voidBands].sort((a, b) => a.minVoidRatio - b.minVoidRatio)
      const steps = bands
        .map((band) => tx(vi, `trống từ ${String(toPercent(band.minVoidRatio))}% dùng ${String(band.quantity)} ${material}`, `${String(toPercent(band.minVoidRatio))}%+ empty gets ${String(band.quantity)} ${material}`))
        .join(tx(vi, '; ', '; '))
      const below = bands[0] ? toPercent(bands[0].minVoidRatio) : 0
      text = tx(vi, `${parcel}: thùng ${steps}. Trống dưới ${String(below)}% thì không dùng.`, `${parcel}: box ${steps}. Under ${String(below)}% empty gets none.`)
      break
    }
    case 'void_fill':
      text = tx(
        vi,
        `${parcel}: chèn ${material} đến khi thùng kín ${String(toPercent(rule.targetFillRatio ?? VOID_FILL_DEFAULT.targetFillRatio))}%, mỗi cái lấp ${String(rule.unitFillMl ?? VOID_FILL_DEFAULT.unitFillMl)} ml.`,
        `${parcel}: add ${material} until the box is ${String(toPercent(rule.targetFillRatio ?? VOID_FILL_DEFAULT.targetFillRatio))}% full, ${String(rule.unitFillMl ?? VOID_FILL_DEFAULT.unitFillMl)} ml each.`,
      )
      break
    default:
      text = ''
  }
  if (rule.minUnits > 1) {
    text += tx(vi, ` Chỉ áp dụng khi kiện có từ ${String(rule.minUnits)} món ${noun}.`, ` Only when the parcel has ${String(rule.minUnits)}+ matching items.`)
  }
  return text
}

function RulesEditor({
  vi,
  canManage,
  rules,
  onSaved,
  onError,
}: {
  vi: boolean
  canManage: boolean
  rules: MaterialRules
  onSaved: (message: string) => void
  onError: (message: string) => void
}) {
  const [draft, setDraft] = useState<MaterialRule[]>(rules.rules)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(rules.rules), [draft, rules.rules])

  function updateRow(index: number, patch: Partial<MaterialRule>) {
    setDraft((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    )
  }

  function save() {
    const payload = draft.map((rule) => ({
      ...rule,
      quantity: Math.max(0, Math.floor(rule.quantity) || 0),
      minUnits: Math.max(1, Math.floor(rule.minUnits) || 1),
      voidBands:
        rule.basis === 'void_band' && rule.voidBands.length === 0
          ? [{ minVoidRatio: 0.5, quantity: 2 }]
          : rule.voidBands,
      targetFillRatio: rule.targetFillRatio ?? VOID_FILL_DEFAULT.targetFillRatio,
      unitFillMl: rule.unitFillMl ?? VOID_FILL_DEFAULT.unitFillMl,
    }))
    setBusy(true)
    void saveMaterialRules(payload)
      .then(() => onSaved(tx(vi, 'Đã lưu vật tư.', 'Material rules saved.')))
      .catch((err: unknown) => onError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">
            {tx(vi, 'Luật chọn vật tư', 'Material rules')}
          </h2>
          <p className="text-xs text-ink-muted">
            {rules.isDefault
              ? tx(vi, 'Đang dùng luật mặc định.', 'Using the default rules.')
              : tx(vi, `Phiên bản ${rules.version ?? '—'}`, `Version ${rules.version ?? '—'}`)}
            {dirty ? (
              <span className="ml-2 font-medium text-warning">
                · {tx(vi, 'Có thay đổi chưa lưu', 'Unsaved changes')}
              </span>
            ) : null}
          </p>
        </div>
        {canManage ? (
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setEditing(draft.length)
                setDraft((current) => [
                  ...current,
                  {
                    materialType: 'bubble_wrap',
                    appliesTo: 'any',
                    minUnits: 1,
                    basis: 'per_carton',
                    quantity: 1,
                    voidBands: [],
                    targetFillRatio: null,
                    unitFillMl: null,
                  },
                ])
              }}
            >
              <Plus aria-hidden className="mr-1.5 h-4 w-4" />
              {tx(vi, 'Thêm luật', 'Add rule')}
            </Button>
            {dirty ? (
              <Button variant="ghost" disabled={busy} onClick={() => {
                  setDraft(rules.rules)
                  setEditing(null)
                }}>
                {tx(vi, 'Huỷ thay đổi', 'Discard')}
              </Button>
            ) : null}
            <Button onClick={save} loading={busy} disabled={!dirty}>
              {tx(vi, 'Lưu', 'Save rules')}
            </Button>
          </div>
        ) : null}
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-sunken">
        {draft.length === 0 ? (
          <li className="px-4 py-6 text-sm text-ink-muted">
            {tx(vi, 'Chưa có luật nào. Bấm "Thêm luật" để bắt đầu.', 'No rules yet. Use "Add rule" to start.')}
          </li>
        ) : null}
        {draft.map((rule, index) => {
          const open = editing === index
          return (
            <li key={`${rule.materialType}-${index}`} className={cn(open && 'bg-surface')}>
              <div className="flex items-center gap-3 px-4 py-3">
                <Button
                  variant="ghost"
                  className="group flex h-auto min-w-0 flex-1 items-start justify-start gap-3 px-0 text-left font-normal whitespace-normal text-ink hover:bg-transparent disabled:cursor-default disabled:opacity-100 [&_svg]:size-4"
                  disabled={!canManage}
                  aria-expanded={open}
                  onClick={() => setEditing(open ? null : index)}
                >
                  <span className="mt-0.5 min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">
                      {cushionTypeLabel(rule.materialType, vi)}
                    </span>
                    <span className="mt-0.5 block text-sm leading-relaxed text-ink-muted">
                      {describeRule(rule, vi)}
                    </span>
                  </span>
                  {canManage ? (
                    <ChevronDown
                      aria-hidden
                      className={cn(
                        'mt-1 h-4 w-4 shrink-0 text-ink-muted transition-transform duration-200 ease-out group-hover:text-ink',
                        open && 'rotate-180',
                      )}
                    />
                  ) : null}
                </Button>
                {canManage ? (
                  <Button
                    variant="ghost"
                    iconOnly
                    className="shrink-0 hover:bg-danger-soft hover:text-danger"
                    title={tx(vi, 'Xoá luật', 'Remove rule')}
                    aria-label={tx(vi, `Xoá luật ${cushionTypeLabel(rule.materialType, vi)}`, `Remove ${cushionTypeLabel(rule.materialType, vi)} rule`)}
                    onClick={() => {
                      setDraft((current) => current.filter((_, rowIndex) => rowIndex !== index))
                      setEditing(null)
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                ) : null}
              </div>
              {open ? (
                <div className="space-y-4 px-4 pb-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-ink-muted">{tx(vi, 'Vật tư', 'Material')}</span>
                      <RuleSelect
                    label={tx(vi, 'Vật tư', 'Material')}
                    disabled={!canManage}
                    value={rule.materialType}
                    options={CUSHION_TYPES.map((type) => ({ value: type, label: cushionTypeLabel(type, vi) }))}
                    onChange={(materialType) => updateRow(index, { materialType })}
                  />
                    </div>
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-ink-muted">{tx(vi, 'Áp dụng cho', 'Applies to')}</span>
                      <RuleSelect
                    label={tx(vi, 'Áp dụng cho', 'Applies to')}
                    disabled={!canManage}
                    value={rule.appliesTo}
                    options={RULE_SCOPES.map((scope) => ({ value: scope, label: ruleLabel(RULE_SCOPE_LABELS, scope, vi) }))}
                    onChange={(appliesTo) => updateRow(index, { appliesTo })}
                  />
                    </div>
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-ink-muted">{tx(vi, 'Cách tính', 'Basis')}</span>
                      <RuleSelect
                    label={tx(vi, 'Cách tính', 'Basis')}
                    disabled={!canManage}
                    value={rule.basis}
                    options={RULE_BASES.map((basis) => ({ value: basis, label: ruleLabel(RULE_BASIS_LABELS, basis, vi) }))}
                    onChange={(basis) =>
                      updateRow(index, {
                        basis,
                        voidBands:
                          basis === 'void_band' && rule.voidBands.length === 0
                            ? [{ minVoidRatio: 0.5, quantity: 2 }]
                            : rule.voidBands,
                      })
                    }
                  />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-start gap-x-8 gap-y-3 text-xs">
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-ink-muted">{tx(vi, 'Số lượng', 'Quantity')}</span>
                    {rule.basis === 'void_fill' ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <RuleNumberField
                          prefix={tx(vi, 'Chèn đến kín', 'Fill to')}
                          suffix="%"
                          hint={tx(vi, 'Độ kín mục tiêu: (hàng + chèn) / lòng thùng', 'Target fill: (items + void fill) / box')}
                          disabled={!canManage}
                          value={toPercent(rule.targetFillRatio ?? VOID_FILL_DEFAULT.targetFillRatio)}
                          onChange={(value) => updateRow(index, { targetFillRatio: fromPercent(value) })}
                        />
                        <RuleNumberField
                          prefix={tx(vi, 'mỗi cái', 'each')}
                          suffix="ml"
                          hint={tx(vi, 'Thể tích 1 cái lấp được (ml)', 'Volume filled per unit (ml)')}
                          disabled={!canManage}
                          value={rule.unitFillMl ?? VOID_FILL_DEFAULT.unitFillMl}
                          onChange={(value) => updateRow(index, { unitFillMl: value })}
                        />
                      </div>
                    ) : rule.basis === 'void_band' ? (
                      <div className="space-y-1.5">
                        {(rule.voidBands.length > 0 ? rule.voidBands : [{ minVoidRatio: 0.5, quantity: 2 }]).map(
                          (band, bandIndex, bands) => {
                            const setBand = (patch: Partial<typeof band>) =>
                              updateRow(index, {
                                voidBands: bands.map((b, i) => (i === bandIndex ? { ...b, ...patch } : b)),
                              })
                            return (
                              <div key={bandIndex} className="flex items-center gap-2">
                                <RuleNumberField
                                  prefix={tx(vi, 'Thùng trống ≥', 'Void ≥')}
                                  suffix="%"
                                  hint={tx(vi, `Mức ${String(bandIndex + 1)}: độ trống tối thiểu của thùng`, `Band ${String(bandIndex + 1)}: minimum void share`)}
                                  disabled={!canManage}
                                  value={toPercent(band.minVoidRatio)}
                                  onChange={(value) => setBand({ minVoidRatio: fromPercent(value) })}
                                />
                                <RuleNumberField
                                  prefix="→"
                                  suffix={tx(vi, 'cái', 'units')}
                                  hint={tx(vi, `Mức ${String(bandIndex + 1)}: số lượng`, `Band ${String(bandIndex + 1)}: quantity`)}
                                  disabled={!canManage}
                                  value={band.quantity}
                                  onChange={(value) => setBand({ quantity: value })}
                                />
                                {canManage ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    iconOnly
                                    className="shrink-0 disabled:invisible"
                                    disabled={bands.length <= 1}
                                    aria-label={tx(vi, `Bỏ mức ${String(bandIndex + 1)}`, `Remove band ${String(bandIndex + 1)}`)}
                                    onClick={() =>
                                      updateRow(index, { voidBands: bands.filter((_, i) => i !== bandIndex) })
                                    }
                                  >
                                    <X aria-hidden />
                                  </Button>
                                ) : null}
                              </div>
                            )
                          },
                        )}
                        {canManage ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs text-primary"
                            onClick={() => {
                              const bands = rule.voidBands.length > 0 ? rule.voidBands : [{ minVoidRatio: 0.5, quantity: 2 }]
                              const last = bands[bands.length - 1]
                              updateRow(index, {
                                voidBands: [
                                  ...bands,
                                  { minVoidRatio: Math.min(1, Math.round((last.minVoidRatio + 0.2) * 100) / 100), quantity: last.quantity + 2 },
                                ],
                              })
                            }}
                          >
                            <Plus aria-hidden className="h-3.5 w-3.5" />
                            {tx(vi, 'Thêm mức', 'Add band')}
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <RuleNumberField
                        suffix={tx(vi, 'cái', 'units')}
                        hint={tx(vi, 'Số lượng', 'Quantity')}
                        disabled={!canManage}
                        value={rule.quantity}
                        onChange={(quantity) => updateRow(index, { quantity })}
                      />
                    )}
                    </div>
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-ink-muted">{tx(vi, 'Điều kiện', 'Condition')}</span>
                      <div className="flex items-center gap-1.5 text-ink-muted">
                        <span className="whitespace-nowrap">{tx(vi, 'Kiện có từ', 'Parcel has at least')}</span>
                    <RuleNumberField
                      hint={tx(vi, 'Chỉ áp dụng khi kiện có từ ngần này món', 'Applies only when the parcel has at least this many items')}
                      disabled={!canManage}
                      value={rule.minUnits}
                      onChange={(minUnits) => updateRow(index, { minUnits })}
                    />
                        <span className="whitespace-nowrap">{tx(vi, 'món phù hợp', 'matching items')}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button variant="secondary" onClick={() => setEditing(null)}>
                      {tx(vi, 'Xong', 'Done')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
