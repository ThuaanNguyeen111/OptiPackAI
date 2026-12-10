import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Check, ChevronRight, X, Zap } from 'lucide-react'
import { useAuth } from '../../context/use-auth'
import { UserRole } from '../../types/auth'
import { getOrderGroupTimeline, type HistoryItem } from '../../api/history.api'
import { usePortal } from '../../context/use-portal'
import { cn } from '../../lib/cn'
import { formatDateTime } from '../../utils/format'
import { Skeleton } from '../ui/Spinner'
import { Badge } from '../ui/Badge'
import { PhotoThumbs } from '../ui/PhotoThumbs'
import { cleanIncidentDetail } from '../../lib/incident-text'

type Step = {
  key: string
  label: string
  at: string | null
  actor: string | null
  note: string | null
  /** Sự cố (báo thiếu / báo hỏng) xảy ra trong bước này, kèm ảnh bằng chứng. */
  incidents: Incident[]
}

type Incident = {
  key: string
  kind: 'missing' | 'damaged'
  detail: string
  note: string | null
  actor: string | null
  at: string
  photoUrls: string[]
}

const INCIDENT_ACTIONS: Record<string, Incident['kind']> = {
  'order_group.damage_reported': 'damaged',
  'order_group.missing_reported': 'missing',
}

type Props = {
  /** Nhóm đơn chứa đơn này; không có thì chỉ hiện mốc nhận đơn. */
  groupId: string | null
  receivedAt: string
  /** Đơn đã bị hủy: dòng tiến trình dừng ở bước đã làm xong, kèm một mốc "Đơn đã hủy". */
  canceled?: boolean
  /** Đơn do người bán hủy trong OptiPack (khác với sàn / khách hủy). */
  canceledBySeller?: boolean
  /** Đơn giao hỏa tốc (Ahamove): hiện nhãn + giờ hẹn giao khách. */
  express?: boolean
  promisedDeliveryAt?: string | null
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
  // Hủy với hãng trước khi lấy (Ahamove không có tài xế, GHN hủy): nhóm về "đã đóng gói", chưa tính là đã bàn giao.
  const unbooked = lastOf(
    sorted,
    (item) =>
      (item.category === 'shipping' && item.toStatus === 'cancelled') ||
      (item.action === 'order_group.status_changed' && item.fromStatus === 'shipped' && item.toStatus === 'packed'),
  )
  const lastShipped =
    lastOf(sorted, toStatus('shipped')) ??
    lastOf(sorted, (item) => item.action === 'shipment.created')
  const shipped =
    lastShipped && unbooked && new Date(unbooked.occurredAt) >= new Date(lastShipped.occurredAt) ? undefined : lastShipped
  const delivered =
    lastOf(sorted, toStatus('delivered')) ??
    lastOf(sorted, (item) => item.category === 'shipping' && item.toStatus === 'delivered')

  // Hãng, mã vận đơn, tài xế: lấy ở mốc vận đơn mới nhất (mốc đổi trạng thái nhóm không kèm chi tiết hãng).
  const shipDetails = shipped
    ? lastOf(sorted, (item) => item.category === 'shipping' && Boolean(item.details?.carrier))?.details ?? shipped.details
    : undefined
  const driver = typeof shipDetails?.shipperName === 'string' && shipDetails.shipperName
    ? `${vi ? 'Tài xế' : 'Driver'} ${shipDetails.shipperName}`
    : null
  const shippingLine = shipDetails
    ? [shipDetails.carrier, shipDetails.trackingCode ?? shipDetails.tracking_code, driver]
        .filter((part): part is string => typeof part === 'string' && part !== '')
        .join(' · ')
    : ''

  const steps: Omit<Step, 'incidents'>[] = [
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
  const withIncidents: Step[] = steps.map((step) => ({ ...step, incidents: [] }))
  // Mỗi sự cố gắn vào bước nhóm đơn đang ở lúc báo: bước đã có mốc gần nhất trước giờ báo.
  for (const item of sorted) {
    const kind = INCIDENT_ACTIONS[item.action]
    if (!kind) continue
    const at = new Date(item.occurredAt).getTime()
    let target = withIncidents[0]
    for (const step of withIncidents) {
      if (step.at !== null && new Date(step.at).getTime() <= at) target = step
    }
    const actor = item.actor?.name ?? null
    const cleaned = cleanIncidentDetail(item.summary, actor, typeof item.details?.note === 'string' ? item.details.note : null)
    target?.incidents.push({ key: item.id, kind, detail: cleaned.detail, note: cleaned.note, actor, at: item.occurredAt, photoUrls: item.photoUrls ?? [] })
  }
  return withIncidents
}

export function OrderFulfillmentProgress({ groupId, receivedAt, canceled = false, canceledBySeller = false, express = false, promisedDeliveryAt = null }: Props) {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const navigate = useNavigate()
  const { session } = useAuth()
  // Trang quản lý sự cố chỉ dành cho Admin: các vai trò khác chỉ xem khối sự cố, không bấm sang được.
  const incidentPath = groupId && session?.role === UserRole.ADMIN ? `/app/admin/incidents?group=${encodeURIComponent(groupId)}` : null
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
  const timelineItems = state !== null && state.groupId === groupId ? state.items : []
  // Mốc hủy: người bán hủy trong OptiPack, hoặc nhóm chuyển sang "đã hủy". Sàn / khách hủy thì không có mốc → chỉ ghi "đơn đã hủy".
  const cancelEvent = [...timelineItems]
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .find((i) => i.action === 'order.seller_canceled' || (i.action === 'order_group.status_changed' && i.toStatus === 'canceled'))
  const lastDone = steps.reduce((acc, step, index) => (step.at !== null ? index : acc), 0)
  // Hiện từng bước: bước đã làm + một bước kế tiếp "đang chờ"; đơn hủy thì dừng ở bước đã làm, kết thúc bằng mốc hủy.
  const visibleSteps = steps.slice(0, canceled ? lastDone + 1 : lastDone + 2)
  const currentIndex = canceled ? -1 : steps.findIndex((step) => step.at === null)

  return (
    <section className="rounded-lg border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-ink">{vi ? 'Tiến trình xử lý' : 'Fulfillment progress'}</h2>
        {express ? (
          <Badge tone="warning" className="gap-1">
            <Zap aria-hidden className="size-3" />
            {vi ? 'Giao hỏa tốc' : 'Express'}
          </Badge>
        ) : null}
      </div>
      {express && promisedDeliveryAt ? (
        <p className="mt-1 text-xs text-ink-muted">
          {vi ? 'Hẹn giao khách trước' : 'Promised by'} {formatDateTime(promisedDeliveryAt)}
        </p>
      ) : null}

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
            {visibleSteps.map((step, index) => {
              const done = step.at !== null
              const current = index === currentIndex
              const last = index === visibleSteps.length - 1 && !canceled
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
                    {step.incidents.length > 0 ? (
                      <div
                        className={cn(
                          'mt-2 overflow-hidden rounded-md border border-danger/30 bg-danger-soft text-xs',
                          incidentPath && 'cursor-pointer transition-colors hover:border-danger/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger',
                        )}
                        role={incidentPath ? 'link' : undefined}
                        tabIndex={incidentPath ? 0 : undefined}
                        aria-label={incidentPath ? (vi ? 'Xem chi tiết sự cố ở trang quản lý sự cố' : 'Open this incident in incident management') : undefined}
                        onClick={incidentPath ? () => navigate(incidentPath) : undefined}
                        onKeyDown={
                          incidentPath
                            ? (event) => {
                                if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                                  event.preventDefault()
                                  navigate(incidentPath)
                                }
                              }
                            : undefined
                        }
                      >
                        <p className="flex items-center gap-1.5 px-2.5 py-1.5 font-semibold text-danger">
                          <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
                          {vi ? 'Sự cố ở bước này' : 'Incident at this step'}
                          {step.incidents.length > 1 ? ` (${String(step.incidents.length)} ${vi ? 'lần báo' : 'reports'})` : ''}
                        </p>
                        <ul className="divide-y divide-danger/20 border-t border-danger/20">
                          {step.incidents.map((incident) => (
                            <li key={incident.key} className="space-y-1.5 px-2.5 py-2">
                              <p className="font-medium text-ink">
                                <span className="text-danger">{incident.kind === 'damaged' ? (vi ? 'Hàng hỏng' : 'Damaged') : (vi ? 'Thiếu hàng' : 'Missing')}</span>
                                {' · '}{incident.detail.replace(/^Báo (hỏng|thiếu)\s+/i, '')}
                              </p>
                              {incident.note ? <p className="text-ink-muted">{incident.note}</p> : null}
                              {incident.photoUrls.length > 0 ? (
                                <span className="block" onClick={(event) => event.stopPropagation()}>
                                  <PhotoThumbs urls={incident.photoUrls} alt={vi ? 'Ảnh báo lỗi' : 'Incident photo'} size="h-16 w-16" />
                                </span>
                              ) : incident.kind === 'damaged' ? (
                                <p className="text-ink-subtle">{vi ? 'Không kèm ảnh' : 'No photo'}</p>
                              ) : null}
                              <p className="text-ink-muted">
                                {incident.actor ?? (vi ? 'Hệ thống' : 'System')} · {formatDateTime(incident.at)}
                              </p>
                            </li>
                          ))}
                        </ul>
                        {incidentPath ? (
                          <p className="flex items-center justify-end gap-0.5 border-t border-danger/20 px-2.5 py-1.5 font-medium text-danger">
                            {vi ? 'Xem chi tiết sự cố' : 'View incident details'}
                            <ChevronRight aria-hidden className="size-3.5" />
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              )
            })}
            {canceled ? (
              <li className="relative flex gap-3">
                <span aria-hidden className="relative mt-0.5 flex size-[1.375rem] shrink-0 items-center justify-center rounded-full border border-danger bg-danger text-on-danger">
                  <X className="size-3 stroke-[3]" />
                </span>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium text-danger">{vi ? 'Đơn đã hủy' : 'Order canceled'}</p>
                  <p className="text-xs text-ink-muted">
                    {cancelEvent ? formatDateTime(cancelEvent.occurredAt) : vi ? 'Không rõ giờ hủy' : 'Cancel time unknown'}
                    {cancelEvent?.actor?.name ? ` · ${cancelEvent.actor.name}` : ''}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-subtle">
                    {canceledBySeller
                      ? vi ? 'Người bán hủy trong OptiPack. Các bước sau không còn thực hiện.' : 'Canceled by the seller in OptiPack. Later steps are skipped.'
                      : vi ? 'Đơn bị hủy trên sàn. Các bước sau không còn thực hiện.' : 'Canceled on the marketplace. Later steps are skipped.'}
                  </p>
                </div>
              </li>
            ) : null}
          </ol>
        </>
      )}
    </section>
  )
}
