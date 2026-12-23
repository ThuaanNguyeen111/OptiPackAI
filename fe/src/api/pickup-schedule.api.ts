import { apiRequest } from '../lib/api'

/** AOFP-771 — Lịch bàn giao (kiểu khớp BE `PickupScheduleService`). */
export type HandoverMissingReason = 'not_found' | 'label_damaged' | 'carrier_refused'

export type ScheduleParcel = {
  parcelNo: number
  carrierOrderCode: string | null
  weightG: number | null
  carrierStatus: string | null
  waiting: boolean
  atShop: boolean
  handedOverAt: string | null
  handedOverByName: string | null
  missingReason: HandoverMissingReason | null
}

export type ScheduleRow = {
  shipmentId: string
  shipmentCode: string
  orderGroupId: string
  groupCode: string
  carrierCode: string | null
  carrierName: string | null
  status: string
  pickupShift: { id: number; title: string; from: string; to: string } | null
  pickupAt: string | null
  etaTo: string | null
  express: boolean
  deliveryDeadline: string | null
  previousDay: boolean
  parcels: ScheduleParcel[]
}

export type UnbookedRow = {
  orderGroupId: string
  groupCode: string
  parcelCount: number
  weightG: number
  express: boolean
  handoverDeadline: string | null
}

export type PickupSchedule = {
  date: string
  isToday: boolean
  expressWarnMinutes: number
  canSimulate: boolean
  rows: ScheduleRow[]
  unbooked: UnbookedRow[]
}

export type ParcelRef = { shipmentId: string; parcelNo: number }

export async function getPickupSchedule(date: string): Promise<PickupSchedule> {
  return apiRequest<PickupSchedule>(`/shipments/pickup-schedule?date=${encodeURIComponent(date)}`, { auth: true })
}

const toBody = (ref: ParcelRef) => ({ shipment_id: ref.shipmentId, parcel_no: ref.parcelNo })

export async function handOverParcels(
  items: ParcelRef[],
  missing: (ParcelRef & { reason: HandoverMissingReason })[] = [],
): Promise<void> {
  await apiRequest<unknown>('/shipments/handover', {
    method: 'POST',
    auth: true,
    body: { items: items.map(toBody), missing: missing.map((ref) => ({ ...toBody(ref), reason: ref.reason })) },
  })
}

export async function setExpressWarnMinutes(minutes: number): Promise<void> {
  await apiRequest<unknown>('/shipping/express-warning', { method: 'PUT', auth: true, body: { minutes } })
}
