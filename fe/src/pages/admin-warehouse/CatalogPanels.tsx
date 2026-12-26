import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, CheckCircle2, Copy, MoreHorizontal, Power, RefreshCw, Search } from 'lucide-react'
import { listAllMarketplaceShops, type PlatformShop } from '../../api/marketplace.api'
import {
  confirmPackagingProfile,
  createColor,
  createMasterSku,
  createSkuMapping,
  deleteSkuMapping,
  listColors,
  listMasterSkus,
  getPackageFit,
  getProfileSuggestion,
  getProductMaster,
  listProductMaster,
  listSkuMappings,
  listUnmappedSellerSkus,
  listUnpooledStock,
  lookupStockAvailability,
  previewMasterSku,
  purgeMasterSku,
  replaceMasterSku,
  checkReplaceMasterSku,
  updateMasterSku,
  setColorActive,
  setMasterSkuActive,
  autoActorChip,
  retireProductMaster,
  syncPooledStock,
  syncProductCatalog,
  updateColor,
  type ColorRecord,
  type ConfirmPackagingProfileInput,
  type OuterRequirement,
  type PackageFit,
  type MasterSkuRecord,
  type ProductMasterRow,
  type SkuMappingRecord,
  type ReplaceCheck,
  type StockAvailability,
  type SuggestedProfile,
  type UnmappedSellerSku,
  type UnpooledStockRow,
} from '../../api/catalog.api'
import { listCategories, openWarehouseDocument, skuLabelsDocumentPath } from '../../api/warehouse.api'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { ModelPicker } from '../../components/packing/ModelPicker'
import { Checkbox } from '../../components/ui/Choice'
import { Modal } from '../../components/ui/Modal'
import { Pagination } from '../../components/ui/Pagination'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/DropdownMenu'
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/Tabs'
import { Select } from '../../components/ui/Select'
import { LoadingSkeleton } from '../../components/ui/Spinner'
import { CountInput, Input } from '../../components/ui/Input'
import { Field } from '../../components/ui/Field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/Table'
import { ApiError, formatApiError, getApiErrorCode, isRequestCanceled } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useConfirm } from '../../components/ui/use-confirm'
import { useActionError } from '../../hooks/useActionError'
import { formatDimsCm, formatKg } from '../../utils/units'
import type { CategoryRecord } from '../../types/warehouse-admin'
import { RetireSkuDialog } from './RetireSkuDialog'
import { ProfileCostEstimate } from './ProfileCostEstimate'
import type { EstimateDraftProfile } from '../../api/packing-estimate.api'
import {
  createSkuMissing,
  parseModelNo,
  reasonIssue,
  replaceIssues,
  REPLACE_REASON_MAX,
  SKU_NAME_MAX,
  skuNameIssue,
} from './master-sku-rules'
import { platformName, PLATFORM_OPTIONS } from '../../lib/platforms'

// eslint-disable-next-line no-restricted-syntax -- giá trị mặc định của ô chọn màu sản phẩm (dữ liệu)
const DEFAULT_SWATCH = '#000000'

const SKU_PAGE_SIZE = 10
const CATALOG_PAGE_SIZE = 10

/** Cắt trang đang xem; trang tự co lại khi số dòng giảm (lọc, tìm). */
function pageSlice<T>(items: T[], page: number, size: number) {
  const totalPages = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(Math.max(1, page), totalPages)
  const start = (current - 1) * size
  return { rows: items.slice(start, start + size), current, totalPages, start, end: Math.min(start + size, items.length) }
}

function matchesMasterSkuSearch(row: MasterSkuRecord, needle: string): boolean {
  if (!needle) return true
  const hay = [row.masterSku, row.name, row.categoryCode, row.colorCode, row.size]
    .join(' ')
    .toLowerCase()
  return hay.includes(needle)
}

function compareMasterSkuCode(a: MasterSkuRecord, b: MasterSkuRecord): number {
  return a.masterSku.localeCompare(b.masterSku, 'en', { numeric: true, sensitivity: 'base' })
}

function matchesProductSearch(row: ProductMasterRow, needle: string): boolean {
  if (!needle) return true
  const hay = [row.sellerSku, row.shopId, row.platform, row.packagingProfileStatus]
    .join(' ')
    .toLowerCase()
  return hay.includes(needle)
}

function genderOptions(vi: boolean) {
  return [
    { value: 'unisex', label: 'Unisex' },
    { value: 'nam', label: vi ? 'Nam' : 'Men' },
    { value: 'nu', label: vi ? 'Nữ' : 'Women' },
  ]
}

const dangerHoverClass = 'hover:border-danger/40 hover:bg-danger-soft hover:text-danger'

function PanelError({ message }: { message: string | null }) {
  if (!message) return null
  return <p className="text-sm text-danger">{message}</p>
}

function CopySkuButton({ code, vi }: { code: string; vi: boolean }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  let label = vi ? 'Sao chép mã' : 'Copy code'
  if (copied) label = vi ? 'Đã sao chép' : 'Copied'
  if (failed) label = vi ? 'Không sao chép được' : 'Copy failed'

  return (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      aria-label={label}
      className={copied ? 'text-success' : undefined}
      onClick={() => {
        void navigator.clipboard
          .writeText(code)
          .then(() => {
            setFailed(false)
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => {
            setCopied(false)
            setFailed(true)
          })
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
    </Button>
  )
}

function level2Categories(rows: CategoryRecord[]): CategoryRecord[] {
  return rows.flatMap((root) =>
    (root.children ?? []).filter((child) => child.isActive && child.level === 2),
  )
}

export function ColorsTab({
  vi,
  onNotice,
}: {
  vi: boolean
  onNotice: (message: string) => void
}) {
  const [rows, setRows] = useState<ColorRecord[]>([])
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [hex, setHex] = useState(DEFAULT_SWATCH)
  const { error, setError } = useActionError()
  const [busy, setBusy] = useState(false)

  async function reload() {
    setRows(await listColors(true))
  }

  useEffect(() => {
    let cancelled = false
    void listColors(true)
      .then((next) => {
        if (!cancelled) setRows(next)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [setError])

  return (
    <div className="space-y-4">
      <form
        className="grid gap-2 rounded-lg border border-line bg-surface-alt p-3 sm:grid-cols-[110px_minmax(0,1fr)_64px_auto]"
        onSubmit={(e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          void createColor({
            code: code.trim().toUpperCase(),
            name: name.trim(),
            ...(hex ? { hex } : {}),
          })
            .then(async () => {
              setCode('')
              setName('')
              await reload()
              onNotice(vi ? 'Đã thêm màu.' : 'Color added.')
            })
            .catch((err: unknown) => setError(formatApiError(err)))
            .finally(() => setBusy(false))
        }}
      >
        <Input
          placeholder="DEN"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <Input
          placeholder={vi ? 'Đen' : 'Black'}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          type="color"
          value={/^#[0-9A-Fa-f]{6}$/.test(hex) ? hex : DEFAULT_SWATCH}
          onChange={(e) => setHex(e.target.value)}
        />
        <Button type="submit" disabled={busy || code.length < 2 || !name.trim()}>
          {vi ? 'Thêm màu' : 'Add color'}
        </Button>
      </form>
      <PanelError message={error} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{vi ? 'Mã' : 'Code'}</TableHead>
            <TableHead>{vi ? 'Tên' : 'Name'}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <ColorRow
              key={row.code}
              row={row}
              vi={vi}
              onSaved={async (message) => {
                await reload()
                onNotice(message)
              }}
              onError={(message) => setError(message)}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function ColorRow({
  row,
  vi,
  onSaved,
  onError,
}: {
  row: ColorRecord
  vi: boolean
  onSaved: (message: string) => Promise<void>
  onError: (message: string) => void
}) {
  const [name, setName] = useState(row.name)
  const [hex, setHex] = useState(row.hex || DEFAULT_SWATCH)
  return (
    <TableRow>
      <TableCell className="font-medium text-ink">
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-full border border-line" style={{ background: hex }} />
          {row.code}
          {!row.isActive ? <Badge tone="warning">{vi ? 'tắt' : 'off'}</Badge> : null}
        </span>
      </TableCell>
      <TableCell>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-1">
          <Input
            className="h-7 w-10 p-0.5"
            type="color"
            value={/^#[0-9A-Fa-f]{6}$/.test(hex) ? hex : DEFAULT_SWATCH}
            onChange={(e) => setHex(e.target.value)}
          />
          <Button
            variant="secondary" size="sm"
            onClick={() => {
              void updateColor(row.code, { name: name.trim(), hex })
                .then(() => onSaved(vi ? 'Đã sửa màu.' : 'Color updated.'))
                .catch((err: unknown) => onError(formatApiError(err)))
            }}
          >
            {vi ? 'Lưu' : 'Save'}
          </Button>
          <Button
            variant="secondary" size="sm"
            onClick={() => {
              void setColorActive(row.code, !row.isActive)
                .then(() => onSaved(row.isActive ? (vi ? 'Đã tắt màu.' : 'Color off.') : vi ? 'Đã bật màu.' : 'Color on.'))
                .catch((err: unknown) => onError(formatApiError(err)))
            }}
          >
            {row.isActive ? (vi ? 'Tắt' : 'Off') : vi ? 'Bật' : 'On'}
          </Button>
        </div>
      </TableCell>
    </TableRow>
  )
}

export function MasterSkuTab({
  vi,
  onNotice,
}: {
  vi: boolean
  onNotice: (message: string) => void
}) {
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [colors, setColors] = useState<ColorRecord[]>([])
  const [items, setItems] = useState<MasterSkuRecord[]>([])
  const [category, setCategory] = useState('')
  const [modelNo, setModelNo] = useState(1)
  const [color, setColor] = useState('')
  const [size, setSize] = useState('')
  const [name, setName] = useState('')
  const [gender, setGender] = useState<'nam' | 'nu' | 'unisex'>('unisex')
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [selected, setSelected] = useState('')
  const [createdCode, setCreatedCode] = useState('')
  const { error, setError } = useActionError()
  const [busy, setBusy] = useState(false)
  const [printCodes, setPrintCodes] = useState<string[]>([])
  const [labelCopies, setLabelCopies] = useState(1)
  const [page, setPage] = useState(1)
  const detailRef = useRef<HTMLDivElement | null>(null)
  const skipSearchDebounce = useRef(true)

  const types = useMemo(() => level2Categories(categories), [categories])
  const chosen = types.find((row) => row.code === category)
  const activeColors = colors.filter((row) => row.isActive)
  const preview = parseModelNo(modelNo) === null ? '' : previewMasterSku(category, modelNo, color, size)
  const createMissing = createSkuMissing({ category, modelNo, color, size, name }, vi)
  const createdRow = items.find((row) => row.masterSku === createdCode)
  const selectedRow = items.find((row) => row.masterSku === selected)
  const visibleItems = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return items
      .filter((row) => (showInactive || row.isActive) && matchesMasterSkuSearch(row, needle))
      .sort(compareMasterSkuCode)
  }, [items, search, showInactive])
  const canCopyCreated = createdRow === undefined || createdRow.isActive
  const paged = pageSlice(visibleItems, page, SKU_PAGE_SIZE)
  const pageCodes = paged.rows.map((row) => row.masterSku)
  const allPageSelected = pageCodes.length > 0 && pageCodes.every((code) => printCodes.includes(code))
  const somePageSelected = pageCodes.some((code) => printCodes.includes(code))

  async function reload(query = search) {
    const [nextCategories, nextColors, nextSkus] = await Promise.all([
      listCategories(),
      listColors(true),
      listMasterSkus({
        search: query.trim() || undefined,
        includeInactive: showInactive,
        limit: 50,
      }),
    ])
    setCategories(nextCategories)
    setColors(nextColors)
    setItems(nextSkus.items)
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([listCategories(), listColors(true)])
      .then(([nextCategories, nextColors]) => {
        if (cancelled) return
        setCategories(nextCategories)
        setColors(nextColors)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [setError])

  useEffect(() => {
    let cancelled = false
    const handle = window.setTimeout(
      () => {
        void listMasterSkus({
          search: search.trim() || undefined,
          includeInactive: showInactive,
          limit: 50,
        })
          .then((next) => {
            if (!cancelled) setItems(next.items)
          })
          .catch((err: unknown) => {
            if (!cancelled) setError(formatApiError(err))
          })
      },
      skipSearchDebounce.current ? 0 : 250,
    )
    skipSearchDebounce.current = false
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [search, showInactive, setError])

  useEffect(() => {
    if (!selected) return
    detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [selected])

  return (
    <div className="space-y-4">
      <form
        className="grid gap-2 rounded-lg border border-line bg-surface-alt p-3 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (busy || !preview || createMissing.length > 0) return
          setBusy(true)
          setError(null)
          void createMasterSku({
            category_code: category,
            model_no: modelNo,
            color_code: color,
            size,
            name: name.trim(),
            gender,
          })
            .then(async (created) => {
              setName('')
              setCreatedCode(created.masterSku)
              setSelected(created.masterSku)
              await reload()
              onNotice(
                vi
                  ? `Đã tạo ${created.masterSku}. Đặt mã này trên Seller Center.`
                  : `Created ${created.masterSku}. Use it on Seller Center.`,
              )
            })
            .catch((err: unknown) => setError(formatApiError(err)))
            .finally(() => setBusy(false))
        }}
      >
        <Select searchable
          label={vi ? 'Danh mục cấp 2' : 'Level-2 category'}
          placeholder={vi ? 'Chọn loại' : 'Choose'}
          value={category}
          onChange={(value) => {
            setCategory(value)
            setSize('')
          }}
          options={types.map((row) => ({ value: row.code, label: `${row.code} · ${row.name}` }))}
        />
        <CountInput
label={vi ? 'Số mẫu (1–999)' : 'Model number'}
            max={999}
            value={modelNo}
            onChange={(e) => setModelNo(Number(e.target.value))}
          />
        <Select searchable
          label={vi ? 'Màu' : 'Color'}
          placeholder={vi ? 'Chọn màu' : 'Choose color'}
          value={color}
          onChange={setColor}
          options={activeColors.map((row) => ({ value: row.code, label: `${row.code} · ${row.name}` }))}
        />
        <Select
          label="Size"
          placeholder={vi ? 'Chọn size' : 'Choose size'}
          value={size}
          onChange={setSize}
          options={(chosen?.sizeScale ?? []).map((option) => ({ value: option, label: option }))}
        />
        <Input
label={vi ? 'Tên sản phẩm' : 'Product name'}
wrapperClassName="sm:col-span-3" value={name} onChange={(e) => setName(e.target.value)} />
        <Select
          label={vi ? 'Giới tính' : 'Gender'}
          value={gender}
          onChange={(value) => {
            if (value === 'nam' || value === 'nu' || value === 'unisex') setGender(value)
          }}
          options={genderOptions(vi)}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 sm:col-span-4">
          <p className="text-xs text-ink-muted">
            {vi ? 'Mã sẽ tạo: ' : 'Code: '}
            <span className="font-mono text-sm font-semibold text-ink">{preview || '—'}</span>
          </p>
          {createMissing.length > 0 ? (
            <p className="basis-full text-xs text-ink-muted sm:order-last">
              {vi ? 'Còn thiếu: ' : 'Missing: '}
              {createMissing.join(' · ')}
            </p>
          ) : null}
          <Button
            type="submit"
            disabled={busy || !preview || createMissing.length > 0}
          >
            {vi ? 'Tạo SKU nội bộ' : 'Create internal SKU'}
          </Button>
        </div>
      </form>
      {createdCode ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/25 bg-primary-soft px-3 py-2">
          <span className="text-xs text-ink-muted">{vi ? 'Mã vừa tạo' : 'Just created'}</span>
          <span className="font-mono text-sm font-semibold text-ink">{createdCode}</span>
          {canCopyCreated ? <CopySkuButton code={createdCode} vi={vi} /> : null}
        </div>
      ) : null}
      <PanelError message={error} />
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="min-w-64 flex-1"
          onSubmit={(e) => {
            e.preventDefault()
            void reload().catch((err: unknown) => setError(formatApiError(err)))
          }}
        >
          <Input
            aria-label={vi ? 'Tìm mã hoặc tên SKU' : 'Search code or name'}
            placeholder={vi ? 'Tìm mã hoặc tên' : 'Search code or name'}
            prefix={<Search aria-hidden className="size-4" />}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </form>
        <CountInput
          wrapperClassName="w-32 shrink-0"
          max={50}
          suffix={vi ? 'bản' : 'copies'}
          value={labelCopies}
          onChange={(e) => setLabelCopies(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
          aria-label={vi ? 'Số bản tem mỗi SKU' : 'Label copies per SKU'}
        />
        <Button
          className="shrink-0 whitespace-nowrap"
          type="button"
          variant="secondary"
          disabled={printCodes.length === 0}
          onClick={() => {
            void openWarehouseDocument(skuLabelsDocumentPath(printCodes, labelCopies)).catch(
              (err: unknown) => setError(formatApiError(err)),
            )
          }}
        >
          {vi ? `In tem SKU (${printCodes.length})` : `Print SKU labels (${printCodes.length})`}
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Checkbox
          label={vi ? 'Hiện SKU đã tắt' : 'Show inactive SKUs'}
          checked={showInactive}
          onChange={(e) => {
            setShowInactive(e.target.checked)
            setPage(1)
          }}
        />
        <p className="text-xs text-ink-muted tabular-nums">
          {vi ? `${visibleItems.length} SKU` : `${visibleItems.length} SKUs`}
          {printCodes.length > 0 ? (
            <>
              {' · '}
              <Button variant="link" size="sm" className="h-auto" onClick={() => setPrintCodes([])}>
                {vi ? `Bỏ chọn ${printCodes.length}` : `Clear ${printCodes.length} selected`}
              </Button>
            </>
          ) : null}
        </p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <Checkbox
                aria-label={vi ? 'Chọn mọi SKU ở trang này' : 'Select all SKUs on this page'}
                checked={allPageSelected}
                ref={(el) => {
                  if (el) el.indeterminate = somePageSelected && !allPageSelected
                }}
                onChange={() => {
                  setPrintCodes((prev) =>
                    allPageSelected
                      ? prev.filter((code) => !pageCodes.includes(code))
                      : [...new Set([...prev, ...pageCodes])],
                  )
                }}
              />
            </TableHead>
            <TableHead>SKU</TableHead>
            <TableHead>{vi ? 'Tên' : 'Name'}</TableHead>
            <TableHead className="w-24" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {visibleItems.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-xs text-ink-muted">
                {vi ? 'Không có SKU khớp.' : 'No matching SKUs.'}
              </TableCell>
            </TableRow>
          ) : (
            paged.rows.map((row) => (
              <Fragment key={row.masterSku}>
                <TableRow selected={selected === row.masterSku}>
                  <TableCell>
                    <Checkbox
                      checked={printCodes.includes(row.masterSku)}
                      aria-label={row.masterSku}
                      onChange={() => {
                        setPrintCodes((prev) =>
                          prev.includes(row.masterSku)
                            ? prev.filter((code) => code !== row.masterSku)
                            : [...prev, row.masterSku],
                        )
                      }}
                    />
                  </TableCell>
                  <TableCell className="font-medium text-ink">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span className="font-mono text-sm">{row.masterSku}</span>
                      {row.isActive ? <CopySkuButton code={row.masterSku} vi={vi} /> : null}
                      {autoActorChip(row.createdBy, vi) ? (
                        <Badge tone="neutral">{autoActorChip(row.createdBy, vi)}</Badge>
                      ) : null}
                      {!row.isActive ? (
                        <Badge tone="neutral">
                          {row.replacedBy
                            ? `${vi ? 'Thay bằng' : 'Replaced by'} ${row.replacedBy}`
                            : vi
                              ? 'Đã tắt'
                              : 'Off'}
                        </Badge>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className="text-ink">{row.name}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-expanded={selected === row.masterSku}
                      onClick={() =>
                        setSelected((current) => (current === row.masterSku ? '' : row.masterSku))
                      }
                    >
                      {selected === row.masterSku ? (vi ? 'Thu gọn' : 'Collapse') : vi ? 'Chi tiết' : 'Details'}
                    </Button>
                  </TableCell>
                </TableRow>
                {selected === row.masterSku ? (
                  <TableRow>
                    <TableCell colSpan={4} className="bg-surface-alt p-3">
                      <div ref={detailRef}>
                        <MasterSkuDetail
                          key={selected}
                          vi={vi}
                          code={selected}
                          sku={selectedRow ?? null}
                          isActive={selectedRow?.isActive === true}
                          categories={types}
                          onNotice={onNotice}
                          onChanged={() => void reload()}
                          onDeleted={() => setSelected('')}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            ))
          )}
        </TableBody>
      </Table>
      {visibleItems.length > SKU_PAGE_SIZE ? (
        <Pagination
          rangeStart={paged.start + 1}
          rangeEnd={paged.end}
          total={visibleItems.length}
          page={paged.current}
          totalPages={paged.totalPages}
          onPageChange={setPage}
          locale={vi ? 'vi' : 'en'}
        />
      ) : null}
    </div>
  )
}

/** Lỗi nghiệp vụ SKU: ưu tiên câu cụ thể của BE (nêu mã, số liên kết, thang size). */
function skuActionError(err: unknown): string {
  if (
    err instanceof ApiError &&
    err.errorCode &&
    /^(MSKU_|MAP_|CAT_|COLOR_)/.test(err.errorCode) &&
    err.messages.length > 0
  ) {
    return err.messages.join(' ')
  }
  return formatApiError(err)
}

/** Dòng giải thích ngay dưới nút bị khoá — để biết vì sao không bấm được. */
function LockNote({ children }: { children: ReactNode }) {
  return <p className="text-xs text-ink-muted">{children}</p>
}

function MasterSkuDetail({
  vi,
  code,
  sku,
  isActive,
  categories,
  onNotice,
  onChanged,
  onDeleted,
}: {
  vi: boolean
  code: string
  sku: MasterSkuRecord | null
  isActive: boolean
  categories: CategoryRecord[]
  onNotice: (message: string) => void
  onChanged: () => void
  onDeleted: () => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [editName, setEditName] = useState(sku?.name ?? '')
  const [editGender, setEditGender] = useState<'nam' | 'nu' | 'unisex'>(
    sku?.gender === 'nam' || sku?.gender === 'nu' ? sku.gender : 'unisex',
  )
  const [mappings, setMappings] = useState<SkuMappingRecord[]>([])
  const [mappingsLoaded, setMappingsLoaded] = useState(false)
  const [unmapped, setUnmapped] = useState<UnmappedSellerSku[]>([])
  const [linkKey, setLinkKey] = useState('')
  const [nextCategory, setNextCategory] = useState(sku?.categoryCode ?? '')
  const [nextModel, setNextModel] = useState(sku ? String(sku.modelNo) : '')
  const [reason, setReason] = useState('')
  const [serverCheck, setServerCheck] = useState<{ key: string; result: ReplaceCheck } | null>(null)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const { error, setError } = useActionError()

  async function reload() {
    const [links, pending] = await Promise.all([listSkuMappings(code), listUnmappedSellerSkus()])
    setMappings(links)
    setUnmapped(pending)
    setMappingsLoaded(true)
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([listSkuMappings(code), listUnmappedSellerSkus()])
      .then(([links, pending]) => {
        if (cancelled) return
        setMappings(links)
        setUnmapped(pending)
        setMappingsLoaded(true)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [code, setError])

  /** Chạy 1 thao tác: khoá mọi nút tới khi xong, lỗi hiện câu của BE. */
  function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError(null)
    void task()
      .catch((err: unknown) => setError(skuActionError(err)))
      .finally(() => setBusy(false))
  }

  const replacedBy = sku?.replacedBy ?? null
  const mappingCount = mappings.length
  const mappingNote = vi
    ? `Còn ${mappingCount} SKU sàn nối vào — bỏ nối trước.`
    : `${mappingCount} seller SKU(s) still mapped — unmap first.`

  // Tắt / bật lại / xoá hẳn
  const toggleLock = !mappingsLoaded
    ? vi ? 'Đang tải liên kết sàn…' : 'Loading mappings…'
    : isActive
      ? mappingCount > 0
        ? mappingNote
        : null
      : replacedBy
        ? vi ? `Đã thay bằng ${replacedBy} — không bật lại được.` : `Replaced by ${replacedBy} — cannot reactivate.`
        : null
  const purgeLock = !mappingsLoaded ? toggleLock : mappingCount > 0 ? mappingNote : null

  // Lưu tên / giới tính
  const nameError = skuNameIssue(editName, vi)
  const detailsUnchanged =
    sku !== null && editName.trim() === sku.name && editGender === (sku.gender || 'unisex')

  // Nối SKU sàn
  const linkLock = isActive ? null : vi ? 'SKU đang tắt — không nối thêm được.' : 'SKU is off — cannot map.'

  // Thay thế
  const replaceCategories = useMemo(
    () => categories.map((row) => ({ code: row.code, name: row.name, sizeScale: row.sizeScale })),
    [categories],
  )
  const local = sku
    ? replaceIssues(
        {
          code,
          isActive,
          replacedBy,
          categoryCode: sku.categoryCode,
          modelNo: sku.modelNo,
          colorCode: sku.colorCode,
          size: sku.size,
          mappingCount: mappingsLoaded ? mappingCount : 0,
          nextCategory,
          nextModel,
          reason,
        },
        replaceCategories,
        vi,
      )
    : { lock: vi ? 'Không đọc được SKU — tải lại danh sách.' : 'SKU not loaded — reload the list.', issues: [], newCode: null }
  const parsedModel = parseModelNo(nextModel)
  // Lý do không ảnh hưởng tới mã mới → không gọi lại BE khi gõ lý do.
  const targetIssues = local.issues.filter((issue) => issue !== reasonIssue(reason, vi))
  const checkKey =
    mappingsLoaded && !local.lock && targetIssues.length === 0 && parsedModel !== null
      ? `${nextCategory}|${parsedModel}`
      : ''

  useEffect(() => {
    if (!checkKey) return
    const controller = new AbortController()
    const handle = window.setTimeout(() => {
      setChecking(true)
      void checkReplaceMasterSku(code, { category_code: nextCategory, model_no: parsedModel ?? undefined }, controller.signal)
        .then((result) => setServerCheck({ key: checkKey, result }))
        .catch((err: unknown) => {
          if (!isRequestCanceled(err)) setError(skuActionError(err))
        })
        .finally(() => {
          if (!controller.signal.aborted) setChecking(false)
        })
    }, 300)
    return () => {
      controller.abort()
      window.clearTimeout(handle)
    }
  }, [checkKey, code, nextCategory, parsedModel, setError])

  const server = serverCheck && serverCheck.key === checkKey ? serverCheck.result : null
  const serverIssues = server ? server.issues.map((issue) => issue.message) : []
  const replaceProblems = [...local.issues, ...serverIssues]
  const canReplace =
    !busy && mappingsLoaded && !local.lock && local.issues.length === 0 && server !== null && server.allowed

  async function deactivate() {
    const ok = await confirm({
      title: vi ? 'Tắt SKU nội bộ' : 'Deactivate internal SKU',
      message: vi
        ? `Tắt SKU ${code}? Không dùng được cho phiếu nhập, gán ô và nối sàn tới khi bật lại.`
        : `Deactivate ${code}? It can't be used for receipts, bins or mappings until reactivated.`,
      confirmLabel: vi ? 'Tắt SKU' : 'Deactivate',
      cancelLabel: vi ? 'Hủy' : 'Cancel',
      danger: true,
    })
    if (!ok) return
    run(async () => {
      await setMasterSkuActive(code, false)
      onNotice(vi ? `Đã tắt SKU ${code}.` : `Deactivated ${code}.`)
      onChanged()
    })
  }

  function reactivate() {
    run(async () => {
      await setMasterSkuActive(code, true)
      onNotice(vi ? `Đã bật lại SKU ${code}.` : `Reactivated ${code}.`)
      onChanged()
    })
  }

  async function purge() {
    const ok = await confirm({
      title: vi ? 'Xoá hẳn SKU' : 'Delete SKU',
      message: vi
        ? `Xoá hẳn SKU ${code}? Không hoàn tác. Chỉ khi chưa nối sàn, chưa nằm trên ô và chưa có nhập–xuất. Đã dùng thì tắt hoặc thay thế.`
        : `Permanently delete SKU ${code}? This cannot be undone.`,
      confirmLabel: vi ? 'Xoá hẳn' : 'Delete',
      cancelLabel: vi ? 'Hủy' : 'Cancel',
      danger: true,
    })
    if (!ok) return
    run(async () => {
      await purgeMasterSku(code)
      onNotice(vi ? `Đã xoá hẳn SKU ${code}.` : `Permanently deleted SKU ${code}.`)
      onChanged()
      onDeleted()
    })
  }

  async function unmap(row: SkuMappingRecord) {
    const ok = await confirm({
      title: vi ? 'Bỏ nối SKU sàn' : 'Unmap seller SKU',
      message: vi
        ? `Bỏ nối ${platformName(row.platform)} ${row.sellerSku} khỏi ${code}? Đơn mới của SKU sàn này sẽ không lấy được hàng cho tới khi nối lại. Chỉ bỏ được khi ${code} không còn tồn.`
        : `Unmap ${row.sellerSku} from ${code}? New orders for it can't be picked until remapped.`,
      confirmLabel: vi ? 'Bỏ nối' : 'Unmap',
      cancelLabel: vi ? 'Hủy' : 'Cancel',
      danger: true,
    })
    if (!ok) return
    run(async () => {
      await deleteSkuMapping(row.id)
      await reload()
      onNotice(vi ? 'Đã bỏ nối.' : 'Mapping removed.')
    })
  }

  function link() {
    const [platform, shopId, sellerSku] = linkKey.split('|')
    if (!platform || !shopId || !sellerSku) {
      setError(vi ? 'Chọn một SKU sàn chưa nối.' : 'Pick an unmapped seller SKU.')
      return
    }
    run(async () => {
      await createSkuMapping(code, { platform, shop_id: shopId, seller_sku: sellerSku })
      setLinkKey('')
      await reload()
      onChanged()
      onNotice(vi ? 'Đã nối SKU sàn.' : 'Seller SKU mapped.')
    })
  }

  async function replace() {
    if (!canReplace || !server) return
    const ok = await confirm({
      title: vi ? 'Thay thế SKU' : 'Replace SKU',
      message: vi
        ? `Đổi ${code} thành ${server.newSku}? Tồn, lô và giữ chỗ chuyển sang mã mới; ${code} bị khoá. Không hoàn tác. In lại tem SKU cho hàng trên kệ.`
        : `Replace ${code} with ${server.newSku}? Stock, lots and reservations move; ${code} is locked. Cannot be undone.`,
      confirmLabel: vi ? 'Thay thế' : 'Replace',
      cancelLabel: vi ? 'Hủy' : 'Cancel',
      danger: true,
    })
    if (!ok) return
    run(async () => {
      const result = await replaceMasterSku(code, {
        category_code: nextCategory,
        model_no: parsedModel ?? undefined,
        reason: reason.trim(),
      })
      setReason('')
      onNotice(vi ? `Đã thay ${code} bằng ${result.newSku}.` : `Replaced by ${result.newSku}.`)
      onChanged()
    })
  }

  const sectionTitle = 'text-xs font-medium text-ink-muted'

  return (
    <div className="divide-y divide-line rounded-lg border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex items-center gap-2">
          <p className="font-mono text-sm font-semibold text-ink">{code}</p>
          {isActive ? <CopySkuButton code={code} vi={vi} /> : null}
        </div>
        <div className="flex items-center gap-2">
          {isActive ? (
            <Button
              variant="secondary"
              size="sm"
              className={dangerHoverClass}
              disabled={busy || toggleLock !== null}
              onClick={() => void deactivate()}
            >
              {vi ? 'Tắt SKU' : 'Deactivate'}
            </Button>
          ) : (
            <Button variant="secondary" size="sm" disabled={busy || toggleLock !== null} onClick={reactivate}>
              {vi ? 'Bật lại' : 'Reactivate'}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            className={dangerHoverClass}
            disabled={busy || purgeLock !== null}
            onClick={() => void purge()}
          >
            {vi ? 'Xoá hẳn' : 'Delete'}
          </Button>
        </div>
        {toggleLock || purgeLock ? (
          <div className="basis-full text-right">
            <LockNote>{toggleLock ?? purgeLock}</LockNote>
          </div>
        ) : null}
        {error ? (
          <div className="basis-full">
            <PanelError message={error} />
          </div>
        ) : null}
      </div>

      <form
        className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-start"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (nameError || detailsUnchanged) return
          run(async () => {
            await updateMasterSku(code, { name: editName.trim(), gender: editGender })
            onNotice(vi ? 'Đã lưu tên và giới tính. Mã SKU không đổi.' : 'Saved name and gender. The SKU code stays.')
            onChanged()
          })
        }}
      >
        <p className={cn(sectionTitle, 'sm:col-span-3')}>{vi ? 'Thông tin' : 'Details'}</p>
        <Field error={nameError ?? undefined}>
          {(control) => (
            <Input
              {...control}
              aria-label={vi ? 'Tên' : 'Name'}
              maxLength={SKU_NAME_MAX + 20}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
          )}
        </Field>
        <Select
          aria-label={vi ? 'Giới tính' : 'Gender'}
          value={editGender}
          onChange={(value) => {
            if (value === 'nam' || value === 'nu' || value === 'unisex') setEditGender(value)
          }}
          options={genderOptions(vi)}
        />
        <Button type="submit" disabled={busy || nameError !== null || detailsUnchanged}>
          {vi ? 'Lưu' : 'Save'}
        </Button>
      </form>

      <div className="space-y-2 px-4 py-3">
        <p className={sectionTitle}>
          {vi ? 'SKU sàn đã nối' : 'Mapped seller SKUs'}
          {mappingCount > 0 ? ` (${mappingCount})` : ''}
        </p>
        {mappingCount === 0 ? (
          <p className="text-sm text-ink-muted">{vi ? 'Chưa nối SKU sàn nào.' : 'No seller SKU mapped yet.'}</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line text-sm">
            {mappings.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="font-mono text-ink">{row.sellerSku}</span>
                  <span className="text-ink-muted">
                    {platformName(row.platform)} · {row.shopId}
                  </span>
                  {autoActorChip(row.createdBy, vi) ? (
                    <Badge tone="neutral">{autoActorChip(row.createdBy, vi)}</Badge>
                  ) : null}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className={dangerHoverClass}
                  disabled={busy}
                  onClick={() => void unmap(row)}
                >
                  {vi ? 'Bỏ nối' : 'Unmap'}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Select
            searchable
            aria-label={vi ? 'SKU sàn chưa nối' : 'Unmapped seller SKU'}
            placeholder={
              unmapped.length === 0
                ? vi ? 'Không còn SKU sàn chưa nối' : 'No unmapped seller SKU'
                : vi ? 'Nối thêm từ SKU chưa nối' : 'Map an unmapped seller SKU'
            }
            className="min-w-60 flex-1"
            wrapperClassName="min-w-60 flex-1"
            disabled={busy || linkLock !== null || unmapped.length === 0}
            value={linkKey}
            onChange={setLinkKey}
            options={unmapped.map((row) => ({
              value: `${row.platform}|${row.shop_id}|${row.seller_sku}`,
              label: `${platformName(row.platform)} · ${row.seller_sku} · ${row.shop_id}`,
            }))}
          />
          <Button disabled={busy || linkLock !== null || !linkKey} onClick={link}>
            {vi ? 'Nối' : 'Map'}
          </Button>
        </div>
        {linkLock ? <LockNote>{linkLock}</LockNote> : null}
      </div>

      <form
        className="space-y-2 px-4 py-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void replace()
        }}
      >
        <p className={sectionTitle}>{vi ? 'Thay thế SKU (sửa mã đặt sai)' : 'Replace SKU (fix a wrong code)'}</p>
        {local.lock ? (
          <LockNote>{local.lock}</LockNote>
        ) : (
          <>
            <LockNote>
              {vi
                ? `Chỉ đổi được danh mục và số mẫu khi SKU chưa nối sàn. Màu ${sku?.colorCode ?? ''}, size ${sku?.size ?? ''} giữ nguyên — sai màu/size thì tạo SKU mới.`
                : 'Only the category and model number can change, and only before any marketplace mapping.'}
            </LockNote>
            <div className="grid gap-2 sm:grid-cols-[14rem_8rem_minmax(0,1fr)_auto] sm:items-start">
              <Select
                searchable
                aria-label={vi ? 'Danh mục cấp 2' : 'Level-2 category'}
                value={nextCategory}
                onChange={setNextCategory}
                disabled={busy}
                options={categories.map((row) => ({
                  value: row.code,
                  label: `${row.code} · ${row.name}`,
                  disabled: sku !== null && !row.sizeScale.includes(sku.size),
                }))}
              />
              <Input
                aria-label={vi ? 'Số mẫu (1–999)' : 'Model number (1–999)'}
                inputMode="numeric"
                maxLength={3}
                value={nextModel}
                disabled={busy}
                onChange={(e) => setNextModel(e.target.value.replace(/\D/g, ''))}
              />
              <Input
                aria-label={vi ? 'Lý do' : 'Reason'}
                placeholder={vi ? 'Lý do, ví dụ đặt nhầm số mẫu' : 'Reason'}
                maxLength={REPLACE_REASON_MAX + 20}
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button type="submit" variant="secondary" disabled={!canReplace}>
                {vi ? 'Thay thế SKU' : 'Replace SKU'}
              </Button>
            </div>
            <p className="text-xs text-ink-muted">
              {vi ? 'Mã mới: ' : 'New code: '}
              <span className="font-mono text-sm font-semibold text-ink">{local.newCode ?? '—'}</span>
              {checking ? (vi ? ' · đang kiểm…' : ' · checking…') : null}
            </p>
            {replaceProblems.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-danger">
                {replaceProblems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </form>
      {confirmDialog}
    </div>
  )
}

const FOLDABLE_CATEGORIES = new Set([
  't_shirt',
  'shirt',
  'jacket',
  'shorts',
  'trousers',
  'dress',
])

/** "Lazada · AURELLE" — mỗi sàn một lần dù có nhiều dòng sàn. */
function marketplaceOffSale(status: string | null): boolean {
  if (!status) return false
  const normalized = status.trim().toLowerCase()
  return normalized !== 'live' && normalized !== 'active'
}

const PRODUCT_CATEGORIES: Array<[string, string]> = [
  ['t_shirt', 'Áo thun'],
  ['shirt', 'Áo sơ mi / polo'],
  ['jacket', 'Áo khoác'],
  ['shorts', 'Quần đùi'],
  ['trousers', 'Quần dài'],
  ['dress', 'Váy/đầm'],
  ['bag', 'Túi xách'],
  ['shoes', 'Giày (hộp)'],
  ['sandals', 'Dép/sandal'],
  ['accessory', 'Phụ kiện'],
  ['plush', 'Gấu bông / gối ôm'],
  ['other', 'Khác'],
]

function outerRequirementLabel(value: string | null, vi: boolean): string {
  if (value === 'mailer_ok') return vi ? 'Được dùng túi niêm phong' : 'Mailer allowed'
  if (value === 'box_required') return vi ? 'Bắt buộc thùng' : 'Box required'
  return vi ? 'Theo loại hàng' : 'By category'
}

function formatTs(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('vi-VN')
}

function ProductMasterDetailDialog({
  vi,
  productId,
  onClose,
}: {
  vi: boolean
  productId: string | null
  onClose: () => void
}) {
  const [row, setRow] = useState<ProductMasterRow | null>(null)
  const [loading, setLoading] = useState(Boolean(productId))
  const [error, setError] = useState<string | null>(null)

  // Đổi sản phẩm thì xoá dữ liệu cũ ngay trong lúc render.
  const [shownId, setShownId] = useState(productId)
  if (shownId !== productId) {
    setShownId(productId)
    setRow(null)
    setError(null)
    setLoading(Boolean(productId))
  }

  useEffect(() => {
    if (!productId) return
    let cancelled = false
    void getProductMaster(productId)
      .then((data) => {
        if (!cancelled) setRow(data)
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
  }, [productId])

  const categoryLabel =
    PRODUCT_CATEGORIES.find(([code]) => code === row?.productCategory)?.[1] ??
    row?.productCategory ??
    '—'

  const rows: Array<[string, string]> = row
    ? [
        [vi ? 'Sàn' : 'Platform', row.platform || '—'],
        [vi ? 'Shop' : 'Shop', row.shopId || '—'],
        ['SKU', row.sellerSku],
        [vi ? 'Hồ sơ đóng gói' : 'Profile', row.packagingProfileStatus || '—'],
        [
          vi ? 'Số đo (cm)' : 'Size (cm)',
          row.lengthCm != null && row.widthCm != null && row.heightCm != null
            ? formatDimsCm(row.lengthCm, row.widthCm, row.heightCm)
            : '—',
        ],
        [vi ? 'Khối lượng (kg)' : 'Weight (kg)', row.weightKg != null ? formatKg(row.weightKg) : '—'],
        [vi ? 'Dễ vỡ' : 'Fragile', row.isFragile ? (vi ? 'Có' : 'Yes') : vi ? 'Không' : 'No'],
        [vi ? 'Lớp ngoài kho đặt' : 'Outer layer set', outerRequirementLabel(row.outerRequirement, vi)],
        [
          vi ? 'Lớp ngoài đang áp' : 'Outer layer applied',
          row.effectiveOuterRequirement ? outerRequirementLabel(row.effectiveOuterRequirement, vi) : '—',
        ],
        [vi ? 'Loại hàng' : 'Category', categoryLabel],
        [vi ? 'Hướng xếp' : 'Orientation', row.orientationRule || '—'],
        [
          vi ? 'Tải chồng (kg)' : 'Stack load (kg)',
          row.maxStackLoadKg != null ? String(row.maxStackLoadKg) : '—',
        ],
        [vi ? 'Túi zip' : 'Zip bag', row.zipBagCode || '—'],
        [
          vi ? 'Gập túi' : 'Bag folded',
          row.zipBagFolded ? (vi ? 'Có' : 'Yes') : vi ? 'Không' : 'No',
        ],
        [
          vi ? 'Gập đôi hàng' : 'Fold in half',
          row.canFoldInHalf ? (vi ? 'Có' : 'Yes') : vi ? 'Không' : 'No',
        ],
        [vi ? 'Túi vừa nhất' : 'Suggested bag', row.suggestedZipBagCode || '—'],
        [vi ? 'Trạng thái sàn' : 'Marketplace', row.marketplaceStatus || '—'],
        [vi ? 'Ngừng dùng' : 'Retired', row.retired ? (vi ? 'Có' : 'Yes') : vi ? 'Không' : 'No'],
        [
          vi ? 'Số đo sàn' : 'Marketplace size',
          row.marketplaceDimension
            ? `${formatDimsCm(row.marketplaceDimension.lengthCm ?? 0, row.marketplaceDimension.widthCm ?? 0, row.marketplaceDimension.heightCm ?? 0)} · ${formatKg(row.marketplaceDimension.weightKg ?? 0)}`
            : '—',
        ],
        [vi ? 'Người xác nhận' : 'Confirmed by', row.profileConfirmedBy || '—'],
        [vi ? 'Lúc xác nhận' : 'Confirmed at', formatTs(row.profileConfirmedAt)],
        [vi ? 'Đồng bộ gần nhất' : 'Last synced', formatTs(row.lastSyncedAt)],
      ]
    : []

  return (
    <Modal
      open={Boolean(productId)}
      onClose={onClose}
      closeLabel={vi ? 'Đóng' : 'Close'}
      title={vi ? 'Chi tiết Product Master' : 'Product Master detail'}
      description={vi ? 'Thông tin đồng bộ từ sàn — chỉ xem.' : 'Synced from the marketplace — read only.'}
    >
      {loading ? (
        <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={4} />
      ) : error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-ink-muted">{label}</dt>
              <dd className="font-medium text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Modal>
  )
}

/** Quần áo và dép không hộp vào túi zip (PACKAGING_STANDARD §4): tự lấy túi vừa nhất. Loại khác chỉ dùng túi khi kho chọn. */
const usesZipBag = (category: string) => FOLDABLE_CATEGORIES.has(category) || category === 'sandals'

const loadFit = (key: string) => getPackageFit(JSON.parse(key) as Parameters<typeof getPackageFit>[0])

const textOf = (value: number | null | undefined) => (value != null ? String(value) : '')

const PROFILE_FORM_ID = 'packaging-profile-form'

function PackagingProfileDialog({
  vi,
  row,
  busy,
  error,
  unusual,
  onClose,
  onSave,
}: {
  vi: boolean
  row: ProductMasterRow
  busy: boolean
  error: string | null
  /** Ô BE báo bất thường (length_cm, width_cm, height_cm, weight_kg). */
  unusual: string[]
  onClose: () => void
  /** Trả SKU đã lưu khi form cần ở lại hiện kết quả (độ dày tự tính / cảnh báo); null = đã đóng. */
  onSave: (input: ConfirmPackagingProfileInput) => Promise<ProductMasterRow | null>
}) {
  const [lengthCm, setLengthCm] = useState(row.lengthCm != null ? String(row.lengthCm) : '')
  const [widthCm, setWidthCm] = useState(row.widthCm != null ? String(row.widthCm) : '')
  const [heightCm, setHeightCm] = useState(row.heightCm != null ? String(row.heightCm) : '')
  const [weightKg, setWeightKg] = useState(row.weightKg != null ? String(row.weightKg) : '')
  const [fragile, setFragile] = useState(row.isFragile ?? false)
  const [orientation, setOrientation] = useState<'any' | 'upright_only'>(row.orientationRule ?? 'any')
  const [category, setCategory] = useState(row.productCategory ?? row.detectedCategory ?? '')
  const [stack, setStack] = useState(row.maxStackLoadKg != null ? String(row.maxStackLoadKg) : '')
  /** Túi kho tự chọn; null = theo số đo. */
  const [zipChoice, setZipChoice] = useState<string | null>(row.zipBagCode)
  const [fitResult, setFitResult] = useState<{ key: string; fit: PackageFit } | null>(null)
  const [zipFolded, setZipFolded] = useState(row.zipBagFolded ?? false)
  const [fold, setFold] = useState(row.canFoldInHalf ?? false)
  const [outer, setOuter] = useState<OuterRequirement | ''>(row.outerRequirement ?? '')
  const [brandBox, setBrandBox] = useState(row.hasBrandBox === true)
  const [squeeze, setSqueeze] = useState(row.compressiblePct != null ? String(row.compressiblePct) : '')
  const [sharp, setSharp] = useState(row.hasSharpEdges === true)
  // Ép được: số nguyên 1–60; trống = không ép; hàng dễ vỡ không ép.
  const squeezePct = squeeze.trim() === '' || fragile ? null : Number(squeeze)
  const squeezeBad = squeezePct !== null && !(Number.isInteger(squeezePct) && squeezePct >= 1 && squeezePct <= 60)
  const [gsm, setGsm] = useState(row.fabricGsm != null ? String(row.fabricGsm) : '')
  const [saved, setSaved] = useState<ProductMasterRow | null>(null)
  const [modelId, setModelId] = useState<string | null>(row.modelId ?? null)
  const canFold = FOLDABLE_CATEGORIES.has(category)
  // AOFP-318 — quần áo (6 loại gập được) có ô GSM và được bỏ trống độ dày.
  const garment = canFold

  const length = Number(lengthCm)
  const width = Number(widthCm)
  const height = heightCm.trim() === '' ? undefined : Number(heightCm)
  const gsmNumber = garment && gsm.trim() !== '' ? Number(gsm) : undefined
  const fitKey =
    category && length > 0 && width > 0 && (height === undefined ? garment : height > 0)
      ? JSON.stringify({ product_category: category, length_cm: length, width_cm: width, height_cm: height, fabric_gsm: gsmNumber })
      : null
  useEffect(() => {
    if (!fitKey) return
    let alive = true
    const timer = setTimeout(() => {
      loadFit(fitKey)
        .then((fit) => alive && setFitResult({ key: fitKey, fit }))
        // Không tính được thì ô túi để trống: lúc lưu BE vẫn kiểm và lúc xếp hàng BE vẫn tự chọn túi.
        .catch(() => undefined)
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [fitKey])
  // Kết quả của số đo cũ không được dùng cho số đo mới.
  const fit = fitResult?.key === fitKey ? fitResult.fit : null
  const autoZip = usesZipBag(category) ? (fit?.zipBags[0]?.code ?? '') : ''
  const keepChoice = zipChoice !== null && (zipChoice === '' || !fit || fit.zipBags.some((bag) => bag.code === zipChoice))
  const zipBag = keepChoice ? zipChoice : autoZip
  // AOFP-763 — quy cách đang gõ, đủ số đo thì gửi đi ước tính tiền bao bì (cỡ gói đã gấp và độ dày tự tính nếu có).
  const draftDims = [fit?.folded?.lengthCm ?? length, fit?.folded?.widthCm ?? width, height ?? fit?.heightCm ?? 0, Number(weightKg)]
  const estimateProfile: EstimateDraftProfile | null =
    category && draftDims.every((value) => Number.isFinite(value) && value > 0)
      ? {
          length_cm: draftDims[0] ?? 0,
          width_cm: draftDims[1] ?? 0,
          height_cm: draftDims[2] ?? 0,
          weight_kg: draftDims[3] ?? 0,
          is_fragile: fragile,
          product_category: category,
          outer_requirement: outer === '' ? null : outer,
          orientation_rule: orientation,
          max_stack_load_kg: stack.trim() === '' || !Number.isFinite(Number(stack)) ? null : Number(stack),
          zip_bag_code: zipBag || null,
          zip_bag_folded: zipBag !== '' && zipFolded,
          can_fold_in_half: canFold ? fold : false,
          has_brand_box: brandBox,
          compressible_pct: squeezeBad ? null : squeezePct,
          has_sharp_edges: sharp,
        }
      : null
  let zipHint: string | undefined
  if (fit && fit.zipBags.length === 0)
    zipHint = vi ? 'Không túi nào đủ lớn cho gói này.' : 'No bag is large enough.'
  else if (fit && zipBag !== '' && zipBag === fit.zipBags[0]?.code) zipHint = vi ? 'Túi nhỏ nhất vừa số đo.' : 'Smallest bag that fits.'

  // SKU chưa đo: điền sẵn theo SKU đã đo cùng mẫu. Đổi loại hàng thì điền lại; ô người dùng đã sửa thì giữ.
  const unmeasured = row.packagingProfileStatus !== 'ready'
  const [suggestion, setSuggestion] = useState<SuggestedProfile | null>(null)
  const lastFill = useRef<SuggestedProfile | null>(null)
  useEffect(() => {
    if (!unmeasured || !category) return
    let alive = true
    getProfileSuggestion(row.id, category)
      .then((next) => {
        if (!alive) return
        const last = lastFill.current
        const fill =
          <T,>(read: (from: SuggestedProfile | null) => T) =>
          (current: T) =>
            current === read(last) || current === read(null) ? read(next) : current
        setLengthCm(fill((s) => textOf(s?.lengthCm)))
        setWidthCm(fill((s) => textOf(s?.widthCm)))
        setHeightCm(fill((s) => textOf(s?.heightCm)))
        setWeightKg(fill((s) => textOf(s?.weightKg)))
        setGsm(fill((s) => textOf(s?.fabricGsm)))
        setStack(fill((s) => textOf(s?.maxStackLoadKg)))
        setFragile(fill((s) => s?.isFragile ?? false))
        setFold(fill((s) => s?.canFoldInHalf ?? false))
        setOrientation(fill((s) => s?.orientationRule ?? 'any'))
        setOuter(fill<OuterRequirement | ''>((s) => s?.outerRequirement ?? ''))
        lastFill.current = next
        setSuggestion(next)
      })
      // Không lấy được gợi ý thì kho nhập tay như trước.
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [unmeasured, category, row.id])

  const changeCategory = (next: string) => {
    setCategory(next)
    if (!FOLDABLE_CATEGORIES.has(next)) setFold(false)
  }

  const flag = (field: string) => (unusual.includes(field) ? (vi ? 'Bất thường, kiểm lại' : 'Unusual, check') : undefined)

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      size="lg"
      className="max-w-4xl"
      closeLabel={vi ? 'Đóng' : 'Close'}
      title={vi ? `Hồ sơ đóng gói · ${row.sellerSku}` : `Packaging profile · ${row.sellerSku}`}
      description={
        vi
          ? 'Số đo sau gấp/bọc do kho xác nhận để tính túi, thùng và tải chồng khi đóng gói.'
          : 'Warehouse-confirmed folded dimensions used for packing selection.'
      }
      footer={
        <>
          {saved ? (
            <div role="status" className="w-full space-y-1 text-xs">
              <p className="rounded-md border border-success/30 bg-success-soft px-3 py-2 text-ink">
                {vi ? 'Đã lưu. Độ dày hệ thống dùng: ' : 'Saved. Thickness used: '}
                <strong className="tabular-nums">{saved.heightCm != null ? `${saved.heightCm} cm` : '—'}</strong>
                {saved.fabricGsm != null
                  ? ` (GSM ${saved.fabricGsm})`
                  : garment
                    ? vi
                      ? ' (GSM mặc định theo loại)'
                      : ' (category default GSM)'
                    : null}
              </p>
              {saved.warnings.map((warning) => (
                <p
                  key={warning}
                  className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-warning"
                >
                  {warning}
                </p>
              ))}
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="mr-auto min-w-0 flex-1 basis-64 self-center text-sm text-danger">
              {error}
            </p>
          ) : null}
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {saved ? (vi ? 'Đóng' : 'Close') : vi ? 'Hủy' : 'Cancel'}
          </Button>
          <Button type="submit" form={PROFILE_FORM_ID} loading={busy} disabled={!modelId || !category}>
            {vi ? 'Lưu hồ sơ' : 'Save profile'}
          </Button>
        </>
      }
    >
      <form
        id={PROFILE_FORM_ID}
        className="grid gap-x-6 gap-y-5 md:grid-cols-[minmax(0,1fr)_17rem]"
        onSubmit={async (event) => {
          event.preventDefault()
          const weight = Number(weightKg)
          const gsmValue = gsmNumber ?? null
          if (height === undefined && !garment) return
          if (![length, width, height ?? 1, weight].every((value) => Number.isFinite(value) && value > 0)) {
            return
          }
          if (gsmValue !== null && !Number.isFinite(gsmValue)) return
          if (!modelId || !category || squeezeBad) return
          setSaved(null)
          // Bấm Lưu trước khi có kết quả: hỏi lại, để cỡ trải phẳng không bị lưu thành cỡ gói.
          const current = fit ?? (fitKey ? await loadFit(fitKey).catch(() => null) : null)
          const folded = current?.folded
          const result = await onSave({
            length_cm: folded?.lengthCm ?? length,
            width_cm: folded?.widthCm ?? width,
            ...(height === undefined || folded ? {} : { height_cm: height }),
            ...(garment ? { fabric_gsm: gsmValue } : {}),
            weight_kg: weight,
            is_fragile: fragile,
            orientation_rule: orientation,
            product_category: category,
            max_stack_load_kg: stack.trim() === '' ? null : Number(stack),
            zip_bag_code: zipBag || null,
            zip_bag_folded: zipBag !== '' && zipFolded,
            can_fold_in_half: canFold ? fold : false,
            outer_requirement: outer === '' ? null : outer,
            has_brand_box: brandBox,
            compressible_pct: squeezePct,
            has_sharp_edges: sharp,
            model_id: modelId,
          })
          if (!result) return
          setSaved(result)
          if (result.lengthCm != null) setLengthCm(String(result.lengthCm))
          if (result.widthCm != null) setWidthCm(String(result.widthCm))
          if (result.heightCm != null) setHeightCm(String(result.heightCm))
        }}
      >
        <div className="space-y-6">
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="col-span-full">
              <h3 className="text-base font-semibold text-ink">{vi ? 'Hàng và số đo' : 'Item and size'}</h3>
              {suggestion && !saved ? (
                <p role="status" className="mt-0.5 text-sm text-ink-muted">
                  {suggestion.fromSku
                    ? vi
                      ? `Điền sẵn theo ${suggestion.fromSku}. Kiểm lại số đo và cân nặng trước khi lưu.`
                      : `Filled from ${suggestion.fromSku}. Check size and weight before saving.`
                    : vi
                      ? 'Điền sẵn theo khuôn gấp chuẩn. Cân hàng rồi nhập khối lượng.'
                      : 'Filled from the standard fold. Weigh the item and enter its weight.'}
                </p>
              ) : null}
            </div>
            <Select
              label={vi ? 'Loại hàng' : 'Category'}
              wrapperClassName={garment ? 'col-span-2' : 'col-span-full'}
              required
              placeholder={vi ? 'Chọn loại hàng' : 'Pick a category'}
              value={category}
              onChange={changeCategory}
              options={PRODUCT_CATEGORIES.map(([value, label]) => ({ value, label }))}
            />
            {garment ? (
              <Input
                label={vi ? 'Định lượng vải (GSM)' : 'Fabric weight (GSM)'}
                hint={vi ? 'Từ 20 đến 1500' : '20 to 1500'}
                wrapperClassName="col-span-2"
                className="pr-14"
                suffix="g/m²"
                value={gsm}
                onChange={(e) => setGsm(e.target.value)}
                inputMode="numeric"
                placeholder={vi ? 'Mặc định theo loại' : 'Category default'}
              />
            ) : null}
            <Input
              label={garment ? (vi ? 'Dài đã gấp' : 'Folded length') : vi ? 'Dài' : 'Length'}
              required
              suffix="cm"
              error={flag('length_cm')}
              value={lengthCm}
              onChange={(e) => setLengthCm(e.target.value)}
              inputMode="decimal"
            />
            <Input
              label={garment ? (vi ? 'Rộng đã gấp' : 'Folded width') : vi ? 'Rộng' : 'Width'}
              required
              suffix="cm"
              error={flag('width_cm')}
              value={widthCm}
              onChange={(e) => setWidthCm(e.target.value)}
              inputMode="decimal"
            />
            <Input
              label={garment ? (vi ? 'Độ dày' : 'Thickness') : vi ? 'Cao' : 'Height'}
              required={!garment}
              suffix="cm"
              error={flag('height_cm')}
              value={heightCm}
              onChange={(e) => setHeightCm(e.target.value)}
              inputMode="decimal"
              placeholder={garment ? (vi ? 'Tự tính' : 'Auto') : undefined}
              hint={height === undefined && fit?.heightCm && !fit.folded ? (vi ? `Tự tính: ${fit.heightCm} cm` : `Auto: ${fit.heightCm} cm`) : undefined}
            />
            <Input
              label={vi ? 'Nặng' : 'Weight'}
              required
              suffix="kg"
              error={flag('weight_kg')}
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              inputMode="decimal"
            />
            {fit?.folded ? (
              <p role="status" className="col-span-full rounded-md border border-success/30 bg-success-soft px-3 py-2 text-sm text-ink">
                {vi
                  ? `${length} × ${width} cm là cỡ trải phẳng. Gấp theo khuôn còn ${fit.folded.lengthCm} × ${fit.folded.widthCm} × ${fit.heightCm} cm, hồ sơ lưu cỡ này.`
                  : `${length} × ${width} cm is the flat size. Folded it is ${fit.folded.lengthCm} × ${fit.folded.widthCm} × ${fit.heightCm} cm, which is what gets saved.`}
              </p>
            ) : null}
            <div className="col-span-full flex flex-wrap items-center gap-x-6 gap-y-2">
              <Checkbox
                label={vi ? 'Dễ vỡ' : 'Fragile'}
                checked={fragile}
                onChange={(e) => setFragile(e.target.checked)}
              />
              <Checkbox
                label={vi ? 'Có thể gập đôi hàng' : 'Can fold item'}
                checked={canFold ? fold : false}
                disabled={!canFold}
                onChange={(e) => setFold(e.target.checked)}
              />
              {canFold ? null : (
                <span className="text-xs text-ink-muted">
                  {vi ? 'Chỉ quần áo mới gập đôi được' : 'Only clothing can be folded'}
                </span>
              )}
            </div>
            <div className="col-span-full">
              <Checkbox
                label={vi ? 'Có hộp hãng, đóng riêng' : 'Has a brand box, ships alone'}
                checked={brandBox}
                onChange={(e) => setBrandBox(e.target.checked)}
              />
              <p className="mt-1 text-xs text-ink-muted">
                {vi
                  ? 'Mỗi món là một kiện riêng, không đóng chung đồ khác. Hộp hãng được bọc thùng ngoài, chèn 4 góc xốp và dán băng keo chống bóc.'
                  : 'Each unit is its own parcel and never shares a box. The brand box goes in an outer box with 4 foam corners and tamper-evident tape.'}
              </p>
            </div>
            <div className="col-span-full">
              <Checkbox
                label={vi ? 'Có cạnh sắc / nhô góc' : 'Has sharp edges or corners'}
                checked={sharp}
                onChange={(e) => setSharp(e.target.checked)}
              />
              <p className="mt-1 text-xs text-ink-muted">
                {vi ? 'Móc treo, phụ kiện kim loại… được bọc xốp hơi riêng để không làm rách món bên cạnh.' : 'Hangers, metal parts and the like get their own bubble wrap so they do not tear neighbouring items.'}
              </p>
            </div>
            <Input
              wrapperClassName="col-span-2"
              label={vi ? 'Ép được' : 'Compressible by'}
              hint={
                fragile
                  ? vi
                    ? 'Hàng dễ vỡ không ép.'
                    : 'Fragile items are never compressed.'
                  : vi
                    ? 'Hàng mềm như gấu bông, gối ôm: thể tích ép bớt được bao nhiêu phần trăm (1–60). Để trống = không ép.'
                    : 'Soft goods such as plush toys: how much of the volume can be squeezed out (1–60). Empty = no compression.'
              }
              error={squeezeBad ? (vi ? 'Nhập số nguyên từ 1 đến 60.' : 'Enter a whole number from 1 to 60.') : undefined}
              suffix="%"
              value={fragile ? '' : squeeze}
              disabled={fragile}
              onChange={(e) => setSqueeze(e.target.value)}
              inputMode="numeric"
              placeholder={vi ? 'Không ép' : 'None'}
            />
          </section>

          <section className="grid items-start gap-3 sm:grid-cols-2">
            <h3 className="col-span-full text-base font-semibold text-ink">{vi ? 'Bọc và xếp' : 'Wrapping and stacking'}</h3>
            <Select
              label={vi ? 'Lớp ngoài' : 'Outer layer'}
              hint={
                fragile
                  ? vi
                    ? 'Hàng dễ vỡ luôn vào thùng.'
                    : 'Fragile items always go in a box.'
                  : brandBox
                    ? vi
                      ? 'Hàng có hộp hãng luôn vào thùng.'
                      : 'Brand-boxed items always go in a box.'
                  : row.effectiveOuterRequirement && category === row.productCategory
                    ? `${vi ? 'Đang áp' : 'Applied'}: ${outerRequirementLabel(row.effectiveOuterRequirement, vi)}`
                    : undefined
              }
              value={outer}
              onChange={(next) => setOuter(next === 'mailer_ok' || next === 'box_required' ? next : '')}
              options={[
                { value: '', label: outerRequirementLabel(null, vi) },
                { value: 'mailer_ok', label: outerRequirementLabel('mailer_ok', vi) },
                { value: 'box_required', label: outerRequirementLabel('box_required', vi) },
              ]}
            />
            <Select
              label={vi ? 'Hướng xếp' : 'Orientation'}
              value={orientation}
              onChange={(value) => setOrientation(value === 'upright_only' ? 'upright_only' : 'any')}
              options={[
                { value: 'any', label: vi ? 'Xoay tự do' : 'Any' },
                { value: 'upright_only', label: vi ? 'Chỉ đứng' : 'Upright only' },
              ]}
            />
            {/* Chữ mờ = việc BE làm khi để trống: quần áo chịu đè 5 kg (SOFT_DEFAULT_STACK_LOAD_G). */}
            <Input
              label={vi ? 'Tải chồng tối đa' : 'Max stack load'}
              hint={fragile ? (vi ? 'Hàng dễ vỡ chỉ đỡ quần áo. Hộp mềm thì để trống.' : 'Fragile items carry clothes only. Leave empty for soft cases.') : undefined}
              suffix="kg"
              value={stack}
              onChange={(e) => setStack(e.target.value)}
              inputMode="decimal"
              placeholder={garment && !fragile ? (vi ? 'Mặc định 5' : 'Default 5') : vi ? 'Không chồng' : 'No stacking'}
            />
            <div className="space-y-2">
              <Select
                label={vi ? 'Túi zip' : 'Zip bag'}
                hint={zipHint}
                value={zipBag}
                onChange={setZipChoice}
                placeholder={fit ? (vi ? 'Không có túi vừa' : 'No bag fits') : vi ? 'Nhập số đo để tự chọn túi' : 'Enter size to pick a bag'}
                emptyText={vi ? 'Chưa có túi vừa số đo.' : 'No bag fits yet.'}
                options={[
                  ...(usesZipBag(category) ? [] : [{ value: '', label: vi ? 'Không dùng túi' : 'No bag' }]),
                  ...(fit
                    ? fit.zipBags.map((bag) => ({ value: bag.code, label: bag.code, hint: `${bag.widthCm} × ${bag.lengthCm} cm` }))
                    : zipBag
                      ? [{ value: zipBag, label: zipBag }]
                      : []),
                ]}
              />
              <Checkbox
                label={vi ? 'Gập đôi túi' : 'Fold bag'}
                checked={zipBag !== '' && zipFolded}
                disabled={zipBag === ''}
                onChange={(e) => setZipFolded(e.target.checked)}
              />
            </div>
          </section>

          <ProfileCostEstimate productId={row.id} profile={estimateProfile} vi={vi} />
        </div>

        <ModelPicker
          vi={vi}
          productMasterId={row.id}
          category={category}
          dimsCm={[length || 0, width || 0, height || fit?.heightCm || 0]}
          value={modelId}
          onChange={setModelId}
          onCategoryChange={changeCategory}
        />
      </form>
    </Modal>
  )
}

export function LinkSkuTab({
  vi,
  onNotice,
  onCatalogChanged,
  between,
  focusSku,
}: {
  vi: boolean
  onNotice: (message: string) => void
  onCatalogChanged?: () => void
  /** Mở từ nhóm kẹt ở trang Đóng gói: lọc sẵn SKU này và mở luôn form nhập số đo. */
  focusSku?: string
  /** Nội dung chèn giữa mục Nối SKU sàn và Hồ sơ đóng gói (vd: Gộp tồn & Tra tồn). */
  between?: ReactNode
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [pending, setPending] = useState<UnmappedSellerSku[]>([])
  const [masters, setMasters] = useState<MasterSkuRecord[]>([])
  const [targetByKey, setTargetByKey] = useState<Record<string, string>>({})
  const [products, setProducts] = useState<ProductMasterRow[]>([])
  const [measuringId, setMeasuringId] = useState<string | null>(null)
  const [unusual, setUnusual] = useState<string[]>([])
  const [retiring, setRetiring] = useState<ProductMasterRow | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [pendingQuery, setPendingQuery] = useState('')
  const [query, setQuery] = useState(focusSku ?? '')
  const [profileStatus, setProfileStatus] = useState<'' | 'needs_measurement' | 'ready'>('')
  // SKU kẹt có thể đã ngừng dùng trên sàn mà đơn cũ vẫn cần đóng — mở từ link thì hiện cả SKU ngừng dùng.
  const [includeRetired, setIncludeRetired] = useState(Boolean(focusSku))
  const { error, setError } = useActionError()
  const [busy, setBusy] = useState(false)
  const [catalogPage, setCatalogPage] = useState(1)
  const skipCatalogDebounce = useRef(true)

  const filteredPending = useMemo(() => {
    const needle = pendingQuery.trim().toLowerCase()
    if (!needle) return pending
    return pending.filter((row) =>
      `${row.seller_sku} ${row.shop_id} ${platformName(row.platform)}`.toLowerCase().includes(needle),
    )
  }, [pending, pendingQuery])

  const visibleProducts = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return products
    return products.filter((row) => matchesProductSearch(row, needle))
  }, [products, query])

  const catalogPaged = pageSlice(visibleProducts, catalogPage, CATALOG_PAGE_SIZE)
  const needMeasureCount = visibleProducts.filter((row) => row.packagingProfileStatus !== 'ready').length
  const measuringRow = useMemo(
    () => (measuringId ? products.find((row) => row.id === measuringId) ?? null : null),
    [measuringId, products],
  )

  function retireRow(row: ProductMasterRow) {
    void (async () => {
      if ((row.platforms?.length ?? 0) > 1) {
        setRetiring(row)
        return
      }
      const ok = await confirm({
        title: vi ? 'Ngừng dùng SKU' : 'Retire SKU',
        message: vi
          ? `Ngừng dùng SKU ${row.sellerSku}? SKU biến mất khỏi danh sách gán ô và đẩy tồn.`
          : `Retire ${row.sellerSku}? It leaves the assign list and stock push.`,
        confirmLabel: vi ? 'Ngừng dùng' : 'Retire',
        cancelLabel: vi ? 'Hủy' : 'Cancel',
        danger: true,
      })
      if (!ok) return
      setBusy(true)
      setError(null)
      void retireProductMaster(row.id, true)
        .then(async () => {
          await reload()
          onCatalogChanged?.()
        })
        .then(() => onNotice(vi ? 'Đã ngừng dùng SKU.' : 'SKU retired.'))
        .catch((err: unknown) => setError(formatApiError(err)))
        .finally(() => setBusy(false))
    })()
  }

  function restoreRow(row: ProductMasterRow) {
    setBusy(true)
    setError(null)
    void retireProductMaster(row.id, false)
      .then(async () => {
        await reload()
        onCatalogChanged?.()
      })
      .then(() => onNotice(vi ? 'Đã dùng lại SKU.' : 'SKU restored.'))
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  async function reload() {
    const [unmapped, skuPage, catalog] = await Promise.all([
      listUnmappedSellerSkus(),
      listMasterSkus({ limit: 100 }),
      listProductMaster({
        search: query.trim() || undefined,
        status: profileStatus || undefined,
        includeRetired,
      }),
    ])
    setPending(unmapped)
    setMasters(skuPage.items.filter((row) => row.isActive))
    setProducts(catalog.items)
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      listUnmappedSellerSkus(),
      listMasterSkus({ limit: 100 }),
      listProductMaster({ search: focusSku || undefined, includeRetired: Boolean(focusSku) }),
    ])
      .then(([unmapped, skuPage, catalog]) => {
        if (cancelled) return
        setPending(unmapped)
        setMasters(skuPage.items.filter((row) => row.isActive))
        setProducts(catalog.items)
        // Cùng SKU ở nhiều sàn/shop: ưu tiên dòng chưa đo (đo một dòng là các dòng cùng hàng theo).
        const hits = catalog.items.filter((row) => row.sellerSku === focusSku)
        const target = hits.find((row) => row.packagingProfileStatus !== 'ready') ?? hits[0]
        if (target) setMeasuringId(target.id)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [focusSku, setError])

  useEffect(() => {
    if (skipCatalogDebounce.current) {
      skipCatalogDebounce.current = false
      return
    }
    let cancelled = false
    const handle = window.setTimeout(() => {
      void listProductMaster({
        search: query.trim() || undefined,
        status: profileStatus || undefined,
        includeRetired,
      })
        .then((catalog) => {
          if (!cancelled) setProducts(catalog.items)
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(formatApiError(err))
        })
    }, 280)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [query, profileStatus, includeRetired, setError])

  function syncCatalog() {
    setBusy(true)
    setError(null)
    void syncProductCatalog()
      .then(async (results) => {
        const bySource = new Map<string, number>()
        for (const row of results.filter((item) => item.ok)) {
          const name = platformName(row.platform) || row.platform
          bySource.set(name, (bySource.get(name) ?? 0) + row.synced)
        }
        const done = [...bySource].map(([name, synced]) => `${name} ${synced} SKU`).join(' · ')
        const failed = results
          .filter((row) => !row.ok)
          .map((row) => `${platformName(row.platform) || row.platform} (${row.shopId}): ${row.error || (vi ? 'lỗi' : 'failed')}`)
        if (done) onNotice(vi ? `Đã đồng bộ: ${done}.` : `Synced: ${done}.`)
        else if (failed.length === 0) onNotice(vi ? 'Không có shop nào để đồng bộ.' : 'No shop to sync.')
        if (failed.length > 0) setError(`${vi ? 'Chưa đồng bộ được' : 'Not synced'} — ${failed.join('; ')}`)

        await reload()
        onCatalogChanged?.()
      })
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-ink">
              {vi ? 'Nối SKU sàn' : 'Map marketplace SKUs'}
            </h3>
            <p className="text-xs text-ink-muted">
              {vi
                ? 'Liên kết SKU trên các sàn về SKU nội bộ để dùng chung hồ sơ đóng gói và tồn kho.'
                : 'Link marketplace seller SKUs to an internal SKU to share profiles and pooled stock.'}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="shrink-0"
            loading={busy}
            icon={<RefreshCw aria-hidden />}
            onClick={syncCatalog}
          >
            {vi ? 'Đồng bộ catalog từ sàn' : 'Sync catalog from marketplaces'}
          </Button>
        </div>
        <PanelError message={error} />
        {pending.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-alt px-3.5 py-2.5 text-xs">
            <span className="inline-flex items-center gap-2 font-medium text-ink">
              <CheckCircle2 aria-hidden className="size-4 shrink-0 text-success" />
              {vi
                ? 'Tất cả SKU sàn đã nối vào SKU nội bộ.'
                : 'All marketplace SKUs are mapped to an internal SKU.'}
            </span>
            <span className="text-ink-muted tabular-nums">
              {vi ? '0 chờ nối' : '0 unmapped'}
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2 text-xs text-warning">
              <span className="font-medium">
                {vi
                  ? `${pending.length} SKU sàn chưa nối SKU nội bộ.`
                  : `${pending.length} seller SKUs are not mapped to an internal SKU.`}
              </span>
              {pending.length > 5 ? (
                <Input
                  wrapperClassName="w-56"
                  controlSize="sm"
                  aria-label={vi ? 'Lọc SKU chưa nối' : 'Filter unmapped SKUs'}
                  placeholder={vi ? 'Lọc SKU chưa nối…' : 'Filter unmapped…'}
                  prefix={<Search aria-hidden className="size-3.5" />}
                  value={pendingQuery}
                  onChange={(e) => setPendingQuery(e.target.value)}
                />
              ) : null}
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{vi ? 'Sàn' : 'Platform'}</TableHead>
                  <TableHead>{vi ? 'SKU sàn' : 'Seller SKU'}</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead>{vi ? 'Nối vào SKU nội bộ' : 'Map to internal SKU'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPending.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-xs text-ink-muted">
                      {vi ? 'Không có SKU chưa nối nào khớp.' : 'No matching unmapped SKUs.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredPending.map((row) => {
                    const key = `${row.platform}|${row.shop_id}|${row.seller_sku}`
                    return (
                      <TableRow key={key}>
                        <TableCell className="text-xs text-ink">{platformName(row.platform)}</TableCell>
                        <TableCell className="font-mono text-sm font-medium text-ink">{row.seller_sku}</TableCell>
                        <TableCell className="font-mono text-xs text-ink-muted">{row.shop_id}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Select
                              searchable
                              controlSize="sm"
                              aria-label={`${vi ? 'SKU nội bộ cho' : 'Internal SKU for'} ${row.seller_sku}`}
                              placeholder={vi ? 'Chọn SKU nội bộ' : 'Internal SKU'}
                              className="min-w-48"
                              value={targetByKey[key] ?? ''}
                              onChange={(value) => setTargetByKey((prev) => ({ ...prev, [key]: value }))}
                              options={masters.map((sku) => ({ value: sku.masterSku, label: sku.masterSku }))}
                            />
                            <Button
                              size="sm"
                              disabled={!targetByKey[key] || busy}
                              onClick={() => {
                                const target = targetByKey[key]
                                if (!target) return
                                setBusy(true)
                                setError(null)
                                void createSkuMapping(target, {
                                  platform: row.platform,
                                  shop_id: row.shop_id,
                                  seller_sku: row.seller_sku,
                                })
                                  .then(async () => {
                                    await reload()
                                    onCatalogChanged?.()
                                    onNotice(vi ? `Đã nối ${row.seller_sku}.` : `Mapped ${row.seller_sku}.`)
                                  })
                                  .catch((err: unknown) => setError(formatApiError(err)))
                                  .finally(() => setBusy(false))
                              }}
                            >
                              {vi ? 'Nối' : 'Map'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {between}

      <section className="space-y-3 border-t border-line pt-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-ink">{vi ? 'Hồ sơ đóng gói' : 'Packaging profiles'}</h3>
            <p className="text-xs text-ink-muted">
              {vi
                ? 'Chỉ số đo do kho xác nhận mới được dùng khi đóng gói. Số đo từ sàn chỉ để tham khảo.'
                : 'Only warehouse-confirmed sizes are used when packing. Marketplace sizes are for reference.'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-ink-muted tabular-nums">
            <span>{vi ? `${visibleProducts.length} SKU` : `${visibleProducts.length} SKUs`}</span>
            {profileStatus === '' && needMeasureCount > 0 ? (
              <Badge tone="warning">
                {vi ? `${needMeasureCount} chưa đo` : `${needMeasureCount} not measured`}
              </Badge>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              wrapperClassName="w-full min-w-56 sm:w-64"
              aria-label={vi ? 'Tìm SKU trong hồ sơ đóng gói' : 'Search SKU'}
              placeholder={vi ? 'Tìm SKU, shop hoặc sàn…' : 'Search SKU, shop, platform…'}
              prefix={<Search aria-hidden className="size-4" />}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setCatalogPage(1)
              }}
            />
            <Tabs
              value={profileStatus || 'all'}
              onValueChange={(value) => {
                setProfileStatus(value === 'needs_measurement' || value === 'ready' ? value : '')
                setCatalogPage(1)
              }}
            >
              <TabsList variant="segmented" aria-label={vi ? 'Lọc theo hồ sơ' : 'Filter by profile'}>
                <TabsTrigger value="all">{vi ? 'Tất cả' : 'All'}</TabsTrigger>
                <TabsTrigger value="needs_measurement">{vi ? 'Chưa đo' : 'Needs measurement'}</TabsTrigger>
                <TabsTrigger value="ready">{vi ? 'Đã đo' : 'Ready'}</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <Checkbox
            label={vi ? 'Hiện cả SKU ngừng dùng' : 'Include retired SKUs'}
            checked={includeRetired}
            onChange={(e) => {
              setIncludeRetired(e.target.checked)
              setCatalogPage(1)
            }}
          />
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>SKU</TableHead>
              <TableHead>{vi ? 'Hồ sơ' : 'Profile'}</TableHead>
              <TableHead>{vi ? 'Kích thước' : 'Size'}</TableHead>
              <TableHead numeric>{vi ? 'Cân nặng' : 'Weight'}</TableHead>
              <TableHead className="w-64" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleProducts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-xs text-ink-muted">
                  {vi ? 'Không có SKU catalog khớp.' : 'No matching catalog SKUs.'}
                </TableCell>
              </TableRow>
            ) : null}
            {catalogPaged.rows.map((row) => {
              const ready = row.packagingProfileStatus === 'ready'
              return (
                <TableRow key={row.id} selected={measuringId === row.id}>
                  <TableCell className="font-medium text-ink">
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm">{row.sellerSku}</span>
                      {marketplaceOffSale(row.marketplaceStatus) ? (
                        <Badge tone="warning">{vi ? 'Sàn ngừng bán' : 'Off sale'}</Badge>
                      ) : null}
                      {row.retired ? <Badge tone="neutral">{vi ? 'Ngừng dùng' : 'Retired'}</Badge> : null}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge tone={ready ? 'success' : 'warning'}>
                      {ready ? (vi ? 'Đã đo' : 'Ready') : vi ? 'Chưa đo' : 'Needs measure'}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums text-ink">
                    {row.lengthCm == null ? (
                      <span className="text-xs text-ink-muted">{vi ? 'Chưa có kích thước' : 'No size'}</span>
                    ) : (
                      formatDimsCm(row.lengthCm, row.widthCm ?? 0, row.heightCm ?? 0)
                    )}
                  </TableCell>
                  <TableCell numeric className="whitespace-nowrap text-ink">
                    {row.weightKg != null ? formatKg(row.weightKg) : '—'}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                      <Button variant="ghost" size="sm" onClick={() => setDetailId(row.id)}>
                        {vi ? 'Chi tiết' : 'Details'}
                      </Button>
                      <Button
                        variant={ready ? 'secondary' : 'primary'}
                        size="sm"
                        onClick={() => {
                          setUnusual([])
                          setError(null)
                          setMeasuringId(row.id)
                        }}
                      >
                        {ready ? (vi ? 'Sửa số đo' : 'Edit size') : vi ? 'Nhập số đo' : 'Enter size'}
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            iconOnly
                            aria-label={
                              vi ? `Thêm thao tác cho ${row.sellerSku}` : `More actions for ${row.sellerSku}`
                            }
                          >
                            <MoreHorizontal aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-44">
                          {row.retired ? (
                            <DropdownMenuItem disabled={busy} onSelect={() => restoreRow(row)}>
                              <Power aria-hidden />
                              {vi ? 'Dùng lại SKU' : 'Restore SKU'}
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem destructive disabled={busy} onSelect={() => retireRow(row)}>
                              <Power aria-hidden />
                              {vi ? 'Ngừng dùng SKU' : 'Retire SKU'}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {visibleProducts.length > CATALOG_PAGE_SIZE ? (
          <Pagination
            rangeStart={catalogPaged.start + 1}
            rangeEnd={catalogPaged.end}
            total={visibleProducts.length}
            page={catalogPaged.current}
            totalPages={catalogPaged.totalPages}
            onPageChange={setCatalogPage}
            locale={vi ? 'vi' : 'en'}
          />
        ) : null}
      </section>

      {measuringRow ? (
        <PackagingProfileDialog
          key={measuringRow.id}
          vi={vi}
          row={measuringRow}
          busy={busy}
          error={error}
          unusual={unusual}
          onClose={() => {
            setUnusual([])
            setMeasuringId(null)
          }}
          onSave={async (input) => {
            setBusy(true)
            setError(null)
            setUnusual([])
            try {
              let saved: ProductMasterRow
              try {
                saved = await confirmPackagingProfile(measuringRow.id, input)
              } catch (err: unknown) {
                if (getApiErrorCode(err) !== 'PM_UNUSUAL_MEASUREMENT') throw err
                const exceeded = err instanceof ApiError ? err.details?.exceeded : null
                setUnusual(
                  Array.isArray(exceeded) ? exceeded.filter((f): f is string => typeof f === 'string') : [],
                )
                const ok = await confirm({
                  title: vi ? 'Số đo bất thường' : 'Unusual measurement',
                  message: formatApiError(err).replace(/\s*Nếu đúng, gửi lại.*$/, ''),
                  confirmLabel: vi ? 'Đúng, lưu' : 'Correct, save',
                  cancelLabel: vi ? 'Sửa lại' : 'Fix it',
                })
                if (!ok) return null
                setUnusual([])
                saved = await confirmPackagingProfile(measuringRow.id, { ...input, confirm_unusual_size: true })
              }
              // AOFP-318 — độ dày do BE tự tính hoặc có cảnh báo: giữ form mở để kho thấy kết quả.
              const showResult = saved.warnings.length > 0 || input.height_cm === undefined
              setProducts((current) => current.map((row) => (row.id === saved.id ? saved : row)))
              const hint = saved.suggestedZipBagCode
                ? vi
                  ? ` Túi vừa nhất: ${saved.suggestedZipBagCode}.`
                  : ` Smallest bag: ${saved.suggestedZipBagCode}.`
                : ''
              onNotice(
                (vi ? `Đã xác nhận hồ sơ ${saved.sellerSku}.` : `Confirmed ${saved.sellerSku}.`) + hint,
              )
              if (showResult) return saved
              setMeasuringId(null)
              return null
            } catch (err: unknown) {
              setError(
                getApiErrorCode(err) === 'PM_FOLD_NOT_ALLOWED'
                  ? vi
                    ? 'Chỉ quần áo (áo, quần, váy) mới gập đôi được. Bỏ chọn "Có thể gập đôi hàng" rồi lưu lại.'
                    : 'Only clothing can be folded in half. Clear the fold option and save again.'
                  : formatApiError(err),
              )
              return null
            } finally {
              setBusy(false)
            }
          }}
        />
      ) : null}

      {retiring ? (
        <RetireSkuDialog
          vi={vi}
          sku={retiring.sellerSku}
          platforms={(retiring.platforms ?? []).map((p) => ({ id: p.id, name: platformName(p.platform) }))}
          onClose={() => setRetiring(null)}
          onConfirm={(only) => {
            const row = retiring
            setRetiring(null)
            setBusy(true)
            setError(null)
            void retireProductMaster(only?.id ?? row.id, true, only !== null)
              .then(async () => {
                await reload()
                onCatalogChanged?.()
              })
              .then(() =>
                onNotice(
                  only
                    ? vi
                      ? `Đã ngừng dùng SKU ở ${only.name}.`
                      : `Retired on ${only.name}.`
                    : vi
                      ? 'Đã ngừng dùng SKU.'
                      : 'SKU retired.',
                ),
              )
              .catch((err: unknown) => setError(formatApiError(err)))
              .finally(() => setBusy(false))
          }}
        />
      ) : null}
      <ProductMasterDetailDialog
        vi={vi}
        productId={detailId}
        onClose={() => setDetailId(null)}
      />
      {confirmDialog}
    </div>
  )
}

export function ReconcileTab({
  vi,
  onNotice,
  refreshKey = 0,
}: {
  vi: boolean
  onNotice: (message: string) => void
  refreshKey?: number
}) {
  const [notMapped, setNotMapped] = useState<UnpooledStockRow[]>([])
  const [mappedNotSynced, setMappedNotSynced] = useState<UnpooledStockRow[]>([])
  const [shops, setShops] = useState<PlatformShop[]>([])
  const [catalogRows, setCatalogRows] = useState<ProductMasterRow[]>([])
  const [platform, setPlatform] = useState('')
  const [shopId, setShopId] = useState('')
  const [sellerSku, setSellerSku] = useState('')
  const [availability, setAvailability] = useState<StockAvailability | null>(null)
  const { error, setError } = useActionError()
  const [busy, setBusy] = useState(false)
  const [lookupBusy, setLookupBusy] = useState(false)

  async function reload() {
    const report = await listUnpooledStock()
    setNotMapped(report.notMapped)
    setMappedNotSynced(report.mappedNotSynced)
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      listUnpooledStock(),
      listAllMarketplaceShops().catch(() => [] as PlatformShop[]),
      listProductMaster({}).then((res) => res.items).catch(() => [] as ProductMasterRow[]),
    ])
      .then(([report, shopList, products]) => {
        if (cancelled) return
        setNotMapped(report.notMapped)
        setMappedNotSynced(report.mappedNotSynced)
        setShops(shopList)
        setCatalogRows(products)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey, setError])

  const shopsForPlatform = useMemo(
    () => (platform ? shops.filter((s) => s.platform === platform) : shops),
    [shops, platform],
  )

  const shopOptions = useMemo(
    () =>
      shopsForPlatform.map((shop) => ({
        value: shop.shopId,
        label: shop.shopName ? `${shop.shopName}` : shop.shopId,
        hint: shop.shopName
          ? `${platformName(shop.platform)} · ${shop.shopId}`
          : platformName(shop.platform),
      })),
    [shopsForPlatform],
  )

  const skuOptions = useMemo(() => {
    const seen = new Set<string>()
    const list: string[] = []
    const add = (sku: string) => {
      const trimmed = sku.trim()
      if (!trimmed || seen.has(trimmed)) return
      seen.add(trimmed)
      list.push(trimmed)
    }
    for (const row of catalogRows) {
      const entries =
        row.platforms && row.platforms.length > 0
          ? row.platforms.map((p) => ({
              platform: p.platform,
              shopId: p.shopId ?? row.shopId,
              sellerSku: p.sellerSku ?? row.sellerSku,
            }))
          : [{ platform: row.platform, shopId: row.shopId, sellerSku: row.sellerSku }]
      for (const entry of entries) {
        if (platform && entry.platform !== platform) continue
        if (shopId && entry.shopId !== shopId) continue
        add(entry.sellerSku)
      }
    }
    list.sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }))
    return list.map((sku) => ({ value: sku, label: sku }))
  }, [catalogRows, platform, shopId])

  const allPooled = notMapped.length === 0 && mappedNotSynced.length === 0
  const needsSync = mappedNotSynced.length > 0

  function handlePlatformChange(nextPlatform: string) {
    setPlatform(nextPlatform)
    setAvailability(null)
    const matching = shops.filter((s) => s.platform === nextPlatform)
    if (matching.length === 1 && matching[0]) {
      setShopId(matching[0].shopId)
    } else if (!matching.some((s) => s.shopId === shopId)) {
      setShopId('')
    }
    setSellerSku('')
  }

  function handleShopChange(nextShopId: string) {
    setShopId(nextShopId)
    setAvailability(null)
    const matched = shops.find((s) => s.shopId === nextShopId && (!platform || s.platform === platform))
    if (matched && !platform) setPlatform(matched.platform)
    setSellerSku('')
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-ink">
            {vi ? 'Gộp tồn kho đa sàn' : 'Pool cross-channel stock'}
          </h3>
          <p className="text-xs text-ink-muted">
            {vi
              ? 'Gộp tồn các SKU sàn đã nối chung một SKU nội bộ để các sàn dùng chung một quỹ tồn.'
              : 'Merge bin stock for marketplace SKUs linked to the same internal SKU.'}
          </p>
        </div>
        <Button
          variant={needsSync ? 'primary' : 'secondary'}
          size="sm"
          className="shrink-0"
          loading={busy}
          icon={<RefreshCw aria-hidden />}
          onClick={() => {
            setBusy(true)
            setError(null)
            void syncPooledStock()
              .then(async (result) => {
                await reload()
                onNotice(
                  vi
                    ? `Gộp tồn: ${result.mappings} liên kết, gắn nhãn ${result.tagged}, gộp ${result.merged}.`
                    : `Stock sync: tagged ${result.tagged}, merged ${result.merged}.`,
                )
              })
              .catch((err: unknown) => setError(formatApiError(err)))
              .finally(() => setBusy(false))
          }}
        >
          {vi ? 'Đồng bộ tồn' : 'Sync stock'}
        </Button>
      </div>

      <PanelError message={error} />

      {allPooled ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-alt px-3.5 py-2.5 text-xs">
          <span className="inline-flex items-center gap-2 font-medium text-ink">
            <CheckCircle2 aria-hidden className="size-4 shrink-0 text-success" />
            {vi
              ? 'Tất cả tồn kho đã được gộp theo SKU nội bộ.'
              : 'All bin stock is pooled by internal SKU.'}
          </span>
          <span className="text-ink-muted tabular-nums">
            {vi ? 'Chưa nối: 0 · Chờ đồng bộ: 0' : 'Not mapped: 0 · Pending sync: 0'}
          </span>
        </div>
      ) : (
        <div className="space-y-4">
          {notMapped.length > 0 ? (
            <StockTable vi={vi} title={vi ? 'Tồn kho chưa nối SKU nội bộ' : 'Stock not mapped'} tone="warning" rows={notMapped} />
          ) : null}
          {mappedNotSynced.length > 0 ? (
            <StockTable
              vi={vi}
              title={vi ? 'Đã nối, chờ đồng bộ tồn' : 'Mapped, pending stock sync'}
              tone="info"
              rows={mappedNotSynced}
            />
          ) : null}
        </div>
      )}

      <form
        className="space-y-3 rounded-lg border border-line bg-surface-alt p-3.5"
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          setLookupBusy(true)
          void lookupStockAvailability({
            platform,
            shop_id: shopId.trim(),
            seller_sku: sellerSku.trim(),
          })
            .then(setAvailability)
            .catch((err: unknown) => setError(formatApiError(err)))
            .finally(() => setLookupBusy(false))
        }}
      >
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-ink">
            {vi ? 'Tra tồn khả dụng theo SKU sàn' : 'Check sellable stock by seller SKU'}
          </p>
          <p className="text-xs text-ink-muted">
            {vi
              ? 'Kiểm tra tồn thực, tồn đang giữ cho đơn và tồn khả dụng đẩy lên sàn.'
              : 'Verify on-hand, reserved, and sellable stock pushed to the channel.'}
          </p>
        </div>
        <div className="grid items-end gap-2.5 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Select
            label={vi ? 'Sàn' : 'Platform'}
            placeholder={vi ? 'Chọn sàn' : 'Select platform'}
            value={platform}
            onChange={handlePlatformChange}
            options={PLATFORM_OPTIONS}
          />
          {shopOptions.length > 0 ? (
            <Select
              searchable
              label={vi ? 'Cửa hàng' : 'Shop'}
              placeholder={vi ? 'Chọn cửa hàng' : 'Select shop'}
              value={shopId}
              onChange={handleShopChange}
              options={shopOptions}
            />
          ) : (
            <Input
              label={vi ? 'Cửa hàng' : 'Shop'}
              placeholder={vi ? 'Nhập mã cửa hàng' : 'Enter shop ID'}
              value={shopId}
              onChange={(e) => {
                setShopId(e.target.value)
                setAvailability(null)
              }}
            />
          )}
          {skuOptions.length > 0 ? (
            <Select
              searchable
              label={vi ? 'SKU sàn' : 'Seller SKU'}
              placeholder={vi ? 'Chọn hoặc tìm SKU sàn' : 'Select seller SKU'}
              value={sellerSku}
              onChange={(value) => {
                setSellerSku(value)
                setAvailability(null)
              }}
              options={skuOptions}
            />
          ) : (
            <Input
              label={vi ? 'SKU sàn' : 'Seller SKU'}
              placeholder={vi ? 'Nhập mã SKU sàn' : 'Enter seller SKU'}
              value={sellerSku}
              onChange={(e) => {
                setSellerSku(e.target.value)
                setAvailability(null)
              }}
            />
          )}
          <Button
            type="submit"
            variant="secondary"
            loading={lookupBusy}
            disabled={!platform || !shopId.trim() || !sellerSku.trim()}
          >
            {vi ? 'Tra tồn' : 'Look up'}
          </Button>
        </div>
        {availability ? (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-3 text-sm">
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs text-ink-muted">{vi ? 'Tồn thực' : 'On hand'}</span>
              <span className="font-semibold tabular-nums text-ink">{availability.onHand}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs text-ink-muted">{vi ? 'Đã giữ' : 'Reserved'}</span>
              <span className="font-semibold tabular-nums text-ink">{availability.reserved}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs text-ink-muted">{vi ? 'Khả dụng' : 'Available'}</span>
              <span
                className={
                  availability.available > 0
                    ? 'font-semibold tabular-nums text-success'
                    : 'font-semibold tabular-nums text-ink-muted'
                }
              >
                {availability.available}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-ink-muted">{vi ? 'SKU nội bộ' : 'Internal SKU'}</span>
              {availability.masterSku ? (
                <Badge tone="neutral" className="font-mono">
                  {availability.masterSku}
                </Badge>
              ) : (
                <Badge tone="warning">{vi ? 'Chưa nối' : 'Not mapped'}</Badge>
              )}
            </div>
          </div>
        ) : null}
      </form>
    </div>
  )
}

function StockTable({
  vi,
  title,
  tone,
  rows,
}: {
  vi: boolean
  title: string
  tone: 'warning' | 'info'
  rows: UnpooledStockRow[]
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <p className="text-xs font-semibold text-ink">{title}</p>
        <Badge tone={tone} className="tabular-nums">
          {rows.length}
        </Badge>
      </div>
      <Table dense>
        <TableHeader>
          <TableRow>
            <TableHead>{vi ? 'Sàn' : 'Platform'}</TableHead>
            <TableHead>{vi ? 'SKU sàn' : 'Seller SKU'}</TableHead>
            <TableHead>Shop</TableHead>
            <TableHead numeric>{vi ? 'Tồn' : 'Qty'}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.assignmentId || `${row.sellerSku}-${row.binLocationId}`}>
              <TableCell className="text-xs text-ink">{platformName(row.platform)}</TableCell>
              <TableCell className="font-mono text-sm font-medium text-ink">{row.sellerSku}</TableCell>
              <TableCell className="font-mono text-xs text-ink-muted">{row.shopId}</TableCell>
              <TableCell numeric className="text-ink">{row.quantityOnHand}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
