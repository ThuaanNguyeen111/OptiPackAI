import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import {
  confirmPackagingProfile,
  createColor,
  createMasterSku,
  createSkuMapping,
  deleteSkuMapping,
  listColors,
  listMasterSkus,
  getProductMaster,
  listProductMaster,
  listSkuMappings,
  listUnmappedSellerSkus,
  listUnpooledStock,
  lookupStockAvailability,
  previewMasterSku,
  purgeMasterSku,
  replaceMasterSku,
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
  type MasterSkuRecord,
  type ProductMasterRow,
  type SkuMappingRecord,
  type StockAvailability,
  type UnmappedSellerSku,
  type UnpooledStockRow,
} from '../../api/catalog.api'
import { listCategories, openWarehouseDocument, skuLabelsDocumentPath } from '../../api/warehouse.api'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { ModelPicker } from '../../components/packing/ModelPicker'
import { Checkbox } from '../../components/ui/Choice'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { LoadingSkeleton } from '../../components/ui/Spinner'
import { Input } from '../../components/ui/Input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/Table'
import { ApiError, formatApiError, getApiErrorCode } from '../../lib/api'
import { useConfirm } from '../../components/ui/use-confirm'
import { formatDimsCm, formatKg } from '../../utils/units'
import type { CategoryRecord } from '../../types/warehouse-admin'
import { RetireSkuDialog } from './RetireSkuDialog'

// eslint-disable-next-line no-restricted-syntax -- giá trị mặc định của ô chọn màu sản phẩm (dữ liệu)
const DEFAULT_SWATCH = '#000000'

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
      variant="secondary" size="sm"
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
      {label}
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
  const [error, setError] = useState<string | null>(null)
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
  }, [])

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
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [printCodes, setPrintCodes] = useState<string[]>([])
  const [labelCopies, setLabelCopies] = useState(1)
  const detailRef = useRef<HTMLDivElement | null>(null)
  const skipSearchDebounce = useRef(true)

  const types = useMemo(() => level2Categories(categories), [categories])
  const chosen = types.find((row) => row.code === category)
  const activeColors = colors.filter((row) => row.isActive)
  const preview = previewMasterSku(category, modelNo, color, size)
  const createdRow = items.find((row) => row.masterSku === createdCode)
  const selectedRow = items.find((row) => row.masterSku === selected)
  const visibleItems = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return items
      .filter((row) => (showInactive || row.isActive) && matchesMasterSkuSearch(row, needle))
      .sort(compareMasterSkuCode)
  }, [items, search, showInactive])
  const canCopyCreated = createdRow === undefined || createdRow.isActive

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
  }, [])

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
  }, [search, showInactive])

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
          if (!preview) return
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
        <Select
          label={vi ? 'Danh mục cấp 2' : 'Level-2 category'}
          placeholder={vi ? 'Chọn loại' : 'Choose'}
          value={category}
          onChange={(value) => {
            setCategory(value)
            setSize('')
          }}
          options={types.map((row) => ({ value: row.code, label: `${row.code} · ${row.name}` }))}
        />
        <Input
label={vi ? 'Số mẫu (1–999)' : 'Model number'}
            type="number"
            min={1}
            max={999}
            value={modelNo}
            onChange={(e) => setModelNo(Number(e.target.value))}
          />
        <Select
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
          <Button
            type="submit"
            disabled={busy || !preview || name.trim().length < 2}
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
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void reload().catch((err: unknown) => setError(formatApiError(err)))
        }}
      >
        <Input
          placeholder={vi ? 'Tìm mã hoặc tên' : 'Search code or name'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit" variant="secondary">
          {vi ? 'Tìm' : 'Search'}
        </Button>
        <Input
          className="w-20 shrink-0"
          type="number"
          min={1}
          max={50}
          value={labelCopies}
          onChange={(e) => setLabelCopies(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
          aria-label={vi ? 'Số bản tem' : 'Label copies'}
        />
        <Button className="shrink-0 whitespace-nowrap"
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
      </form>
      <Checkbox
        label={vi ? 'Hiện SKU đã tắt' : 'Show inactive SKUs'}
        checked={showInactive}
        onChange={(e) => setShowInactive(e.target.checked)}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8" />
            <TableHead>SKU</TableHead>
            <TableHead>{vi ? 'Tên' : 'Name'}</TableHead>
            <TableHead />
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
            visibleItems.map((row) => (
              <Fragment key={row.masterSku}>
                <TableRow>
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
                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                      {row.masterSku}
                      {row.isActive ? <CopySkuButton code={row.masterSku} vi={vi} /> : null}
                      {autoActorChip(row.createdBy, vi) ? (
                        <span className="rounded bg-surface-alt px-1.5 py-0.5 text-xs text-ink-muted">
                          {autoActorChip(row.createdBy, vi)}
                        </span>
                      ) : null}
                    </span>
                    {!row.isActive ? (
                      <span className="ml-1 text-xs text-ink-muted">
                        {row.replacedBy
                          ? `${vi ? 'thay bằng' : 'replaced by'} ${row.replacedBy}`
                          : vi
                            ? 'tắt'
                            : 'off'}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Button
                      variant="secondary" size="sm"
                      onClick={() =>
                        setSelected((current) => (current === row.masterSku ? '' : row.masterSku))
                      }
                    >
                      {vi ? 'Chi tiết' : 'Details'}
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
                          colors={activeColors}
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
    </div>
  )
}

function MasterSkuDetail({
  vi,
  code,
  sku,
  isActive,
  colors,
  onNotice,
  onChanged,
  onDeleted,
}: {
  vi: boolean
  code: string
  sku: MasterSkuRecord | null
  isActive: boolean
  colors: ColorRecord[]
  onNotice: (message: string) => void
  onChanged: () => void
  onDeleted: () => void
}) {
  const { confirm, confirmDialog } = useConfirm()
  const [editName, setEditName] = useState(sku?.name ?? '')
  const [editGender, setEditGender] = useState<'nam' | 'nu' | 'unisex'>(
    sku?.gender === 'nam' || sku?.gender === 'nu' ? sku.gender : 'unisex',
  )
  const [editFragile, setEditFragile] = useState(sku?.isFragile === true)
  const [editWeight, setEditWeight] = useState(
    sku?.weightKg == null ? '' : String(sku.weightKg),
  )
  const [mappings, setMappings] = useState<SkuMappingRecord[]>([])
  const [unmapped, setUnmapped] = useState<UnmappedSellerSku[]>([])
  const [linkKey, setLinkKey] = useState('')
  const [color, setColor] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function reload() {
    const [links, pending] = await Promise.all([listSkuMappings(code), listUnmappedSellerSkus()])
    setMappings(links)
    setUnmapped(pending)
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([listSkuMappings(code), listUnmappedSellerSkus()])
      .then(([links, pending]) => {
        if (cancelled) return
        setMappings(links)
        setUnmapped(pending)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [code])

  return (
    <div className="space-y-3 rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-mono text-sm font-semibold text-ink">{code}</p>
        {isActive ? <CopySkuButton code={code} vi={vi} /> : null}
      </div>
      <PanelError message={error} />
      <p className="text-xs text-ink-muted">{vi ? 'SKU sàn đã nối' : 'Mapped seller SKUs'}</p>
      {mappings.length === 0 ? (
        <p className="text-xs text-ink-muted">{vi ? 'Chưa nối SKU sàn nào.' : 'No seller SKU mapped yet.'}</p>
      ) : (
        <ul className="space-y-1 text-xs">
          {mappings.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-2">
              <span className="inline-flex flex-wrap items-center gap-1">
                {row.platform} · {row.shopId} · {row.sellerSku}
                {autoActorChip(row.createdBy, vi) ? (
                  <span className="rounded bg-surface-alt px-1.5 py-0.5 text-xs text-ink-muted">
                    {autoActorChip(row.createdBy, vi)}
                  </span>
                ) : null}
              </span>
              <Button
                variant="secondary" size="sm"
                onClick={() => {
                  void deleteSkuMapping(row.id)
                    .then(async () => {
                      await reload()
                      onNotice(vi ? 'Đã bỏ nối.' : 'Mapping removed.')
                    })
                    .catch((err: unknown) => setError(formatApiError(err)))
                }}
              >
                {vi ? 'Bỏ nối' : 'Unmap'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label={vi ? 'SKU sàn chưa nối' : 'Unmapped seller SKU'}
          placeholder={vi ? 'Nối thêm từ SKU chưa nối' : 'Map an unmapped seller SKU'}
          className="min-w-60 flex-1"
          wrapperClassName="min-w-60 flex-1"
          value={linkKey}
          onChange={setLinkKey}
          options={unmapped.map((row) => ({
            value: `${row.platform}|${row.shop_id}|${row.seller_sku}`,
            label: `${sellerPlatformLabel(row.platform)} · ${row.seller_sku} · ${row.shop_id}`,
          }))}
        />
        <Button
          disabled={!linkKey}
          onClick={() => {
            const [platform, shopId, sellerSku] = linkKey.split('|')
            if (!platform || !shopId || !sellerSku) return
            void createSkuMapping(code, { platform, shop_id: shopId, seller_sku: sellerSku })
              .then(async () => {
                setLinkKey('')
                await reload()
                onChanged()
                onNotice(vi ? 'Đã nối SKU sàn.' : 'Seller SKU mapped.')
              })
              .catch((err: unknown) => setError(formatApiError(err)))
          }}
        >
          {vi ? 'Nối' : 'Map'}
        </Button>
      </div>
      <form
        className="grid gap-2 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault()
          const weight = editWeight.trim()
          void updateMasterSku(code, {
            name: editName.trim(),
            gender: editGender,
            is_fragile: editFragile,
            ...(weight === '' ? {} : { weight_kg: Number(weight) }),
          })
            .then(async () => {
              onNotice(vi ? 'Đã sửa tên, giới tính và cờ dễ vỡ. Mã SKU không đổi.' : 'Saved name, gender, and fragile flag. The SKU code stays.')
              onChanged()
            })
            .catch((err: unknown) => setError(formatApiError(err)))
        }}
      >
        <Input
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          placeholder={vi ? 'Tên' : 'Name'}
        />
        <Select
          aria-label={vi ? 'Giới tính' : 'Gender'}
          value={editGender}
          onChange={(value) => {
            if (value === 'nam' || value === 'nu' || value === 'unisex') setEditGender(value)
          }}
          options={genderOptions(vi)}
        />
        <Input
          type="number"
          min={0}
          max={100}
          step="0.01"
          value={editWeight}
          onChange={(e) => setEditWeight(e.target.value)}
          placeholder="kg"
        />
        <Checkbox
          label={vi ? 'Dễ vỡ' : 'Fragile'}
          checked={editFragile}
          onChange={(e) => setEditFragile(e.target.checked)}
        />
        <Button type="submit" className="sm:col-span-4" disabled={editName.trim().length < 2}>
          {vi ? 'Lưu thông tin SKU' : 'Save SKU details'}
        </Button>
      </form>
      <form
        className="grid gap-2 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!color || reason.trim().length < 3) return
          void replaceMasterSku(code, { color_code: color, reason: reason.trim() })
            .then((result) => {
              onNotice(
                vi
                  ? `Đã thay bằng ${result.newSku}, chuyển ${result.movedMappings} liên kết.`
                  : `Replaced by ${result.newSku}.`,
              )
              onChanged()
            })
            .catch((err: unknown) => setError(formatApiError(err)))
        }}
      >
        <Select
          aria-label={vi ? 'Màu mới' : 'New color'}
          placeholder={vi ? 'Đổi màu (thay thế SKU)' : 'New color'}
          value={color}
          onChange={setColor}
          options={colors.map((row) => ({ value: row.code, label: `${row.code} · ${row.name}` }))}
        />
        <Input
          placeholder={vi ? 'Lý do, ví dụ đặt nhầm màu' : 'Reason'}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={!color || reason.trim().length < 3}>
          {vi ? 'Thay thế SKU' : 'Replace SKU'}
        </Button>
      </form>
      <Button
        variant="secondary" size="sm"
        onClick={async () => {
          const ok = await confirm({
  title: vi ? 'Tắt SKU nội bộ' : 'Deactivate internal SKU',
  message: vi
              ? 'Tắt SKU này? SKU AURELLE đã nối sẽ bị đẩy tồn 0 — website hết hàng.'
              : 'Deactivate this SKU? Linked AURELLE SKUs are pushed to stock 0 and the website shows them as sold out.',
  confirmLabel: vi ? 'Tắt SKU' : 'Deactivate',
  cancelLabel: vi ? 'Hủy' : 'Cancel',
  danger: true,
})
          if (!ok) return
          void setMasterSkuActive(code, false)
            .then(() => {
              onNotice(vi ? 'Đã tắt SKU nội bộ.' : 'Internal SKU deactivated.')
              onChanged()
            })
            .catch((err: unknown) => setError(formatApiError(err)))
        }}
      >
        {vi ? 'Tắt SKU này' : 'Deactivate'}
      </Button>
      <Button
        variant="secondary" size="sm"
        onClick={async () => {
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
          void purgeMasterSku(code)
            .then(() => {
              onNotice(vi ? `Đã xoá hẳn SKU ${code}.` : `Permanently deleted SKU ${code}.`)
              onChanged()
              onDeleted()
            })
            .catch((err: unknown) => setError(formatApiError(err)))
        }}
      >
        {vi ? 'Xoá hẳn' : 'Delete permanently'}
      </Button>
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

const PLATFORM_NAMES: Record<string, string> = { lazada: 'Lazada', aurelle: 'AURELLE', chophien: 'Chợ Phiên', tiki: 'Tiki', tiktok: 'TikTok' }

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

function PackagingProfileForm({
  vi,
  row,
  busy,
  unusual,
  onSave,
}: {
  vi: boolean
  row: ProductMasterRow | null
  busy: boolean
  /** Ô BE báo bất thường (length_cm, width_cm, height_cm, weight_kg). */
  unusual: string[]
  /** Trả SKU đã lưu khi form cần ở lại hiện kết quả (độ dày tự tính / cảnh báo); null = đã đóng. */
  onSave: (input: ConfirmPackagingProfileInput) => Promise<ProductMasterRow | null>
}) {
  const [lengthCm, setLengthCm] = useState(row?.lengthCm != null ? String(row.lengthCm) : '')
  const [widthCm, setWidthCm] = useState(row?.widthCm != null ? String(row.widthCm) : '')
  const [heightCm, setHeightCm] = useState(row?.heightCm != null ? String(row.heightCm) : '')
  const [weightKg, setWeightKg] = useState(row?.weightKg != null ? String(row.weightKg) : '')
  const [fragile, setFragile] = useState(row?.isFragile ?? false)
  const [orientation, setOrientation] = useState<'any' | 'upright_only'>(row?.orientationRule ?? 'any')
  const [category, setCategory] = useState(row?.productCategory ?? 't_shirt')
  const [stack, setStack] = useState(row?.maxStackLoadKg != null ? String(row.maxStackLoadKg) : '')
  const [zipBag, setZipBag] = useState(row?.zipBagCode ?? '')
  const [zipFolded, setZipFolded] = useState(row?.zipBagFolded ?? false)
  const [fold, setFold] = useState(row?.canFoldInHalf ?? false)
  const [outer, setOuter] = useState<OuterRequirement | ''>(row?.outerRequirement ?? '')
  const [gsm, setGsm] = useState(row?.fabricGsm != null ? String(row.fabricGsm) : '')
  const [saved, setSaved] = useState<ProductMasterRow | null>(null)
  const [modelId, setModelId] = useState<string | null>(row?.modelId ?? null)
  const canFold = FOLDABLE_CATEGORIES.has(category)
  // AOFP-318 — quần áo (6 loại gập được) có ô GSM và được bỏ trống độ dày.
  const garment = canFold

  if (!row) return null
  const flag = (field: string) => (unusual.includes(field) ? (vi ? 'Bất thường, kiểm lại' : 'Unusual, check') : undefined)

  return (
    <form
      className="grid gap-2 rounded-lg border border-line bg-surface-alt p-3 sm:grid-cols-4"
      onSubmit={(event) => {
        event.preventDefault()
        const length = Number(lengthCm)
        const width = Number(widthCm)
        const heightBlank = garment && heightCm.trim() === ''
        const height = heightBlank ? undefined : Number(heightCm)
        const weight = Number(weightKg)
        const gsmValue = garment && gsm.trim() !== '' ? Number(gsm) : null
        if (![length, width, height ?? 1, weight].every((value) => Number.isFinite(value) && value > 0)) {
          return
        }
        if (gsmValue !== null && !Number.isFinite(gsmValue)) return
        if (!modelId) return
        setSaved(null)
        void onSave({
          length_cm: length,
          width_cm: width,
          ...(height === undefined ? {} : { height_cm: height }),
          ...(garment ? { fabric_gsm: gsmValue } : {}),
          weight_kg: weight,
          is_fragile: fragile,
          orientation_rule: orientation,
          product_category: category,
          max_stack_load_kg: stack.trim() === '' ? null : Number(stack),
          zip_bag_code: zipBag.trim() === '' ? null : zipBag.trim(),
          zip_bag_folded: zipBag.trim() !== '' && zipFolded,
          can_fold_in_half: canFold ? fold : false,
          outer_requirement: outer === '' ? null : outer,
          model_id: modelId,
        }).then((result) => {
          if (!result) return
          setSaved(result)
          if (result.heightCm != null) setHeightCm(String(result.heightCm))
        })
      }}
    >
      <p className="sm:col-span-4 text-xs text-ink">
        {vi ? `Số đo sau gấp/bọc của ${row.sellerSku}` : `Folded size of ${row.sellerSku}`}
      </p>
      <Input
label={vi ? 'Dài (cm)' : 'Length (cm)'} error={flag('length_cm')} value={lengthCm} onChange={(e) => setLengthCm(e.target.value)} inputMode="decimal" />
      <Input
label={vi ? 'Rộng (cm)' : 'Width (cm)'} error={flag('width_cm')} value={widthCm} onChange={(e) => setWidthCm(e.target.value)} inputMode="decimal" />
      <Input
label={garment ? (vi ? 'Cao / độ dày (cm, tuỳ chọn)' : 'Height / thickness (cm, optional)') : vi ? 'Cao (cm)' : 'Height (cm)'}
          error={flag('height_cm')}
          value={heightCm}
          onChange={(e) => setHeightCm(e.target.value)}
          inputMode="decimal"
          placeholder={garment ? (vi ? 'Để trống để tự tính từ GSM' : 'Leave blank to derive from GSM') : undefined}
        />
      <Input
label={vi ? 'Nặng (kg)' : 'Weight (kg)'} error={flag('weight_kg')} value={weightKg} onChange={(e) => setWeightKg(e.target.value)} inputMode="decimal" />
      <Select
        label={vi ? 'Loại hàng' : 'Category'}
        wrapperClassName="sm:col-span-2"
        value={category}
        onChange={(next) => {
          setCategory(next)
          if (!FOLDABLE_CATEGORIES.has(next)) setFold(false)
        }}
        options={PRODUCT_CATEGORIES.map(([value, label]) => ({ value, label }))}
      />
      {garment ? (
        <Input
label={vi ? 'Định lượng vải (GSM, 20–1500)' : 'Fabric weight (GSM, 20–1500)'}
wrapperClassName="sm:col-span-2"
            value={gsm}
            onChange={(e) => setGsm(e.target.value)}
            inputMode="numeric"
            placeholder={vi ? 'Trống = GSM mặc định theo loại' : 'Blank = category default'}
          />
      ) : null}
      <Select
        label={vi ? 'Lớp ngoài' : 'Outer layer'}
        wrapperClassName="sm:col-span-2"
        hint={
          fragile
            ? vi
              ? 'Hàng dễ vỡ luôn vào thùng.'
              : 'Fragile items always go in a box.'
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
        wrapperClassName="sm:col-span-2"
        value={orientation}
        onChange={(value) => setOrientation(value === 'upright_only' ? 'upright_only' : 'any')}
        options={[
          { value: 'any', label: vi ? 'Xoay tự do' : 'Any' },
          { value: 'upright_only', label: vi ? 'Chỉ đứng' : 'Upright only' },
        ]}
      />
      <Input
label={vi ? 'Tải chồng tối đa (kg, trống = không chồng)' : 'Max stack (kg, blank = none)'}
wrapperClassName="sm:col-span-2" value={stack} onChange={(e) => setStack(e.target.value)} inputMode="decimal" />
      <Input
label={vi ? 'Mã túi zip' : 'Zip bag code'}
wrapperClassName="sm:col-span-2" value={zipBag} onChange={(e) => setZipBag(e.target.value)} />
      <Checkbox
        label={vi ? 'Dễ vỡ' : 'Fragile'}
        checked={fragile}
        onChange={(e) => setFragile(e.target.checked)}
      />
      <Checkbox
        label={vi ? 'Gập đôi túi' : 'Fold bag'}
        checked={zipFolded}
        onChange={(e) => setZipFolded(e.target.checked)}
      />
      <div className="flex flex-wrap items-center gap-x-2">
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
      <ModelPicker
        vi={vi}
        productMasterId={row.id}
        sellerSku={row.sellerSku}
        category={category}
        dimsCm={[Number(lengthCm) || 0, Number(widthCm) || 0, Number(heightCm) || 0]}
        value={modelId}
        onChange={setModelId}
      />
      <Button type="submit" loading={busy} disabled={!modelId}>
        {vi ? 'Lưu hồ sơ' : 'Save profile'}
      </Button>
      {saved ? (
        <div className="sm:col-span-4 space-y-1 text-xs">
          <p className="text-ink">
            {vi ? 'Đã lưu. Độ dày hệ thống dùng: ' : 'Saved. Thickness used: '}
            <strong>{saved.heightCm != null ? `${saved.heightCm} cm` : '—'}</strong>
            {saved.fabricGsm != null ? ` (GSM ${saved.fabricGsm})` : garment ? (vi ? ' (GSM mặc định theo loại)' : ' (category default GSM)') : null}
          </p>
          {saved.warnings.map((warning) => (
            <p
              key={warning}
              className="rounded-md border border-warning/40 bg-warning-soft px-2 py-1 text-warning"
            >
              {warning}
            </p>
          ))}
        </div>
      ) : null}
    </form>
  )
}

function sellerPlatformLabel(platform: string): string {
  if (platform === 'lazada') return 'Lazada'
  if (platform === 'aurelle') return 'AURELLE'
  if (platform === 'tiki') return 'Tiki'
  if (platform === 'tiktok') return 'TikTok Shop'
  return platform
}

export function LinkSkuTab({
  vi,
  onNotice,
}: {
  vi: boolean
  onNotice: (message: string) => void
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
  const [query, setQuery] = useState('')
  const [profileStatus, setProfileStatus] = useState<'' | 'needs_measurement' | 'ready'>('')
  const [includeRetired, setIncludeRetired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const skipCatalogDebounce = useRef(true)

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return pending
    return pending.filter((row) =>
      `${row.seller_sku} ${row.shop_id} ${row.platform}`.toLowerCase().includes(needle),
    )
  }, [pending, query])

  const visibleProducts = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return products
    return products.filter((row) => matchesProductSearch(row, needle))
  }, [products, query])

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
      listProductMaster({}),
    ])
      .then(([unmapped, skuPage, catalog]) => {
        if (cancelled) return
        setPending(unmapped)
        setMasters(skuPage.items.filter((row) => row.isActive))
        setProducts(catalog.items)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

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
  }, [query, profileStatus, includeRetired])

  function syncCatalog() {
    setBusy(true)
    setError(null)
    void syncProductCatalog()
      .then(async (results) => {
        const failed = results.find((row) => !row.ok)
        if (failed) {
          setError(failed.error || (vi ? 'Đồng bộ thất bại.' : 'Sync failed.'))
        } else {
          const synced = results.reduce((sum, row) => sum + row.synced, 0)
          onNotice(vi ? `Đã đồng bộ ${synced} SKU.` : `Synced ${synced} SKUs.`)
        }
        await reload()
      })
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            aria-label={vi ? 'Tìm SKU' : 'Search SKU'}
            placeholder={vi ? 'Tìm SKU' : 'Search SKU'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Button type="button" className="shrink-0" loading={busy} onClick={syncCatalog}>
          {vi ? 'Đồng bộ catalog từ sàn' : 'Sync catalog from marketplaces'}
        </Button>
      </div>
      <PanelError message={error} />
      {pending.length > 0 ? (
        <div className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning">
          {vi
            ? `${pending.length} SKU sàn chưa nối SKU nội bộ.`
            : `${pending.length} seller SKUs are not mapped to an internal SKU.`}
        </div>
      ) : null}
      {filtered.length > 0 ? (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{vi ? 'Sàn' : 'Platform'}</TableHead>
            <TableHead>SKU sàn</TableHead>
            <TableHead>Shop</TableHead>
            <TableHead>{vi ? 'Nối vào' : 'Map to'}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((row) => {
            const key = `${row.platform}|${row.shop_id}|${row.seller_sku}`
            return (
              <TableRow key={key}>
                <TableCell className="text-xs text-ink">{sellerPlatformLabel(row.platform)}</TableCell>
                <TableCell className="font-medium text-ink">{row.seller_sku}</TableCell>
                <TableCell className="text-xs text-ink-muted">{row.shop_id}</TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    <Select
                      aria-label={`${vi ? 'SKU nội bộ cho' : 'Internal SKU for'} ${row.seller_sku}`}
                      placeholder={vi ? 'Chọn SKU nội bộ' : 'Internal SKU'}
                      className="min-w-48"
                      value={targetByKey[key] ?? ''}
                      onChange={(value) => setTargetByKey((prev) => ({ ...prev, [key]: value }))}
                      options={masters.map((sku) => ({ value: sku.masterSku, label: sku.masterSku }))}
                    />
                    <Button
                      disabled={!targetByKey[key]}
                      onClick={() => {
                        const target = targetByKey[key]
                        if (!target) return
                        void createSkuMapping(target, {
                          platform: row.platform,
                          shop_id: row.shop_id,
                          seller_sku: row.seller_sku,
                        })
                          .then(async () => {
                            await reload()
                            onNotice(vi ? `Đã nối ${row.seller_sku}.` : `Mapped ${row.seller_sku}.`)
                          })
                          .catch((err: unknown) => setError(formatApiError(err)))
                      }}
                    >
                      {vi ? 'Nối' : 'Map'}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      ) : null}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setBusy(true)
          void reload()
            .catch((err: unknown) => setError(formatApiError(err)))
            .finally(() => setBusy(false))
        }}
      >
        <Select
          aria-label={vi ? 'Lọc theo hồ sơ' : 'Filter by profile'}
          className="w-44"
          wrapperClassName="w-44"
          value={profileStatus}
          onChange={(value) => {
            setProfileStatus(value === 'needs_measurement' || value === 'ready' ? value : '')
          }}
          options={[
            { value: '', label: vi ? 'Mọi hồ sơ' : 'All profiles' },
            { value: 'needs_measurement', label: vi ? 'Chưa đo' : 'Needs measurement' },
            { value: 'ready', label: vi ? 'Đã xác nhận' : 'Ready' },
          ]}
        />
        <Checkbox
          label={vi ? 'Hiện cả SKU ngừng dùng' : 'Include retired SKUs'}
          checked={includeRetired}
          onChange={(e) => setIncludeRetired(e.target.checked)}
        />
        <Button type="submit" variant="secondary" disabled={busy}>
          {vi ? 'Lọc catalog' : 'Filter catalog'}
        </Button>
      </form>
      <p className="text-xs text-ink-muted">
        {vi
          ? 'Hồ sơ đóng gói. Số đo kho xác nhận mới dùng được khi đóng gói. Số sàn chỉ để tham khảo.'
          : 'Packaging profiles. Only warehouse-confirmed sizes are used when packing.'}
      </p>
      <div className="grid w-full grid-cols-[max-content_1fr_max-content_1fr_max-content_1fr_max-content_1fr_max-content] overflow-x-auto">
        <div className="col-span-full grid grid-cols-subgrid items-center border-b border-line bg-surface-alt text-xs font-medium whitespace-nowrap text-ink-muted">
          <div className="flex h-9 items-center px-4">SKU</div>
          <div className="min-w-6" />
          <div className="flex h-9 items-center px-4">{vi ? 'Hồ sơ' : 'Profile'}</div>
          <div className="min-w-6" />
          <div className="flex h-9 items-center px-4">{vi ? 'Kích thước' : 'Size'}</div>
          <div className="min-w-6" />
          <div className="flex h-9 items-center px-4">{vi ? 'Cân nặng' : 'Weight'}</div>
          <div className="min-w-6" />
          <div className="h-9 px-4" />
        </div>
        {visibleProducts.length === 0 ? (
          <div className="col-span-full px-4 py-3 text-xs text-ink-muted">
            {vi ? 'Không có SKU catalog khớp.' : 'No matching catalog SKUs.'}
          </div>
        ) : null}
        {visibleProducts.map((row) => (
          <div
            key={row.id}
            className="col-span-full grid grid-cols-subgrid items-center border-b border-line whitespace-nowrap hover:bg-surface-alt"
          >
            <div className="flex h-11 items-center px-4 font-medium text-ink">
              <span className="inline-flex items-center gap-1">
                {row.sellerSku}
                {marketplaceOffSale(row.marketplaceStatus) ? (
                  <span className="rounded bg-warning/15 px-1.5 py-0.5 text-xs text-ink">
                    {vi ? 'Sàn ngừng bán' : 'Off sale'}
                  </span>
                ) : null}
                {row.retired ? (
                  <span className="rounded bg-surface-alt px-1.5 py-0.5 text-xs text-ink-muted">
                    {vi ? 'Ngừng dùng' : 'Retired'}
                  </span>
                ) : null}
              </span>
            </div>
            <div className="min-w-6" />
            <div className="flex h-11 items-center px-4">
              <Badge tone={row.packagingProfileStatus === 'ready' ? 'primary' : 'warning'}>
                {row.packagingProfileStatus === 'ready'
                  ? vi
                    ? 'Đã đo'
                    : 'Ready'
                  : vi
                    ? 'Chưa đo'
                    : 'Needs measure'}
              </Badge>
            </div>
            <div className="min-w-6" />
            <div className="flex h-11 items-center px-4 text-xs text-ink">
              {row.lengthCm == null
                ? vi
                  ? 'Chưa có kích thước'
                  : 'No size'
                : formatDimsCm(row.lengthCm, row.widthCm ?? 0, row.heightCm ?? 0)}
            </div>
            <div className="min-w-6" />
            <div className="flex h-11 items-center px-4 text-ink">
              {row.weightKg != null ? formatKg(row.weightKg) : '—'}
            </div>
            <div className="min-w-6" />
            <div className="flex h-11 items-center gap-8 px-4">
                  <Button variant="link" size="sm" onClick={() => setDetailId(row.id)}>
                    {vi ? 'Chi tiết' : 'Details'}
                  </Button>
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => setMeasuringId((current) => (current === row.id ? null : row.id))}
                  >
                    {vi ? 'Xác nhận số đo' : 'Confirm size'}
                  </Button>
                  {row.retired ? (
                    <Button
                      variant="link"
                      size="sm"
                      onClick={() => {
                        setBusy(true)
                        setError(null)
                        void retireProductMaster(row.id, false)
                          .then(() => reload())
                          .then(() => onNotice(vi ? 'Đã dùng lại SKU.' : 'SKU restored.'))
                          .catch((err: unknown) => setError(formatApiError(err)))
                          .finally(() => setBusy(false))
                      }}
                    >
                      {vi ? 'Dùng lại' : 'Restore'}
                    </Button>
                  ) : (
                    <Button
                      variant="link"
                      size="sm"
                      className="text-danger"
                      onClick={async () => {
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
                          .then(() => reload())
                          .then(() => onNotice(vi ? 'Đã ngừng dùng SKU.' : 'SKU retired.'))
                          .catch((err: unknown) => setError(formatApiError(err)))
                          .finally(() => setBusy(false))
                      }}
                    >
                      {vi ? 'Ngừng dùng' : 'Retire'}
                    </Button>
                  )}
            </div>
          </div>
        ))}
      </div>
      {measuringId ? (
        <PackagingProfileForm
          key={measuringId}
          vi={vi}
          row={products.find((row) => row.id === measuringId) ?? null}
          busy={busy}
          unusual={unusual}
          onSave={async (input) => {
            setBusy(true)
            setError(null)
            setUnusual([])
            try {
              let saved: ProductMasterRow
              try {
                saved = await confirmPackagingProfile(measuringId, input)
              } catch (err: unknown) {
                if (getApiErrorCode(err) !== 'PM_UNUSUAL_MEASUREMENT') throw err
                const exceeded = err instanceof ApiError ? err.details?.exceeded : null
                setUnusual(Array.isArray(exceeded) ? exceeded.filter((f): f is string => typeof f === 'string') : [])
                const ok = await confirm({
                  title: vi ? 'Số đo bất thường' : 'Unusual measurement',
                  message: formatApiError(err).replace(/\s*Nếu đúng, gửi lại.*$/, ''),
                  confirmLabel: vi ? 'Đúng, lưu' : 'Correct, save',
                  cancelLabel: vi ? 'Sửa lại' : 'Fix it',
                })
                if (!ok) return null
                setUnusual([])
                saved = await confirmPackagingProfile(measuringId, { ...input, confirm_unusual_size: true })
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
          platforms={(retiring.platforms ?? []).map((p) => ({ id: p.id, name: PLATFORM_NAMES[p.platform] ?? p.platform }))}
          onClose={() => setRetiring(null)}
          onConfirm={(only) => {
            const row = retiring
            setRetiring(null)
            setBusy(true)
            setError(null)
            void retireProductMaster(only?.id ?? row.id, true, only !== null)
              .then(() => reload())
              .then(() =>
                onNotice(
                  only
                    ? vi ? `Đã ngừng dùng SKU ở ${only.name}.` : `Retired on ${only.name}.`
                    : vi ? 'Đã ngừng dùng SKU.' : 'SKU retired.',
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
}: {
  vi: boolean
  onNotice: (message: string) => void
}) {
  const [notMapped, setNotMapped] = useState<UnpooledStockRow[]>([])
  const [mappedNotSynced, setMappedNotSynced] = useState<UnpooledStockRow[]>([])
  const [shopId, setShopId] = useState('')
  const [sellerSku, setSellerSku] = useState('')
  const [availability, setAvailability] = useState<StockAvailability | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function reload() {
    const report = await listUnpooledStock()
    setNotMapped(report.notMapped)
    setMappedNotSynced(report.mappedNotSynced)
  }

  useEffect(() => {
    let cancelled = false
    void listUnpooledStock()
      .then((report) => {
        if (cancelled) return
        setNotMapped(report.notMapped)
        setMappedNotSynced(report.mappedNotSynced)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={busy}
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
      <StockTable vi={vi} title={vi ? 'Chưa nối' : 'Not mapped'} rows={notMapped} />
      <StockTable
        vi={vi}
        title={vi ? 'Đã nối, chưa đồng bộ tồn' : 'Mapped, stock not synced'}
        rows={mappedNotSynced}
      />
      <form
        className="grid gap-2 rounded-lg border border-line bg-surface-alt p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          void lookupStockAvailability({
            platform: 'lazada',
            shop_id: shopId.trim(),
            seller_sku: sellerSku.trim(),
          })
            .then(setAvailability)
            .catch((err: unknown) => setError(formatApiError(err)))
        }}
      >
        <p className="text-xs font-medium text-ink sm:col-span-3">
          {vi ? 'Tra tồn khả dụng' : 'Available stock'}
        </p>
        <Input placeholder="shop_id" value={shopId} onChange={(e) => setShopId(e.target.value)} />
        <Input placeholder="seller SKU" value={sellerSku} onChange={(e) => setSellerSku(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={!shopId.trim() || !sellerSku.trim()}>
          {vi ? 'Tra' : 'Look up'}
        </Button>
        {availability ? (
          <p className="text-sm text-ink sm:col-span-3">
            {vi ? 'Tồn thực' : 'On hand'} {availability.onHand} · {vi ? 'Đã giữ' : 'Reserved'}{' '}
            {availability.reserved} · {vi ? 'Khả dụng' : 'Available'} {availability.available}
            {availability.masterSku ? ` · ${availability.masterSku}` : ''}
          </p>
        ) : null}
      </form>
    </div>
  )
}

function StockTable({
  vi,
  title,
  rows,
}: {
  vi: boolean
  title: string
  rows: UnpooledStockRow[]
}) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-ink">
        {title} ({rows.length})
      </p>
      {rows.length === 0 ? (
        <p className="text-xs text-ink-muted">{vi ? 'Không có dòng nào.' : 'None.'}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>SKU</TableHead>
              <TableHead>Shop</TableHead>
              <TableHead>{vi ? 'Tồn' : 'Qty'}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.assignmentId || `${row.sellerSku}-${row.binLocationId}`}>
                <TableCell className="font-medium text-ink">{row.sellerSku}</TableCell>
                <TableCell className="text-xs">{row.shopId}</TableCell>
                <TableCell>{row.quantityOnHand}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
