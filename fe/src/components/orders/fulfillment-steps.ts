/** Đọc 9 mốc xử lý trong kho từ dòng thời gian của nhóm đơn. */
import { useEffect, useMemo, useState } from 'react'
import { getOrderGroupTimeline, type HistoryItem } from '../../api/history.api'
import { cleanIncidentDetail } from '../../lib/incident-text'
import { FULFILLMENT_PROGRESS_STEP_LABELS } from '../../lib/fulfillment-progress'

export type Step = {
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

export function buildSteps(items: HistoryItem[], receivedAt: string, vi: boolean): Step[] {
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

  const loc = vi ? 'vi' : 'en'
  const stepLabel = (key: string) => FULFILLMENT_PROGRESS_STEP_LABELS[key]?.[loc] ?? key
  const steps: Omit<Step, 'incidents'>[] = [
    { key: 'received', label: stepLabel('received'), at: receivedAt, actor: null, note: null },
    {
      key: 'pick-start',
      label: stepLabel('pick-start'),
      at: pickStart?.occurredAt ?? null,
      actor: actorName(pickStart, vi),
      note: null,
    },
    {
      key: 'picked',
      label: stepLabel('picked'),
      at: picked?.occurredAt ?? null,
      actor: actorName(picked, vi),
      note: null,
    },
    {
      key: 'plan',
      label: stepLabel('plan'),
      at: planned?.occurredAt ?? null,
      actor: null,
      note: planned?.summary ?? null,
    },
    {
      key: 'approved',
      label: stepLabel('approved'),
      at: approved?.occurredAt ?? null,
      actor: actorName(approved, vi),
      note: null,
    },
    {
      key: 'pack-start',
      label: stepLabel('pack-start'),
      at: packStart?.occurredAt ?? null,
      actor: actorName(packStart, vi),
      note: null,
    },
    {
      key: 'packed',
      label: stepLabel('packed'),
      at: packed?.occurredAt ?? null,
      actor: actorName(packed, vi),
      note: packed?.summary ?? null,
    },
    {
      key: 'shipped',
      label: stepLabel('shipped'),
      at: shipped?.occurredAt ?? null,
      actor: actorName(shipped, vi),
      note: shippingLine || null,
    },
    {
      key: 'delivered',
      label: stepLabel('delivered'),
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

export type GroupTimeline = { items: HistoryItem[]; loading: boolean; failed: boolean }

/** Dòng thời gian của nhóm. `groupId` null thì không gọi máy chủ. */
export function useGroupTimeline(groupId: string | null): GroupTimeline {
  const [state, setState] = useState<{ groupId: string; items: HistoryItem[]; failed: boolean } | null>(null)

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

  return useMemo(() => {
    const current = state?.groupId === groupId ? state : null
    return { items: current?.items ?? [], loading: groupId !== null && current === null, failed: current?.failed ?? false }
  }, [state, groupId])
}

/** Mốc hủy: người bán hủy trong OptiPack, hoặc nhóm chuyển sang "đã hủy". Sàn hoặc khách hủy thì không có mốc. */
export function cancelEventOf(items: HistoryItem[]): HistoryItem | undefined {
  return [...items]
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .find((i) => i.action === 'order.seller_canceled' || (i.action === 'order_group.status_changed' && i.toStatus === 'canceled'))
}
