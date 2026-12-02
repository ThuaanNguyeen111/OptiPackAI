import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import { getOrderGroupTimeline, type HistoryItem } from '../../api/history.api'
import { usePortal } from '../../context/use-portal'
import { cn } from '../../lib/cn'
import { formatDateTime } from '../../utils/format'
import { Skeleton } from '../ui/Spinner'

type Step = {
  key: string
  label: string
  at: string | null
  actor: string | null
  note: string | null
}

type Props = {
  /** Nhóm đơn chứa đơn này; không có thì chỉ hiện mốc nhận đơn. */
  groupId: string | null
  receivedAt: string
  /** Đường dẫn trang lịch sử đã lọc theo nhóm (tuỳ vai trò). */
  historyPath: string | null
}

function actorName(item: HistoryItem | undefined, vi: boolean): string | null {
  if (!item) return null
  if (item.actor?.name) return item.actor.name
  return vi ? 'Hệ thống' : 'System'
}

/** Mốc đầu tiên khớp điều kiện (dòng thời gian BE đã sắp cũ → mới). */
function firstOf(items: HistoryItem[], match: (item: HistoryItem) => boolean): HistoryItem | undefined {
  return items.find(match)
}

function lastOf(items: HistoryItem[], match: (item: HistoryItem) => boolean): HistoryItem | undefined {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]
    if (item && match(item)) return item
  }
  return undefined
}

function buildSteps(items: HistoryItem[], receivedAt: string, vi: boolean): Step[] {
  const sorted = [...items].sort(
    (a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime(),
  )
  const toStatus = (status: string) => (item: HistoryItem) =>
    item.action === 'order_group.status_changed' && item.toStatus === status
  const action = (name: string) => (item: HistoryItem) => item.action === name

  const pickStart = firstOf(sorted, toStatus('picking'))
  const picked = lastOf(sorted, toStatus('picked'))
  const planned = lastOf(sorted, action('packing.plan_generated'))
  const approved = lastOf(sorted, action('packing.plan_approved'))
  const packStart = lastOf(sorted, action('packing.started'))
  const packed = lastOf(sorted, action('packing.packed')) ?? lastOf(sorted, toStatus('packed'))
  const shipped =
    lastOf(sorted, toStatus('shipped')) ??
    lastOf(sorted, (item) => item.action === 'shipment.created')
  const delivered =
    lastOf(sorted, toStatus('delivered')) ??
    lastOf(sorted, (item) => item.category === 'shipping' && item.toStatus === 'delivered')

  const shippingLine = shipped?.details
    ? [shipped.details.carrier, shipped.details.trackingCode ?? shipped.details.tracking_code]
        .filter((part): part is string => typeof part === 'string' && part !== '')
        .join(' · ')
    : ''

  return [
    { key: 'received', label: vi ? 'Nhận đơn' : 'Order received', at: receivedAt, actor: null, note: null },
    {
      key: 'pick-start',
      label: vi ? 'Bắt đầu lấy hàng' : 'Picking started',
      at: pickStart?.occurredAt ?? null,
      actor: actorName(pickStart, vi),
      note: null,
    },
    {
      key: 'picked',
      label: vi ? 'Hoàn thành lấy hàng' : 'Picking completed',
      at: picked?.occurredAt ?? null,
      actor: actorName(picked, vi),
      note: null,
    },
    {
      key: 'plan',
      label: vi ? 'Có kế hoạch đóng gói' : 'Packing plan ready',
      at: planned?.occurredAt ?? null,
      actor: null,
      note: planned?.summary ?? null,
    },
    {
      key: 'approved',
      label: vi ? 'Chấp nhận kế hoạch' : 'Plan accepted',
      at: approved?.occurredAt ?? null,
      actor: actorName(approved, vi),
      note: null,
    },
    {
      key: 'pack-start',
      label: vi ? 'Bắt đầu đóng gói' : 'Packing started',
      at: packStart?.occurredAt ?? null,
      actor: actorName(packStart, vi),
      note: null,
    },
    {
      key: 'packed',
      label: vi ? 'Hoàn thành đóng gói' : 'Packing completed',
      at: packed?.occurredAt ?? null,
      actor: actorName(packed, vi),
      note: packed?.summary ?? null,
    },
    {
      key: 'shipped',
      label: vi ? 'Bàn giao vận chuyển' : 'Handed to carrier',
      at: shipped?.occurredAt ?? null,
      actor: actorName(shipped, vi),
      note: shippingLine || null,
    },
    {
      key: 'delivered',
      label: vi ? 'Giao thành công' : 'Delivered',
      at: delivered?.occurredAt ?? null,
      actor: delivered ? actorName(delivered, vi) : null,
      note: null,
    },
  ]
}

export function OrderFulfillmentProgress({ groupId, receivedAt, historyPath }: Props) {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const [state, setState] = useState<{ groupId: string | null; items: HistoryItem[]; failed: boolean } | null>(null)

  useEffect(() => {
    if (!groupId) return
    let cancelled = false
    void getOrderGroupTimeline(groupId)
      .then((res) => {
        if (!cancelled) setState({ groupId, items: res.items, failed: false })
      })
      .catch(() => {
        if (!cancelled) setState({ groupId, items: [], failed: true })
      })
    return () => {
      cancelled = true
    }
  }, [groupId])

  const loading = groupId !== null && (state === null || state.groupId !== groupId)
  const failed = state !== null && state.groupId === groupId && state.failed
  const steps = useMemo(
    () => buildSteps(state !== null && state.groupId === groupId ? state.items : [], receivedAt, vi),
    [state, groupId, receivedAt, vi],
  )
  const currentIndex = steps.findIndex((step) => step.at === null)

  return (
    <section className="rounded-lg border border-line bg-surface p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-ink">{vi ? 'Tiến trình xử lý' : 'Fulfillment progress'}</h2>
        {historyPath ? (
          <Link to={historyPath} className="text-xs text-primary hover:underline">
            {vi ? 'Xem lịch sử' : 'View history'}
          </Link>
        ) : null}
      </div>

      {loading ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : (
        <>
          {failed ? (
            <p className="mt-3 text-xs text-warning">
              {vi ? 'Chưa tải được các mốc xử lý của kho.' : 'Could not load warehouse milestones.'}
            </p>
          ) : null}
          <ol className="mt-4">
            {steps.map((step, index) => {
              const done = step.at !== null
              const current = index === currentIndex
              const last = index === steps.length - 1
              return (
                <li key={step.key} className="relative flex gap-3 pb-4 last:pb-0">
                  {!last ? (
                    <span
                      aria-hidden
                      className={cn(
                        'absolute left-[0.6875rem] top-6 bottom-0 w-px',
                        done ? 'bg-primary/40' : 'bg-line',
                      )}
                    />
                  ) : null}
                  <span
                    aria-hidden
                    className={cn(
                      'relative mt-0.5 flex size-[1.375rem] shrink-0 items-center justify-center rounded-full border',
                      done
                        ? 'border-primary bg-primary text-on-primary'
                        : current
                          ? 'border-primary bg-surface'
                          : 'border-line bg-surface',
                    )}
                  >
                    {done ? (
                      <Check className="size-3 stroke-[3]" />
                    ) : current ? (
                      <span className="size-2 rounded-full bg-primary" />
                    ) : null}
                  </span>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className={cn('font-medium', done ? 'text-ink' : current ? 'text-ink' : 'text-ink-subtle')}>
                      {step.label}
                    </p>
                    {done ? (
                      <p className="text-xs text-ink-muted">
                        {formatDateTime(step.at as string)}
                        {step.actor ? ` · ${step.actor}` : ''}
                      </p>
                    ) : (
                      <p className="text-xs text-ink-subtle">
                        {current ? (vi ? 'Đang chờ' : 'Waiting') : vi ? 'Chưa đến bước này' : 'Not reached yet'}
                      </p>
                    )}
                    {done && step.note ? <p className="mt-0.5 text-xs text-ink-subtle">{step.note}</p> : null}
                  </div>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </section>
  )
}
