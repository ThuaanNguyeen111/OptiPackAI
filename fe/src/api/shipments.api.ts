import { apiRequest, CARRIER_REQUEST_TIMEOUT_MS } from '../lib/api'
import type {
  DeliveryFailureReason,
  FailureReasonOption,
  Shipment,
  ShipmentEvent,
  ShipmentListResult,
  ShipmentStatus,
} from '../types/shipments'
import { mapEvent, mapPickupShift, mapShipment, type PickupShift } from '@optipack/ops-core/shipments'
import { asRecord, pickNumber, pickString, toIso } from '@optipack/ops-core/parse'

function toQuery(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    qs.set(key, value)
  }
  const encoded = qs.toString()
  return encoded ? `?${encoded}` : ''
}

function requireShipment(raw: unknown): Shipment {
  const mapped = mapShipment(raw)
  if (!mapped) throw new Error('Server không trả vận đơn hợp lệ.')
  return mapped
}

export async function listShipments(params: {
  status?: ShipmentStatus | string
  order_group_id?: string
  trip_code?: string
  page?: number
  limit?: number
} = {}): Promise<ShipmentListResult> {
  const query = toQuery({
    status: params.status,
    order_group_id: params.order_group_id,
    trip_code: params.trip_code,
    page: params.page != null ? String(params.page) : undefined,
    limit: params.limit != null ? String(params.limit) : undefined,
  })
  const res = await apiRequest<unknown>(`/shipments${query}`, { auth: true })
  const row = asRecord(res)
  const rawItems = Array.isArray(res)
    ? res
    : Array.isArray(row?.items)
      ? row.items
      : []
  const items = rawItems
    .map(mapShipment)
    .filter((item): item is Shipment => item !== null)
  return {
    items,
    total: pickNumber(row?.total) || items.length,
    page: pickNumber(row?.page) || 1,
    limit: pickNumber(row?.limit) || items.length,
  }
}

export async function getShipment(id: string): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}`, { auth: true }),
  )
}

export async function listShipmentEvents(id: string): Promise<ShipmentEvent[]> {
  const res = await apiRequest<unknown>(
    `/shipments/${encodeURIComponent(id)}/events`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapEvent).filter((item): item is ShipmentEvent => item !== null)
}

export async function listFailureReasonCodes(): Promise<FailureReasonOption[]> {
  const res = await apiRequest<unknown>('/shipments/reason-codes', { auth: true })
  if (!Array.isArray(res)) return []
  return res
    .map((item) => {
      const row = asRecord(item)
      if (!row) return null
      const code = pickString(row.code)
      const label = pickString(row.label)
      if (!code) return null
      return { code, label: label || code }
    })
    .filter((item): item is FailureReasonOption => item !== null)
}

export type ShipmentToLocation = {
  street?: string
  ward_name?: string
  province_name?: string
  phone?: string
}

/** AOFP-771 — ca hãng tới lấy còn nhận được; hãng không có ca trả mảng rỗng. */
export async function listPickupShifts(carrierCode: string): Promise<PickupShift[]> {
  const res = await apiRequest<unknown>(
    `/shipments/pickup-shifts${toQuery({ carrier_code: carrierCode })}`,
    { auth: true },
  )
  return Array.isArray(res)
    ? res.map(mapPickupShift).filter((shift): shift is PickupShift => shift !== null)
    : []
}

export async function startShipment(
  orderGroupId: string,
  note?: string,
  choice?: {
    carrierCode?: string
    serviceCode?: string
    toLocation?: ShipmentToLocation
    pickupShiftId?: number
  },
): Promise<Shipment> {
  const toLocation = compactLocation(choice?.toLocation)
  return requireShipment(
    await apiRequest<unknown>('/shipments', {
      method: 'POST',
      auth: true,
      body: {
        order_group_id: orderGroupId,
        ...(note?.trim() ? { note: note.trim() } : {}),
        ...(choice?.carrierCode ? { carrier_code: choice.carrierCode } : {}),
        ...(choice?.serviceCode ? { service_code: choice.serviceCode } : {}),
        ...(toLocation ? { to_location: toLocation } : {}),
        ...(choice?.pickupShiftId ? { pickup_shift_id: choice.pickupShiftId } : {}),
      },
      // Máy chủ hỏi giá lại rồi mới đặt hãng cho từng kiện: 12 giây mặc định dễ báo lỗi oan.
      timeoutMs: CARRIER_REQUEST_TIMEOUT_MS,
    }),
  )
}

function compactLocation(input: ShipmentToLocation | undefined): ShipmentToLocation | undefined {
  if (!input) return undefined
  const out: ShipmentToLocation = {}
  if (input.street !== undefined) out.street = input.street.trim() // '' = cố ý bỏ số nhà
  if (input.ward_name?.trim()) out.ward_name = input.ward_name.trim()
  if (input.province_name?.trim()) out.province_name = input.province_name.trim()
  if (input.phone?.trim()) out.phone = input.phone.trim()
  return Object.keys(out).length > 0 ? out : undefined
}

export async function listCarrierStatuses(): Promise<{ status: string; label: string }[]> {
  const res = await apiRequest<unknown>('/shipments/carrier/statuses', { auth: true })
  if (!Array.isArray(res)) return []
  return res.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const status = pickString(row.status)
    if (!status) return []
    return [{ status, label: pickString(row.label) || status }]
  })
}

export async function bookCarrierShipment(id: string, pickupShiftId?: number): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/carrier/book`, {
      method: 'POST',
      auth: true,
      body: pickupShiftId ? { pickup_shift_id: pickupShiftId } : {},
    }),
  )
}

export async function changePickupShift(id: string, pickupShiftId: number): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/carrier/pickup-shift`, {
      method: 'POST',
      auth: true,
      body: { pickup_shift_id: pickupShiftId },
      // Đổi ca gọi hãng lần lượt từng kiện.
      timeoutMs: CARRIER_REQUEST_TIMEOUT_MS,
    }),
  )
}

export async function updateShipmentLocation(
  id: string,
  location: ShipmentToLocation,
  pickupShiftId?: number,
): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/to-location`, {
      method: 'PATCH',
      auth: true,
      body: pickupShiftId ? { ...location, pickup_shift_id: pickupShiftId } : location,
    }),
  )
}

export async function getCarrierLabel(
  id: string,
): Promise<{ url: string; expiresAt: string | null; carrierOrderCodes: string[] }> {
  const res = await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/carrier/label`, {
    auth: true,
  })
  const row = asRecord(res)
  const codes = Array.isArray(row?.carrierOrderCodes)
    ? row.carrierOrderCodes.filter((code): code is string => typeof code === 'string')
    : []
  return {
    url: pickString(row?.url),
    expiresAt: toIso(row?.expiresAt),
    carrierOrderCodes: codes,
  }
}

export async function cancelCarrierShipment(id: string, note?: string): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/carrier/cancel`, {
      method: 'POST',
      auth: true,
      body: {
        reason_code: 'GHN-CO001',
        ...(note?.trim() ? { note: note.trim() } : {}),
      },
    }),
  )
}

export async function syncCarrierShipment(id: string): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/carrier/sync`, {
      method: 'POST',
      auth: true,
      body: {},
    }),
  )
}

/** Điều phối xác nhận hãng đã làm mất / hỏng một kiện. */
export async function confirmParcelLost(id: string, parcelNo: number, note: string): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/parcels/${String(parcelNo)}/confirm-lost`, {
      method: 'POST',
      auth: true,
      body: { note },
    }),
  )
}

/** Ghi câu trả lời của khách về phần hàng bị mất (khi khách không chọn trên website). */
export async function answerParcelLoss(lossId: string, decision: 'resend' | 'decline'): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/lost/${encodeURIComponent(lossId)}/answer`, {
      method: 'POST',
      auth: true,
      body: { decision },
    }),
  )
}

/** `orderCode` = chỉ kiện mang mã hãng đó (shipper giả lập quét nhãn 1 kiện). */
export async function simulateCarrierStatus(
  id: string,
  status: string,
  opts: { orderCode?: string; reasonCode?: string; reason?: string } = {},
): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/carrier/simulate`, {
      method: 'POST',
      auth: true,
      body: {
        status,
        ...(opts.orderCode ? { order_code: opts.orderCode } : {}),
        ...(opts.reasonCode ? { reason_code: opts.reasonCode } : {}),
        ...(opts.reason ? { reason: opts.reason } : {}),
      },
    }),
  )
}

/** Tra vận đơn theo mã hãng in trên nhãn kiện. */
export async function findShipmentByCarrierCode(code: string): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/carrier/parcel/${encodeURIComponent(code.trim())}`, { auth: true }),
  )
}

export async function deliverShipment(
  id: string,
  expectedVersion: number,
  note?: string,
  /** Link ảnh từ POST /proof-photos (tối đa 3). Không bắt buộc. */
  photoUrls: string[] = [],
): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/deliver`, {
      method: 'POST',
      auth: true,
      body: {
        expected_version: expectedVersion,
        ...(note?.trim() ? { note: note.trim() } : {}),
        ...(photoUrls.length > 0 ? { photo_urls: photoUrls } : {}),
      },
    }),
  )
}

export async function failShipment(
  id: string,
  expectedVersion: number,
  reasonCode: DeliveryFailureReason | string,
  note?: string,
  /** (14/10/2026) Khách hẹn giao lại lúc nào (ISO 8601) — tuỳ chọn. */
  rescheduleAt?: string,
  /** (13/11/2026) Ảnh hiện trường, không bắt buộc. */
  photoUrls: string[] = [],
): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/fail`, {
      method: 'POST',
      auth: true,
      body: {
        expected_version: expectedVersion,
        reason_code: reasonCode,
        ...(note?.trim() ? { note: note.trim() } : {}),
        ...(rescheduleAt ? { reschedule_at: rescheduleAt } : {}),
        ...(photoUrls.length > 0 ? { photo_urls: photoUrls } : {}),
      },
    }),
  )
}

export async function createShipmentBatch(input: {
  order_group_ids: string[]
  carrier_code: string
  service_code: string
  note?: string
  pickup_at?: string
  pickup_shift_id?: number
  to_location?: ShipmentToLocation
}): Promise<{ tripCode: string }> {
  const location = input.to_location ? compactLocation(input.to_location) : undefined
  const res = await apiRequest<unknown>('/shipments/batch', {
    method: 'POST',
    auth: true,
    body: {
      order_group_ids: input.order_group_ids,
      carrier_code: input.carrier_code,
      service_code: input.service_code,
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      ...(input.pickup_at ? { pickup_at: input.pickup_at } : {}),
      ...(input.pickup_shift_id ? { pickup_shift_id: input.pickup_shift_id } : {}),
      ...(location ? { to_location: location } : {}),
    },
  })
  const row = asRecord(res)
  return { tripCode: pickString(row?.tripCode) }
}

export async function getShipmentByGroup(groupId: string): Promise<Shipment | null> {
  const res = await apiRequest<unknown>(
    `/shipments/group/${encodeURIComponent(groupId)}`,
    { auth: true },
  )
  return mapShipment(res)
}

export async function receiveReturnedShipment(
  id: string,
  expectedVersion: number,
  note?: string,
): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/receive-return`, {
      method: 'POST',
      auth: true,
      body: {
        expected_version: expectedVersion,
        ...(note?.trim() ? { note: note.trim() } : {}),
      },
    }),
  )
}

export async function retryShipment(
  id: string,
  expectedVersion: number,
  note?: string,
  /**
   * (14/10/2026) Lý do giao lại SỚM hơn `nextAttemptNotBefore` (3–300 ký tự).
   * Thiếu mà còn trong khoảng chờ → BE trả lỗi khoảng chờ.
   */
  overrideReason?: string,
): Promise<Shipment> {
  return requireShipment(
    await apiRequest<unknown>(`/shipments/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      auth: true,
      body: {
        expected_version: expectedVersion,
        ...(note?.trim() ? { note: note.trim() } : {}),
        ...(overrideReason?.trim() ? { override_reason: overrideReason.trim() } : {}),
      },
    }),
  )
}
