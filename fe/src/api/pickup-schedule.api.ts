import { parcelRefBody, type HandoverMissingReason, type ParcelRef, type PickupSchedule } from '../lib/pickup-schedule'
import { apiRequest } from '../lib/api'

export async function getPickupSchedule(date: string): Promise<PickupSchedule> {
  return apiRequest<PickupSchedule>(`/shipments/pickup-schedule?date=${encodeURIComponent(date)}`, { auth: true })
}

export async function handOverParcels(
  items: ParcelRef[],
  missing: (ParcelRef & { reason: HandoverMissingReason })[] = [],
): Promise<void> {
  await apiRequest<unknown>('/shipments/handover', {
    method: 'POST',
    auth: true,
    body: { items: items.map(parcelRefBody), missing: missing.map((ref) => ({ ...parcelRefBody(ref), reason: ref.reason })) },
  })
}

export async function setExpressWarnMinutes(minutes: number): Promise<void> {
  await apiRequest<unknown>('/shipping/express-warning', { method: 'PUT', auth: true, body: { minutes } })
}
