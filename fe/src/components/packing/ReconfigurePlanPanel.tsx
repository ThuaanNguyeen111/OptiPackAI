import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, CircleAlert, GripVertical, Mail, Minus, Package, Plus, RefreshCw, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import {
  backToPicking,
  getReconfigureOptions,
  previewReconfigure,
  recomputePackingPlan,
  reconfigurePackingPlan,
  translateReconfigureInstruction,
  type ReconfigureOptions,
  type ReconfigurePreview,
  type ReconfigureProposal,
} from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { categoryColor, categoryLabel } from './product-models'
import { cn } from '../../lib/cn'
import { vnd } from '../../lib/packing-estimate-view'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { LoadingSkeleton } from '../ui/Spinner'
import {
  ADJUSTMENT_REASONS,
  MAX_PAD_LAYERS,
  PACKING_REASON_LABELS,
  PAD_MATERIAL_LABELS,
  PAD_MATERIAL_TYPES,
  type AdjustmentReason,
  type PackingPlan,
  type PadMaterialType,
  type RejectReason,
} from '../../types/packing-plan'
import {
  AUTO_BOX,
  applyInstruction,
  boxFill,
  boxFillLabel,
  cartonOnlyReason,
  padParcel,
  padThicknessMm,
  setMaterial,
  draftProblem,
  initialDraft,
  itemsOfParcel,
  learnedMessage,
  scopeOf,
  sentParcels,
  structureProblem,
  unitId,
  type ParcelDraft,
  type ReconfigureUnit,
} from './reconfigure-draft'
import { formatDateTime } from '../../utils/format'
import { itemLabels } from '../../utils/item-label'

/** Chờ một nhịp sau thao tác cuối rồi mới xếp thử, để kéo liền vài món chỉ tốn một lượt. */
const PREVIEW_DELAY_MS = 400
/** Mã lỗi BE khi thùng không chứa vừa theo đúng thứ tự đặt người đóng tự chọn. */
const ORDER_DOES_NOT_FIT = 'PACKING_ORDER_INVALID'

/**
 * AOFP-772 — không đồng ý kế hoạch thì CẤU HÌNH LẠI ngay trên kế hoạch đó (thay Từ chối + Đóng thủ công).
 * AOFP-848 — làm tự do hơn: mỗi kiện một thẻ, kéo món sang thẻ khác (hoặc thả vào "Thêm kiện"); thùng có thể để hệ
 * thống tự chọn cái nhỏ nhất chứa vừa; mỗi lần đổi là hệ thống xếp thử ngay (không lưu) và báo trên từng thẻ: vừa hay
 * không, đầy bao nhiêu, tốn bao nhiêu. Chỉ khi bấm Lưu mới cần lý do và mới thay kế hoạch.
 */
export function ReconfigureForm({
  groupId,
  plan,
  vi,
  onSaved,
}: {
  groupId: string
  plan: PackingPlan
  vi: boolean
  /** `learned`: các cách sửa vừa được tự ghi cho AI học, kèm số lần đã lặp và đã thành luật chưa. */
  onSaved: (next: PackingPlan, learned: ReconfigureProposal[]) => void
}) {
  const t = (a: string, b: string): string => (vi ? a : b)
  const [options, setOptions] = useState<ReconfigureOptions | null>(null)
  const [parcels, setParcels] = useState<ParcelDraft[]>([])
  const [assign, setAssign] = useState<Record<string, number>>({})
  const [reason, setReason] = useState<AdjustmentReason | ''>('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<number | 'new' | null>(null)
  // Dòng đang được kéo qua và nửa trên / nửa dưới của nó: chỗ món sẽ rơi vào khi thả để đổi thứ tự đặt.
  const [overRow, setOverRow] = useState<{ id: string; after: boolean } | null>(null)
  // AOFP-881 — câu người đóng nhờ bằng lời; `said` = việc vừa áp + những ý chưa làm được.
  const [ask, setAsk] = useState('')
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState<{ done: string | null; unsupported: string[]; error: string | null } | null>(null)
  // Kết quả xếp thử gắn với đúng bản nháp đã gửi (`key`): đổi bản nháp là kết quả cũ tự hết hiệu lực.
  // `ids`: kiện nào ứng với từng dòng kết quả, để còn dùng lại được thứ tự đặt của lượt xếp thử gần nhất.
  const [preview, setPreview] = useState<{ key: string; ids: number[]; data: ReconfigurePreview | null; error: string | null } | null>(null)

  useEffect(() => {
    let live = true
    getReconfigureOptions(groupId)
      .then((loaded) => {
        if (!live) return
        const draft = initialDraft(plan, loaded.items)
        setOptions(loaded)
        setParcels(draft.parcels)
        setAssign(draft.assign)
      })
      .catch((err: unknown) => {
        if (live) setProblem(formatApiError(err))
      })
    return () => {
      live = false
    }
    // Chỉ nạp một lần cho mỗi bản kế hoạch: nơi gọi đặt `key` theo id + version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId])

  const units = useMemo<ReconfigureUnit[]>(() => options?.items ?? [], [options])
  const scopes = useMemo(() => [...new Set(units.map(scopeOf))], [units])
  const sent = useMemo(() => sentParcels(parcels, units, assign), [parcels, units, assign])
  const structure = options ? structureProblem(units, parcels, assign, vi) : null
  const previewKey = options && !structure ? JSON.stringify(sent.map(({ boxCode, items, ordered, bottomPad, materials }) => ({ boxCode, items, ordered, bottomPad, materials }))) : null

  // Xếp thử sau mỗi lần đổi (chờ một nhịp để gom các thao tác liền nhau). Không lưu gì ở máy chủ.
  useEffect(() => {
    if (previewKey === null) return
    let live = true
    const timer = window.setTimeout(() => {
      previewReconfigure(groupId, sent)
        .then((data) => {
          if (live) setPreview({ key: previewKey, ids: sent.map((x) => x.id), data, error: null })
        })
        .catch((err: unknown) => {
          if (live) setPreview({ key: previewKey, ids: [], data: null, error: formatApiError(err) })
        })
    }, PREVIEW_DELAY_MS)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
    // `sent` đã nằm trong `previewKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, previewKey])

  if (!options) {
    return problem ? <p className="text-sm text-danger">{problem}</p> : <LoadingSkeleton label={t('Đang tải kế hoạch', 'Loading the plan')} rows={4} />
  }

  const current = preview !== null && preview.key === previewKey ? preview : null
  const checking = previewKey !== null && current === null
  // Kết quả của kiện theo vị trí gửi lên (kiện rỗng không gửi nên không có kết quả).
  const resultOf = (id: number): ReconfigurePreview['parcels'][number] | null => {
    const at = sent.findIndex((p) => p.id === id)
    return at >= 0 ? (current?.data?.parcels[at] ?? null) : null
  }
  // Đang xếp thử lại thì vẫn hiện kết quả của lượt gần nhất (theo mã kiện) thay vì xoá trắng: mỗi lần kéo thả màn
  // hình không nhấp nháy, chỉ mờ đi cho tới khi có kết quả mới. Quyết định (lưu, gợi ý lối ra) vẫn theo kết quả mới.
  const lastOf = (id: number): ReconfigurePreview['parcels'][number] | null => {
    const at = preview?.ids.indexOf(id) ?? -1
    return at >= 0 ? (preview?.data?.parcels[at] ?? null) : null
  }

  /**
   * Danh sách thùng của một kiện, mỗi thùng kèm tỉ lệ lấp đầy ước tính với đúng các món của kiện đó (đã trừ lớp lót
   * đáy). Tính tại chỗ từ số đo đã tải sẵn nên mở danh sách không tốn lượt gọi máy chủ nào.
   */
  const boxOptions = (selected: string, mine: ReconfigureUnit[], pad: ParcelDraft['pad'], provenCode: string | null) => [
    { value: AUTO_BOX, label: t('Hệ thống tự chọn (nhỏ nhất chứa vừa)', 'Let the system pick (smallest that fits)') },
    // Giữ mã đang chọn dù thùng đó đã tắt khỏi danh mục.
    ...(selected && selected !== AUTO_BOX && !options.boxes.some((b) => b.code === selected) ? [{ value: selected, label: selected }] : []),
    ...options.boxes.map((b) => {
      // Kiện buộc phải đi thùng (hàng cứng / dễ vỡ, hoặc có lót đáy) thì khoá các túi niêm phong, ghi rõ vì sao.
      // Túi đang được chọn vẫn để mở để người đóng thấy mình đang chọn gì.
      const blocked = b.kind === 'mailer' && b.code !== selected ? cartonOnlyReason(mine, pad, vi) : null
      return {
        value: b.code,
        label: `${b.code} · ${b.sizeCm.join('×')} cm · ${b.kind === 'mailer' ? t('túi', 'mailer') : t('thùng', 'box')} (${t('còn', 'left')} ${String(b.available)})${blocked ? ` · ${blocked}` : boxFillLabel(boxFill(b, mine, padThicknessMm(pad, options.padLayerMm)), b.code === provenCode, vi)}`,
        disabled: blocked !== null,
      }
    }),
  ]
  const numberOf = (id: number): number => parcels.findIndex((p) => p.id === id) + 1
  const labels = itemLabels(units.map((u) => u.itemKey), vi)
  const labelOf = (itemKey: string): string => labels.get(itemKey) ?? itemKey
  const unitOf = (id: string): ReconfigureUnit | undefined => units.find((u) => unitId(u) === id)
  const nextId = (all: ParcelDraft[]): number => Math.max(0, ...all.map((x) => x.id)) + 1

  function moveTo(id: string, parcelId: number): void {
    setAssign((a) => ({ ...a, [id]: parcelId }))
  }
  /** Thêm kiện mới của phạm vi này; có `id` thì món đó vào luôn kiện mới (thả món vào ô "Thêm kiện"). */
  function addParcel(scope: string, id?: string): void {
    const created = nextId(parcels)
    setParcels((all) => [...all, { id: created, scope, boxCode: AUTO_BOX, order: null }])
    if (id) moveTo(id, created)
  }
  /** Bỏ một kiện: món của nó dồn sang kiện đứng trước (hoặc sau) trong cùng phạm vi, không món nào bị bỏ rơi. */
  function removeParcel(parcel: ParcelDraft): void {
    const siblings = parcels.filter((x) => x.scope === parcel.scope && x.id !== parcel.id)
    const at = parcels.filter((x) => x.scope === parcel.scope).findIndex((x) => x.id === parcel.id)
    const target = siblings[Math.max(0, at - 1)]
    if (!target) return
    setAssign((a) => Object.fromEntries(Object.entries(a).map(([key, value]) => [key, value === parcel.id ? target.id : value])))
    setParcels((all) => all.filter((x) => x.id !== parcel.id))
  }
  const setOrder = (id: number, order: string[] | null): void => setParcels((all) => all.map((x) => (x.id === id ? { ...x, order } : x)))
  /** Đổi chỗ hai món liền nhau trong thứ tự đặt người đóng tự chọn. */
  function swap(id: number, shown: ReconfigureUnit[], index: number, by: -1 | 1): void {
    const ids = shown.map(unitId)
    const [a, b] = [ids[index], ids[index + by]]
    if (a === undefined || b === undefined) return
    ids[index] = b
    ids[index + by] = a
    setOrder(id, ids)
  }
  /** Đổi thứ tự đặt BE trả (mã đơn + mã món) về khoá món của màn này; món không còn trong kiện thì bỏ qua. */
  function placingIds(placing: { orderId: string; itemKey: string }[], mine: ReconfigureUnit[]): string[] {
    const plain = (key: string): string => (key.includes('/') ? key.slice(key.indexOf('/') + 1) : key)
    const ids = placing.map((q) => mine.find((u) => u.orderId === q.orderId && plain(u.itemKey) === plain(q.itemKey))).map((u) => (u ? unitId(u) : null))
    return [...new Set(ids.filter((x): x is string => x !== null))]
  }
  /** Thứ tự đặt hệ thống vừa xếp thử cho kiện (đúng bản nháp đang xem); null khi chưa có hoặc không khớp đủ món. */
  function systemOrder(id: number, mine: ReconfigureUnit[]): string[] | null {
    const ids = placingIds(resultOf(id)?.placing ?? [], mine)
    return ids.length > 0 && ids.length === mine.length ? ids : null
  }
  /**
   * Thứ tự để bắt đầu khi người đóng bật tự chọn: thứ tự hệ thống của bản đang xem; đang xếp thử dở thì lấy lượt gần
   * nhất (món mới thêm đứng cuối); chưa có lượt nào thì theo danh sách đang hiện.
   */
  function startOrder(id: number, mine: ReconfigureUnit[], shown: ReconfigureUnit[]): string[] {
    const exact = systemOrder(id, mine)
    if (exact) return exact
    const at = preview?.ids.indexOf(id) ?? -1
    const known = at >= 0 ? placingIds(preview?.data?.parcels[at]?.placing ?? [], mine) : []
    return [...known, ...shown.map(unitId).filter((x) => !known.includes(x))]
  }
  /**
   * Thả một món lên một dòng của kiện: chèn vào trước hoặc sau dòng đó. Cùng kiện thì là đổi thứ tự đặt; khác kiện thì
   * vừa chuyển món sang vừa đặt đúng chỗ. Thứ tự bắt đầu từ thứ tự hệ thống đã tính, nên chỉ món vừa kéo là đổi chỗ.
   */
  function dropOnRow(parcel: ParcelDraft, mine: ReconfigureUnit[], shown: ReconfigureUnit[], targetId: string, after: boolean): void {
    if (!dragging || dragging === targetId) return
    const base = (parcel.order ?? startOrder(parcel.id, mine, shown)).filter((x) => x !== dragging)
    const at = base.indexOf(targetId)
    const next = at < 0 ? [...base, dragging] : [...base.slice(0, at + (after ? 1 : 0)), dragging, ...base.slice(at + (after ? 1 : 0))]
    if (assign[dragging] !== parcel.id) moveTo(dragging, parcel.id)
    setOrder(parcel.id, next)
  }
  const canDrop = (scope: string): boolean => dragging !== null && unitOf(dragging) !== undefined && scopeOf(unitOf(dragging) as ReconfigureUnit) === scope

  async function save(): Promise<void> {
    const issue = draftProblem(units, parcels, assign, reason, note, vi)
    setProblem(issue)
    if (issue || reason === '') return
    setBusy(true)
    try {
      const { plan: next, learned } = await reconfigurePackingPlan(groupId, {
          expectedVersion: plan.version,
          parcels: sent.map(({ boxCode, items, ordered, bottomPad, materials }) => ({ boxCode, items, ordered, ...(bottomPad ? { bottomPad } : {}), ...(materials ? { materials } : {}) })),
          reason,
          note: note.trim() || undefined,
        })
      onSaved(next, learned)
    } catch (err: unknown) {
      // VD "Kiện 2 (CTN-005): không xếp vừa … — chọn thùng lớn hơn hoặc chuyển bớt món sang kiện khác."
      // hoặc "Kiện 1 — Bước 1: AO nằm trên KINH, phải đặt KINH trước." khi thứ tự tự chọn sai luật.
      setProblem(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  /** Đặt lớp lót cho một kiện; thùng đang chọn chắc chắn không còn đủ chỗ thì chuyển sang để hệ thống tự chọn (xem `padParcel`). */
  const withPad = (x: ParcelDraft, pad: ParcelDraft['pad']): ParcelDraft =>
    padParcel(x, pad ?? null, options.boxes.find((b) => b.code === x.boxCode), itemsOfParcel(x, units, assign), options.padLayerMm)
  const setPad = (id: number, pad: ParcelDraft['pad']): void => setParcels((all) => all.map((x) => (x.id === id ? withPad(x, pad) : x)))
  const padText = (type: PadMaterialType, layers: number): string =>
    t(`lót đáy ${String(layers)} lớp ${PAD_MATERIAL_LABELS[type].vi.toLowerCase()}`, `${String(layers)} bottom layer(s) of ${PAD_MATERIAL_LABELS[type].en.toLowerCase()}`)

  /** AOFP-881 — AI chỉ dịch câu chữ thành chỉ dẫn; hệ thống áp vào bản đang sửa rồi tự xếp thử lại. */
  async function applyAsk(): Promise<void> {
    const text = ask.trim()
    if (text.length < 3 || asking) return
    setAsking(true)
    setSaid(null)
    try {
      const live = sent.map((x) => x.id)
      const instruction = await translateReconfigureInstruction(groupId, text, Math.max(1, live.length))
      const applied = applyInstruction(parcels, live, instruction, (code) => kindOf(code) === 'mailer', withPad)
      setParcels(applied.parcels)
      const where = instruction.parcel_no === null ? t('mọi kiện thùng', 'every carton parcel') : t(`kiện ${String(instruction.parcel_no)}`, `parcel ${String(instruction.parcel_no)}`)
      const done =
        applied.changed === 0
          ? null
          : instruction.action === 'set_bottom_pad' && instruction.material_type
            ? t(`Đã áp: ${padText(instruction.material_type, instruction.layers ?? 1)} cho ${where}.`, `Applied: ${padText(instruction.material_type, instruction.layers ?? 1)} for ${where}.`)
            : t(`Đã bỏ lớp lót đáy của ${where}.`, `Removed the bottom layer of ${where}.`)
      const skipped = instruction.action !== 'none' && applied.changed === 0 ? [t('Kiện đi túi niêm phong không lót đáy được.', 'A mailer parcel cannot take a bottom layer.')] : []
      setSaid({ done, unsupported: [...skipped, ...instruction.unsupported], error: null })
      if (done) setAsk('')
    } catch (err: unknown) {
      setSaid({ done: null, unsupported: [], error: formatApiError(err) })
    } finally {
      setAsking(false)
    }
  }

  // Số liệu mới nhất của đúng bản đang xem; đang thử lại thì hiện tạm số của lượt trước (mờ) để cột tổng kết không trống.
  const fresh = current?.data ?? null
  const total = fresh ?? preview?.data ?? null
  const delta = total?.packagingCostVnd != null ? total.packagingCostVnd - total.currentPackagingCostVnd : null

  const categoryOf = new Map((plan.itemProfiles ?? []).map((profile) => [profile.sku, profile.productCategory]))
  const kindOf = (code: string | null | undefined): 'box' | 'mailer' | null => options.boxes.find((b) => b.code === code)?.kind ?? null
  const failing = total ? total.parcels.filter((x) => !x.ok).length : 0
  const reminded = total ? total.parcels.filter((x) => x.ok && x.warning).length : 0

  return (
    <div className="grid min-w-0 gap-5 text-sm lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-5">
        <p className="text-sm text-ink-muted">
          {t(
            'Kéo món lên xuống để đổi thứ tự đặt, kéo sang kiện khác hoặc thả vào "Thêm kiện" để chia lại. Thùng có thể để hệ thống tự chọn. Mỗi lần đổi, hệ thống xếp thử ngay; chưa bấm Lưu thì kế hoạch chưa đổi.',
            'Drag items up or down to change the placing order, onto another parcel or onto "Add a parcel" to regroup. The system can pick the box. Every change is trial-packed at once; nothing changes until you save.',
          )}
        </p>
        <form
          className="space-y-2 rounded-lg border border-line bg-surface-alt p-3"
          aria-label={t('Nhờ hệ thống bằng lời', 'Ask in words')}
          onSubmit={(event) => {
            event.preventDefault()
            void applyAsk()
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Input
              controlSize="sm"
              wrapperClassName="min-w-0 flex-1"
              className="min-w-[14rem] flex-1"
              value={ask}
              maxLength={300}
              disabled={busy || asking}
              onChange={(event) => setAsk(event.target.value)}
              placeholder={t('Ví dụ: tôi muốn lót 1 lớp chống sốc dưới đáy thùng', 'e.g. put one shock-absorbing layer at the bottom of the box')}
              aria-label={t('Nói điều bạn muốn', 'Say what you want')}
            />
            <Button type="submit" variant="secondary" size="sm" disabled={busy || asking || ask.trim().length < 3}>
              <Sparkles aria-hidden className="size-4" />
              {asking ? t('Đang hiểu câu…', 'Reading…') : t('Áp dụng', 'Apply')}
            </Button>
          </div>
          <p className="text-xs text-ink-muted">
            {t(
              'AI chỉ dịch câu của bạn thành cấu hình; hệ thống tự xếp lại và hình 3D vẽ đúng theo đó. Hiện hiểu được: lót đáy thùng (xốp hơi, giấy kraft, gối hơi, giấy pelure; 1–3 lớp).',
              'The AI only turns your sentence into settings; the system re-packs and the 3D view follows. Understood today: a bottom layer (bubble wrap, kraft paper, air pillow, tissue paper; 1–3 layers).',
            )}
          </p>
          {said?.done ? <p className="text-sm text-success" role="status">{said.done}</p> : null}
          {said && said.unsupported.length > 0 ? (
            <p className="text-sm text-warning" role="status">
              {t('Chưa làm được: ', 'Not possible yet: ')}
              {said.unsupported.join('; ')}
            </p>
          ) : null}
          {said?.error ? <p className="text-sm text-danger" role="alert">{said.error}</p> : null}
        </form>
        {scopes.map((scope, scopeIndex) => {
          const mine = parcels.filter((p) => p.scope === scope)
          const items = units.filter((u) => scopeOf(u) === scope)
          const orderCodes = [...new Set(items.map((u) => u.platformOrderId).filter((c): c is string => c !== null))]
          const shared = new Set(items.map((u) => u.orderId)).size > 1
          const droppable = canDrop(scope)
          return (
            <fieldset key={scope} className="min-w-0 space-y-3">
              <legend className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-ink">
                {shared ? t(`Đóng chung ${String(orderCodes.length)} đơn`, `${String(orderCodes.length)} orders packed together`) : `${t('Đơn', 'Order')} ${String(scopeIndex + 1)}`}
                {orderCodes.map((code) => (
                  <span key={code} className="rounded-full bg-surface-alt px-2 py-0.5 font-mono text-xs font-normal text-ink-muted ring-1 ring-line">
                    {code}
                  </span>
                ))}
              </legend>
              {/* Cột tự chia theo bề rộng: 1 kiện thì thẻ trải hết cột trái, nhiều kiện thì xếp 2 cột. */}
              <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
                {mine.map((p) => {
                  const mineItems = itemsOfParcel(p, units, assign)
                  const result = resultOf(p.id)
                  const number = numberOf(p.id)
                  const custom = p.order !== null
                  // Một danh sách duy nhất: tự chọn thì theo thứ tự người đóng; không thì theo thứ tự hệ thống vừa xếp thử.
                  const system = custom ? null : systemOrder(p.id, mineItems)
                  const shown = system ? [...mineItems].sort((a, b) => system.indexOf(unitId(a)) - system.indexOf(unitId(b))) : mineItems
                  const numbered = custom || system !== null
                  const pending = checking && mineItems.length > 0
                  const seen = result ?? lastOf(p.id)
                  const Icon = kindOf(result?.boxCode ?? p.boxCode) === 'mailer' ? Mail : Package
                  return (
                    <section
                      key={p.id}
                      aria-label={t(`Kiện ${String(number)}`, `Parcel ${String(number)}`)}
                      onDragOver={(event) => {
                        if (!droppable) return
                        event.preventDefault()
                        setOver(p.id)
                      }}
                      onDragLeave={() => setOver((value) => (value === p.id ? null : value))}
                      onDrop={(event) => {
                        event.preventDefault()
                        if (droppable && dragging) moveTo(dragging, p.id)
                        setOver(null)
                        setDragging(null)
                      }}
                      className={cn(
                        'flex min-w-0 flex-col overflow-hidden rounded-lg border bg-surface transition-shadow',
                        over === p.id ? 'border-primary ring-2 ring-primary/30' : result && !result.ok ? 'border-danger' : 'border-line',
                      )}
                    >
                      <header className="flex items-center gap-3 border-b border-line bg-surface-alt px-3.5 py-2.5">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-primary" aria-hidden>
                          <Icon className="size-4.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-base leading-snug font-semibold text-ink">
                            {t('Kiện', 'Parcel')} {number}
                          </p>
                          <p className="text-xs text-ink-muted">{t(`${String(mineItems.length)} món`, `${String(mineItems.length)} item(s)`)}</p>
                        </div>
                        {mineItems.length === 0 ? null : !seen ? (
                          <Badge>{t('Đang xếp thử…', 'Trial-packing…')}</Badge>
                        ) : (
                          <span className={cn('transition-opacity', pending && 'opacity-50')} title={pending ? t('Đang xếp thử lại…', 'Trial-packing again…') : undefined}>
                            {seen.ok ? <Badge tone="success">{t('Vừa', 'Fits')}</Badge> : <Badge tone="danger">{t('Chưa xếp được', 'Does not fit')}</Badge>}
                          </span>
                        )}
                        {mine.length > 1 ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            iconOnly
                            className="text-ink-muted hover:text-danger"
                            disabled={busy}
                            aria-label={t('Bỏ kiện', 'Remove')}
                            title={t('Bỏ kiện: món của kiện này dồn sang kiện bên cạnh', 'Remove: its items move to the neighbouring parcel')}
                            onClick={() => removeParcel(p)}
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        ) : null}
                      </header>

                      <div className="space-y-2.5 px-3.5 py-3">
                        <Select
                          searchable
                          aria-label={t(`Thùng của kiện ${String(number)}`, `Box of parcel ${String(number)}`)}
                          controlSize="sm"
                          wrapperClassName="w-full min-w-0"
                          placeholder={t('Chọn thùng hoặc túi', 'Pick a box or mailer')}
                          value={p.boxCode}
                          onChange={(next) => setParcels((all) => all.map((x) => (x.id === p.id ? { ...x, boxCode: next, switchedFrom: undefined } : x)))}
                          options={boxOptions(p.boxCode, mineItems, p.pad, result?.ok ? result.boxCode : null)}
                        />
                        {kindOf(p.boxCode) === 'mailer' ? null : (
                          // AOFP-881 — lớp lót chiếm chiều cao lòng thùng: hệ thống xếp lại ở phần còn lại, hình 3D vẽ tấm lót ở bước đầu.
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-medium text-ink-muted">{t('Lót đáy', 'Bottom layer')}</span>
                            <Select
                              aria-label={t(`Lót đáy kiện ${String(number)}`, `Bottom layer of parcel ${String(number)}`)}
                              controlSize="sm"
                              wrapperClassName="min-w-0 flex-1"
                              value={p.pad?.materialType ?? ''}
                              onChange={(next) => setPad(p.id, next ? { materialType: next as PadMaterialType, layers: p.pad?.layers ?? 1 } : null)}
                              options={[
                                { value: '', label: t('Không lót', 'None') },
                                ...PAD_MATERIAL_TYPES.map((type) => {
                                  const name = vi ? PAD_MATERIAL_LABELS[type].vi : PAD_MATERIAL_LABELS[type].en
                                  // Máy chủ bản cũ không trả danh sách: không khoá mù. Có danh sách mà thiếu loại này thì kho chưa có vật tư đó.
                                  const layer = options.padLayerMm?.[type]
                                  const missing = options.padLayerMm !== undefined && layer === undefined && p.pad?.materialType !== type
                                  const thick = layer === undefined ? '' : t(` · ${layer.toLocaleString('vi-VN')} mm/lớp`, ` · ${String(layer)} mm/layer`)
                                  return { value: type, label: missing ? `${name}${t(' · kho chưa có', ' · not in stock list')}` : `${name}${thick}`, disabled: missing }
                                }),
                              ]}
                            />
                            {p.pad ? (
                              <Select
                                aria-label={t(`Số lớp lót kiện ${String(number)}`, `Layers for parcel ${String(number)}`)}
                                controlSize="sm"
                                wrapperClassName="w-24"
                                value={String(p.pad.layers)}
                                onChange={(next) => setPad(p.id, p.pad ? { ...p.pad, layers: Number(next) } : null)}
                                options={Array.from({ length: MAX_PAD_LAYERS }, (_, i) => ({ value: String(i + 1), label: t(`${String(i + 1)} lớp`, `${String(i + 1)} layer(s)`) }))}
                              />
                            ) : null}
                          </div>
                        )}
                        <ParcelMaterials
                          vi={vi}
                          number={number}
                          busy={busy}
                          chosen={p.materials ?? null}
                          computed={seen?.materials ?? []}
                          catalog={options.materials ?? []}
                          onChange={(materials) => setParcels((all) => all.map((x) => (x.id === p.id ? { ...x, materials } : x)))}
                        />
                        {p.pad && mineItems.some((u) => (u.padCreditMm ?? 0) > 0) ? (
                          <p className="text-xs text-ink-muted">
                            {t(
                              'Món dễ vỡ đặt đứng nằm ngay trên lớp lót thì không tính thêm đệm phía dưới: lớp lót làm thay việc đó.',
                              'An upright fragile item resting on the bottom layer needs no extra cushion underneath: the layer does that job.',
                            )}
                          </p>
                        ) : null}
                        {p.switchedFrom && p.boxCode === AUTO_BOX && p.pad ? (
                          <p className="text-xs text-ink-muted" role="status">
                            {t(
                              `Thùng ${p.switchedFrom} không còn đủ chỗ khi có lớp lót, nên hệ thống tự chọn thùng nhỏ nhất còn chứa vừa.`,
                              `Box ${p.switchedFrom} no longer has room with the bottom layer, so the system picks the smallest box that fits.`,
                            )}
                          </p>
                        ) : null}
                        <div className={cn('transition-opacity', pending && 'opacity-50')}>
                          <ParcelCheck result={seen} empty={mineItems.length === 0} vi={vi} />
                        </div>
                        {!pending && result?.ok && result.warning ? (
                          // Thứ tự đặt là quyền của người đóng: chỉ nhắc, vẫn lưu được. Muốn bỏ lời nhắc thì trả thứ tự cho hệ thống.
                          <div className="space-y-1.5 rounded-md border border-warning/40 bg-warning-soft px-2.5 py-2">
                            <p className="flex items-start gap-1.5 text-sm text-warning">
                              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                              <span>
                                {result.warning} {t('Bạn vẫn lưu được.', 'You can still save.')}
                              </span>
                            </p>
                            {custom ? (
                              <Button variant="link" size="sm" className="text-xs" disabled={busy} onClick={() => setOrder(p.id, null)}>
                                {t('Để hệ thống tính lại thứ tự đặt', 'Let the system work out the placing order')}
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                        {result && !result.ok && result.code === ORDER_DOES_NOT_FIT && custom ? (
                          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setOrder(p.id, null)}>
                            {t('Để hệ thống tính lại thứ tự đặt', 'Let the system work out the placing order')}
                          </Button>
                        ) : null}
                        {result && !result.ok && p.boxCode !== AUTO_BOX ? (
                          // Thùng đã chọn không vừa hoặc hết: giao lại việc chọn thùng cho hệ thống.
                          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setParcels((all) => all.map((x) => (x.id === p.id ? { ...x, boxCode: AUTO_BOX } : x)))}>
                            {t('Để hệ thống tự chọn thùng cho kiện này', 'Let the system pick the box for this parcel')}
                          </Button>
                        ) : null}
                      </div>

                      {mineItems.length > 1 ? (
                        <div className="flex flex-wrap items-center justify-between gap-x-2 border-t border-line px-3.5 py-2 text-xs">
                          <span className="font-medium text-ink">
                            {custom
                              ? t('Thứ tự đặt: bạn chọn', 'Placing order: yours')
                              : numbered
                                ? t('Thứ tự đặt: hệ thống tính', 'Placing order: computed')
                                : t('Các món của kiện', 'Items of this parcel')}
                          </span>
                          {custom ? (
                            <Button variant="link" size="sm" className="text-xs" disabled={busy} onClick={() => setOrder(p.id, null)}>
                              {t('Để hệ thống tính', 'Let the system decide')}
                            </Button>
                          ) : (
                            // Bắt đầu từ đúng thứ tự hệ thống đã tính (hợp lệ sẵn), người đóng chỉ đổi chỗ món cần đổi.
                            <Button variant="link" size="sm" className="text-xs" disabled={busy} onClick={() => setOrder(p.id, startOrder(p.id, mineItems, shown))}>
                              {t('Tự chọn thứ tự đặt món', 'Choose the placing order')}
                            </Button>
                          )}
                        </div>
                      ) : null}
                      <ol
                        className="divide-y divide-line border-t border-line"
                        onDragLeave={(event) => {
                          // Rời hẳn danh sách thì bỏ vạch chỉ chỗ thả (rời sang dòng khác trong danh sách thì giữ).
                          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOverRow(null)
                        }}
                      >
                        {shown.length === 0 ? (
                          <li className="px-3.5 py-5 text-center text-sm text-ink-muted">{t('Kéo món vào đây', 'Drag items here')}</li>
                        ) : null}
                        {shown.map((u, index) => {
                          const id = unitId(u)
                          const label = labelOf(u.itemKey)
                          const category = categoryOf.get(u.sku)
                          return (
                            <li
                              key={id}
                              draggable={!busy}
                              onDragStart={(event) => {
                                event.dataTransfer.effectAllowed = 'move'
                                setDragging(id)
                              }}
                              onDragEnd={() => {
                                setDragging(null)
                                setOver(null)
                                setOverRow(null)
                              }}
                              onDragOver={(event) => {
                                if (!droppable || dragging === id) return
                                event.preventDefault()
                                const box = event.currentTarget.getBoundingClientRect()
                                setOverRow({ id, after: event.clientY > box.top + box.height / 2 })
                              }}
                              onDrop={(event) => {
                                if (!droppable) return
                                event.preventDefault()
                                // Thả lên dòng là chọn chỗ đặt: không để thẻ kiện xử lý thêm lần nữa.
                                event.stopPropagation()
                                dropOnRow(p, mineItems, shown, id, overRow?.id === id ? overRow.after : false)
                                setOver(null)
                                setOverRow(null)
                                setDragging(null)
                              }}
                              className={cn('group/item relative flex min-w-0 cursor-grab items-center gap-2.5 px-3 py-1.5 hover:bg-surface-alt', dragging === id && 'opacity-50')}
                            >
                              {overRow?.id === id && dragging !== id ? (
                                <span aria-hidden className={cn('pointer-events-none absolute inset-x-0 h-0.5 bg-primary', overRow.after ? 'bottom-0' : 'top-0')} />
                              ) : null}
                              <GripVertical aria-hidden className="size-4 shrink-0 text-ink-subtle opacity-50 group-hover/item:opacity-100" />
                              {numbered ? (
                                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-sunken text-xs font-semibold tabular-nums text-ink-muted">{index + 1}</span>
                              ) : null}
                              <span className="min-w-0 flex-1" title={u.itemKey}>
                                {category ? (
                                  <>
                                    {/* Chấm màu trùng màu món đó trong hình 3D của kiện. */}
                                    <span className="flex items-center gap-1.5 text-sm leading-snug font-medium text-ink">
                                      <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(category) }} />
                                      <span className="truncate">{categoryLabel(category, vi)}</span>
                                    </span>
                                    {/* Mã SKU chữ đều (là mã), phần "món n" chữ thường. */}
                                    <span className="block text-xs leading-tight break-words text-ink-subtle">
                                      <span className="font-mono">{u.sku}</span>
                                      {label.startsWith(u.sku) ? label.slice(u.sku.length) : ` · ${label}`}
                                    </span>
                                  </>
                                ) : (
                                  <span className="block truncate text-sm text-ink">{label}</span>
                                )}
                              </span>
                              {custom ? (
                                <>
                                  <Button variant="ghost" size="sm" iconOnly className="size-7" aria-label={t(`Đưa ${label} lên`, `Move ${label} up`)} disabled={busy || index === 0} onClick={() => swap(p.id, shown, index, -1)}>
                                    <ArrowUp aria-hidden />
                                  </Button>
                                  <Button variant="ghost" size="sm" iconOnly className="size-7" aria-label={t(`Đưa ${label} xuống`, `Move ${label} down`)} disabled={busy || index === shown.length - 1} onClick={() => swap(p.id, shown, index, 1)}>
                                    <ArrowDown aria-hidden />
                                  </Button>
                                </>
                              ) : null}
                              {mine.length > 1 ? (
                                <Select
                                  aria-label={t(`Kiện của ${label}`, `Parcel of ${label}`)}
                                  controlSize="sm"
                                  className="w-[5.25rem] shrink-0"
                                  value={String(p.id)}
                                  onChange={(next) => moveTo(id, Number(next))}
                                  options={mine.map((x) => ({ value: String(x.id), label: `${t('Kiện', 'Parcel')} ${String(numberOf(x.id))}` }))}
                                />
                              ) : null}
                            </li>
                          )
                        })}
                      </ol>
                      {custom ? (
                        <p className="border-t border-line px-3.5 py-2 text-xs text-ink-muted">
                          {t('Kéo hoặc dùng ↑↓ để đặt theo ý bạn: món đặt trước nằm dưới, hình 3D xếp đúng theo thứ tự này. Chưa đúng luật an toàn thì hệ thống chỉ nhắc, vẫn lưu được.', 'Drag or use ↑↓ to order as you wish: earlier items go underneath and the 3D view follows this order exactly. A safety rule that is not met only gets a reminder; you can still save.')}
                        </p>
                      ) : null}
                    </section>
                  )
                })}
              </div>
              {/* Thêm kiện là một dải mảnh dưới các thẻ: bấm để thêm, hoặc thả món vào để tách ra kiện mới. */}
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => addParcel(scope)}
                onDragOver={(event) => {
                  if (!droppable) return
                  event.preventDefault()
                  setOver('new')
                }}
                onDragLeave={() => setOver((value) => (value === 'new' ? null : value))}
                onDrop={(event) => {
                  event.preventDefault()
                  if (droppable && dragging) addParcel(scope, dragging)
                  setOver(null)
                  setDragging(null)
                }}
                className={cn(
                  'h-auto w-full flex-wrap justify-center gap-x-2 gap-y-0.5 rounded-lg border border-dashed px-3 text-sm font-normal whitespace-normal text-ink-muted hover:border-primary hover:text-primary',
                  droppable ? 'py-6' : 'py-2.5',
                  over === 'new' && droppable ? 'border-primary bg-primary-soft text-primary' : 'border-line-strong',
                )}
              >
                <Plus aria-hidden className="size-4" />
                <span className="font-medium">{t('Thêm kiện', 'Add a parcel')}</span>
                <span className="text-xs">{t('hoặc thả món vào đây để tách ra kiện mới', 'or drop an item here to split it off')}</span>
              </Button>
            </fieldset>
          )
        })}
      </div>

      {/* Tổng kết và nút Lưu đứng yên bên phải, luôn thấy khi cuộn danh sách kiện. */}
      <aside className="min-w-0 space-y-4 self-start rounded-lg border border-line bg-surface-alt p-4 lg:sticky lg:top-0" aria-label={t('Tổng kết và lưu', 'Summary and save')}>
        <div aria-live="polite" className="space-y-2">
          <h3 className="text-sm font-semibold text-ink">{t('Bản đang thử', 'This draft')}</h3>
          {structure ? (
            <p className="text-sm text-warning">{structure}</p>
          ) : current?.error ? (
            <p className="text-sm text-danger">{current.error}</p>
          ) : !total ? (
            <p className="text-sm text-ink-muted">{t('Đang xếp thử…', 'Trial-packing…')}</p>
          ) : (
            <div className={cn('space-y-4 transition-opacity', checking && 'opacity-50')} aria-busy={checking}>
              <p className={cn('text-sm', total.ok ? 'text-ink' : 'text-danger')}>
                {total.ok
                  ? t(`Xếp thử được cả ${String(total.parcels.length)} kiện.`, `All ${String(total.parcels.length)} parcel(s) fit.`)
                  : t(
                      `Còn ${String(failing)} kiện chưa xếp được. Đổi thùng, để hệ thống tự chọn, hoặc chuyển bớt món sang kiện khác.`,
                      `${String(failing)} parcel(s) do not fit yet. Change the box, let the system pick, or move items out.`,
                    )}
              </p>
              {reminded > 0 ? (
                <p className="text-sm text-warning">
                  {t(`${String(reminded)} kiện có lời nhắc. Vẫn lưu được.`, `${String(reminded)} parcel(s) have a reminder. Saving is still allowed.`)}
                </p>
              ) : null}
              <dl className="divide-y divide-line text-sm">
                {total.packagingCostVnd != null ? (
                  <div className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-ink-muted">{t('Bao bì bản này', 'Packaging, this draft')}</dt>
                    <dd className="font-semibold tabular-nums text-ink">{vnd(total.packagingCostVnd, vi)}</dd>
                  </div>
                ) : null}
                <div className="flex items-baseline justify-between gap-3 py-1.5">
                  <dt className="text-ink-muted">{t('Kế hoạch đang có', 'Current plan')}</dt>
                  <dd className="tabular-nums text-ink">{vnd(total.currentPackagingCostVnd, vi)}</dd>
                </div>
                {delta != null ? (
                  <div className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-ink-muted">{t('Chênh lệch', 'Difference')}</dt>
                    <dd className={cn('font-semibold tabular-nums', delta > 0 ? 'text-warning' : delta < 0 ? 'text-success' : 'text-ink')}>
                      {delta === 0 ? t('không đổi', 'none') : `${delta > 0 ? '+' : '−'}${vnd(Math.abs(delta), vi)}`}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          )}
        </div>
        <Select
          label={t('Vì sao cấu hình lại?', 'Why reconfigure?')}
          placeholder={t('Chọn lý do', 'Choose a reason')}
          value={reason}
          onChange={(next) => setReason(next as AdjustmentReason)}
          options={ADJUSTMENT_REASONS.map((key) => ({ value: key, label: vi ? PACKING_REASON_LABELS[key].vi : PACKING_REASON_LABELS[key].en }))}
        />
        <Input
          label={reason === 'OTHER' ? t('Ghi rõ lý do', 'Describe the reason') : t('Ghi chú thêm (không bắt buộc)', 'Extra note (optional)')}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {problem ? (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        ) : null}
        <Button className="w-full" loading={busy} disabled={fresh !== null && !fresh.ok} onClick={() => void save()}>
          {t('Lưu cấu hình', 'Save configuration')}
        </Button>
        <p className="text-xs text-ink-muted">
          {t('Lưu là áp ngay. Bạn chấp nhận và bắt đầu đóng được, không cần người khác duyệt.', 'Saving applies at once. You can accept and start packing; no second approver needed.')}
        </p>
      </aside>
    </div>
  )
}

/** Kết quả xếp thử của một kiện: độ đầy, cân, tiền bao bì (kèm thùng hệ thống chọn), hoặc câu nói rõ vì sao chưa được. */
function ParcelCheck({ result, empty, vi }: { result: ReconfigurePreview['parcels'][number] | null; empty: boolean; vi: boolean }) {
  const t = (a: string, b: string): string => (vi ? a : b)
  if (empty) return <p className="text-xs text-ink-muted">{t('Kiện chưa có món sẽ không được lưu.', 'An empty parcel is not saved.')}</p>
  if (!result) return null
  if (!result.ok) {
    return (
      <p className="flex items-start gap-1.5 text-sm text-danger">
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>{result.message ?? t('Chưa xếp được kiện này.', 'This parcel does not fit yet.')}</span>
      </p>
    )
  }
  const parts = [
    result.auto ? t(`Hệ thống chọn ${result.boxCode ?? ''}`, `System picked ${result.boxCode ?? ''}`) : '',
    result.fillRatio != null ? t(`đầy ${String(Math.round(result.fillRatio * 100))}%`, `${String(Math.round(result.fillRatio * 100))}% full`) : '',
    result.estimatedWeightG != null ? `${(result.estimatedWeightG / 1000).toLocaleString(vi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 2 })} kg` : '',
    result.packagingCostVnd != null ? t(`bao bì ${vnd(result.packagingCostVnd, vi)}`, `packaging ${vnd(result.packagingCostVnd, vi)}`) : '',
  ].filter(Boolean)
  const line = parts.join(' · ')
  // Tiền bao bì gồm những khoản nào: thùng / túi + vật tư + phần còn lại (túi zip bọc món, lớp lót đáy).
  const materials = (result.materials ?? []).reduce((sum, m) => sum + m.costVnd, 0)
  const box = result.boxPriceVnd ?? 0
  const rest = (result.packagingCostVnd ?? 0) - box - materials
  const split =
    result.packagingCostVnd != null && result.materials !== undefined
      ? [
          t(`thùng / túi ${vnd(box, vi)}`, `box ${vnd(box, vi)}`),
          t(`vật tư ${vnd(materials, vi)}`, `materials ${vnd(materials, vi)}`),
          ...(rest > 0 ? [t(`túi zip, lót đáy ${vnd(rest, vi)}`, `zip bags, bottom layer ${vnd(rest, vi)}`)] : []),
        ].join(' + ')
      : ''
  return (
    <div className="space-y-0.5">
      <p className="text-sm text-ink">{line.charAt(0).toUpperCase() + line.slice(1)}</p>
      {split ? <p className="text-xs text-ink-muted">{t(`Bao bì gồm: ${split}`, `Packaging: ${split}`)}</p> : null}
    </div>
  )
}

/**
 * AOFP-881 — vật tư của một kiện. Mặc định hệ thống tính theo luật chọn vật tư; người đóng bấm sửa một dòng là kiện
 * chuyển sang "bạn chọn" kể từ đúng danh sách hệ thống vừa tính, và có lối quay về theo luật.
 */
function ParcelMaterials({
  vi,
  number,
  busy,
  chosen,
  computed,
  catalog,
  onChange,
}: {
  vi: boolean
  number: number
  busy: boolean
  /** Danh sách người đóng tự chọn; null = theo luật. */
  chosen: { code: string; quantity: number }[] | null
  /** Danh sách hệ thống tính ở lượt xếp thử gần nhất (kèm tiền). */
  computed: NonNullable<ReconfigurePreview['parcels'][number]['materials']>
  catalog: NonNullable<ReconfigureOptions['materials']>
  onChange: (materials: { code: string; quantity: number }[] | null) => void
}) {
  const t = (a: string, b: string): string => (vi ? a : b)
  const current = chosen ?? computed.flatMap((m) => (m.code ? [{ code: m.code, quantity: m.quantity }] : []))
  const specOf = (code: string) => catalog.find((m) => m.code === code)
  const rows = current.map((m) => ({ ...m, name: specOf(m.code)?.name ?? computed.find((x) => x.code === m.code)?.name ?? m.code, priceVnd: specOf(m.code)?.priceVnd ?? null }))
  const addable = catalog.filter((m) => !current.some((x) => x.code === m.code))
  const total = rows.reduce((sum, m) => sum + (m.priceVnd ?? 0) * m.quantity, 0)
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-xs font-medium text-ink-muted">
          {chosen ? t('Vật tư: bạn chọn', 'Materials: your choice') : t('Vật tư: hệ thống tính theo luật', 'Materials: by the rules')}
          {rows.length > 0 ? ` · ${vnd(total, vi)}` : ''}
        </span>
        {chosen ? (
          <Button variant="link" size="sm" className="text-xs" disabled={busy} onClick={() => onChange(null)}>
            {t('Theo luật của hệ thống', 'Use the rules')}
          </Button>
        ) : null}
      </div>
      {rows.length === 0 ? <p className="text-xs text-ink-muted">{t('Kiện này không dùng vật tư nào.', 'No materials for this parcel.')}</p> : null}
      <ul className="space-y-1">
        {rows.map((m) => (
          <li key={m.code} className="flex items-center gap-2 rounded-md bg-surface-alt px-2 py-1">
            <span className="min-w-0 flex-1 truncate text-sm text-ink">{m.name}</span>
            {m.priceVnd != null ? <span className="shrink-0 text-xs tabular-nums text-ink-muted">{vnd(m.priceVnd * m.quantity, vi)}</span> : null}
            <Button variant="ghost" size="sm" iconOnly className="size-7" disabled={busy} aria-label={t(`Bớt ${m.name} ở kiện ${String(number)}`, `Less ${m.name} in parcel ${String(number)}`)} onClick={() => onChange(setMaterial(current, m.code, m.quantity - 1))}>
              <Minus aria-hidden className="size-4" />
            </Button>
            <span className="w-6 shrink-0 text-center text-sm font-medium tabular-nums text-ink">{m.quantity}</span>
            <Button variant="ghost" size="sm" iconOnly className="size-7" disabled={busy || m.quantity >= 99} aria-label={t(`Thêm ${m.name} ở kiện ${String(number)}`, `More ${m.name} in parcel ${String(number)}`)} onClick={() => onChange(setMaterial(current, m.code, m.quantity + 1))}>
              <Plus aria-hidden className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
      {addable.length > 0 ? (
        <Select
          aria-label={t(`Thêm vật tư cho kiện ${String(number)}`, `Add a material to parcel ${String(number)}`)}
          controlSize="sm"
          wrapperClassName="w-full min-w-0"
          placeholder={t('Thêm vật tư…', 'Add a material…')}
          value=""
          disabled={busy}
          onChange={(code) => {
            if (code) onChange(setMaterial(current, code, 1))
          }}
          options={addable.map((m) => ({ value: m.code, label: `${m.name} · ${vnd(m.priceVnd, vi)} / ${m.unit}` }))}
        />
      ) : null}
    </div>
  )
}

/** Trả nhóm về bước lấy hàng: khai món phải lấy lại (hỏng thì loại bỏ, lấy nhầm thì nhập lại kệ). */
export function BackToPickingForm({
  groupId,
  plan,
  vi,
  onDone,
}: {
  groupId: string
  plan: PackingPlan
  vi: boolean
  onDone: (next: PackingPlan) => void
}) {
  const skus = useMemo(() => [...new Set(plan.parcels.flatMap((p) => (p.placements ?? []).map((q) => q.sku)))], [plan])
  const [sku, setSku] = useState(skus[0] ?? '')
  const [qty, setQty] = useState('1')
  const [restock, setRestock] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const t = (a: string, b: string): string => (vi ? a : b)

  async function submit(): Promise<void> {
    const quantity = Number(qty)
    if (!sku.trim() || !Number.isInteger(quantity) || quantity < 1) {
      setProblem(t('Nhập SKU và số lượng từ 1 trở lên.', 'Enter a SKU and a quantity of 1 or more.'))
      return
    }
    setProblem(null)
    setBusy(true)
    try {
      onDone(await backToPicking(groupId, { expectedVersion: plan.version, items: [{ sku: sku.trim(), quantity, restock }], note: note.trim() || undefined }))
    } catch (err: unknown) {
      setProblem(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface p-3 text-sm">
      <p className="font-semibold text-ink">{t('Món phải lấy lại', 'Items to pick again')}</p>
      <div className="flex flex-wrap gap-2">
        {skus.length > 0 ? (
          <Select searchable aria-label="SKU" controlSize="sm" className="w-64" value={sku} onChange={setSku} options={skus.map((s) => ({ value: s, label: s }))} />
        ) : (
          // Kế hoạch tính lỗi không có danh sách món: gõ mã SKU.
          <Input controlSize="sm" className="w-64" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU" aria-label="SKU" />
        )}
        <Input controlSize="sm" className="w-24" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" aria-label={t('Số lượng', 'Quantity')} />
      </div>
      <label className="flex items-center gap-2 text-xs">
        <Checkbox checked={restock} onChange={(e) => setRestock(e.target.checked)} />
        {t('Hàng còn tốt (lấy nhầm), nhập lại kệ. Bỏ trống nếu hàng hỏng.', 'Good item picked by mistake, restock it. Leave unchecked if damaged.')}
      </label>
      <Input controlSize="sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Ghi chú (tuỳ chọn)', 'Note (optional)')} aria-label={t('Ghi chú', 'Note')} />
      {problem ? (
        <p role="alert" className="text-xs text-danger">
          {problem}
        </p>
      ) : null}
      <Button variant="secondary" loading={busy} onClick={() => void submit()}>
        {t('Xác nhận trả về lấy hàng', 'Confirm back to picking')}
      </Button>
    </div>
  )
}

function rejectionText(plan: PackingPlan, vi: boolean): string {
  const raw = plan.rejectionReason ?? ''
  const code = (plan.rejection?.reasonCode ?? raw.split(':')[0] ?? '') as RejectReason
  const label = PACKING_REASON_LABELS[code]
  const note = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1).trim() : ''
  const head = label ? (vi ? label.vi : label.en) : raw
  return note ? `${head} — ${note}` : head || (vi ? 'Không ghi lý do' : 'No reason')
}

/**
 * Kế hoạch tính lỗi, hoặc bị từ chối từ trước khi gỡ Từ chối (dữ liệu cũ): nhóm đứng ở `picked`, cron không tự tính lại.
 * Ba lối ra: Tính lại, Cấu hình lại, Trả về lấy hàng.
 */
export function PlanRedoPanel({
  groupId,
  plan,
  vi,
  canAct,
  onPlan,
  onDone,
}: {
  groupId: string
  plan: PackingPlan
  vi: boolean
  /** Packaging Staff / Admin — BE chỉ cho 2 vai trò này. */
  canAct: boolean
  onPlan: (next: PackingPlan) => void
  /** Sau khi xử lý xong: tải lại hàng đợi. */
  onDone: (message: string) => void
}) {
  const [mode, setMode] = useState<'none' | 'reconfigure' | 'back'>('none')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const t = (a: string, b: string): string => (vi ? a : b)
  const rejected = plan.status === 'rejected'
  const locked = busy || !canAct

  async function onRecompute(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const next = await recomputePackingPlan(groupId, plan.version)
      onPlan(next)
      if (next.status === 'failed') {
        setError(
          t(
            `Không tính được: ${next.failureReason ?? 'lỗi không rõ'}. Nhờ kho đo SKU rồi tính lại, hoặc cấu hình lại.`,
            `Could not compute: ${next.failureReason ?? 'unknown error'}. Measure the SKU and recompute, or reconfigure.`,
          ),
        )
        return
      }
      onDone(t('Đã tính kế hoạch mới. Nhóm chuyển sang «Chờ chấp nhận kế hoạch».', 'New plan computed. Group moved to pending approval.'))
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-danger/40 bg-danger-soft p-4">
      <div className="space-y-1">
        <p className="text-sm font-semibold text-danger">
          {rejected
            ? `${t('Kế hoạch đã bị từ chối', 'Plan was rejected')}: ${rejectionText(plan, vi)}`
            : `${t('Chưa tính được kế hoạch', 'The plan could not be computed')}${plan.failureReason ? `: ${plan.failureReason}` : ''}`}
        </p>
        {rejected ? (
          <p className="text-xs text-danger">
            {t('Bởi', 'By')} {plan.rejection?.rejectedByName ?? '—'}
            {plan.rejectedAt ? ` · ${formatDateTime(plan.rejectedAt)}` : ''}
          </p>
        ) : null}
      </div>

      {busy ? <p className="text-sm text-danger">{t('Đang tính kế hoạch mới…', 'Computing a new plan…')}</p> : null}

      <div className="flex flex-wrap gap-2">
        <Button disabled={locked} icon={<RefreshCw aria-hidden />} onClick={() => void onRecompute()}>
          {t('Tính lại kế hoạch', 'Recompute plan')}
        </Button>
        <Button variant="secondary" disabled={locked} aria-expanded={mode === 'reconfigure'} onClick={() => setMode(mode === 'reconfigure' ? 'none' : 'reconfigure')}>
          {t('Cấu hình lại', 'Reconfigure')}
        </Button>
        <Button variant="secondary" disabled={locked} aria-expanded={mode === 'back'} onClick={() => setMode(mode === 'back' ? 'none' : 'back')}>
          {t('Trả về lấy hàng', 'Back to picking')}
        </Button>
      </div>
      {!canAct ? (
        <p className="text-xs text-danger">{t('Chỉ Nhân viên đóng gói hoặc Admin xử lý được kế hoạch này.', 'Only packing staff or Admin can resolve this plan.')}</p>
      ) : null}

      {mode === 'back' && canAct ? (
        <BackToPickingForm
          groupId={groupId}
          plan={plan}
          vi={vi}
          onDone={(next) => {
            onPlan(next)
            onDone(t('Đã trả về lấy hàng. Kho quét bù số món đã khai.', 'Sent back to picking.'))
          }}
        />
      ) : null}

      {mode === 'reconfigure' && canAct ? (
        <div className="rounded-lg border border-line bg-surface p-3">
          <ReconfigureForm
            groupId={groupId}
            plan={plan}
            vi={vi}
            onSaved={(next, learned) => {
              onPlan(next)
              onDone(
                `${t('Đã lưu cấu hình. Nhóm chuyển sang «Chờ chấp nhận kế hoạch», bạn chấp nhận được ngay.', 'Configuration saved. The group is pending approval and you can accept it.')} ${learnedMessage(learned, vi)}`.trim(),
              )
            }}
          />
        </div>
      ) : null}

      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  )
}
