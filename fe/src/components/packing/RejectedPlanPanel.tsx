import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import {
  backToPicking,
  manualPackPlan,
  recomputePackingPlan,
} from '../../api/packing-plan.api'
import { listPackagingMaterials, type PackagingMaterialStock } from '../../api/packaging-materials.api'
import { formatApiError } from '../../lib/api'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { PACKING_REASON_LABELS, type PackingPlan, type RejectReason } from '../../types/packing-plan'
import {
  initialManualDraft,
  manualDraftProblem,
  unitIndexOf,
  unitsOfPlan,
  type ManualParcelDraft,
  type ManualUnit,
} from './manual-pack-draft'
import { formatDateTime } from '../../utils/format'
/**
 * AOFP-322 — kế hoạch bị từ chối: nhóm về `picked`, cron không tự tính lại. Thẻ này là
 * 3 lối ra của BE: Tính lại (chính), Đóng gói thủ công, Trả về lấy hàng.
 */

function reasonText(plan: PackingPlan, vi: boolean): string {
  const raw = plan.rejectionReason ?? ''
  const code = (plan.rejection?.reasonCode ?? raw.split(':')[0] ?? '') as RejectReason
  const label = PACKING_REASON_LABELS[code]
  const note = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1).trim() : ''
  const head = label ? (vi ? label.vi : label.en) : raw
  return note ? `${head} — ${note}` : head || (vi ? 'Không ghi lý do' : 'No reason')
}

export function RejectedPlanPanel({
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
  /** Sau khi xử lý xong: tải lại hàng đợi (nhóm rời tab Đã lấy hàng). */
  onDone: (message: string) => void
}) {
  const [mode, setMode] = useState<'none' | 'manual' | 'back'>('none')
  const [busy, setBusy] = useState<'recompute' | 'manual' | 'back' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const units = useMemo(() => unitsOfPlan(plan), [plan])
  const skus = useMemo(() => [...new Set(units.map((u) => u.sku))], [units])
  const t = (a: string, b: string): string => (vi ? a : b)
  const locked = busy !== null || !canAct

  async function onRecompute(): Promise<void> {
    setBusy('recompute')
    setError(null)
    try {
      const next = await recomputePackingPlan(groupId, plan.version)
      onPlan(next)
      if (next.status === 'failed') {
        setError(
          t(
            `Không tính được: ${next.failureReason ?? 'lỗi không rõ'}. Nhờ kho đo SKU rồi tính lại.`,
            `Could not compute: ${next.failureReason ?? 'unknown error'}. Measure the SKU, then recompute.`,
          ),
        )
        return
      }
      onDone(t('Đã tính kế hoạch mới — nhóm chuyển sang «Chờ chấp nhận kế hoạch».', 'New plan computed — group moved to pending approval.'))
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-danger/40 bg-danger-soft p-4">
      <div className="space-y-1">
        <p className="text-sm font-semibold text-danger">
          {t('Kế hoạch đã bị từ chối', 'Plan was rejected')}: {reasonText(plan, vi)}
        </p>
        <p className="text-xs text-danger">
          {t('Bởi', 'By')} {plan.rejection?.rejectedByName ?? '—'}
          {plan.rejectedAt ? ` · ${formatDateTime(plan.rejectedAt)}` : ''}
          {plan.rejection?.overdue ? t(' · Quá hạn xử lý', ' · Overdue') : ''}
        </p>
      </div>

      {busy === 'recompute' ? (
        <p className="text-sm text-danger">{t('Đang tính kế hoạch mới…', 'Computing a new plan…')}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button disabled={locked} icon={<RefreshCw aria-hidden />} onClick={() => void onRecompute()}>
          {t('Tính lại kế hoạch', 'Recompute plan')}
        </Button>
        <Button variant="secondary" disabled={locked} onClick={() => setMode(mode === 'manual' ? 'none' : 'manual')}>
          {t('Đóng gói thủ công', 'Pack manually')}
        </Button>
        <Button variant="secondary" disabled={locked} onClick={() => setMode(mode === 'back' ? 'none' : 'back')}>
          {t('Trả về lấy hàng', 'Back to picking')}
        </Button>
      </div>
      {!canAct ? (
        <p className="text-xs text-danger">
          {t('Chỉ Nhân viên đóng gói hoặc Admin xử lý được kế hoạch bị từ chối.', 'Only packing staff or Admin can resolve a rejected plan.')}
        </p>
      ) : null}

      {mode === 'back' && canAct ? (
        <BackToPickingForm
          skus={skus}
          vi={vi}
          busy={busy !== null}
          onSubmit={async (items, note) => {
            setBusy('back')
            setError(null)
            try {
              onPlan(await backToPicking(groupId, { expectedVersion: plan.version, items, note }))
              onDone(t('Đã trả về lấy hàng — kho quét bù số món đã khai.', 'Sent back to picking.'))
            } catch (err: unknown) {
              setError(formatApiError(err))
            } finally {
              setBusy(null)
            }
          }}
        />
      ) : null}

      {mode === 'manual' && canAct ? (
        <ManualPackForm
          plan={plan}
          units={units}
          vi={vi}
          busy={busy !== null}
          onSubmit={async (parcels, note) => {
            setBusy('manual')
            setError(null)
            try {
              onPlan(await manualPackPlan(groupId, { expectedVersion: plan.version, parcels, note }))
              onDone(t('Đã lưu kế hoạch đóng tay — cần NGƯỜI KHÁC chấp nhận.', 'Manual plan saved — someone else must approve it.'))
            } catch (err: unknown) {
              setError(formatApiError(err))
            } finally {
              setBusy(null)
            }
          }}
        />
      ) : null}

      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  )
}

function BackToPickingForm({
  skus,
  vi,
  busy,
  onSubmit,
}: {
  skus: string[]
  vi: boolean
  busy: boolean
  onSubmit: (items: { sku: string; quantity: number; restock?: boolean }[], note?: string) => Promise<void>
}) {
  const [sku, setSku] = useState(skus[0] ?? '')
  const [qty, setQty] = useState('1')
  const [restock, setRestock] = useState(false)
  const [note, setNote] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const t = (a: string, b: string): string => (vi ? a : b)
  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface p-3 text-sm">
      <p className="font-semibold text-ink">{t('Món phải lấy lại', 'Items to pick again')}</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
        <Select searchable
          aria-label="SKU"
          controlSize="sm"
          wrapperClassName="w-64"
          value={sku}
          onChange={setSku}
          options={skus.map((s) => ({ value: s, label: s }))}
        />
        <Input controlSize="sm" wrapperClassName="w-24" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" aria-label={t('Số lượng', 'Quantity')} />
      </div>
      <label className="flex items-center gap-2 text-xs">
        <Checkbox checked={restock} onChange={(e) => setRestock(e.target.checked)} />
        {t('Hàng còn tốt (lấy nhầm), nhập lại kệ — bỏ trống nếu hàng hỏng', 'Good item picked by mistake, restock — leave unchecked if damaged')}
      </label>
      <Input controlSize="sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Ghi chú (tuỳ chọn)', 'Note (optional)')} aria-label={t('Ghi chú', 'Note')} />
      {problem ? <p className="text-xs text-danger">{problem}</p> : null}
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => {
          const quantity = Number(qty)
          if (!sku || !Number.isInteger(quantity) || quantity < 1) {
            setProblem(t('Chọn SKU và nhập số lượng ≥ 1.', 'Pick a SKU and a quantity ≥ 1.'))
            return
          }
          setProblem(null)
          void onSubmit([{ sku, quantity, restock }], note.trim() || undefined)
        }}
      >
        {t('Xác nhận trả về lấy hàng', 'Confirm back to picking')}
      </Button>
    </div>
  )
}

function ManualPackForm({
  plan,
  units,
  vi,
  busy,
  onSubmit,
}: {
  plan: PackingPlan
  units: ManualUnit[]
  vi: boolean
  busy: boolean
  onSubmit: (parcels: { orderId: string; boxCode: string; itemKeys: string[] }[], note: string) => Promise<void>
}) {
  const initial = useMemo(() => initialManualDraft(plan, units), [plan, units])
  const [parcels, setParcels] = useState<ManualParcelDraft[]>(initial.parcels)
  const [assign, setAssign] = useState<Record<string, number>>(initial.assign)
  const [note, setNote] = useState('')
  const [boxes, setBoxes] = useState<PackagingMaterialStock[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const t = (a: string, b: string): string => (vi ? a : b)

  useEffect(() => {
    let cancelled = false
    void listPackagingMaterials()
      .then((rows) => {
        if (!cancelled) setBoxes(rows.filter((r) => r.isActive && (r.kind === 'box' || r.kind === 'mailer')))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const orders = plan.orders.filter((o): o is typeof o & { orderId: string } => Boolean(o.orderId))
  const nextId = (): number => Math.max(0, ...parcels.map((p) => p.id)) + 1

  return (
    <div className="min-w-0 space-y-3 rounded-lg border border-line bg-surface p-3 text-sm">
      <p className="text-xs text-ink-muted">
        {t(
          'Ghi lại kiện đóng thật: chọn thùng cho từng kiện và xếp mỗi món vào đúng 1 kiện của đơn mình.',
          'Record the real parcels: pick a box for each parcel and put every item in exactly one parcel of its order.',
        )}
      </p>
      {orders.map((order) => {
        const mine = parcels.filter((p) => p.orderId === order.orderId)
        const items = units.filter((u) => u.orderId === order.orderId)
        return (
          <fieldset key={order.orderId} className="min-w-0 space-y-3 rounded-lg border border-line p-3">
            <legend className="px-1 text-xs font-semibold text-ink">
              {t('Đơn', 'Order')} {orders.indexOf(order) + 1}
              {order.recipientName ? ` · ${order.recipientName}` : ''}
            </legend>
            {mine.length === 0 ? (
              <p className="text-xs text-warning">
                {t('Đơn này chưa có kiện. Thêm kiện rồi xếp món vào.', 'This order has no parcel yet. Add one, then assign its items.')}
              </p>
            ) : null}
            {mine.map((p, index) => (
              <div key={p.id} className="min-w-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">{t('Kiện', 'Parcel')} {index + 1}/{mine.length}</span>
                  <Button
                    variant="link"
                    size="sm"
                    className="text-xs text-danger"
                    onClick={() => {
                      setParcels((all) => all.filter((x) => x.id !== p.id))
                      setAssign((a) => Object.fromEntries(Object.entries(a).filter(([, v]) => v !== p.id)))
                    }}
                  >
                    {t('Xoá kiện', 'Remove')}
                  </Button>
                </div>
                <Select
                  aria-label={t(`Thùng kiện ${String(index + 1)}`, `Box of parcel ${String(index + 1)}`)}
                  controlSize="sm"
                  wrapperClassName="w-full min-w-0"
                  placeholder={t('— Chọn thùng —', '— Pick a box —')}
                  value={p.boxCode}
                  onChange={(next) => setParcels((all) => all.map((x) => (x.id === p.id ? { ...x, boxCode: next } : x)))}
                  options={[
                    // Giữ mã thùng cũ dù danh mục chưa tải xong / đã hết.
                    ...(p.boxCode && !boxes.some((b) => b.code === p.boxCode) ? [{ value: p.boxCode, label: p.boxCode }] : []),
                    ...boxes.map((b) => ({
                      value: b.code,
                      label: `${b.code} · ${b.name} (${t('còn', 'left')} ${String(b.qtyNew + b.qtyReused)})`,
                    })),
                  ]}
                />
              </div>
            ))}
            <Button
              variant="link"
              size="sm"
              className="text-xs"
              onClick={() => setParcels((all) => [...all, { id: nextId(), orderId: order.orderId, boxCode: '' }])}
            >
              {t('+ Thêm kiện cho đơn này', '+ Add parcel for this order')}
            </Button>
            <div className="space-y-1">
              <p className="text-xs font-medium text-ink-muted">{t('Món của đơn', 'Items in this order')}</p>
              <ul className="divide-y divide-line rounded-md border border-line">
                {items.map((u) => {
                  const unitNo = unitIndexOf(u.itemKey)
                  return (
                    <li key={u.itemKey} className="flex min-w-0 items-center gap-2 px-2 py-1.5">
                      <span className="min-w-0 flex-1 break-all text-xs text-ink" title={u.itemKey}>
                        {u.sku}
                        {unitNo ? <span className="text-ink-muted"> · {t('món', 'unit')} {unitNo}</span> : null}
                      </span>
                      {mine.length === 0 ? (
                        <span className="shrink-0 text-xs text-ink-muted">{t('Chưa có kiện', 'No parcel')}</span>
                      ) : (
                        <Select
                          aria-label={t(`Kiện của món ${u.itemKey}`, `Parcel of ${u.itemKey}`)}
                          controlSize="sm"
                          wrapperClassName="w-28 shrink-0"
                          placeholder={t('— Kiện —', '— Parcel —')}
                          value={assign[u.itemKey] === undefined ? '' : String(assign[u.itemKey])}
                          onChange={(next) => setAssign((a) => ({ ...a, [u.itemKey]: Number(next) }))}
                          options={mine.map((p, index) => ({ value: String(p.id), label: `${t('Kiện', 'Parcel')} ${index + 1}/${mine.length}` }))}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          </fieldset>
        )
      })}
      <Input
        controlSize="sm"
        label={t('Lý do đóng thủ công', 'Manual packing reason')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t('Ví dụ: thùng đề xuất bị móp, dùng thùng lớn hơn', 'E.g. the suggested box was dented, used a bigger one')}
      />
      <p className="text-xs text-ink-muted">
        {t(
          'Lưu xong, nhóm về «Chờ chấp nhận kế hoạch». Một người khác phải chấp nhận thì mới đóng gói được.',
          'After saving, the group returns to pending approval. Someone else must accept it before packing.',
        )}
      </p>
      {problem ? <p className="text-xs text-danger">{problem}</p> : null}
      <Button
        disabled={busy}
        onClick={() => {
          const issue = manualDraftProblem(units, parcels, assign, note, vi)
          setProblem(issue)
          if (issue) return
          void onSubmit(
            parcels.map((p) => ({
              orderId: p.orderId,
              boxCode: p.boxCode,
              itemKeys: units.filter((u) => assign[u.itemKey] === p.id).map((u) => u.itemKey),
            })),
            note.trim(),
          )
        }}
      >
        {t('Lưu kế hoạch đóng tay', 'Save manual plan')}
      </Button>
    </div>
  )
}
