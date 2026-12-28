import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, RefreshCw } from 'lucide-react'
import {
  backToPicking,
  getReconfigureOptions,
  recomputePackingPlan,
  reconfigurePackingPlan,
  type ReconfigureOptions,
  type ReconfigureProposal,
} from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { LoadingSkeleton } from '../ui/Spinner'
import { ADJUSTMENT_REASONS, PACKING_REASON_LABELS, type AdjustmentReason, type PackingPlan, type RejectReason } from '../../types/packing-plan'
import { draftProblem, initialDraft, itemsOfParcel, learnedMessage, scopeOf, unitId, unitIndexOf, type ParcelDraft, type ReconfigureUnit } from './reconfigure-draft'
import { formatDateTime } from '../../utils/format'

/**
 * AOFP-772 — không đồng ý kế hoạch thì CẤU HÌNH LẠI ngay trên kế hoạch đó (thay Từ chối + Đóng thủ công):
 * chọn thùng / túi cho từng kiện, món nào vào kiện nào, thêm / bớt kiện. Hệ thống xếp lại vị trí trong đúng
 * thùng đã chọn nên hình 3D và các bước đặt món luôn theo cấu hình; không vừa thì báo kiện nào, thùng nào.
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

  if (!options) {
    return problem ? <p className="text-sm text-danger">{problem}</p> : <LoadingSkeleton label={t('Đang tải kế hoạch', 'Loading the plan')} rows={4} />
  }

  const boxOptions = (current: string) => [
    // Giữ mã đang chọn dù thùng đó đã tắt khỏi danh mục.
    ...(current && !options.boxes.some((b) => b.code === current) ? [{ value: current, label: current }] : []),
    ...options.boxes.map((b) => ({
      value: b.code,
      label: `${b.code} · ${b.sizeCm.join('×')} cm · ${b.kind === 'mailer' ? t('túi', 'mailer') : t('thùng', 'box')} (${t('còn', 'left')} ${String(b.available)})`,
    })),
  ]
  const numberOf = (id: number): number => parcels.findIndex((p) => p.id === id) + 1

  async function save(): Promise<void> {
    const issue = draftProblem(units, parcels, assign, reason, note, vi)
    setProblem(issue)
    if (issue || reason === '') return
    setBusy(true)
    try {
      const { plan: next, learned } = await reconfigurePackingPlan(groupId, {
          expectedVersion: plan.version,
          parcels: parcels.map((p) => ({
            boxCode: p.boxCode,
            items: itemsOfParcel(p, units, assign).map((u) => ({ orderId: u.orderId, itemKey: u.itemKey })),
            ordered: p.order !== null,
          })),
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

  return (
    <div className="min-w-0 space-y-3 text-sm">
      <p className="text-xs text-ink-muted">
        {t(
          'Chọn thùng hoặc túi cho từng kiện và món nào vào kiện nào. Hệ thống tự xếp lại vị trí trong thùng bạn chọn; không vừa thì báo ngay.',
          'Pick a box or mailer for each parcel and which items go where. The system re-arranges positions inside the box you pick, and tells you if it does not fit.',
        )}
      </p>
      {scopes.map((scope, scopeIndex) => {
        const mine = parcels.filter((p) => p.scope === scope)
        const items = units.filter((u) => scopeOf(u) === scope)
        const orderCodes = [...new Set(items.map((u) => u.platformOrderId).filter((c): c is string => c !== null))]
        const shared = new Set(items.map((u) => u.orderId)).size > 1
        return (
          <fieldset key={scope} className="min-w-0 space-y-3 rounded-lg border border-line p-3">
            <legend className="px-1 text-xs font-semibold text-ink">
              {shared ? t(`Đóng chung ${String(orderCodes.length)} đơn`, `${String(orderCodes.length)} orders packed together`) : `${t('Đơn', 'Order')} ${String(scopeIndex + 1)}`}
              {orderCodes.length > 0 ? ` · ${orderCodes.join(', ')}` : ''}
            </legend>
            {mine.map((p) => (
              <div key={p.id} className="min-w-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">
                    {t('Kiện', 'Parcel')} {numberOf(p.id)}
                  </span>
                  <Button
                    variant="link"
                    size="sm"
                    className="text-xs text-danger"
                    disabled={busy}
                    onClick={() => {
                      setParcels((all) => all.filter((x) => x.id !== p.id))
                      setAssign((a) => Object.fromEntries(Object.entries(a).filter(([, v]) => v !== p.id)))
                    }}
                  >
                    {t('Bỏ kiện', 'Remove')}
                  </Button>
                </div>
                <Select
                  searchable
                  aria-label={t(`Thùng của kiện ${String(numberOf(p.id))}`, `Box of parcel ${String(numberOf(p.id))}`)}
                  controlSize="sm"
                  wrapperClassName="w-full min-w-0"
                  placeholder={t('Chọn thùng hoặc túi', 'Pick a box or mailer')}
                  value={p.boxCode}
                  onChange={(next) => setParcels((all) => all.map((x) => (x.id === p.id ? { ...x, boxCode: next } : x)))}
                  options={boxOptions(p.boxCode)}
                />
                <PlacingOrder
                  parcel={p}
                  number={numberOf(p.id)}
                  items={itemsOfParcel(p, units, assign)}
                  vi={vi}
                  busy={busy}
                  onChange={(order) => setParcels((all) => all.map((x) => (x.id === p.id ? { ...x, order } : x)))}
                />
              </div>
            ))}
            <Button
              variant="link"
              size="sm"
              className="text-xs"
              disabled={busy}
              onClick={() => setParcels((all) => [...all, { id: Math.max(0, ...all.map((x) => x.id)) + 1, scope, boxCode: '', order: null }])}
            >
              {t('+ Thêm kiện', '+ Add a parcel')}
            </Button>
            <ul className="divide-y divide-line rounded-md border border-line">
              {items.map((u) => {
                const unitNo = unitIndexOf(u.itemKey)
                const id = unitId(u)
                return (
                  <li key={id} className="flex min-w-0 items-center gap-2 px-2 py-1.5">
                    <span className="min-w-0 flex-1 break-all text-xs text-ink" title={u.itemKey}>
                      {u.sku}
                      {unitNo ? <span className="text-ink-muted"> · {t('món', 'unit')} {unitNo}</span> : null}
                    </span>
                    {mine.length === 0 ? (
                      <span className="shrink-0 text-xs text-warning">{t('Chưa có kiện', 'No parcel')}</span>
                    ) : (
                      <Select
                        aria-label={t(`Kiện của món ${u.itemKey}`, `Parcel of ${u.itemKey}`)}
                        controlSize="sm"
                        className="w-28 shrink-0"
                        placeholder={t('Chọn kiện', 'Parcel')}
                        value={mine.some((p) => p.id === assign[id]) ? String(assign[id]) : ''}
                        onChange={(next) => setAssign((a) => ({ ...a, [id]: Number(next) }))}
                        options={mine.map((p) => ({ value: String(p.id), label: `${t('Kiện', 'Parcel')} ${String(numberOf(p.id))}` }))}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </fieldset>
        )
      })}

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-muted">
          {t('Lưu là áp ngay. Bạn chấp nhận và bắt đầu đóng được, không cần người khác duyệt.', 'Saving applies at once. You can accept and start packing; no second approver needed.')}
        </p>
        <Button loading={busy} onClick={() => void save()}>
          {t('Lưu cấu hình', 'Save configuration')}
        </Button>
      </div>
    </div>
  )
}

/**
 * AOFP-772 — thứ tự đặt món của một kiện khi cấu hình lại. Mặc định để hệ thống tính; người đóng tự chọn thì dùng ↑↓.
 * Vị trí từng món vẫn do hệ thống xếp trong thùng đã chọn; thứ tự sai luật (đặt món nằm trên trước món đỡ) thì BE báo lúc lưu.
 */
function PlacingOrder({
  parcel,
  number,
  items,
  vi,
  busy,
  onChange,
}: {
  parcel: ParcelDraft
  number: number
  items: ReconfigureUnit[]
  vi: boolean
  busy: boolean
  onChange: (order: string[] | null) => void
}) {
  const t = (a: string, b: string): string => (vi ? a : b)
  if (items.length < 2) return null
  if (parcel.order === null) {
    return (
      <Button variant="link" size="sm" className="text-xs" disabled={busy} onClick={() => onChange(items.map(unitId))}>
        {t('Tự chọn thứ tự đặt món', 'Choose the placing order')}
      </Button>
    )
  }
  const move = (index: number, by: -1 | 1): void => {
    const ids = items.map(unitId)
    const [a, b] = [ids[index], ids[index + by]]
    if (a === undefined || b === undefined) return
    ids[index] = b
    ids[index + by] = a
    onChange(ids)
  }
  return (
    <div className="space-y-1 rounded-md border border-line p-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink">{t(`Thứ tự đặt món · kiện ${String(number)}`, `Placing order · parcel ${String(number)}`)}</p>
        <Button variant="link" size="sm" className="text-xs" disabled={busy} onClick={() => onChange(null)}>
          {t('Để hệ thống tính', 'Let the system decide')}
        </Button>
      </div>
      <ol className="space-y-1">
        {items.map((u, index) => (
          <li key={unitId(u)} className="flex items-center gap-2 text-xs text-ink">
            <span className="w-5 shrink-0 text-right tabular-nums text-ink-muted">{index + 1}</span>
            <span className="min-w-0 flex-1 break-all">{u.itemKey}</span>
            <Button variant="ghost" size="sm" iconOnly aria-label={t(`Đưa ${u.itemKey} lên`, `Move ${u.itemKey} up`)} disabled={busy || index === 0} onClick={() => move(index, -1)}>
              <ArrowUp aria-hidden />
            </Button>
            <Button variant="ghost" size="sm" iconOnly aria-label={t(`Đưa ${u.itemKey} xuống`, `Move ${u.itemKey} down`)} disabled={busy || index === items.length - 1} onClick={() => move(index, 1)}>
              <ArrowDown aria-hidden />
            </Button>
          </li>
        ))}
      </ol>
      <p className="text-xs text-ink-muted">{t('Món đỡ bên dưới phải đặt trước món nằm trên nó; sai thì hệ thống báo khi lưu.', 'An item under another must be placed first; the system checks on save.')}</p>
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
