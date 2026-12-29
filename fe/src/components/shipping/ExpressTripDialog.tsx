import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Route } from 'lucide-react'
import { createExpressTrip, quoteExpressTrip, setExpressTripLimits, type ExpressTripQuote, type ExpressTripStop } from '../../api/express-trip.api'
import { formatApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import type { OrderGroup } from '../../types/order-groups'
import { displayRef } from '../../utils/displayRef'
import { formatCurrency } from '../../utils/format'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'

/** Chờ một nhịp để bấm liền vài nhóm chỉ hỏi hãng một lượt. */
const QUOTE_DELAY_MS = 500

const clock = (iso: string, vi: boolean): string => new Date(iso).toLocaleTimeString(vi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })

/** Dòng dưới mỗi khách: giờ tới + phút đi thêm; không đi chung được thì nói thẳng vì sao. */
function stopText(stop: ExpressTripStop, maxExtra: number, vi: boolean): string {
  const arrive = clock(stop.arriveAt, vi)
  const extra = stop.extraMinutes === null ? '' : String(stop.extraMinutes)
  if (stop.problems.includes('late') && stop.deadline) {
    return vi ? `Tới ${arrive}, trễ hẹn với khách (${clock(stop.deadline, vi)})` : `Arrives ${arrive}, after the promised ${clock(stop.deadline, vi)}`
  }
  if (stop.problems.includes('too_far')) {
    return vi ? `Xa quá: chuyến dài thêm ${extra} phút (tối đa ${String(maxExtra)})` : `Too far: adds ${extra} min (limit ${String(maxExtra)})`
  }
  const due = stop.deadline ? (vi ? ` · hẹn trước ${clock(stop.deadline, vi)}` : ` · due ${clock(stop.deadline, vi)}`) : ''
  return `${vi ? `Tới khoảng ${arrive}` : `Arrives about ${arrive}`}${due}${extra ? (vi ? ` · thêm ${extra} phút` : ` · adds ${extra} min`) : ''}`
}

/**
 * AOFP-769 — chọn các nhóm hỏa tốc đã đóng gói cho một tài xế giao lần lượt. Tích theo thứ tự giao; mỗi lần đổi,
 * hệ thống hỏi hãng lại giờ tới từng khách. Chỉ tạo được khi mọi khách kịp hẹn và không ai làm chuyến dài quá mức.
 */
export function ExpressTripDialog({
  groups,
  vi,
  isAdmin,
  onCreated,
  onClose,
}: {
  groups: OrderGroup[]
  vi: boolean
  isAdmin: boolean
  onCreated: (tripCode: string, groupIds: string[]) => void
  onClose: () => void
}) {
  const t = (a: string, b: string): string => (vi ? a : b)
  const [picked, setPicked] = useState<string[]>([])
  const [result, setResult] = useState<{ key: string; quote: ExpressTripQuote | null; error: string | null } | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ extra: string; stops: string } | null>(null)

  // Nhóm vừa rời hàng đợi (người khác tạo xong) thì không tính nữa.
  const ids = picked.filter((id) => groups.some((g) => g.id === id))
  const key = ids.length >= 2 ? `${ids.join(',')}#${String(refresh)}` : null

  useEffect(() => {
    if (key === null) return
    let live = true
    const timer = window.setTimeout(() => {
      quoteExpressTrip((key.split('#')[0] ?? '').split(','))
        .then((quote) => {
          if (live) setResult({ key, quote, error: null })
        })
        .catch((err: unknown) => {
          if (live) setResult({ key, quote: null, error: formatApiError(err) })
        })
    }, QUOTE_DELAY_MS)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [key])

  const fresh = key !== null && result?.key === key ? result : null
  const checking = key !== null && fresh === null
  // Đang hỏi lại thì giữ số của lượt trước (mờ đi), không xoá trắng mỗi lần đổi thứ tự.
  const shown = key === null ? null : (fresh?.quote ?? (checking ? (result?.quote ?? null) : null))
  const limits = result?.quote?.limits ?? null
  const ordered = [...ids.flatMap((id) => groups.filter((g) => g.id === id)), ...groups.filter((g) => !ids.includes(g.id))]

  const toggle = (id: string): void => setPicked(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
  const move = (id: string, by: -1 | 1): void => {
    const at = ids.indexOf(id)
    const next = [...ids]
    next.splice(at, 1)
    next.splice(at + by, 0, id)
    setPicked(next)
  }

  async function create(): Promise<void> {
    setBusy(true)
    setFailed(null)
    try {
      const made = await createExpressTrip(ids)
      onCreated(made.tripCode, ids)
    } catch (err: unknown) {
      setFailed(formatApiError(err))
      setRefresh((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  const extra = Number(draft?.extra)
  const stops = Number(draft?.stops)
  const draftOk = Number.isInteger(extra) && extra >= 1 && extra <= 60 && Number.isInteger(stops) && stops >= 2 && stops <= 10
  async function saveLimits(): Promise<void> {
    setBusy(true)
    setFailed(null)
    try {
      await setExpressTripLimits({ maxExtraMinutes: extra, maxStops: stops })
      setDraft(null)
      setRefresh((n) => n + 1)
    } catch (err: unknown) {
      setFailed(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      busy={busy}
      onClose={onClose}
      icon={<Route className="text-primary" />}
      title={t('Gom chuyến hỏa tốc', 'Express trip')}
      closeLabel={t('Đóng', 'Close')}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t('Đóng', 'Close')}
          </Button>
          <Button loading={busy} disabled={!fresh?.quote?.ok} onClick={() => void create()}>
            {ids.length >= 2 ? t(`Gọi tài xế cho ${String(ids.length)} khách`, `Book a driver for ${String(ids.length)} customers`) : t('Gọi tài xế', 'Book a driver')}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-ink-muted">
          {t('Một tài xế lấy hàng một lần rồi giao lần lượt. Tích các khách theo thứ tự giao.', 'One driver picks up once and delivers in turn. Tick customers in delivery order.')}
        </p>
        <ul className="divide-y divide-line rounded-lg border border-line">
          {ordered.map((group) => {
            const at = ids.indexOf(group.id)
            const stop = at >= 0 ? shown?.stops.find((s) => s.orderGroupId === group.id) : undefined
            const code = displayRef(group.groupCode)
            return (
              <li key={group.id} className="flex items-center gap-3 px-3 py-2">
                <Checkbox checked={at >= 0} disabled={busy} aria-label={t(`Đưa ${code} vào chuyến`, `Add ${code} to the trip`)} onChange={() => toggle(group.id)} />
                {at >= 0 ? (
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold tabular-nums text-primary">{at + 1}</span>
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-ink">
                    <span className="font-semibold">{group.recipientNames.join(', ') || '—'}</span> <span className="font-mono text-xs text-ink-muted">{code}</span>
                  </p>
                  {stop && limits ? (
                    <p className={cn('text-xs', stop.problems.length > 0 ? 'font-medium text-danger' : 'text-ink-muted', checking && 'opacity-50')}>{stopText(stop, limits.maxExtraMinutes, vi)}</p>
                  ) : group.deliveryDeadline ? (
                    <p className="text-xs text-ink-muted">{t(`Hẹn trước ${clock(group.deliveryDeadline, vi)}`, `Due ${clock(group.deliveryDeadline, vi)}`)}</p>
                  ) : null}
                </div>
                {at >= 0 && ids.length > 1 ? (
                  <span className="flex shrink-0">
                    <Button variant="ghost" size="sm" iconOnly disabled={busy || at === 0} aria-label={t(`Giao ${code} sớm hơn`, `Deliver ${code} earlier`)} onClick={() => move(group.id, -1)}>
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button variant="ghost" size="sm" iconOnly disabled={busy || at === ids.length - 1} aria-label={t(`Giao ${code} muộn hơn`, `Deliver ${code} later`)} onClick={() => move(group.id, 1)}>
                      <ArrowDown aria-hidden />
                    </Button>
                  </span>
                ) : null}
              </li>
            )
          })}
        </ul>
        <div role="status" className="space-y-1">
          {ids.length < 2 ? (
            <p className="text-ink-muted">{t('Chọn ít nhất 2 khách.', 'Pick at least 2 customers.')}</p>
          ) : shown ? (
            <p className={cn('text-ink', checking && 'opacity-50')}>
              {t(`Cả chuyến khoảng ${String(shown.totalMinutes)} phút · cước ${formatCurrency(shown.totalCostVnd)}`, `About ${String(shown.totalMinutes)} min · ${formatCurrency(shown.totalCostVnd)}`)}
              <span className="block text-xs text-ink-muted">{t('Tính từ lúc tài xế rời kho, chưa gồm thời gian chờ tài xế nhận đơn.', 'Counted from leaving the warehouse; waiting for a driver is not included.')}</span>
            </p>
          ) : checking ? (
            <p className="text-ink-muted">{t('Đang hỏi hãng giờ tới từng khách…', 'Asking the carrier for arrival times…')}</p>
          ) : null}
        </div>
        {failed ?? fresh?.error ? <Alert tone="danger">{failed ?? fresh?.error}</Alert> : null}
        {limits ? (
          draft ? (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border border-line bg-surface-alt p-3">
              <Input controlSize="sm" wrapperClassName="w-40" inputMode="numeric" label={t('Phút đi thêm (1–60)', 'Extra minutes (1–60)')} value={draft.extra} onChange={(e) => setDraft({ ...draft, extra: e.target.value })} />
              <Input controlSize="sm" wrapperClassName="w-40" inputMode="numeric" label={t('Kiện mỗi chuyến (2–10)', 'Parcels per trip (2–10)')} value={draft.stops} onChange={(e) => setDraft({ ...draft, stops: e.target.value })} />
              <Button size="sm" disabled={busy || !draftOk} onClick={() => void saveLimits()}>
                {t('Lưu giới hạn', 'Save limits')}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
                {t('Bỏ', 'Cancel')}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-ink-muted">
              {t(`Giới hạn: tối đa ${String(limits.maxStops)} kiện, mỗi khách làm chuyến dài thêm không quá ${String(limits.maxExtraMinutes)} phút.`, `Limits: up to ${String(limits.maxStops)} parcels, each customer adds at most ${String(limits.maxExtraMinutes)} min.`)}{' '}
              {isAdmin ? (
                <Button variant="link" size="sm" className="text-xs" disabled={busy} onClick={() => setDraft({ extra: String(limits.maxExtraMinutes), stops: String(limits.maxStops) })}>
                  {t('Đổi', 'Change')}
                </Button>
              ) : null}
            </p>
          )
        ) : null}
      </div>
    </Modal>
  )
}
