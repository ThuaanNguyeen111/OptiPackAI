import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, CircleAlert, CircleCheck, GripVertical, Plus, RefreshCw } from 'lucide-react'
import {
  backToPicking,
  getReconfigureOptions,
  previewReconfigure,
  recomputePackingPlan,
  reconfigurePackingPlan,
  type ReconfigureOptions,
  type ReconfigurePreview,
  type ReconfigureProposal,
} from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { vnd } from '../../lib/packing-estimate-view'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { LoadingSkeleton } from '../ui/Spinner'
import { ADJUSTMENT_REASONS, PACKING_REASON_LABELS, type AdjustmentReason, type PackingPlan, type RejectReason } from '../../types/packing-plan'
import {
  AUTO_BOX,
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
/** Mã lỗi BE khi thứ tự đặt người đóng tự chọn sai luật món đỡ đặt trước. */
const ORDER_INVALID = 'PACKING_ORDER_INVALID'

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
  const previewKey = options && !structure ? JSON.stringify(sent.map(({ boxCode, items, ordered }) => ({ boxCode, items, ordered }))) : null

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

  const boxOptions = (selected: string) => [
    { value: AUTO_BOX, label: t('Hệ thống tự chọn (nhỏ nhất chứa vừa)', 'Let the system pick (smallest that fits)') },
    // Giữ mã đang chọn dù thùng đó đã tắt khỏi danh mục.
    ...(selected && selected !== AUTO_BOX && !options.boxes.some((b) => b.code === selected) ? [{ value: selected, label: selected }] : []),
    ...options.boxes.map((b) => ({
      value: b.code,
      label: `${b.code} · ${b.sizeCm.join('×')} cm · ${b.kind === 'mailer' ? t('túi', 'mailer') : t('thùng', 'box')} (${t('còn', 'left')} ${String(b.available)})`,
    })),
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
  const canDrop = (scope: string): boolean => dragging !== null && unitOf(dragging) !== undefined && scopeOf(unitOf(dragging) as ReconfigureUnit) === scope

  async function save(): Promise<void> {
    const issue = draftProblem(units, parcels, assign, reason, note, vi)
    setProblem(issue)
    if (issue || reason === '') return
    setBusy(true)
    try {
      const { plan: next, learned } = await reconfigurePackingPlan(groupId, {
          expectedVersion: plan.version,
          parcels: sent.map(({ boxCode, items, ordered }) => ({ boxCode, items, ordered })),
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

  const total = current?.data ?? null
  const delta = total?.packagingCostVnd != null ? total.packagingCostVnd - total.currentPackagingCostVnd : null

  return (
    <div className="min-w-0 space-y-4 text-sm">
      <p className="text-xs text-ink-muted">
        {t(
          'Kéo món sang kiện khác, hoặc thả vào ô "Thêm kiện". Thùng có thể để hệ thống tự chọn. Mỗi lần đổi, hệ thống xếp thử ngay và báo trên từng kiện; chưa bấm Lưu thì kế hoạch chưa đổi.',
          'Drag items to another parcel, or drop them on "Add a parcel". The system can pick the box. Every change is trial-packed at once and reported on each parcel; nothing changes until you save.',
        )}
      </p>
      {scopes.map((scope, scopeIndex) => {
        const mine = parcels.filter((p) => p.scope === scope)
        const items = units.filter((u) => scopeOf(u) === scope)
        const orderCodes = [...new Set(items.map((u) => u.platformOrderId).filter((c): c is string => c !== null))]
        const shared = new Set(items.map((u) => u.orderId)).size > 1
        const droppable = canDrop(scope)
        return (
          <fieldset key={scope} className="min-w-0 space-y-3">
            <legend className="text-xs font-semibold text-ink">
              {shared ? t(`Đóng chung ${String(orderCodes.length)} đơn`, `${String(orderCodes.length)} orders packed together`) : `${t('Đơn', 'Order')} ${String(scopeIndex + 1)}`}
              {orderCodes.length > 0 ? ` · ${orderCodes.join(', ')}` : ''}
            </legend>
            {/* Cột tự chia theo bề rộng: 1 kiện thì thẻ rộng nửa hộp, nhiều kiện thì xếp 2–3 cột. */}
            <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))]">
              {mine.map((p) => {
                const mineItems = itemsOfParcel(p, units, assign)
                const result = resultOf(p.id)
                const custom = p.order !== null
                // Một danh sách duy nhất: tự chọn thì theo thứ tự người đóng; không thì theo thứ tự hệ thống vừa xếp thử.
                const system = custom ? null : systemOrder(p.id, mineItems)
                const shown = system ? [...mineItems].sort((a, b) => system.indexOf(unitId(a)) - system.indexOf(unitId(b))) : mineItems
                const numbered = custom || system !== null
                const number = numberOf(p.id)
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
                      'flex min-w-0 flex-col gap-2 rounded-lg border bg-surface p-3',
                      over === p.id ? 'border-primary ring-2 ring-primary/30' : result && !result.ok ? 'border-danger' : 'border-line',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">
                        {t('Kiện', 'Parcel')} {number}
                        <span className="ml-1.5 font-normal text-ink-muted">· {t(`${String(mineItems.length)} món`, `${String(mineItems.length)} item(s)`)}</span>
                      </span>
                      {mine.length > 1 ? (
                        <Button
                          variant="link"
                          size="sm"
                          className="text-xs text-danger"
                          disabled={busy}
                          title={t('Món của kiện này dồn sang kiện bên cạnh', 'Its items move to the neighbouring parcel')}
                          onClick={() => removeParcel(p)}
                        >
                          {t('Bỏ kiện', 'Remove')}
                        </Button>
                      ) : null}
                    </div>
                    <Select
                      searchable
                      aria-label={t(`Thùng của kiện ${String(number)}`, `Box of parcel ${String(number)}`)}
                      controlSize="sm"
                      wrapperClassName="w-full min-w-0"
                      placeholder={t('Chọn thùng hoặc túi', 'Pick a box or mailer')}
                      value={p.boxCode}
                      onChange={(next) => setParcels((all) => all.map((x) => (x.id === p.id ? { ...x, boxCode: next } : x)))}
                      options={boxOptions(p.boxCode)}
                    />
                    <ParcelCheck result={result} checking={checking && mineItems.length > 0} empty={mineItems.length === 0} vi={vi} />
                    {result && !result.ok && result.code === ORDER_INVALID && custom ? (
                      // Sai thứ tự đặt thì lối ra là trả việc sắp thứ tự cho hệ thống, không phải đổi thùng.
                      <Button variant="link" size="sm" className="self-start text-xs" disabled={busy} onClick={() => setOrder(p.id, null)}>
                        {t('Để hệ thống tính lại thứ tự đặt', 'Let the system work out the placing order')}
                      </Button>
                    ) : result && !result.ok && p.boxCode !== AUTO_BOX ? (
                      // Thùng đã chọn không vừa hoặc hết: giao lại việc chọn thùng cho hệ thống.
                      <Button
                        variant="link"
                        size="sm"
                        className="self-start text-xs"
                        disabled={busy}
                        onClick={() => setParcels((all) => all.map((x) => (x.id === p.id ? { ...x, boxCode: AUTO_BOX } : x)))}
                      >
                        {t('Để hệ thống tự chọn thùng cho kiện này', 'Let the system pick the box for this parcel')}
                      </Button>
                    ) : null}
                    {mineItems.length > 1 ? (
                      <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
                        <span className="text-ink-muted">
                          {custom
                            ? t('Thứ tự đặt món: bạn tự chọn', 'Placing order: yours')
                            : numbered
                              ? t('Thứ tự đặt món: hệ thống tính', 'Placing order: computed')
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
                    <ol className="divide-y divide-line rounded-md border border-line">
                      {shown.length === 0 ? (
                        <li className="px-2 py-3 text-center text-xs text-ink-muted">{t('Kéo món vào đây', 'Drag items here')}</li>
                      ) : null}
                      {shown.map((u, index) => {
                        const id = unitId(u)
                        const label = labelOf(u.itemKey)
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
                            }}
                            className={cn('flex min-w-0 cursor-grab items-center gap-1.5 px-1.5 py-1', dragging === id && 'opacity-50')}
                          >
                            <GripVertical aria-hidden className="size-4 shrink-0 text-ink-subtle" />
                            {numbered ? <span className="w-5 shrink-0 text-right text-xs tabular-nums text-ink-muted">{index + 1}</span> : null}
                            <span className="min-w-0 flex-1 text-xs text-ink" title={u.itemKey}>
                              {label}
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
                                className="w-24 shrink-0"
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
                      <p className="text-xs text-ink-muted">{t('Món đỡ bên dưới phải đặt trước món nằm trên nó; sai thì hệ thống báo ngay ở kiện này.', 'An item under another must be placed first; a wrong order is reported on this parcel at once.')}</p>
                    ) : null}
                  </section>
                )
              })}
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
                  'h-auto min-h-24 flex-col gap-1 self-start rounded-lg border border-dashed px-3 py-4 text-xs font-normal whitespace-normal text-ink-muted hover:border-primary hover:text-primary',
                  over === 'new' && droppable ? 'border-primary bg-primary-soft text-primary' : 'border-line-strong',
                )}
              >
                <Plus aria-hidden className="size-4" />
                <span className="font-medium">{t('Thêm kiện', 'Add a parcel')}</span>
                <span>{t('hoặc thả món vào đây để tách ra kiện mới', 'or drop an item here to split it off')}</span>
              </Button>
            </div>
          </fieldset>
        )
      })}

      <div className="rounded-lg border border-line bg-surface-alt px-3 py-2.5 text-sm" aria-live="polite">
        {structure ? (
          <p className="text-warning">{structure}</p>
        ) : current?.error ? (
          <p className="text-danger">{current.error}</p>
        ) : checking || !total ? (
          <p className="text-ink-muted">{t('Đang xếp thử…', 'Trial-packing…')}</p>
        ) : total.ok ? (
          <p className="text-ink">
            {t('Xếp thử được cả ', 'All ')}
            <span className="font-semibold">{t(`${String(total.parcels.length)} kiện`, `${String(total.parcels.length)} parcel(s) fit`)}</span>
            {' · '}
            {t('bao bì ', 'packaging ')}
            <span className="font-semibold tabular-nums">{vnd(total.packagingCostVnd ?? 0, vi)}</span>
            <span className="text-ink-muted">
              {' '}
              ({t('kế hoạch đang có', 'current plan')} {vnd(total.currentPackagingCostVnd, vi)}
              {delta ? `, ${delta > 0 ? '+' : '−'}${vnd(Math.abs(delta), vi)}` : ''})
            </span>
          </p>
        ) : (
          <p className="text-danger">
            {t(
              `Còn ${String(total.parcels.filter((x) => !x.ok).length)} kiện chưa xếp được. Đổi thùng, để hệ thống tự chọn, hoặc chuyển bớt món sang kiện khác.`,
              `${String(total.parcels.filter((x) => !x.ok).length)} parcel(s) do not fit yet. Change the box, let the system pick, or move items out.`,
            )}
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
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
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-muted">
          {t('Lưu là áp ngay. Bạn chấp nhận và bắt đầu đóng được, không cần người khác duyệt.', 'Saving applies at once. You can accept and start packing; no second approver needed.')}
        </p>
        <Button loading={busy} disabled={total !== null && !total.ok} onClick={() => void save()}>
          {t('Lưu cấu hình', 'Save configuration')}
        </Button>
      </div>
    </div>
  )
}

/** Kết quả xếp thử của một kiện: vừa (kèm bao bì, độ đầy, cân, tiền) hoặc câu nói rõ vì sao chưa được. */
function ParcelCheck({
  result,
  checking,
  empty,
  vi,
}: {
  result: ReconfigurePreview['parcels'][number] | null
  checking: boolean
  empty: boolean
  vi: boolean
}) {
  const t = (a: string, b: string): string => (vi ? a : b)
  if (empty) return <p className="text-xs text-ink-muted">{t('Kiện chưa có món sẽ không được lưu.', 'An empty parcel is not saved.')}</p>
  if (checking || !result) return <p className="text-xs text-ink-muted">{checking ? t('Đang xếp thử…', 'Trial-packing…') : ''}</p>
  if (!result.ok) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-danger">
        <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{result.message ?? t('Chưa xếp được kiện này.', 'This parcel does not fit yet.')}</span>
      </p>
    )
  }
  const parts = [
    result.auto ? t(`Hệ thống chọn ${result.boxCode ?? ''}`, `System picked ${result.boxCode ?? ''}`) : t('Vừa', 'Fits'),
    result.fillRatio != null ? t(`đầy ${String(Math.round(result.fillRatio * 100))}%`, `${String(Math.round(result.fillRatio * 100))}% full`) : '',
    result.estimatedWeightG != null ? `${(result.estimatedWeightG / 1000).toLocaleString(vi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 2 })} kg` : '',
    result.packagingCostVnd != null ? vnd(result.packagingCostVnd, vi) : '',
  ].filter(Boolean)
  return (
    <p className="flex items-start gap-1.5 text-xs text-success">
      <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span className="text-ink">{parts.join(' · ')}</span>
    </p>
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
