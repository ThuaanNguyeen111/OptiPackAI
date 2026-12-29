import { apiRequest, CARRIER_REQUEST_TIMEOUT_MS } from '../lib/api'

/** AOFP-769 — chuyến hỏa tốc: một tài xế ghé nhiều khách. Thứ tự `ids` là thứ tự giao. */
export type ExpressTripLimits = { maxExtraMinutes: number; maxStops: number }

export type ExpressTripStop = {
  orderGroupId: string
  groupCode: string
  parcelCount: number
  /** Dự kiến tới nếu tài xế rời kho ngay (chưa gồm thời gian chờ tài xế nhận đơn). */
  arriveAt: string
  /** null = nhóm đầu chuyến. */
  extraMinutes: number | null
  deadline: string | null
  problems: ('too_far' | 'late')[]
}

export type ExpressTripQuote = {
  stops: ExpressTripStop[]
  totalMinutes: number
  totalCostVnd: number
  limits: ExpressTripLimits
  ok: boolean
}

export function quoteExpressTrip(ids: string[]): Promise<ExpressTripQuote> {
  return apiRequest<ExpressTripQuote>('/shipments/express-trip/quote', {
    method: 'POST',
    auth: true,
    body: { order_group_ids: ids },
    timeoutMs: CARRIER_REQUEST_TIMEOUT_MS,
  })
}

export function createExpressTrip(ids: string[]): Promise<{ tripCode: string; shipments: { id: string; orderGroupId: string }[] }> {
  return apiRequest('/shipments/express-trip', { method: 'POST', auth: true, body: { order_group_ids: ids }, timeoutMs: CARRIER_REQUEST_TIMEOUT_MS })
}

export function cancelExpressTrip(tripCode: string): Promise<{ cancelled: number }> {
  return apiRequest(`/shipments/express-trip/${encodeURIComponent(tripCode)}/cancel`, { method: 'POST', auth: true, body: {}, timeoutMs: CARRIER_REQUEST_TIMEOUT_MS })
}

export async function setExpressTripLimits(limits: ExpressTripLimits): Promise<void> {
  await apiRequest<unknown>('/shipping/express-trip-limits', {
    method: 'PUT',
    auth: true,
    body: { max_extra_minutes: limits.maxExtraMinutes, max_stops: limits.maxStops },
  })
}
