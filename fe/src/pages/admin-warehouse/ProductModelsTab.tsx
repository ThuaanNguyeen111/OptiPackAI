import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Archive, ArchiveRestore, FileUp, MoreHorizontal, Plus, Shapes, Sparkles, TriangleAlert } from 'lucide-react'
import {
  bulkAssignModel,
  createPrimitiveModel,
  draftModelFromPrompt,
  getProductModel,
  restoreModelVersion,
  listProductModels,
  replaceProductModelFile,
  setProductModelStatus,
  setSkuModel,
  uploadProductModel,
  type BulkAssignResult,
  type CreditType,
  type MaterialModelKind,
  type ProductModelDetail,
  type ModelHistoryEntry,
  type ModelPromptDraft,
  type PrimitiveParams,
  type ProductModelKind,
  type ProductModelRow,
} from '../../api/product-models.api'
import { listCushionMaterials } from '../../api/packaging-catalog.api'
import { listProductMaster } from '../../api/catalog.api'
import {
  listPackagingMaterials,
  listPackagingModelMap,
  setPackagingMaterialModel,
  type PackagingMaterialStock,
} from '../../api/packaging-materials.api'
import { resetPackagingModels } from '../../components/packing/use-packaging-models'
import { ModelPreview } from '../../components/packing/ModelPicker'
import { CARTON_FRAME, MAILER_MODEL, MATERIAL_MODELS, PRODUCT_CATEGORY_KEYS, categoryLabel } from '../../components/packing/product-models'
import {
  CLOSURES_BY_SHAPE,
  PRIMITIVE_FINISHES,
  type PrimitiveClosure,
  type PrimitiveFinish,
  type PrimitiveSpec,
} from '../../components/packing/scene/primitives'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/DropdownMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/Table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/Tabs'
import { useConfirm } from '../../components/ui/use-confirm'
import { useAuth } from '../../context/use-auth'
import { cn } from '../../lib/cn'
import { UserRole } from '../../types/auth'

/** Khớp PRIMITIVE_PARAM_RANGES ở BE (product-models/primitive-params.ts). */
const PARAM_RANGES: Record<PrimitiveSpec['shape'], { key: keyof PrimitiveParams; vi: string; min: number; max: number; def: number }[]> = {
  box: [{ key: 'corner_radius_pct', vi: 'Bo góc', min: 0, max: 20, def: 0 }],
  cylinder: [{ key: 'cap_height_pct', vi: 'Cao nắp', min: 0, max: 30, def: 0 }],
  bottle: [
    { key: 'shoulder_pct', vi: 'Cao vai', min: 5, max: 30, def: 15 },
    { key: 'neck_height_pct', vi: 'Cao cổ', min: 5, max: 40, def: 20 },
    { key: 'neck_diameter_pct', vi: 'Rộng cổ', min: 15, max: 80, def: 40 },
    { key: 'cap_height_pct', vi: 'Cao nắp', min: 0, max: 35, def: 8 },
  ],
  tube: [
    { key: 'cap_height_pct', vi: 'Cao nắp', min: 5, max: 25, def: 12 },
    { key: 'crimp_pct', vi: 'Mép dán', min: 5, max: 15, def: 8 },
  ],
}

const FINISH_LABEL: Record<PrimitiveFinish, string> = {
  matte: 'Nhựa nhám',
  satin: 'Nhựa mờ bóng',
  gloss: 'Nhựa bóng',
  glass: 'Thuỷ tinh trong',
  frosted_glass: 'Thuỷ tinh mờ',
  metal: 'Kim loại',
}
const CLOSURE_LABEL: Record<PrimitiveClosure, string> = {
  screw: 'Nắp vặn',
  flip: 'Nắp bật',
  pump: 'Vòi bơm',
  dropper: 'Ống nhỏ giọt',
  spray: 'Vòi xịt',
}
const SHAPE_LABEL: Record<PrimitiveSpec['shape'], string> = { box: 'Hộp', cylinder: 'Hũ / lon (trụ)', bottle: 'Chai', tube: 'Tuýp' }
const PREVIEW_DIMS: Record<PrimitiveSpec['shape'], [number, number, number]> = {
  box: [20, 15, 8],
  cylinder: [8, 8, 10],
  bottle: [6, 6, 20],
  tube: [5, 3, 18],
}
function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

type PrimitiveInitial = Pick<Extract<ModelPromptDraft, { type: 'primitive' }>, 'name' | 'shape' | 'params' | 'body_color' | 'cap_color' | 'finish' | 'closure'>

function PrimitiveForm({
  vi,
  onCreated,
  initial,
}: {
  vi: boolean
  onCreated: (m: ProductModelRow) => void
  initial?: PrimitiveInitial
}): ReactNode {
  const [name, setName] = useState(initial?.name ?? '')
  const [shape, setShape] = useState<PrimitiveSpec['shape']>(initial?.shape ?? 'bottle')
  const [params, setParams] = useState<PrimitiveParams>(initial?.params ?? {})
  // eslint-disable-next-line no-restricted-syntax -- màu mặc định của ô chọn màu (dữ liệu)
  const [body, setBody] = useState(initial?.body_color ?? '#e2e8f0')
  // eslint-disable-next-line no-restricted-syntax -- màu mặc định của ô chọn màu (dữ liệu)
  const [cap, setCap] = useState(initial?.cap_color ?? '#334155')
  const [finish, setFinish] = useState<PrimitiveFinish>(initial?.finish ?? 'satin')
  const closures = CLOSURES_BY_SHAPE[shape]
  const [closurePick, setClosure] = useState<PrimitiveClosure | null>(initial?.closure ?? null)
  const closure = closurePick && closures.includes(closurePick) ? closurePick : (closures[0] ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ranges = PARAM_RANGES[shape]
  const value = (k: keyof PrimitiveParams, def: number): number => params[k] ?? def
  const preview = useMemo<ProductModelRow>(() => {
    const spec: PrimitiveSpec = {
      shape,
      corner_radius_pct: null,
      cap_height_pct: null,
      shoulder_pct: null,
      neck_height_pct: null,
      neck_diameter_pct: null,
      crimp_pct: null,
      body_color: body,
      cap_color: cap,
      finish,
      closure,
    }
    for (const r of ranges) spec[r.key] = params[r.key] ?? r.def
    return {
      id: `draft-${JSON.stringify(spec)}`,
      name,
      source: 'primitive',
      sourceLabel: '',
      kind: 'rigid',
      categoryKey: null,
      version: 1,
      status: 'active',
      hasFoldRig: false,
      bboxM: null,
      credit: null,
      usageCount: 0,
      usedFor: 'product',
      materialKind: null,
      materialCount: 0,
      snapshot: { id: 'draft', version: 1, source: 'primitive', kind: 'rigid', url: null, primitive: spec },
    }
  }, [shape, params, body, cap, ranges, name, finish, closure])

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (name.trim().length < 2) return
    setBusy(true)
    setError(null)
    try {
      const picked: PrimitiveParams = {}
      for (const r of ranges) picked[r.key] = value(r.key, r.def)
      onCreated(await createPrimitiveModel({ name: name.trim(), shape, params: picked, body_color: body, cap_color: cap, finish, closure }))
      setName('')
    } catch (e: unknown) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="grid gap-2 sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      <div className="space-y-2">
        <Input
          label={vi ? 'Tên mô hình' : 'Name'}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Chai serum cổ hẹp"
        />
        <Select
          label={vi ? 'Dáng' : 'Shape'}
          value={shape}
          onChange={(v) => {
            setShape(v as PrimitiveSpec['shape'])
            setParams({})
          }}
          options={(Object.keys(SHAPE_LABEL) as PrimitiveSpec['shape'][]).map((s) => ({ value: s, label: SHAPE_LABEL[s] }))}
        />
        <div className="grid grid-cols-2 gap-2">
          <Select
            label={vi ? 'Chất liệu' : 'Finish'}
            value={finish}
            onChange={(v) => setFinish(v as PrimitiveFinish)}
            options={PRIMITIVE_FINISHES.map((f) => ({ value: f, label: FINISH_LABEL[f] }))}
          />
          {closures.length > 1 ? (
            <Select
              label={vi ? 'Kiểu nắp' : 'Closure'}
              value={closure ?? ''}
              onChange={(v) => setClosure(v as PrimitiveClosure)}
              options={closures.map((c) => ({ value: c, label: CLOSURE_LABEL[c] }))}
            />
          ) : null}
        </div>
        {ranges.map((r) => (
          <label key={r.key} className="block space-y-1 text-xs text-ink-muted">
            {r.vi}: {value(r.key, r.def)}% ({r.min}–{r.max})
            {/* eslint-disable-next-line no-restricted-syntax -- ô trượt: components/ui chưa có Slider */}
            <input
              type="range"
              className="w-full accent-primary"
              min={r.min}
              max={r.max}
              value={value(r.key, r.def)}
              onChange={(e) => setParams((p) => ({ ...p, [r.key]: Number(e.target.value) }))}
            />
          </label>
        ))}
        <div className="flex gap-3">
          <Input type="color" label={vi ? 'Màu thân' : 'Body'} className="w-14 p-1" value={body} onChange={(e) => setBody(e.target.value)} />
          {shape !== 'box' ? (
            <Input type="color" label={vi ? 'Màu nắp' : 'Cap'} className="w-14 p-1" value={cap} onChange={(e) => setCap(e.target.value)} />
          ) : null}
        </div>
        <Button type="submit" loading={busy} disabled={name.trim().length < 2}>
          {vi ? 'Tạo mô hình' : 'Create model'}
        </Button>
        {error ? <p className="text-xs text-danger">{error}</p> : null}
      </div>
      <div className="space-y-1">
        <ModelPreview model={preview} dimsCm={PREVIEW_DIMS[shape]} className="h-72" />
        <p className="text-xs text-ink-muted">
          {vi ? 'Xem trước với số đo mẫu — khi gắn cho SKU, hình giãn theo số đo của SKU.' : 'Sample size — stretched to each SKU’s size.'}
        </p>
      </div>
    </form>
  )
}

/**
 * Gõ mô tả ("đầm suông dài", "chai serum cổ hẹp") → AI chọn khung trong thư viện hoặc đặt sẵn thông số hình cơ bản.
 * Khung chỉ là dáng; khi gắn cho SKU, hình giãn theo số đo của SKU đó.
 */
function PromptForm({
  vi,
  onCreated,
  onUseModel,
  onManual,
}: {
  vi: boolean
  onCreated: (m: ProductModelRow) => void
  onUseModel: (m: ProductModelRow) => void
  onManual: () => void
}): ReactNode {
  const [prompt, setPrompt] = useState('')
  const [draft, setDraft] = useState<ModelPromptDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = prompt.trim().length >= 2

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    setDraft(null)
    try {
      setDraft(await draftModelFromPrompt(prompt.trim()))
    } catch (e: unknown) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void submit(e)}>
        <Input
          label={vi ? 'Mô tả sản phẩm' : 'Describe the product'}
          wrapperClassName="min-w-64 flex-1"
          value={prompt}
          maxLength={300}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={vi ? 'VD: đầm suông dài tay, chai serum cổ hẹp, hộp kính…' : 'e.g. long shift dress, slim serum bottle…'}
        />
        <Button type="submit" loading={busy} disabled={!ready} icon={<Sparkles />}>
          {vi ? 'Dựng khung' : 'Build frame'}
        </Button>
      </form>
      {error ? (
        <p className="text-xs text-danger">
          {error}{' '}
          <Button variant="link" className="text-xs" onClick={onManual}>
            {vi ? 'Mở form dựng hình cơ bản' : 'Open basic shape form'}
          </Button>
        </p>
      ) : null}
      {draft ? (
        <div className="space-y-2">
          <p className="text-xs text-ink-muted">
            <span className="font-medium text-ink">
              {draft.type === 'library'
                ? vi
                  ? `Khung có sẵn: ${draft.model.name}`
                  : `Library frame: ${draft.model.name}`
                : vi
                  ? `Hình cơ bản: ${SHAPE_LABEL[draft.shape]}`
                  : `Basic shape: ${draft.shape}`}
            </span>
            {draft.reason ? ` — ${draft.reason}` : null}
          </p>
          {draft.type === 'library' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs text-ink-muted">
                  {vi
                    ? 'Dùng khung này cho SKU: chọn rồi gắn ở cột bên phải (hoặc trong hồ sơ đóng gói của SKU). Hình tự giãn theo số đo từng SKU.'
                    : 'Use this frame, then assign it to SKUs — it stretches to each SKU’s size.'}
                </p>
                <Button onClick={() => onUseModel(draft.model)}>
                  {vi ? 'Dùng khung này' : 'Use this frame'}
                </Button>
              </div>
              <ModelPreview model={draft.model} dimsCm={[0, 0, 0]} className="h-72" />
            </div>
          ) : (
            <PrimitiveForm key={JSON.stringify(draft)} vi={vi} onCreated={onCreated} initial={draft} />
          )}
        </div>
      ) : null}
    </div>
  )
}

function UploadForm({
  vi,
  forMaterial = false,
  onCreated,
}: {
  vi: boolean
  /** Mô hình cho vật tư đóng gói (thùng, túi niêm phong, chống sốc). */
  forMaterial?: boolean
  onCreated: (m: ProductModelRow) => void
}): ReactNode {
  const [materialKind, setMaterialKind] = useState<MaterialModelKind>('box')
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<ProductModelKind>('rigid')
  const [creditType, setCreditType] = useState<CreditType>('self_made')
  const [creditUrl, setCreditUrl] = useState('')
  const [license, setLicense] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const needsSource = creditType === 'external'

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!file || name.trim().length < 2 || (needsSource && (!creditUrl.trim() || !license.trim()))) return
    setBusy(true)
    setError(null)
    try {
      onCreated(
        await uploadProductModel({
          file,
          name: name.trim(),
          kind,
          credit: { type: creditType, url: creditUrl.trim() || null, license: license.trim() || null },
          materialKind: forMaterial ? materialKind : undefined,
        }),
      )
      setFile(null)
      setName('')
    } catch (e: unknown) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => void submit(e)}>
      <label className="space-y-1 text-sm font-medium text-ink sm:col-span-3">
        {vi ? 'File GLB (glTF 2.0, ≤ 10 MB, đơn vị mét)' : 'GLB file (glTF 2.0, ≤ 10 MB, meters)'}
        <input type="file" accept=".glb,model/gltf-binary" className="block text-xs font-normal text-ink-muted" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <Input label={vi ? 'Tên mô hình' : 'Name'} value={name} onChange={(e) => setName(e.target.value)} />
      {forMaterial ? (
        <Select
          label={vi ? 'Loại vật tư' : 'Material kind'}
          value={materialKind}
          onChange={(v) => setMaterialKind(v as MaterialModelKind)}
          options={(['box', 'mailer', 'cushioning'] as const).map((k) => ({ value: k, label: vi ? MATERIAL_KIND_LABEL[k] : MATERIAL_KIND_LABEL_EN[k] }))}
        />
      ) : (
        <Select
          label={vi ? 'Loại' : 'Kind'}
          value={kind}
          onChange={(v) => setKind(v === 'garment' ? 'garment' : 'rigid')}
          options={[
            { value: 'rigid', label: vi ? 'Hàng cứng' : 'Rigid' },
            { value: 'garment', label: vi ? 'Quần áo (có xương gập, hoặc trải phẳng để tự tạo bước gập)' : 'Garment (fold rig, or laid flat for auto fold)' },
          ]}
        />
      )}
      <Select
        label={vi ? 'Nguồn' : 'Source'}
        value={creditType}
        onChange={(v) => setCreditType(v as CreditType)}
        options={[
          { value: 'self_made', label: vi ? 'Tự dựng' : 'Self-made' },
          { value: 'supplier', label: vi ? 'Nhà cung cấp gửi' : 'Supplier' },
          { value: 'external', label: vi ? 'Tải từ nguồn ngoài' : 'External' },
        ]}
      />
      {needsSource ? (
        <>
          <Input
            label={vi ? 'Link nguồn' : 'Source URL'}
            wrapperClassName="sm:col-span-2"
            value={creditUrl}
            onChange={(e) => setCreditUrl(e.target.value)}
            placeholder="https://…"
          />
          <Input label={vi ? 'Giấy phép' : 'License'} value={license} onChange={(e) => setLicense(e.target.value)} placeholder="CC-BY-4.0" />
        </>
      ) : null}
      <div className="sm:col-span-3">
        <Button type="submit" loading={busy} disabled={!file || name.trim().length < 2}>
          {vi ? 'Tải lên' : 'Upload'}
        </Button>
        {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}
      </div>
    </form>
  )
}

/** Đợt 2 — lịch sử phiên bản: bấm một bản cũ để xem lại hình (file cũ không bị xoá khi thay). */
function HistoryList({
  vi,
  history,
  viewing,
  onView,
  onRestore,
}: {
  vi: boolean
  history: ModelHistoryEntry[]
  viewing: number | null
  onView: (version: number | null) => void
  /** Chỉ Admin; không truyền = ẩn nút. */
  onRestore?: (version: number) => void
}): ReactNode {
  if (history.length === 0) return <p className="text-xs text-ink-muted">{vi ? 'Chưa có bản cũ.' : 'No earlier versions.'}</p>
  return (
    <ul className="space-y-1 text-xs">
      {history.map((h) => (
        <li key={h.version}>
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={viewing === h.version}
            className={`w-full justify-start text-xs ${viewing === h.version ? 'bg-surface-alt text-ink' : ''}`}
            onClick={() => onView(viewing === h.version ? null : h.version)}
          >
            v{h.version} · {vi ? 'thay lúc' : 'replaced'} {new Date(h.replacedAt).toLocaleString(vi ? 'vi-VN' : 'en-US')}
          </Button>
          {onRestore && viewing === h.version ? (
            <Button variant="link" className="ml-2 mt-1 text-xs" onClick={() => onRestore(h.version)}>
              {vi ? 'Khôi phục bản này' : 'Restore this version'}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * Đợt 2 — Admin gắn mô hình đang chọn cho mọi SKU khớp bộ lọc. Luôn đếm thử trước, rồi mới ghi.
 * SKU khác loại với mô hình bị bỏ qua (cùng luật với gắn lẻ).
 */
function BulkAssignForm({
  vi,
  model,
  models,
  onDone,
}: {
  vi: boolean
  model: ProductModelRow
  models: ProductModelRow[]
  onDone: (message: string) => void
}): ReactNode {
  const [category, setCategory] = useState('')
  const [fromModel, setFromModel] = useState('')
  const [sku, setSku] = useState('')
  const [preview, setPreview] = useState<BulkAssignResult | null>(null)
  const { confirm, confirmDialog } = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const filter = { product_category: category || undefined, from_model_id: fromModel || undefined, q: sku.trim() || undefined }
  const hasFilter = Boolean(filter.product_category || filter.from_model_id || filter.q)

  async function run(dryRun: boolean): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const r = await bulkAssignModel(model.id, { ...filter, dry_run: dryRun })
      if (dryRun) {
        setPreview(r)
      } else {
        setPreview(null)
        onDone(vi ? `Đã gắn "${model.name}" cho ${String(r.assigned)} SKU.` : `Assigned to ${String(r.assigned)} SKUs.`)
      }
    } catch (e: unknown) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 rounded-md border border-line p-2">
      <p className="text-xs font-medium text-ink">{vi ? 'Gắn hàng loạt cho SKU' : 'Bulk assign to SKUs'}</p>
      <Select
        label={vi ? 'Loại sản phẩm' : 'Category'}
        value={category}
        onChange={(v) => {
          setCategory(v)
          setPreview(null)
        }}
        options={[
          { value: '', label: vi ? 'Mọi loại' : 'Any' },
          ...PRODUCT_CATEGORY_KEYS.map((c) => ({ value: c, label: categoryLabel(c, vi) })),
        ]}
      />
      <Select
        label={vi ? 'Đang dùng mô hình' : 'Currently using'}
        value={fromModel}
        onChange={(v) => {
          setFromModel(v)
          setPreview(null)
        }}
        options={[
          { value: '', label: vi ? 'Bất kỳ' : 'Any' },
          ...models.filter((m) => m.id !== model.id).map((m) => ({ value: m.id, label: m.name })),
        ]}
      />
      <Input
        label={vi ? 'Mã SKU chứa' : 'SKU contains'}
        value={sku}
        onChange={(e) => {
          setSku(e.target.value)
          setPreview(null)
        }}
      />
      {preview ? (
        <div className="space-y-1 text-xs text-ink">
          <p>
            {vi
              ? `Khớp ${String(preview.matched)} SKU: sẽ gắn ${String(preview.assigned)}, đã dùng sẵn ${String(preview.alreadyUsing)}.`
              : `${String(preview.matched)} matched: ${String(preview.assigned)} to assign, ${String(preview.alreadyUsing)} already using.`}
          </p>
          {preview.skipped.map((s) => (
            <p key={s.productCategory ?? 'none'} className="text-warning">
              {vi ? 'Bỏ qua' : 'Skipped'} {s.count} · {categoryLabel(s.productCategory, vi)}: {s.reason}
            </p>
          ))}
        </div>
      ) : null}
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={busy || !hasFilter} onClick={() => void run(true)}>
          {vi ? 'Đếm thử' : 'Preview'}
        </Button>
        <Button
          size="sm"
          loading={busy}
          disabled={!preview || preview.assigned === 0}
          onClick={() => {
            const msg = vi
              ? `Gắn "${model.name}" cho ${String(preview?.assigned ?? 0)} SKU? Kế hoạch đã lưu giữ hình cũ.`
              : `Assign to ${String(preview?.assigned ?? 0)} SKUs?`
            void confirm({ title: vi ? 'Gắn mô hình hàng loạt' : 'Bulk assign', message: msg, confirmLabel: vi ? 'Đồng ý' : 'Confirm', cancelLabel: vi ? 'Huỷ' : 'Cancel' }).then((ok) => {
              if (ok) void run(false)
            })
          }}
        >
          {vi ? 'Gắn' : 'Assign'}
        </Button>
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {confirmDialog}
    </div>
  )
}

/** Nút mở hộp chọn file ẩn (thay cho <label> bọc input file). */
function FilePickButton({ label, accept, onFile, children }: { label: string; accept: string; onFile: (f: File) => void; children: ReactNode }): ReactNode {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button variant="secondary" icon={<FileUp />} aria-label={label} onClick={() => input.current?.click()}>
        {children}
      </Button>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onFile(f)
        }}
      />
    </>
  )
}

type Library = 'product' | 'material'
type CreateMode = 'prompt' | 'primitive' | 'upload'
type Group = { key: string; title: string; items: ProductModelRow[] }

const MATERIAL_KIND_LABEL: Record<MaterialModelKind, string> = { box: 'Thùng carton', mailer: 'Túi niêm phong', cushioning: 'Vật liệu chống sốc' }
const MATERIAL_KIND_LABEL_EN: Record<MaterialModelKind, string> = { box: 'Cartons', mailer: 'Mailers', cushioning: 'Cushioning' }

/** "Hình đại diện" dựng từ kích thước: SKU chưa gắn mô hình riêng rơi vào đây. */
const isPlaceholder = (m: ProductModelRow) => m.source === 'primitive' && /^Hình đại diện/.test(m.sourceLabel)
/** Bỏ hậu tố "(theo loại)" — nhóm và nhãn nguồn đã nói điều đó. */
const displayName = (m: ProductModelRow) => m.name.replace(/\s*\(theo loại\)\s*$/i, '')

function groupRows(rows: ProductModelRow[], library: Library, vi: boolean): Group[] {
  if (library === 'material') {
    return (['box', 'mailer', 'cushioning'] as const).map((k) => ({
      key: k,
      title: vi ? MATERIAL_KIND_LABEL[k] : MATERIAL_KIND_LABEL_EN[k],
      items: rows.filter((m) => m.materialKind === k),
    }))
  }
  const rest = rows.filter((m) => !isPlaceholder(m))
  return [
    { key: 'garment', title: vi ? 'Quần áo' : 'Garments', items: rest.filter((m) => m.kind === 'garment') },
    { key: 'rigid', title: vi ? 'Hàng cứng' : 'Rigid goods', items: rest.filter((m) => m.kind !== 'garment') },
  ]
}

function usageLine(m: ProductModelRow, vi: boolean): string {
  if (m.usedFor === 'material') {
    const n = m.materialCount ?? 0
    return n === 0 ? (vi ? 'chưa gắn mã nào' : 'unused') : vi ? `${String(n)} mã vật tư` : `${String(n)} codes`
  }
  const n = m.usageCount ?? 0
  return n === 0 ? (vi ? 'chưa SKU nào dùng' : 'unused') : `${n.toLocaleString(vi ? 'vi-VN' : 'en-US')} SKU`
}

/** Khung có sẵn (file GLB đi kèm FE): mã vật tư chưa gắn mô hình riêng thì dùng khung theo loại. */
type BuiltinFrame = {
  key: string
  kind: MaterialModelKind
  name: string
  note: string
  url: string
  /** Mã đang dùng khung này. */
  codes: PackagingMaterialStock[]
  /** Mã cùng loại vật tư đang gắn mô hình riêng — "Thêm mã" đưa về khung này. */
  attachable: PackagingMaterialStock[]
}

const CUSHION_FRAME_NAME: Record<string, string> = {
  bubble_wrap: 'Xốp hơi',
  air_pillow: 'Gối hơi',
  fragile_tape: 'Tem dễ vỡ',
  foam_corner: 'Góc xốp',
  corrugated_divider: 'Vách ngăn carton',
  kraft_paper: 'Giấy kraft vò',
  tissue_paper: 'Giấy lót',
}

function builtinFrames(materials: PackagingMaterialStock[], overridden: Set<string>, cushionType: Map<string, string>): BuiltinFrame[] {
  const split = (match: (m: PackagingMaterialStock) => boolean) => ({
    codes: materials.filter((m) => match(m) && !overridden.has(m.code)),
    attachable: materials.filter((m) => match(m) && overridden.has(m.code)),
  })
  const frames: BuiltinFrame[] = [
    {
      key: 'builtin:box',
      kind: 'box',
      name: 'Thùng carton 4 nắp',
      note: 'FEFCO 0201, gập 4 nắp; co giãn theo kích thước ngoài từng mã.',
      url: CARTON_FRAME,
      ...split((m) => m.kind === 'box'),
    },
    {
      key: 'builtin:mailer',
      kind: 'mailer',
      name: 'Túi niêm phong',
      note: 'Trải phẳng → phồng → dán nắp → dán tem; co giãn theo kích thước từng mã.',
      url: MAILER_MODEL,
      ...split((m) => m.kind === 'mailer'),
    },
  ]
  // Chống sốc: khung theo loại vật liệu (xốp hơi, gối hơi…) — chỉ nhận mã cùng loại vật liệu.
  for (const [type, url] of Object.entries(MATERIAL_MODELS)) {
    frames.push({
      key: `builtin:${type}`,
      kind: 'cushioning',
      name: CUSHION_FRAME_NAME[type] ?? type,
      note: 'Hình chèn trong thùng ở hướng dẫn đóng gói.',
      url,
      ...split((m) => m.kind === 'cushioning' && cushionType.get(m.code) === type),
    })
  }
  return frames
}

/** Dòng giả để dùng lại ModelPreview cho khung có sẵn. */
function frameRow(f: BuiltinFrame): ProductModelRow {
  return {
    id: f.key,
    name: f.name,
    source: 'category',
    sourceLabel: '',
    kind: 'rigid',
    categoryKey: null,
    version: 1,
    status: 'active',
    hasFoldRig: false,
    bboxM: null,
    credit: null,
    usageCount: 0,
    usedFor: 'material',
    materialKind: f.kind,
    materialCount: f.codes.length,
    snapshot: { id: f.key, version: 1, source: 'category', kind: 'rigid', url: f.url, primitive: null },
  }
}

const cm = (v: number | null) => (v === null ? '—' : v.toLocaleString('vi-VN'))

function BuiltinFramePanel({
  vi,
  frame,
  hasModels,
  canEdit,
  assignMaterial,
}: {
  vi: boolean
  frame: BuiltinFrame
  hasModels: boolean
  canEdit: boolean
  assignMaterial: (code: string, modelId: string | null) => Promise<boolean>
}): ReactNode {
  const [adding, setAdding] = useState(false)
  const search = useCallback(
    (needle: string): Promise<AttachItem[]> => {
      const n = fold(needle)
      return Promise.resolve(
        frame.attachable
          .filter((m) => !n || fold(`${m.code} ${m.name}`).includes(n))
          .map((m) => ({ id: m.code, label: m.code, sub: m.name, attached: false })),
      )
    },
    [frame.attachable],
  )
  return (
    <section aria-label={frame.name} className="min-w-0 space-y-4 lg:border-l lg:border-line lg:pl-6">
      <header>
        <h3 className="text-lg font-semibold text-ink">{frame.name}</h3>
        <p className="text-sm text-ink-muted">
          {vi ? MATERIAL_KIND_LABEL[frame.kind] : MATERIAL_KIND_LABEL_EN[frame.kind]} · {vi ? 'Khung có sẵn' : 'Built-in frame'}
        </p>
      </header>
      <ModelPreview key={frame.key} model={frameRow(frame)} dimsCm={[0, 0, 0]} className="h-72 rounded-lg" animate />
      <p className="text-xs text-ink-muted">
        {vi
          ? hasModels
            ? `${frame.note} Muốn một mã có hình riêng: mở mô hình vật tư cùng loại ở cột trái rồi bấm "Thêm mã vật tư".`
            : `${frame.note} Muốn một mã có hình riêng: bấm "Thêm mô hình vật tư" để tải file GLB, rồi thêm mã vào mô hình đó.`
          : 'Codes without their own model use this frame.'}
      </p>
      <Tabs value="usage">
        <TabsList>
          <TabsTrigger value="usage" count={frame.codes.length}>
            {vi ? 'Đang dùng bởi' : 'Used by'}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="usage" className="space-y-2 pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-ink-muted tabular-nums">
              {frame.codes.length} {vi ? 'mã vật tư' : 'codes'}
            </p>
            {canEdit ? (
              <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setAdding(true)}>
                {vi ? 'Thêm mã vật tư' : 'Add material'}
              </Button>
            ) : null}
          </div>
          {frame.codes.length === 0 ? (
            <p className="text-sm text-ink-muted">{vi ? 'Chưa mã vật tư nào dùng khung này.' : 'No material uses this frame.'}</p>
          ) : (
            <Table dense>
              <TableHeader>
                <TableRow>
                  <TableHead>{vi ? 'Mã' : 'Code'}</TableHead>
                  <TableHead>{vi ? 'Tên' : 'Name'}</TableHead>
                  {frame.kind === 'cushioning' ? null : <TableHead numeric>{vi ? 'D × R × C (cm)' : 'L × W × H (cm)'}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {frame.codes.map((m) => (
                  <TableRow key={m.code}>
                    <TableCell className="font-medium tabular-nums">
                      {m.code}
                      {m.isActive ? null : <Badge className="ml-2">{vi ? 'Ngừng' : 'Inactive'}</Badge>}
                    </TableCell>
                    <TableCell className="text-ink-muted">{m.name}</TableCell>
                    {frame.kind === 'cushioning' ? null : (
                      <TableCell numeric className="tabular-nums text-ink-muted">
                        {`${cm(m.lengthCm)} × ${cm(m.widthCm)} × ${cm(m.heightCm)}`}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
      </Tabs>
      {adding ? (
        <AttachDialog
          vi={vi}
          title={vi ? `Thêm mã vật tư vào "${frame.name}"` : `Add material to "${frame.name}"`}
          placeholder={vi ? 'Lọc theo mã hoặc tên…' : 'Filter by code or name…'}
          minChars={0}
          search={search}
          onAttach={(item) => assignMaterial(item.id, null)}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </section>
  )
}

type AttachItem = { id: string; label: string; sub: string; attached: boolean }

/** Hộp "Thêm SKU / mã vật tư": tìm rồi bấm Gắn từng dòng; dòng đã gắn đổi thành "Đang dùng". */
function AttachDialog({
  vi,
  title,
  placeholder,
  minChars,
  search,
  onAttach,
  onClose,
}: {
  vi: boolean
  title: string
  placeholder: string
  /** Số ký tự tối thiểu trước khi tìm (0 = hiện cả danh sách ngay). */
  minChars: number
  search: (q: string) => Promise<AttachItem[]>
  onAttach: (item: AttachItem) => Promise<boolean>
  onClose: () => void
}): ReactNode {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<AttachItem[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const ready = q.trim().length >= minChars

  useEffect(() => {
    if (!ready) return
    let alive = true
    const t = window.setTimeout(
      () => {
        search(q.trim())
          .then((r) => {
            if (alive) setHits(r.filter((x) => !x.attached))
          })
          .catch(() => {
            if (alive) setHits([])
          })
      },
      q.trim() ? 250 : 0,
    )
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [q, ready, minChars, search])

  return (
    <Modal open size="md" closeLabel={vi ? 'Đóng' : 'Close'} title={title} onClose={onClose}>
      <div className="space-y-3">
        <Input aria-label={title} placeholder={placeholder} value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
        {!ready ? (
          <p className="text-xs text-ink-muted">{vi ? `Gõ ít nhất ${String(minChars)} ký tự.` : `Type at least ${String(minChars)} characters.`}</p>
        ) : hits === null ? (
          <Spinner className="text-ink-muted" />
        ) : hits.length === 0 ? (
          <p className="text-sm text-ink-muted">{vi ? 'Không còn mục nào chưa gắn.' : 'Nothing left to attach.'}</p>
        ) : (
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {hits.map((h) => (
              <li key={h.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{h.label}</span>
                  {h.sub ? <span className="block truncate text-xs text-ink-muted">{h.sub}</span> : null}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busyId === h.id}
                  disabled={busyId !== null && busyId !== h.id}
                  onClick={() => {
                    setBusyId(h.id)
                    void onAttach(h).then((ok) => {
                      setBusyId(null)
                      if (ok) setHits((cur) => cur?.filter((x) => x.id !== h.id) ?? null)
                    })
                  }}
                >
                  {vi ? 'Gắn' : 'Attach'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()

/** "Đang dùng bởi": SKU (lọc tại chỗ) và mã vật tư gắn mô hình này; Admin thêm SKU / mã vào mô hình. */
function UsedByPanel({
  vi,
  detail,
  model,
  materials,
  canEdit,
  assignSku,
  assignMaterial,
}: {
  vi: boolean
  detail: ProductModelDetail | null
  model: ProductModelRow
  /** Mọi mã vật tư (tab vật tư) — nguồn cho "Thêm mã vật tư". */
  materials: PackagingMaterialStock[]
  canEdit: boolean
  assignSku: (id: string, sku: string, modelId: string) => Promise<boolean>
  assignMaterial: (code: string, modelId: string | null) => Promise<boolean>
}): ReactNode {
  const isMaterial = model.usedFor === 'material'
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const attachedCodes = useMemo(() => new Set(detail?.materials.map((m) => m.code) ?? []), [detail])

  const searchSku = useCallback(
    async (needle: string): Promise<AttachItem[]> => {
      const r = await listProductMaster({ search: needle || undefined })
      // Chỉ SKU chưa dùng mô hình này; ô trống thì hiện 50 dòng đầu, gõ để thu hẹp.
      return r.items
        .map((p) => ({ id: p.id, label: p.sellerSku, sub: categoryLabel(p.productCategory, vi), attached: p.modelId === model.id }))
        .filter((x) => !x.attached)
        .slice(0, 50)
    },
    [model.id, vi],
  )
  const searchMaterial = useCallback(
    (needle: string): Promise<AttachItem[]> => {
      const n = fold(needle)
      return Promise.resolve(
        materials
          .filter((m) => m.kind === model.materialKind && (!n || fold(`${m.code} ${m.name}`).includes(n)))
          .map((m) => ({ id: m.code, label: m.code, sub: m.name, attached: attachedCodes.has(m.code) })),
      )
    },
    [materials, model.materialKind, attachedCodes],
  )

  if (!detail) return <Spinner className="text-ink-muted" />

  const canAdd = canEdit && model.status === 'active'
  const addButton = canAdd ? (
    <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setAdding(true)}>
      {isMaterial ? (vi ? 'Thêm mã vật tư' : 'Add material') : vi ? 'Thêm SKU' : 'Add SKU'}
    </Button>
  ) : null
  const dialog = adding ? (
    isMaterial ? (
      <AttachDialog
        vi={vi}
        title={vi ? `Thêm mã vật tư vào "${displayName(model)}"` : `Add material to "${displayName(model)}"`}
        placeholder={vi ? 'Lọc theo mã hoặc tên…' : 'Filter by code or name…'}
        minChars={0}
        search={searchMaterial}
        onAttach={(item) => assignMaterial(item.id, model.id)}
        onClose={() => setAdding(false)}
      />
    ) : (
      <AttachDialog
        vi={vi}
        title={vi ? `Thêm SKU vào "${displayName(model)}"` : `Add SKU to "${displayName(model)}"`}
        placeholder={vi ? 'Gõ mã SKU hoặc tên sản phẩm…' : 'Type SKU or product name…'}
        minChars={0}
        search={searchSku}
        onAttach={(item) => assignSku(item.id, item.label, model.id)}
        onClose={() => setAdding(false)}
      />
    )
  ) : null

  if (isMaterial) {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-ink-muted tabular-nums">
            {detail.materials.length} {vi ? 'mã vật tư' : 'codes'}
          </p>
          {addButton}
        </div>
        {detail.materials.length === 0 ? (
          <p className="text-sm text-ink-muted">{vi ? 'Chưa mã vật tư nào dùng mô hình này.' : 'No material uses this yet.'}</p>
        ) : (
          <Table dense>
            <TableHeader>
              <TableRow>
                <TableHead>{vi ? 'Mã' : 'Code'}</TableHead>
                <TableHead>{vi ? 'Tên' : 'Name'}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.materials.map((m) => (
                <TableRow key={m.code}>
                  <TableCell className="font-medium tabular-nums">{m.code}</TableCell>
                  <TableCell className="text-ink-muted">{m.name}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {dialog}
      </div>
    )
  }

  if (detail.usedByTotal === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-muted">{vi ? 'Chưa SKU nào dùng mô hình này.' : 'No SKU uses this model yet.'}</p>
        {addButton}
        {dialog}
      </div>
    )
  }
  const needle = q.trim().toLowerCase()
  const rows = needle
    ? detail.usedBy.filter((p) => p.sellerSku.toLowerCase().includes(needle) || (p.productName ?? '').toLowerCase().includes(needle))
    : detail.usedBy
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={vi ? 'Lọc SKU' : 'Filter SKUs'}
          placeholder={vi ? 'Lọc theo mã SKU hoặc tên…' : 'Filter by SKU or name…'}
          className="min-w-48 flex-1"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <p className="text-xs text-ink-muted tabular-nums">
          {needle ? `${String(rows.length)} / ` : ''}
          {detail.usedByTotal.toLocaleString(vi ? 'vi-VN' : 'en-US')} SKU
          {detail.usedByTotal > detail.usedBy.length ? (vi ? ` · hiện ${String(detail.usedBy.length)} đầu tiên` : ` · first ${String(detail.usedBy.length)}`) : ''}
        </p>
        {addButton}
      </div>
      <div className="max-h-80 overflow-y-auto rounded-md border border-line">
        <Table dense stickyHeader>
          <TableHeader>
            <TableRow>
              <TableHead>{vi ? 'Mã SKU' : 'SKU'}</TableHead>
              <TableHead>{vi ? 'Tên sản phẩm' : 'Product'}</TableHead>
              <TableHead>{vi ? 'Loại' : 'Category'}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="whitespace-nowrap font-medium">{p.sellerSku}</TableCell>
                <TableCell className="max-w-64 truncate text-ink-muted">{p.productName ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap text-ink-muted">{categoryLabel(p.productCategory, vi)}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="py-4 text-center text-ink-muted">
                  {vi ? 'Không SKU nào khớp.' : 'No match.'}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      {dialog}
    </div>
  )
}

/**
 * AOFP-352 — tab "Mô hình 3D": thư viện dùng chung cho SKU sản phẩm và cho vật tư đóng gói.
 * Danh sách theo nhóm bên trái, chi tiết + xem 3D + nơi đang dùng bên phải. Thay file / ngừng dùng chỉ Admin.
 */
export function ProductModelsTab({ vi, onNotice }: { vi: boolean; onNotice: (message: string) => void }): ReactNode {
  const { session } = useAuth()
  const isAdmin = session?.role === UserRole.ADMIN
  const [library, setLibrary] = useState<Library>('product')
  const [rows, setRows] = useState<ProductModelRow[]>([])
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'active' | 'retired' | 'all'>('active')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<CreateMode | null>(null)
  const [detail, setDetail] = useState<{ id: string; version: number; data: ProductModelDetail } | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [panel, setPanel] = useState('usage')
  const [frames, setFrames] = useState<BuiltinFrame[] | null>(null)
  const [materials, setMaterials] = useState<PackagingMaterialStock[]>([])
  /** Mô hình đang dùng cùng thư viện (không theo ô tìm) — lựa chọn cho gán tay. */
  const [pool, setPool] = useState<ProductModelRow[]>([])
  const [tick, setTick] = useState(0)
  const { confirm, confirmDialog } = useConfirm()

  const load = useCallback(() => {
    setLoading(true)
    Promise.all([listProductModels({ q: q.trim() || undefined, status, usedFor: library }), listProductModels({ status: 'active', usedFor: library })])
      .then(([r, all]) => {
        setRows(r.items)
        setPool(all.items.filter((m) => !isPlaceholder(m)))
        setError(null)
      })
      .catch((e: unknown) => setError(message(e)))
      .finally(() => setLoading(false))
  }, [q, status, library])

  useEffect(() => {
    const t = window.setTimeout(load, 250)
    return () => window.clearTimeout(t)
  }, [load])

  // Tab vật tư: mã đang dùng khung chung = mã chưa có trong bản đồ mô hình riêng.
  useEffect(() => {
    if (library !== 'material') return
    let alive = true
    Promise.all([listPackagingMaterials(true), listPackagingModelMap(), listCushionMaterials(false)])
      .then(([materials, map, cushions]) => {
        if (!alive) return
        const overridden = new Set(map.map((m) => m.code))
        setMaterials(materials)
        setFrames(builtinFrames(materials, overridden, new Map(cushions.map((c) => [c.code, c.type]))))
      })
      .catch((e: unknown) => {
        if (alive) setError(message(e))
      })
    return () => {
      alive = false
    }
  }, [library, rows])

  const placeholder = library === 'product' ? (rows.find(isPlaceholder) ?? null) : null
  const groups = useMemo(() => groupRows(rows, library, vi), [rows, library, vi])
  // Chưa chọn: mở sẵn mô hình đầu danh sách để khung bên phải không trống.
  const selected =
    rows.find((r) => r.id === selectedId) ?? (library === 'material' ? null : (groups.find((g) => g.items.length > 0)?.items[0] ?? placeholder))
  // Tab vật tư: khung có sẵn chọn theo selectedId "builtin:*"; chưa chọn gì thì mở khung thùng.
  const shownFrame = library === 'material' && !selected ? (frames?.find((f) => f.key === (selectedId ?? 'builtin:box')) ?? null) : null
  const selectedKey = selected ? `${selected.id}:${String(selected.version)}:${String(tick)}` : null

  useEffect(() => {
    if (!selected) return
    let alive = true
    const { id, version } = selected
    getProductModel(id)
      .then((d) => {
        if (alive) setDetail({ id, version, data: d })
      })
      .catch((e: unknown) => {
        if (alive) setError(message(e))
      })
    return () => {
      alive = false
    }
    // selectedKey gộp id + version + tick: thay file / khôi phục / gán tay thì tải lại chi tiết.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey])

  const current = selected && detail && detail.id === selected.id && detail.version === selected.version ? detail.data : null
  const viewed = current?.history.find((h) => h.version === viewing) ?? null
  const shown: ProductModelRow | null = selected && viewed ? { ...selected, version: viewed.version, snapshot: viewed.snapshot } : selected

  function pick(id: string): void {
    setSelectedId(id)
    setViewing(null)
  }

  function switchLibrary(next: Library): void {
    setLibrary(next)
    setSelectedId(null)
    setViewing(null)
    setPanel('usage')
    setRows([])
  }

  function created(m: ProductModelRow): void {
    onNotice(vi ? `Đã thêm mô hình "${m.name}".` : `Added "${m.name}".`)
    setMode(null)
    if (m.usedFor !== library) setLibrary(m.usedFor)
    setSelectedId(m.id)
    load()
  }

  function refresh(): void {
    setTick((t) => t + 1)
    load()
  }

  async function assignSku(id: string, sku: string, modelId: string): Promise<boolean> {
    try {
      await setSkuModel(id, modelId)
      const to = pool.find((m) => m.id === modelId)
      onNotice(vi ? `Đã gắn ${sku} → "${to ? displayName(to) : modelId}".` : `Attached ${sku}.`)
      refresh()
      return true
    } catch (e: unknown) {
      onNotice(message(e))
      return false
    }
  }

  async function assignMaterial(code: string, modelId: string | null): Promise<boolean> {
    try {
      await setPackagingMaterialModel(code, modelId)
      resetPackagingModels()
      const to = modelId ? pool.find((m) => m.id === modelId) : null
      onNotice(vi ? `Đã gắn ${code} → ${to ? `"${displayName(to)}"` : 'khung có sẵn'}.` : `Updated ${code}.`)
      refresh()
      return true
    } catch (e: unknown) {
      onNotice(message(e))
      return false
    }
  }

  async function act(fn: () => Promise<ProductModelRow>, done: string): Promise<void> {
    try {
      await fn()
      onNotice(done)
      load()
    } catch (e: unknown) {
      setError(message(e))
    }
  }

  const ask = (title: string, msg: string, danger = false) =>
    confirm({ title, message: msg, confirmLabel: vi ? 'Đồng ý' : 'Confirm', cancelLabel: vi ? 'Huỷ' : 'Cancel', danger })

  function replaceFile(m: ProductModelRow, f: File): void {
    const msg = vi
      ? `Thay file cho "${m.name}"? ${usageLine(m, vi)} sẽ đổi hình; kế hoạch đã lưu giữ hình cũ.`
      : `Replace file for "${m.name}"?`
    void ask(vi ? 'Thay file GLB' : 'Replace GLB file', msg).then((ok) => {
      if (ok) void act(() => replaceProductModelFile(m.id, f), vi ? 'Đã thay file.' : 'Replaced.')
    })
  }

  function toggleRetired(m: ProductModelRow): void {
    if (m.status === 'retired') {
      void act(() => setProductModelStatus(m.id, false), vi ? 'Đã dùng lại.' : 'Restored.')
      return
    }
    const msg = vi
      ? `Ngừng dùng "${m.name}"? Không gắn thêm được cho SKU / vật tư mới; ${usageLine(m, vi)} đang dùng vẫn giữ hình.`
      : `Retire "${m.name}"?`
    void ask(vi ? 'Ngừng dùng mô hình' : 'Retire model', msg, true).then((ok) => {
      if (ok) void act(() => setProductModelStatus(m.id, true), vi ? 'Đã ngừng dùng.' : 'Retired.')
    })
  }

  const createLabels: Record<CreateMode, string> = {
    prompt: vi ? 'Dựng từ mô tả' : 'From description',
    primitive: vi ? 'Dựng hình cơ bản' : 'Basic shape',
    upload: vi ? 'Tải file GLB' : 'Upload GLB',
  }
  const createModes: CreateMode[] = library === 'material' ? ['upload'] : ['prompt', 'primitive', 'upload']

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={library} onValueChange={(v) => switchLibrary(v as Library)}>
          <TabsList variant="segmented">
            <TabsTrigger value="product">{vi ? 'Sản phẩm' : 'Products'}</TabsTrigger>
            <TabsTrigger value="material">{vi ? 'Vật tư đóng gói' : 'Packaging materials'}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Input
            aria-label={vi ? 'Tìm theo tên' : 'Search'}
            placeholder={vi ? 'Tìm mô hình…' : 'Search models…'}
            className="w-56"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Select
            aria-label={vi ? 'Trạng thái' : 'Status'}
            className="w-40"
            value={status}
            onChange={(v) => setStatus(v as typeof status)}
            options={[
              { value: 'active', label: vi ? 'Đang dùng' : 'Active' },
              { value: 'retired', label: vi ? 'Đã ngừng dùng' : 'Retired' },
              { value: 'all', label: vi ? 'Tất cả' : 'All' },
            ]}
          />
          {createModes.length === 1 ? (
            <Button icon={<Plus />} onClick={() => setMode('upload')}>
              {vi ? 'Thêm mô hình vật tư' : 'Add material model'}
            </Button>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button icon={<Plus />}>{vi ? 'Thêm mô hình' : 'Add model'}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setMode('prompt')}>
                  <Sparkles /> {createLabels.prompt}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setMode('primitive')}>
                  <Shapes /> {createLabels.primitive}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setMode('upload')}>
                  <FileUp /> {createLabels.upload}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {placeholder && (placeholder.usageCount ?? 0) > 0 ? (
        // eslint-disable-next-line no-restricted-syntax -- dòng chọn trong danh sách, Button chung không có kiểu dòng chọn
        <button
          type="button"
          onClick={() => pick(placeholder.id)}
          className={cn(
            'flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-focus',
            selected?.id === placeholder.id ? 'border-warning bg-warning-soft' : 'border-line bg-surface-alt hover:border-line-strong',
          )}
        >
          <TriangleAlert className="size-5 shrink-0 text-warning" aria-hidden />
          <span className="min-w-0 flex-1 text-ink">
            <strong className="font-semibold tabular-nums">{(placeholder.usageCount ?? 0).toLocaleString(vi ? 'vi-VN' : 'en-US')} SKU</strong>{' '}
            {vi
              ? 'chưa có mô hình riêng — hướng dẫn đóng gói đang vẽ chúng bằng hộp dựng từ kích thước.'
              : 'have no model yet and render as sized boxes.'}
          </span>
          <span className="shrink-0 font-medium text-primary">{vi ? 'Xem danh sách' : 'View list'}</span>
        </button>
      ) : null}

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <nav aria-label={vi ? 'Danh sách mô hình' : 'Models'} className="space-y-4 lg:max-h-[720px] lg:overflow-y-auto lg:pr-1">
          {loading && rows.length === 0 ? <Spinner className="text-ink-muted" /> : null}
          {groups.map((g) =>
            g.items.length === 0 && library === 'product' ? null : (
              <section key={g.key} className="space-y-1">
                <h3 className="flex items-baseline justify-between px-2 text-xs font-semibold text-ink-muted">
                  {g.title}
                  <span className="font-normal tabular-nums">
                    {library === 'product' ? g.items.length : (frames ?? []).filter((f) => f.kind === g.key).length + g.items.length}
                  </span>
                </h3>
                {library === 'material' ? (
                  <ul>
                    {(frames ?? []).filter((f) => f.kind === g.key).map((f) => {
                      const on = shownFrame?.key === f.key
                      return (
                        <li key={f.key}>
                          {/* eslint-disable-next-line no-restricted-syntax -- dòng chọn trong danh sách, Button chung không có kiểu dòng chọn */}
                          <button
                            type="button"
                            aria-current={on ? 'true' : undefined}
                            onClick={() => pick(f.key)}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-focus',
                              on ? 'bg-primary-soft' : 'hover:bg-surface-alt',
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className={cn('block truncate text-sm', on ? 'font-semibold text-primary' : 'font-medium text-ink')}>{f.name}</span>
                              <span className="block text-xs text-ink-muted">
                                {f.codes.length === 0 ? (vi ? 'chưa mã nào dùng' : 'unused') : `${String(f.codes.length)} ${vi ? 'mã vật tư' : 'codes'}`}
                              </span>
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                ) : null}
                {g.items.length === 0 ? null : (
                  <ul>
                    {g.items.map((m) => {
                      const on = selected?.id === m.id
                      return (
                        <li key={m.id}>
                          {/* eslint-disable-next-line no-restricted-syntax -- dòng chọn trong danh sách, Button chung không có kiểu dòng chọn */}
                          <button
                            type="button"
                            aria-current={on ? 'true' : undefined}
                            onClick={() => pick(m.id)}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-focus',
                              on ? 'bg-primary-soft' : 'hover:bg-surface-alt',
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className={cn('block truncate text-sm', on ? 'font-semibold text-primary' : 'font-medium text-ink')}>
                                {displayName(m)}
                              </span>
                              <span className="block text-xs text-ink-muted">{usageLine(m, vi)}</span>
                            </span>
                            {m.status === 'retired' ? <Badge>{vi ? 'Ngừng' : 'Retired'}</Badge> : null}
                            {m.version > 1 ? <span className="text-xs tabular-nums text-ink-subtle">v{m.version}</span> : null}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            ),
          )}
          {!loading && rows.length === 0 && library === 'product' ? (
            <EmptyState
              title={vi ? 'Không có mô hình' : 'No models'}
              description={vi ? 'Đổi bộ lọc hoặc thêm mô hình mới.' : 'Change filters or add a model.'}
            />
          ) : null}
        </nav>

        {shownFrame ? <BuiltinFramePanel
            vi={vi}
            frame={shownFrame}
            hasModels={rows.some((m) => m.materialKind === shownFrame.kind)}
            canEdit={isAdmin}
            assignMaterial={assignMaterial}
          /> : null}
        {selected && shown ? (
          <section aria-label={displayName(selected)} className="min-w-0 space-y-4 lg:border-l lg:border-line lg:pl-6">
            <header className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold text-ink">
                  {isPlaceholder(selected) ? (vi ? 'Hình đại diện — dựng từ kích thước' : 'Sized placeholder') : displayName(selected)}
                </h3>
                <p className="text-sm text-ink-muted">
                  {selected.usedFor === 'material' && selected.materialKind
                    ? vi
                      ? MATERIAL_KIND_LABEL[selected.materialKind]
                      : MATERIAL_KIND_LABEL_EN[selected.materialKind]
                    : selected.kind === 'garment'
                      ? vi
                        ? 'Quần áo'
                        : 'Garment'
                      : vi
                        ? 'Hàng cứng'
                        : 'Rigid'}
                  {' · '}
                  {selected.sourceLabel} · v{selected.version}
                  {viewed ? <span className="text-warning">{vi ? ` · đang xem bản cũ v${String(viewed.version)}` : ` · viewing v${String(viewed.version)}`}</span> : null}
                </p>
              </div>
              {isAdmin && selected.source !== 'primitive' ? (
                <FilePickButton label={vi ? 'Thay file GLB' : 'Replace GLB file'} accept=".glb,model/gltf-binary" onFile={(f) => replaceFile(selected, f)}>
                  {vi ? 'Thay file' : 'Replace file'}
                </FilePickButton>
              ) : null}
              {isAdmin && !isPlaceholder(selected) ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" iconOnly aria-label={vi ? 'Thao tác khác' : 'More actions'}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem destructive={selected.status === 'active'} onSelect={() => toggleRetired(selected)}>
                      {selected.status === 'active' ? <Archive /> : <ArchiveRestore />}
                      {selected.status === 'active' ? (vi ? 'Ngừng dùng' : 'Retire') : vi ? 'Dùng lại' : 'Restore'}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </header>

            <ModelPreview
              key={`${shown.id}:${String(shown.version)}`}
              model={shown}
              dimsCm={shown.snapshot.primitive ? PREVIEW_DIMS[shown.snapshot.primitive.shape] : [0, 0, 0]}
              className="h-72 rounded-lg"
              animate
            />
            {selected.credit?.type === 'external' && selected.credit.url ? (
              <p className="text-xs text-ink-muted">
                {vi ? 'Nguồn: ' : 'Source: '}
                <a className="text-primary underline underline-offset-2" href={selected.credit.url} target="_blank" rel="noreferrer">
                  {selected.credit.license ?? selected.credit.url}
                </a>
              </p>
            ) : null}

            <Tabs value={panel} onValueChange={setPanel}>
              <TabsList>
                <TabsTrigger
                  value="usage"
                  count={selected.usedFor === 'material' ? (selected.materialCount ?? 0) : (selected.usageCount ?? 0)}
                >
                  {vi ? 'Đang dùng bởi' : 'Used by'}
                </TabsTrigger>
                <TabsTrigger value="versions" count={current ? current.history.length : undefined}>
                  {vi ? 'Phiên bản' : 'Versions'}
                </TabsTrigger>
                {isAdmin && selected.usedFor === 'product' && selected.status === 'active' ? (
                  <TabsTrigger value="assign">{vi ? 'Gắn hàng loạt' : 'Bulk assign'}</TabsTrigger>
                ) : null}
              </TabsList>
              <TabsContent value="usage" className="pt-3">
                <UsedByPanel
                  key={selected.id}
                  vi={vi}
                  detail={current}
                  model={selected}
                  materials={materials}
                  canEdit={isAdmin}
                  assignSku={assignSku}
                  assignMaterial={assignMaterial}
                />
              </TabsContent>
              <TabsContent value="versions" className="pt-3">
                {current ? (
                  <HistoryList
                    vi={vi}
                    history={current.history}
                    viewing={viewing}
                    onView={setViewing}
                    onRestore={
                      isAdmin
                        ? (v) => {
                            const msg = vi
                              ? `Khôi phục "${selected.name}" về nội dung v${String(v)}? Thành phiên bản mới v${String(selected.version + 1)}; ${usageLine(selected, vi)} đang dùng đổi hình, kế hoạch đã lưu giữ hình cũ.`
                              : `Restore v${String(v)} as a new version?`
                            void ask(vi ? 'Khôi phục phiên bản' : 'Restore version', msg).then((ok) => {
                              if (!ok) return
                              setViewing(null)
                              void act(() => restoreModelVersion(selected.id, v), vi ? `Đã khôi phục nội dung v${String(v)}.` : 'Restored.')
                            })
                          }
                        : undefined
                    }
                  />
                ) : (
                  <Spinner className="text-ink-muted" />
                )}
              </TabsContent>
              <TabsContent value="assign" className="pt-3">
                <BulkAssignForm
                  key={selected.id}
                  vi={vi}
                  model={selected}
                  models={rows}
                  onDone={(msg) => {
                    onNotice(msg)
                    load()
                  }}
                />
              </TabsContent>
            </Tabs>
          </section>
        ) : null}
      </div>

      {mode ? (
        <Modal open size="lg" className="max-w-4xl" closeLabel={vi ? 'Đóng' : 'Close'} title={createLabels[mode]} onClose={() => setMode(null)}>
          {mode === 'prompt' ? (
            <PromptForm
              vi={vi}
              onCreated={created}
              onManual={() => setMode('primitive')}
              onUseModel={(m) => {
                setMode(null)
                setQ('')
                setStatus('active')
                pick(m.id)
              }}
            />
          ) : mode === 'primitive' ? (
            <PrimitiveForm vi={vi} onCreated={created} />
          ) : (
            <UploadForm vi={vi} forMaterial={library === 'material'} onCreated={created} />
          )}
        </Modal>
      ) : null}
      {confirmDialog}
    </div>
  )
}
