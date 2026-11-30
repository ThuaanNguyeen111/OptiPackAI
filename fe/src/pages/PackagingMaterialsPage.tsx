import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Box,
  ChevronDown,
  History,
  Loader2,
  Upload,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import { ReceiptEvidencePanel } from '../components/warehouse/ReceiptEvidencePanel'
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
  updatePackagingMaterial,
  type PackagingMaterialMovement,
  type PackagingMaterialsSavings,
  type PackagingMaterialStock,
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
import { Select } from '../components/ui/Select'
import { BagFramePreview } from '../components/packing/BagFramePreview'
import { CartonFramePreview } from '../components/packing/CartonFramePreview'
import { CARTON_FRAME, boxModelFor } from '../components/packing/product-models'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { Switch } from '../components/ui/Choice'
import { Tooltip } from '../components/ui/Tooltip'
import { Alert } from '../components/ui/Alert'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../components/ui/DropdownMenu'
import { Input } from '../components/ui/Input'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { formatApiError } from '../lib/api'
import { cn } from '../lib/cn'
import { UserRole } from '../types/auth'
import { formatCurrency, formatDateTime } from '../utils/format'
import {
  cmToMm,
  formatCm,
  formatDimsCm,
  formatDimsMmAsCm,
  formatFlatMmAsCm,
  gToKgInput,
  kgToG,
  mmToCm,
  mmToCmInput,
  parseDecimal,
} from '../utils/units'

type TabId = 'boxes' | 'bags' | 'mailers' | 'cushions' | 'stock'

const TABS: TabId[] = ['boxes', 'bags', 'mailers', 'cushions', 'stock']

const CUSHION_TYPES: CushionMaterialType[] = [
  'foam_corner',
  'corrugated_divider',
  'air_pillow',
  'bubble_wrap',
  'fragile_tape',
  'kraft_paper',
  'tissue_paper',
]

const RULE_SCOPES = ['fragile', 'shoes', 'fragile_or_shoes', 'any', 'bag', 'dress_or_bag'] as const
const RULE_BASES = ['per_unit', 'per_extra_unit', 'per_carton', 'void_band', 'void_fill'] as const
/** Ô chọn trong bảng luật: dùng dropdown của hệ thống thay cho <select> gốc (danh sách mở ra của trình duyệt không chỉnh được giao diện). */
function RuleSelect(props: {
  label: string
  value: string
  options: { value: string; label: string }[]
  disabled: boolean
  onChange: (value: string) => void
}) {
  const current = props.options.find((option) => option.value === props.value)?.label ?? props.value
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Trước khi mở: cuộn trang (khung cuộn nào cũng được) cho đủ chỗ phía dưới để danh sách xổ xuống trọn vẹn.
  const makeRoomBelow = (open: boolean) => {
    const trigger = triggerRef.current
    if (!open || !trigger) return
    trigger.style.scrollMarginBottom = `${String(props.options.length * 36 + 24)}px`
    trigger.scrollIntoView({ block: 'nearest' })
  }
  return (
    <DropdownMenu onOpenChange={makeRoomBelow}>
      <DropdownMenuTrigger asChild disabled={props.disabled}>
        <button
          ref={triggerRef}
          type="button"
          aria-label={`${props.label}: ${current}`}
          className={cn(
            fieldClass,
            'group flex items-center justify-between gap-2 text-left transition-colors hover:border-ink-muted/40',
            'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-hairline',
            'data-[state=open]:border-primary',
          )}
        >
          <span className="truncate">{current}</span>
          <ChevronDown
            aria-hidden
            className="h-4 w-4 shrink-0 text-ink-muted transition-transform duration-200 ease-out group-data-[state=open]:rotate-180"
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="bottom"
        // Chỉ lật lên khi trang đã cuộn hết mà vẫn thiếu chỗ phía dưới.
        collisionPadding={8}
        className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-auto rounded-lg border-hairline bg-surface-1 p-1 text-ink shadow-lg shadow-black/5"
      >
        <DropdownMenuRadioGroup value={props.value} onValueChange={props.onChange}>
          {props.options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              className="cursor-pointer rounded-md py-2 text-sm text-ink focus:bg-surface-2 data-[state=checked]:font-medium data-[state=checked]:text-primary dark:focus:bg-surface-2"
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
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
        className={`${fieldClass} w-16 px-2 text-right tabular-nums`}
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

const fieldClass =
  'h-10 w-full rounded-md border border-hairline bg-canvas px-3 text-sm text-ink outline-none focus:border-primary'

function tx(vi: boolean, vn: string, en: string): string {
  return vi ? vn : en
}

function positiveInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value > 0 ? value : null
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

/** Ô nhập kg (cho phép dấu phẩy, ≥ 0) → g số nguyên gửi API. */
function kgInputToG(raw: string): number | null {
  const kg = parseDecimal(raw)
  if (kg === null || kg < 0) return null
  return kgToG(kg)
}

/** Túi zip không có `stockStatus` từ BE → tự tính theo tồn và ngưỡng. */
function computeStockStatus(onHand: number, reorderLevel: number | null): StockStatus {
  if (onHand <= 0) return 'out_of_stock'
  if (reorderLevel !== null && onHand <= reorderLevel) return 'low_stock'
  return 'in_stock'
}

/** Túi niêm phong: ưu tiên trạng thái BE (tính trên tồn mới + tái sử dụng); BE bản cũ thì tự tính. */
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
  if (status === 'low_stock') return 'bg-amber-50 dark:bg-amber-950/30'
  if (status === 'out_of_stock') return 'bg-red-50 dark:bg-red-950/30'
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
          ? 'border-red-200 bg-red-50 text-red-800'
          : 'border-emerald-200 bg-emerald-50 text-emerald-800',
      )}
    >
      {error || notice}
    </p>
  )
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal open title={title} onClose={onClose}>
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
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <label className="block space-y-1 text-xs text-ink-muted">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function PackagingMaterialsPage() {
  const { locale } = usePortal()
  const { session } = useAuth()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const vi = locale === 'vi'
  const adminShell = location.pathname.startsWith('/app/admin')
  const access = useMaterialAccess(session?.role)
  const rawTab = params.get('tab')
  const tab: TabId = TABS.includes(rawTab as TabId) ? (rawTab as TabId) : 'boxes'
  const onlyLow = params.get('low') === '1'
  const highlightCode = params.get('code')

  const tabLabel: Record<TabId, string> = {
    boxes: tx(vi, 'Thùng', 'Boxes'),
    bags: tx(vi, 'Túi zip', 'Zip bags'),
    mailers: tx(vi, 'Túi niêm phong', 'Mailers'),
    cushions: tx(vi, 'Vật liệu chống sốc', 'Shock protection'),
    stock: tx(vi, 'Kho tái sử dụng', 'Reuse stock'),
  }

  function goTab(id: TabId, low = false) {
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
      />
      <div className="flex-1 overflow-auto bg-surface-sunken portal-gutter py-6">
        <div className="mx-auto max-w-7xl space-y-4">
          <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-hairline">
            <h1 className="pb-3 text-lg font-semibold text-ink">
              {tx(vi, 'Vật liệu đóng gói', 'Packaging materials')}
            </h1>
            <nav
              className="-mb-px flex max-w-full gap-1 overflow-x-auto"
              aria-label={tx(vi, 'Loại vật liệu', 'Material type')}
            >
              {TABS.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-current={tab === id ? 'page' : undefined}
                  className={cn(
                    'whitespace-nowrap border-b-2 px-3 pb-3 pt-1 text-sm font-medium transition-colors',
                    tab === id
                      ? 'border-primary text-ink'
                      : 'border-transparent text-ink-muted hover:text-ink',
                  )}
                  onClick={() => goTab(id)}
                >
                  {tabLabel[id]}
                </button>
              ))}
            </nav>
          </header>

          <LowStockSummary
            vi={vi}
            refreshKey={tab}
            tabLabel={tabLabel}
            onPick={(id) => goTab(id, true)}
          />
          {onlyLow ? (
            <p className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              {tx(vi, 'Đang lọc: chỉ vật liệu sắp hết / hết.', 'Filtered: low or out of stock only.')}
              <button type="button" className="text-primary underline" onClick={() => goTab(tab)}>
                {tx(vi, 'Bỏ lọc', 'Clear filter')}
              </button>
            </p>
          ) : null}

          {tab === 'boxes' ? (
            <BoxesPanel vi={vi} access={access} onlyLow={onlyLow} highlightCode={highlightCode} />
          ) : null}
          {tab === 'bags' ? (
            <BagsPanel vi={vi} access={access} onlyLow={onlyLow} highlightCode={highlightCode} />
          ) : null}
          {tab === 'mailers' ? (
            <MailersPanel vi={vi} access={access} onlyLow={onlyLow} highlightCode={highlightCode} />
          ) : null}
          {tab === 'cushions' ? (
            <CushionsPanel vi={vi} access={access} onlyLow={onlyLow} highlightCode={highlightCode} />
          ) : null}
          {tab === 'stock' ? <ReuseStockPanel vi={vi} access={access} /> : null}
        </div>
      </div>
    </>
  )
}

type Access = ReturnType<typeof useMaterialAccess>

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
      listPackagingBoxes(true),
      listPackagingBags(true),
      listCushionMaterials(true),
      listPackagingMaterials(false),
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
  }, [refreshKey])

  if (!counts) return null
  const entries = (Object.entries(counts) as [TabId, { low: number; out: number }][]).filter(
    ([, value]) => value.low + value.out > 0,
  )
  if (entries.length === 0) return null
  const total = entries.reduce((sum, [, value]) => sum + value.low + value.out, 0)

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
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
          <button
            key={id}
            type="button"
            className="rounded-md border border-amber-300 bg-white px-3 py-1 text-xs text-ink hover:bg-amber-100 dark:bg-transparent"
            onClick={() => onPick(id)}
          >
            {tabLabel[id]}:{' '}
            {value.out > 0 ? tx(vi, `${value.out} hết`, `${value.out} out`) : ''}
            {value.out > 0 && value.low > 0 ? ' · ' : ''}
            {value.low > 0 ? tx(vi, `${value.low} sắp hết`, `${value.low} low`) : ''}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Kho tái sử dụng: chỉ hàng hoàn được kiểm và dùng lại (thùng, vật tư có `reusable`). Tồn mới xem ở tab riêng. */
function ReuseStockPanel({ vi, access }: { vi: boolean; access: Access }) {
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
      const list = await listPackagingMaterials(includeInactive)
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
    void listPackagingMaterials(includeInactive)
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
  }, [access.canSeeSavings, includeInactive])

  const reusableRows = useMemo(
    () => rows.filter((item) => item.reusable && item.kind !== 'mailer'),
    [rows],
  )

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
          'Chỉ gồm hàng hoàn đã kiểm và dùng lại được. Tồn hàng mới của từng vật liệu xem ở tab Thùng, Túi niêm phong và Vật liệu chống sốc.',
          'Only inspected returned items that can be reused. New stock is on the Boxes, Mailers and Shock protection tabs.',
        )}
      </p>
      {savings ? <SavingsCards vi={vi} savings={savings} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(event) => setIncludeInactive(event.target.checked)}
          />
          {tx(vi, 'Hiện mục đã tắt', 'Show inactive')}
        </label>
        <Button variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="mr-1 size-4" />
          {tx(vi, 'Tải lại', 'Reload')}
        </Button>
      </div>
      <div className="overflow-auto rounded-xl border border-hairline bg-surface-1">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-hairline text-xs text-ink-muted">
            <tr>
              <th className="px-3 py-2">{tx(vi, 'Mã / tên', 'Code / name')}</th>
              <th className="px-3 py-2">{tx(vi, 'Loại', 'Kind')}</th>
              <th className="px-3 py-2">{tx(vi, 'Tái sử dụng được', 'Reusable')}</th>
              <th className="px-3 py-2">{tx(vi, 'Chỉ dùng nội bộ', 'Internal only')}</th>
              <th className="px-3 py-2">{tx(vi, 'Đơn giá', 'Unit cost')}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-ink-muted">
                  <Loader2 className="mr-2 inline size-4 animate-spin" />
                  {tx(vi, 'Đang tải…', 'Loading…')}
                </td>
              </tr>
            ) : null}
            {!loading && reusableRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-ink-muted">
                  {tx(vi, 'Chưa có hàng hoàn dùng lại được.', 'No reusable returned items yet.')}
                </td>
              </tr>
            ) : null}
            {reusableRows.map((item) => (
              <tr key={item.code} className="border-t border-hairline">
                <td className="px-3 py-2">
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
                </td>
                <td className="px-3 py-2">{kindLabel(item.kind, vi)}</td>
                <td className="px-3 py-2">{item.qtyReused}</td>
                <td className="px-3 py-2">{item.qtyInternal}</td>
                <td className="px-3 py-2">{formatCurrency(item.unitCostVnd)}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap justify-end gap-1">
                    <Button variant="ghost" onClick={() => void openLedger(item)}>
                      {tx(vi, 'Lịch sử nhập/xuất', 'Movement history')}
                    </Button>
                    {access.canStock && item.isActive ? (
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
          <MovementTable vi={vi} rows={ledger} busy={busy} g4 />
        </Dialog>
      ) : null}
      <ConfirmDialog
        open={dialog?.kind === 'deactivate'}
        title={tx(vi, 'Tắt vật liệu', 'Deactivate material')}
        description={
          dialog?.kind === 'deactivate'
            ? tx(
                vi,
                `Tắt ${dialog.item.code}? Chỉ tắt được khi cả ba tồn đều bằng 0.`,
                `Deactivate ${dialog.item.code}? Only when new, reused and internal stock are all zero.`,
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
  highlightCode,
}: {
  vi: boolean
  access: Access
  onlyLow: boolean
  highlightCode: string | null
}) {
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
      setRows((await listPackagingMaterials(showInactive)).filter((row) => row.kind === 'mailer'))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void listPackagingMaterials(showInactive)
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
  }, [showInactive])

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

  const visible = rows.filter(
    (item) => !onlyLow || mailerStatus(item) !== 'in_stock',
  )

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
        headers={[
          tx(vi, 'Mã / tên', 'Code / name'),
          tx(vi, 'Khổ trải (cm)', 'Flat size (cm)'),
          tx(vi, 'Tồn', 'On hand'),
          tx(vi, 'Ngưỡng', 'Reorder'),
          tx(vi, 'Trạng thái', 'Status'),
          tx(vi, 'Đơn giá', 'Unit cost'),
          '',
        ]}
      >
        {visible.map((item) => {
          const status = mailerStatus(item)
          return (
            <tr
              key={item.code}
              className={cn(
                'border-t border-hairline',
                stockRowClass(status),
                highlightCode === item.code && 'ring-2 ring-inset ring-primary',
              )}
            >
              <td className="px-3 py-2">
                <div className="font-medium text-ink">{item.code}</div>
                <div className="text-xs text-ink-muted">
                  {item.name}
                  {!item.isActive ? ` · ${tx(vi, 'đã tắt', 'off')}` : ''}
                </div>
              </td>
              <td className="px-3 py-2">
                {item.widthCm != null && item.lengthCm != null
                  ? `${formatCm(item.widthCm)} × ${formatCm(item.lengthCm)} cm`
                  : '—'}
              </td>
              <td className="px-3 py-2">{item.qtyNew + item.qtyReused}</td>
              <td className="px-3 py-2">{item.reorderLevel ?? '—'}</td>
              <td className="px-3 py-2">
                <Badge tone={stockTone(status)}>{stockLabel(status, vi)}</Badge>
              </td>
              <td className="px-3 py-2">{formatCurrency(item.unitCostVnd)}</td>
              <td className="px-3 py-2">
                <RowActions
                  vi={vi}
                  canStock={access.canStock}
                  canManage={access.canManage}
                  canLedger={access.canSeeEngineLedger}
                  active={item.isActive}
                  onLedger={() => void openLedger(item)}
                  onStock={() => setDialog({ kind: 'purchase', item })}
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
              </td>
            </tr>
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
          <MovementTable vi={vi} rows={ledger} busy={busy} g4 />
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
    [tx(vi, 'Tiết kiệm', 'Saved'), formatCurrency(savings.totalSavingVnd)],
    [tx(vi, 'Tỷ lệ tái sử dụng', 'Reuse rate'), `${Math.round(savings.reuseRate * 100)}%`],
    [tx(vi, 'Đã dùng mới', 'Used new'), String(savings.unitsConsumedNew)],
    [tx(vi, 'Đã dùng tái sử dụng', 'Used reused'), String(savings.unitsConsumedReused)],
    [tx(vi, 'Thu hồi hạng A', 'Recovered grade A'), String(savings.unitsRecovered)],
    [tx(vi, 'Theo gợi ý', 'Followed plan'), `${Math.round(savings.recommendationFollowRate * 100)}%`],
  ] as const
  return (
    <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {cards.map(([label, value]) => (
        <div key={label} className="rounded-xl border border-hairline bg-surface-1 p-3">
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
  g4,
}: {
  vi: boolean
  rows: Array<PackagingMaterialMovement | CatalogMovement>
  busy: boolean
  g4?: boolean
}) {
  if (busy) {
    return <p className="text-sm text-ink-muted">{tx(vi, 'Đang tải sổ…', 'Loading ledger…')}</p>
  }
  if (rows.length === 0) {
    return <p className="text-sm text-ink-muted">{tx(vi, 'Chưa có dòng sổ.', 'No movements.')}</p>
  }
  return (
    <table className="w-full text-left text-xs tabular-nums [&_td]:pr-3 [&_td]:align-top [&_td:last-child]:pr-0 [&_th]:pr-3 [&_th]:font-medium [&_th:last-child]:pr-0">
      <thead className="text-ink-muted">
        <tr>
          <th className="py-1 whitespace-nowrap">{tx(vi, 'Thời điểm', 'When')}</th>
          <th className="py-1">{tx(vi, 'Loại', 'Type')}</th>
          <th className="py-1">{tx(vi, 'Lượng', 'Qty')}</th>
          {g4 ? <th className="py-1">{tx(vi, 'Tiết kiệm', 'Saved')}</th> : null}
          <th className="py-1">{tx(vi, 'Ghi chú', 'Note')}</th>
          <th className="py-1">{tx(vi, 'Phiếu NCC', 'Supplier slip')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const isG4 = 'materialCode' in row
          const reason = isG4 ? row.type : row.reason
          return (
            <tr key={`${row.createdAt ?? 'row'}-${index}`} className="border-t border-hairline">
              <td className="py-1 whitespace-nowrap">{row.createdAt ? formatDateTime(row.createdAt) : '—'}</td>
              <td className="py-1">
                {movementLabel(reason, vi)}
                {isG4 ? ` · ${movementLabel(row.condition, vi)}` : ''}
              </td>
              <td className="py-1">{row.delta}</td>
              {g4 ? (
                <td className="py-1">{isG4 ? formatCurrency(row.savingVnd) : '—'}</td>
              ) : null}
              <td className="py-1">{row.note ?? '—'}</td>
              <td className="space-y-0.5 py-1">
                <OcrStatusBadge status={row.ocrStatus} vi={vi} />
                <PhotoSuspectBadge suspect={row.photoSuspect} vi={vi} />
                {row.ocrQuantity !== null ? (
                  <span className="block text-ink-muted">
                    {tx(vi, 'Phiếu ghi', 'Slip')} {row.ocrQuantity}
                  </span>
                ) : null}
                {row.mismatchReason ? <span className="block text-red-600">{row.mismatchReason}</span> : null}
                {row.documentPhotoUrls.map((url, i) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="mr-1 text-primary underline">
                    {tx(vi, 'Ảnh', 'Photo')} {i + 1}
                  </a>
                ))}
                {row.ocrStatus === null && row.documentPhotoUrls.length === 0 ? '—' : null}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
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
    const unitCost = nonNegativeInt(String(data.get('unitCost') ?? ''))
    if (!/^[A-Z0-9-]{2,20}$/.test(code)) {
      setError(tx(vi, 'Mã chỉ gồm A-Z, số, gạch ngang, 2–20 ký tự.', 'Code must be 2–20 letters, digits or hyphens.'))
      return
    }
    if (name.length < 2 || unitCost === null) {
      setError(tx(vi, 'Điền đủ tên và đơn giá.', 'Fill name and cost.'))
      return
    }
    const widthMm = cmInputToMm(String(data.get('width') ?? ''))
    const lengthMm = cmInputToMm(String(data.get('length') ?? ''))
    const tareG = kgInputToG(String(data.get('tare') ?? ''))
    const maxLoadText = String(data.get('maxLoad') ?? '').trim()
    const maxLoadG = maxLoadText === '' ? null : kgInputToG(maxLoadText)
    if (widthMm === null || lengthMm === null || tareG === null) {
      setError(
        tx(
          vi,
          'Túi niêm phong cần rộng, dài (cm) và khối lượng túi (kg).',
          'A mailer needs width, length (cm) and bag weight (kg).',
        ),
      )
      return
    }
    if (maxLoadText !== '' && (maxLoadG === null || maxLoadG <= 0)) {
      setError(tx(vi, 'Tải tối đa (kg) phải lớn hơn 0.', 'Max load (kg) must be greater than 0.'))
      return
    }
    setBusy(true)
    void createPackagingMaterial({
      code,
      name,
      kind: 'mailer',
      unitCostVnd: unitCost,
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
          <Input name="code" className={fieldClass} required maxLength={20} />
        </Field>
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" className={fieldClass} required minLength={2} maxLength={120} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Rộng khổ trải (cm)', 'Flat width (cm)')}>
            <Input name="width" className={fieldClass} inputMode="decimal" />
          </Field>
          <Field label={tx(vi, 'Dài khổ trải (cm)', 'Flat length (cm)')}>
            <Input name="length" className={fieldClass} inputMode="decimal" />
          </Field>
          <Field label={tx(vi, 'Khối lượng túi (kg)', 'Bag weight (kg)')}>
            <Input name="tare" className={fieldClass} inputMode="decimal" />
          </Field>
          <Field label={tx(vi, 'Tải tối đa (kg, có thể để trống)', 'Max load (kg, optional)')}>
            <Input name="maxLoad" className={fieldClass} inputMode="decimal" />
          </Field>
        </div>
        <Field label={tx(vi, 'Đơn giá (đ)', 'Unit cost')}>
          <Input name="unitCost" className={fieldClass} inputMode="numeric" defaultValue="0" />
        </Field>
        <Button type="submit" disabled={busy}>
          {tx(vi, 'Lưu', 'Save')}
        </Button>
      </form>
    </Dialog>
  )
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
    const unitCost = nonNegativeInt(String(data.get('unitCost') ?? ''))
    const cycles = positiveInt(String(data.get('cycles') ?? ''))
    if (name.length < 2 || unitCost === null || cycles === null) {
      setError(tx(vi, 'Tên, đơn giá hoặc số lần dùng lại chưa hợp lệ.', 'Name, cost or reuse cycles are invalid.'))
      return
    }
    setBusy(true)
    void updatePackagingMaterial(item.code, {
      name,
      unitCostVnd: unitCost,
      maxReuseCycles: cycles,
      reusable: data.get('reusable') === 'on',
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
          <Input name="name" className={fieldClass} defaultValue={item.name} required />
        </Field>
        <Field label={tx(vi, 'Đơn giá (đ)', 'Unit cost')}>
          <Input name="unitCost" className={fieldClass} defaultValue={String(item.unitCostVnd)} />
        </Field>
        <Field label={tx(vi, 'Số lần dùng lại', 'Reuse cycles')}>
          <Input name="cycles" className={fieldClass} defaultValue={String(item.maxReuseCycles)} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="reusable" defaultChecked={item.reusable} />
          {tx(vi, 'Cho phép tái sử dụng', 'Reusable')}
        </label>
        <Button type="submit" disabled={busy}>
          {tx(vi, 'Lưu', 'Save')}
        </Button>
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
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const internal = mode === 'internal'
  const [qtyText, setQtyText] = useState('')
  const [evidence, setEvidence] = useState<ReceiptEvidenceState>(EMPTY_RECEIPT_EVIDENCE)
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
    if (evidenceProblem) {
      setError(evidenceProblem)
      return
    }
    setBusy(true)
    const action = internal
      ? internalUsePackagingMaterial(item.code, quantity, note)
      : purchasePackagingMaterial(item.code, quantity, note, receiptEvidencePayload(evidence))
    void action
      .then(() =>
        onDone(
          internal
            ? tx(vi, 'Đã xuất nội bộ.', 'Issued for internal use.')
            : tx(vi, 'Đã nhập hàng mới.', 'New stock received.'),
        ),
      )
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
              className={fieldClass}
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
          />
        )}
        <Field label={internal ? tx(vi, 'Mục đích', 'Purpose') : tx(vi, 'Ghi chú', 'Note')}>
          <Input name="note" className={fieldClass} />
        </Field>
        <Button type="submit" disabled={busy || evidenceProblem !== null}>
          {tx(vi, 'Xác nhận', 'Confirm')}
        </Button>
      </form>
    </Dialog>
  )
}

function BoxesPanel({
  vi,
  access,
  onlyLow,
  highlightCode,
}: {
  vi: boolean
  access: Access
  onlyLow: boolean
  highlightCode: string | null
}) {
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
      setRows(await listPackagingBoxes(!showInactive))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void listPackagingBoxes(!showInactive)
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
  }, [showInactive])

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
        headers={[
          tx(vi, 'Mã / tên', 'Code / name'),
          tx(vi, 'Lòng thùng (cm)', 'Inner size (cm)'),
          tx(vi, 'Tồn', 'On hand'),
          tx(vi, 'Đang giữ cho đơn', 'Reserved'),
          tx(vi, 'Còn dùng được', 'Available'),
          tx(vi, 'Ngưỡng', 'Reorder'),
          tx(vi, 'Trạng thái', 'Status'),
          '',
        ]}
      >
        {rows
          .filter((item) => !onlyLow || item.stockStatus !== 'in_stock')
          .map((item) => (
          <tr
            key={item.id}
            className={cn(
              'border-t border-hairline',
              stockRowClass(item.stockStatus),
              highlightCode === item.code && 'ring-2 ring-inset ring-primary',
            )}
          >
            <td className="px-3 py-2">
              <div className="font-medium text-ink">{item.code}</div>
              <div className="text-xs text-ink-muted">{item.name}</div>
            </td>
            <td className="px-3 py-2">
              {formatDimsMmAsCm(item.inner.lengthMm, item.inner.widthMm, item.inner.heightMm)}
            </td>
            <td className="px-3 py-2">{item.quantityOnHand}</td>
            <td className="px-3 py-2">{item.reserved}</td>
            <td className="px-3 py-2">{item.available}</td>
            <td className="px-3 py-2">{item.reorderLevel}</td>
            <td className="px-3 py-2">
              <Badge tone={stockTone(item.stockStatus)}>{stockLabel(item.stockStatus, vi)}</Badge>
            </td>
            <td className="px-3 py-2">
              <RowActions
                vi={vi}
                canStock={access.canStock}
                canManage={access.canManage}
                canLedger={access.canSeeEngineLedger}
                active={item.isActive}
                onLedger={() => void openLedger(item)}
                onStock={() => setDialog({ kind: 'stock', item })}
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
            </td>
          </tr>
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
      {dialog && dialog !== 'create' && dialog.kind === 'stock' ? (
        <QuantityDialog
          vi={vi}
          title={`${tx(vi, 'Nhập thùng', 'Receive boxes')} ${dialog.item.code}`}
          itemCode={dialog.item.code}
          onClose={() => setDialog(null)}
          onSubmit={(quantity, note, evidence) => stockInPackagingBox(dialog.item.id, quantity, note, evidence)}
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
  highlightCode,
}: {
  vi: boolean
  access: Access
  onlyLow: boolean
  highlightCode: string | null
}) {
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
      setRows(await listPackagingBags(!showInactive))
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void listPackagingBags(!showInactive)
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
  }, [showInactive])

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
        headers={[
          tx(vi, 'Mã / tên', 'Code / name'),
          tx(vi, 'Khổ trải (cm)', 'Flat size (cm)'),
          tx(vi, 'Tồn', 'On hand'),
          tx(vi, 'Ngưỡng', 'Reorder'),
          tx(vi, 'Trạng thái', 'Status'),
          '',
        ]}
      >
        {rows
          .filter(
            (item) =>
              !onlyLow ||
              computeStockStatus(item.quantityOnHand, item.reorderLevel) !== 'in_stock',
          )
          .map((item) => {
          const status = computeStockStatus(item.quantityOnHand, item.reorderLevel)
          return (
          <tr
            key={item.id}
            className={cn(
              'border-t border-hairline',
              stockRowClass(status),
              highlightCode === item.code && 'ring-2 ring-inset ring-primary',
            )}
          >
            <td className="px-3 py-2">
              <div className="font-medium text-ink">{item.code}</div>
              <div className="text-xs text-ink-muted">
                {item.name}
                {!item.isActive ? ` · ${tx(vi, 'đã tắt', 'off')}` : ''}
              </div>
            </td>
            <td className="px-3 py-2">{formatFlatMmAsCm(item.widthMm, item.lengthMm)}</td>
            <td className="px-3 py-2">{item.quantityOnHand}</td>
            <td className="px-3 py-2">{item.reorderLevel}</td>
            <td className="px-3 py-2">
              <Badge tone={stockTone(status)}>{stockLabel(status, vi)}</Badge>
            </td>
            <td className="px-3 py-2">
              <RowActions
                vi={vi}
                canStock={access.canStock}
                canManage={access.canManage}
                canLedger={false}
                active={item.isActive}
                onStock={() => setDialog({ kind: 'stock', item })}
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
            </td>
          </tr>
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
      {dialog && dialog !== 'create' && dialog.kind === 'stock' ? (
        <QuantityDialog
          vi={vi}
          title={`${tx(vi, 'Nhập túi', 'Receive bags')} ${dialog.item.code}`}
          itemCode={dialog.item.code}
          onClose={() => setDialog(null)}
          onSubmit={(quantity, note, evidence) => stockInPackagingBag(dialog.item.id, quantity, note, evidence)}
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
  highlightCode,
}: {
  vi: boolean
  access: Access
  onlyLow: boolean
  highlightCode: string | null
}) {
  const [rows, setRows] = useState<CushionMaterial[]>([])
  const [rules, setRules] = useState<MaterialRules | null>(null)
  const [showInactive, setShowInactive] = useState(false)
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
        listCushionMaterials(!showInactive),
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
    void Promise.all([listCushionMaterials(!showInactive), getMaterialRules()])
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
  }, [showInactive])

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
        headers={[
          tx(vi, 'Mã / tên', 'Code / name'),
          tx(vi, 'Loại', 'Type'),
          tx(vi, 'Tồn', 'On hand'),
          tx(vi, 'Ngưỡng', 'Reorder'),
          tx(vi, 'Trạng thái', 'Status'),
          '',
        ]}
      >
        {rows
          .filter((item) => !onlyLow || item.stockStatus !== 'in_stock')
          .map((item) => (
          <tr
            key={item.id}
            className={cn(
              'border-t border-hairline',
              stockRowClass(item.stockStatus),
              highlightCode === item.code && 'ring-2 ring-inset ring-primary',
            )}
          >
            <td className="px-3 py-2">
              <div className="font-medium text-ink">{item.code}</div>
              <div className="text-xs text-ink-muted">{item.name}</div>
            </td>
            <td className="px-3 py-2">{cushionTypeLabel(item.type, vi)}</td>
            <td className="px-3 py-2">{item.quantityOnHand}</td>
            <td className="px-3 py-2">{item.reorderLevel}</td>
            <td className="px-3 py-2">
              <Badge tone={stockTone(item.stockStatus)}>{stockLabel(item.stockStatus, vi)}</Badge>
            </td>
            <td className="px-3 py-2">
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
                onEdit={() => setDialog({ kind: 'edit', item })}
                model3d={<MaterialModelButton vi={vi} code={item.code} kind="cushioning" canManage={access.canManage} cushionType={item.type} />}
              />
            </td>
          </tr>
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
      {dialog && dialog !== 'create' && dialog.kind === 'stock' ? (
        <QuantityDialog
          vi={vi}
          title={`${tx(vi, 'Nhập vật liệu chống sốc', 'Receive')} ${dialog.item.code}`}
          itemCode={dialog.item.code}
          onClose={() => setDialog(null)}
          onSubmit={(quantity, note, evidence) => stockInCushionMaterial(dialog.item.id, quantity, note, evidence)}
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
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          checked={showInactive}
          onChange={(event) => onToggle(event.target.checked)}
        />
        {tx(vi, 'Hiện mục đã tắt', 'Show inactive')}
      </label>
      <div className="flex gap-2">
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
}: {
  loading: boolean
  empty: string
  headers: string[]
  children: ReactNode
  vi: boolean
}) {
  const childCount = useMemo(() => {
    return Array.isArray(children) ? children.length : children ? 1 : 0
  }, [children])
  return (
    <div className="overflow-auto rounded-xl border border-hairline bg-surface-1">
      {/* Chỉ cột tên được xuống dòng; số, kích thước, trạng thái, nút luôn nằm một dòng. */}
      <table className="w-full min-w-[720px] text-left text-sm tabular-nums [&_td:not(:first-child)]:whitespace-nowrap">
        <thead className="border-b border-hairline text-xs text-ink-muted">
          <tr>
            {headers.map((header) => (
              <th key={header || 'actions'} className="whitespace-nowrap px-3 py-2 font-medium">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={headers.length} className="px-3 py-6 text-ink-muted">
                {tx(vi, 'Đang tải…', 'Loading…')}
              </td>
            </tr>
          ) : null}
          {!loading && childCount === 0 ? (
            <tr>
              <td colSpan={headers.length} className="px-3 py-6 text-ink-muted">
                {empty}
              </td>
            </tr>
          ) : null}
          {children}
        </tbody>
      </table>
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
}) {
  return (
    <div className="flex items-center justify-end gap-0.5">
      {canStock && active ? (
        <Button variant="secondary" size="sm" className="mr-1" icon={<Plus aria-hidden />} onClick={onStock}>
          {tx(vi, 'Nhập', 'Receive')}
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

  if (override === undefined || saved === undefined) return <Loader2 className="h-4 w-4 animate-spin text-ink-muted" />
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
        url={overrideUrl ?? boxModelFor(carton.code) ?? CARTON_FRAME}
        outerMm={[outer.lengthMm, outer.widthMm, outer.heightMm]}
        look={look}
        onBaseColor={setBaseColor}
      />
    )
    specs = [
      [tx(vi, 'Kiểu thùng', 'Style'), carton.fefcoCode ? `FEFCO ${carton.fefcoCode}` : tx(vi, 'Chưa khai', 'Not set')],
      [tx(vi, 'Số lớp', 'Ply'), carton.ply ? tx(vi, `${carton.ply} lớp`, `${carton.ply}-ply`) : tx(vi, 'Chưa khai', 'Not set')],
      [tx(vi, 'Lòng thùng', 'Inner'), formatDimsMmAsCm(inner.lengthMm, inner.widthMm, inner.heightMm)],
      [tx(vi, 'Ngoài thùng', 'Outer'), formatDimsMmAsCm(outer.lengthMm, outer.widthMm, outer.heightMm)],
      [tx(vi, 'Vách', 'Wall'), wallMm > 0 ? `≈ ${wallMm.toLocaleString(vi ? 'vi-VN' : 'en-US')} mm` : '—'],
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
        baseColor={kind === 'zip' ? ZIP_BASE_COLOR : (baseColor ?? '#c8a27a')}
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
const ZIP_BASE_COLOR = '#dbeafe'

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
          <input
            type="color"
            aria-label={tx(vi, 'Chọn màu thân', 'Pick body color')}
            value={look.color ?? baseColor}
            onChange={(e) => onChange({ color: e.target.value })}
            className="h-8 w-10 cursor-pointer rounded-md border border-line bg-transparent"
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

function QuantityDialog({
  vi,
  title,
  itemCode,
  onClose,
  onSubmit,
  onDone,
}: {
  vi: boolean
  title: string
  /** Mã vật tư — để tự chọn dòng trên phiếu NCC. */
  itemCode: string
  onClose: () => void
  onSubmit: (quantity: number, note: string | undefined, evidence: ReceiptEvidencePayload) => Promise<unknown>
  onDone: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [qtyText, setQtyText] = useState('')
  const [evidence, setEvidence] = useState<ReceiptEvidenceState>(EMPTY_RECEIPT_EVIDENCE)
  const evidenceProblem = receiptEvidenceProblem(evidence, positiveInt(qtyText) ?? 0, vi)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const quantity = positiveInt(qtyText)
    if (quantity === null) {
      setError(tx(vi, 'Số lượng phải là số nguyên dương.', 'Quantity must be a positive integer.'))
      return
    }
    if (evidenceProblem) {
      setError(evidenceProblem)
      return
    }
    setBusy(true)
    void onSubmit(quantity, String(data.get('note') ?? ''), receiptEvidencePayload(evidence))
      .then(() => onDone(tx(vi, 'Đã nhập kho.', 'Stock received.')))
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
        />
        <Field label={tx(vi, 'Ghi chú', 'Note')}>
          <Input name="note" className={fieldClass} />
        </Field>
        <Button type="submit" disabled={busy || evidenceProblem !== null}>
          {tx(vi, 'Xác nhận', 'Confirm')}
        </Button>
      </form>
    </Dialog>
  )
}

/** Form nhập cm (D×R×C); lưu API vẫn mm. */
function sizeFieldsCm(key: 'in' | 'out', label: string) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <Field label={`${label} D`}>
        <Input name={`${key}-l`} className={fieldClass} inputMode="decimal" required />
      </Field>
      <Field label={`${label} R`}>
        <Input name={`${key}-w`} className={fieldClass} inputMode="decimal" required />
      </Field>
      <Field label={`${label} C`}>
        <Input name={`${key}-h`} className={fieldClass} inputMode="decimal" required />
      </Field>
    </div>
  )
}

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
      <Field label={tx(vi, 'Kiểu thùng (mã FEFCO)', 'Box style (FEFCO code)')}>
        <Input
          name="fefco"
          className={fieldClass}
          defaultValue={fefco}
          inputMode="numeric"
          pattern="\d{4}"
          maxLength={4}
          placeholder="0201"
          title={tx(vi, '4 chữ số, VD 0201 = thùng nắp gập', '4 digits, e.g. 0201 = regular slotted box')}
        />
      </Field>
      <Field label={tx(vi, 'Số lớp giấy', 'Ply')}>
        <select name="ply" className={fieldClass} defaultValue={ply === null ? '' : String(ply)}>
          <option value="">{tx(vi, 'Chưa khai', 'Not set')}</option>
          <option value="3">{tx(vi, '3 lớp', '3-ply')}</option>
          <option value="5">{tx(vi, '5 lớp', '5-ply')}</option>
          <option value="7">{tx(vi, '7 lớp', '7-ply')}</option>
        </select>
      </Field>
    </div>
  )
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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const inner = readSizeCmAsMm(data, 'in')
    const outer = readSizeCmAsMm(data, 'out')
    const tare = kgInputToG(String(data.get('tare') ?? '0') || '0')
    const load = kgInputToG(String(data.get('load') ?? ''))
    const priceRaw = String(data.get('price') ?? '').trim()
    const price = priceRaw === '' ? null : nonNegativeInt(priceRaw)
    const spec = readCartonSpec(data)
    if (!spec) {
      setError(tx(vi, 'Mã FEFCO là 4 chữ số, VD 0201.', 'FEFCO code is 4 digits, e.g. 0201.'))
      return
    }
    if (!inner || !outer || tare === null || load === null || load <= 0 || (priceRaw !== '' && price === null)) {
      setError(
        tx(
          vi,
          'Kiểm tra lại kích thước (cm), khối lượng thùng rỗng (kg), tải tối đa (kg) và giá.',
          'Check sizes (cm), empty box weight (kg), max load (kg) and price.',
        ),
      )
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
      storageLocation: String(data.get('location') ?? ''),
      ...spec,
    })
      .then(() => onDone(tx(vi, 'Đã thêm thùng.', 'Box added.')))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog title={tx(vi, 'Thêm thùng', 'Add box')} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <Banner error={error} notice="" />
        <Field label={tx(vi, 'Mã', 'Code')}>
          <Input name="code" className={fieldClass} required />
        </Field>
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" className={fieldClass} required />
        </Field>
        {sizeFieldsCm('in', tx(vi, 'Kích thước trong (cm)', 'Inner size (cm)'))}
        {sizeFieldsCm('out', tx(vi, 'Kích thước ngoài (cm)', 'Outer size (cm)'))}
        <CartonSpecFields vi={vi} fefco="0201" ply={null} />
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Khối lượng thùng rỗng (kg)', 'Empty box weight (kg)')}>
            <Input name="tare" className={fieldClass} inputMode="decimal" defaultValue="0" />
          </Field>
          <Field label={tx(vi, 'Tải tối đa (kg)', 'Max load (kg)')}>
            <Input name="load" className={fieldClass} inputMode="decimal" required />
          </Field>
        </div>
        <Field label={tx(vi, 'Giá (đ)', 'Price')}>
          <Input name="price" className={fieldClass} />
        </Field>
        <Field label={tx(vi, 'Ngưỡng cảnh báo', 'Reorder level')}>
          <Input name="reorder" className={fieldClass} defaultValue="10" />
        </Field>
        <Field label={tx(vi, 'Vị trí để', 'Storage')}>
          <Input name="location" className={fieldClass} />
        </Field>
        <Button type="submit" disabled={busy}>
          {tx(vi, 'Lưu', 'Save')}
        </Button>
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
    const priceRaw = String(data.get('price') ?? '').trim()
    const price = priceRaw === '' ? null : nonNegativeInt(priceRaw)
    const reorder = nonNegativeInt(String(data.get('reorder') ?? '0'))
    if ((priceRaw !== '' && price === null) || reorder === null) {
      setError(tx(vi, 'Giá hoặc ngưỡng chưa hợp lệ.', 'Price or reorder level is invalid.'))
      return
    }
    const spec = readCartonSpec(data)
    if (!spec) {
      setError(tx(vi, 'Mã FEFCO là 4 chữ số, VD 0201.', 'FEFCO code is 4 digits, e.g. 0201.'))
      return
    }
    setBusy(true)
    void updatePackagingBox(item.id, {
      ...spec,
      name: String(data.get('name') ?? ''),
      priceVnd: price,
      reorderLevel: reorder,
      storageLocation: String(data.get('location') ?? '') || null,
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
          <Input name="name" className={fieldClass} defaultValue={item.name} required />
        </Field>
        <CartonSpecFields vi={vi} fefco={item.fefcoCode ?? ''} ply={item.ply} />
        <Field label={tx(vi, 'Giá (đ)', 'Price')}>
          <Input name="price" className={fieldClass} defaultValue={item.priceVnd ?? ''} />
        </Field>
        <Field label={tx(vi, 'Ngưỡng cảnh báo', 'Reorder level')}>
          <Input name="reorder" className={fieldClass} defaultValue={String(item.reorderLevel)} />
        </Field>
        <Field label={tx(vi, 'Vị trí để', 'Storage')}>
          <Input name="location" className={fieldClass} defaultValue={item.storageLocation ?? ''} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="active" defaultChecked={item.isActive} />
          {tx(vi, 'Đang dùng', 'Active')}
        </label>
        <Button type="submit" disabled={busy}>
          {tx(vi, 'Lưu', 'Save')}
        </Button>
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
    const priceRaw = String(data.get('price') ?? '').trim()
    const price = priceRaw === '' ? null : nonNegativeInt(priceRaw)
    if (width === null || length === null || (priceRaw !== '' && price === null)) {
      setError(
        tx(vi, 'Rộng, dài (cm) hoặc giá chưa hợp lệ.', 'Width, length (cm) or price is invalid.'),
      )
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
          <Input name="code" className={fieldClass} required />
        </Field>
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" className={fieldClass} required />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Rộng (cm)', 'Width (cm)')}>
            <Input name="width" className={fieldClass} required />
          </Field>
          <Field label={tx(vi, 'Dài (cm)', 'Length (cm)')}>
            <Input name="length" className={fieldClass} required />
          </Field>
        </div>
        <Field label={tx(vi, 'Giá (đ)', 'Price')}>
          <Input name="price" className={fieldClass} />
        </Field>
        <Field label={tx(vi, 'Ngưỡng cảnh báo', 'Reorder level')}>
          <Input name="reorder" className={fieldClass} defaultValue="10" />
        </Field>
        <Button type="submit" disabled={busy}>
          {tx(vi, 'Lưu', 'Save')}
        </Button>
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
    const priceRaw = String(data.get('price') ?? '').trim()
    const price = priceRaw === '' ? null : nonNegativeInt(priceRaw)
    const reorder = nonNegativeInt(String(data.get('reorder') ?? '0'))
    if (width === null || length === null || reorder === null || (priceRaw !== '' && price === null)) {
      setError(
        tx(vi, 'Kích thước (cm) hoặc giá chưa hợp lệ.', 'Size (cm) or price is invalid.'),
      )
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
          <Input name="name" className={fieldClass} defaultValue={item.name} required />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Rộng (cm)', 'Width (cm)')}>
            <Input
              name="width"
              className={fieldClass}
              defaultValue={mmToCmInput(item.widthMm)}
            />
          </Field>
          <Field label={tx(vi, 'Dài (cm)', 'Length (cm)')}>
            <Input
              name="length"
              className={fieldClass}
              defaultValue={mmToCmInput(item.lengthMm)}
            />
          </Field>
        </div>
        <Field label={tx(vi, 'Giá (đ)', 'Price')}>
          <Input name="price" className={fieldClass} defaultValue={item.priceVnd ?? ''} />
        </Field>
        <Field label={tx(vi, 'Ngưỡng', 'Reorder')}>
          <Input name="reorder" className={fieldClass} defaultValue={String(item.reorderLevel)} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="active" defaultChecked={item.isActive} />
          {tx(vi, 'Đang dùng', 'Active')}
        </label>
        <Button type="submit" disabled={busy}>
          {tx(vi, 'Lưu', 'Save')}
        </Button>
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
    const weight = kgInputToG(String(data.get('weight') ?? '0') || '0')
    const price = nonNegativeInt(String(data.get('price') ?? '0'))
    const type = String(data.get('type') ?? '') as CushionMaterialType
    if (weight === null || price === null || !CUSHION_TYPES.includes(type)) {
      setError(tx(vi, 'Khối lượng, giá hoặc loại chưa hợp lệ.', 'Weight, price or type is invalid.'))
      return
    }
    setBusy(true)
    void createCushionMaterial({
      code: String(data.get('code') ?? ''),
      name: String(data.get('name') ?? ''),
      type,
      unit: String(data.get('unit') ?? 'cái'),
      weightGPerUnit: weight,
      priceVndPerUnit: price,
      reorderLevel: positiveInt(String(data.get('reorder') ?? '')) ?? undefined,
      storageLocation: String(data.get('location') ?? ''),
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
          <Input name="code" className={fieldClass} required />
        </Field>
        <Field label={tx(vi, 'Tên', 'Name')}>
          <Input name="name" className={fieldClass} required />
        </Field>
        <Field label={tx(vi, 'Loại', 'Type')}>
          <select name="type" className={fieldClass} defaultValue="bubble_wrap">
            {CUSHION_TYPES.map((type) => (
              <option key={type} value={type}>
                {cushionTypeLabel(type, vi)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tx(vi, 'Đơn vị', 'Unit')}>
          <Input name="unit" className={fieldClass} defaultValue="cái" required />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Khối lượng / đơn vị (kg)', 'Weight / unit (kg)')}>
            <Input name="weight" className={fieldClass} inputMode="decimal" defaultValue="0,001" />
          </Field>
          <Field label={tx(vi, 'Giá / đơn vị', 'Price / unit')}>
            <Input name="price" className={fieldClass} defaultValue="0" />
          </Field>
        </div>
        <Field label={tx(vi, 'Ngưỡng', 'Reorder')}>
          <Input name="reorder" className={fieldClass} defaultValue="10" />
        </Field>
        <Field label={tx(vi, 'Vị trí để', 'Storage')}>
          <Input name="location" className={fieldClass} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="reusable" />
          {tx(vi, 'Thu hồi được khi kiểm hàng hoàn', 'Recoverable on return inspection')}
        </label>
        <Button type="submit" disabled={busy}>
          {tx(vi, 'Lưu', 'Save')}
        </Button>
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
    const weight = kgInputToG(String(data.get('weight') ?? '0') || '0')
    const price = nonNegativeInt(String(data.get('price') ?? '0'))
    const reorder = nonNegativeInt(String(data.get('reorder') ?? '0'))
    if (weight === null || price === null || reorder === null) {
      setError(tx(vi, 'Số liệu chưa hợp lệ.', 'Numbers are invalid.'))
      return
    }
    setBusy(true)
    void updateCushionMaterial(item.id, {
      name: String(data.get('name') ?? ''),
      unit: String(data.get('unit') ?? ''),
      weightGPerUnit: weight,
      priceVndPerUnit: price,
      reorderLevel: reorder,
      storageLocation: String(data.get('location') ?? '') || null,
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
          <Input name="name" className={fieldClass} defaultValue={item.name} required />
        </Field>
        <Field label={tx(vi, 'Đơn vị', 'Unit')}>
          <Input name="unit" className={fieldClass} defaultValue={item.unit} required />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tx(vi, 'Khối lượng / đơn vị (kg)', 'Weight / unit (kg)')}>
            <Input
              name="weight"
              className={fieldClass}
              inputMode="decimal"
              defaultValue={gToKgInput(item.weightGPerUnit)}
            />
          </Field>
          <Field label={tx(vi, 'Giá / đơn vị', 'Price / unit')}>
            <Input name="price" className={fieldClass} defaultValue={String(item.priceVndPerUnit)} />
          </Field>
        </div>
        <Field label={tx(vi, 'Ngưỡng', 'Reorder')}>
          <Input name="reorder" className={fieldClass} defaultValue={String(item.reorderLevel)} />
        </Field>
        <Field label={tx(vi, 'Vị trí để', 'Storage')}>
          <Input name="location" className={fieldClass} defaultValue={item.storageLocation ?? ''} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="reusable" defaultChecked={item.reusable} />
          {tx(vi, 'Thu hồi được', 'Recoverable')}
        </label>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="active" defaultChecked={item.isActive} />
          {tx(vi, 'Đang dùng', 'Active')}
        </label>
        <Button type="submit" disabled={busy}>
          {tx(vi, 'Lưu', 'Save')}
        </Button>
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
    <div className="space-y-3 rounded-xl border border-hairline bg-surface-1 p-4">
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
              <span className="ml-2 font-medium text-amber-700 dark:text-amber-400">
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
            <Button onClick={save} disabled={busy || !dirty}>
              {busy ? <Loader2 aria-hidden className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {tx(vi, 'Lưu', 'Save rules')}
            </Button>
          </div>
        ) : null}
      </div>
      <ul className="divide-y divide-hairline overflow-hidden rounded-lg border border-hairline bg-canvas">
        {draft.length === 0 ? (
          <li className="px-4 py-6 text-sm text-ink-muted">
            {tx(vi, 'Chưa có luật nào. Bấm "Thêm luật" để bắt đầu.', 'No rules yet. Use "Add rule" to start.')}
          </li>
        ) : null}
        {draft.map((rule, index) => {
          const open = editing === index
          return (
            <li key={`${rule.materialType}-${index}`} className={cn(open && 'bg-surface-1')}>
              <div className="flex items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  className="group flex min-w-0 flex-1 items-start gap-3 text-left disabled:cursor-default"
                  disabled={!canManage}
                  aria-expanded={open}
                  onClick={() => setEditing(open ? null : index)}
                >
                  <span className="mt-0.5 min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">
                      {cushionTypeLabel(rule.materialType, vi)}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-muted">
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
                </button>
                {canManage ? (
                  <button
                    type="button"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-primary-focus/50 dark:hover:bg-red-950/40"
                    title={tx(vi, 'Xoá luật', 'Remove rule')}
                    aria-label={tx(vi, `Xoá luật ${cushionTypeLabel(rule.materialType, vi)}`, `Remove ${cushionTypeLabel(rule.materialType, vi)} rule`)}
                    onClick={() => {
                      setDraft((current) => current.filter((_, rowIndex) => rowIndex !== index))
                      setEditing(null)
                    }}
                  >
                    <Trash2 aria-hidden className="h-4 w-4" />
                  </button>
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
                                  <button
                                    type="button"
                                    className="shrink-0 rounded-md px-1.5 py-1 text-ink-muted hover:bg-surface-2 hover:text-ink disabled:invisible"
                                    disabled={bands.length <= 1}
                                    aria-label={tx(vi, `Bỏ mức ${String(bandIndex + 1)}`, `Remove band ${String(bandIndex + 1)}`)}
                                    onClick={() =>
                                      updateRow(index, { voidBands: bands.filter((_, i) => i !== bandIndex) })
                                    }
                                  >
                                    <X aria-hidden className="h-4 w-4" />
                                  </button>
                                ) : null}
                              </div>
                            )
                          },
                        )}
                        {canManage ? (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-primary hover:bg-surface-2"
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
                          </button>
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
