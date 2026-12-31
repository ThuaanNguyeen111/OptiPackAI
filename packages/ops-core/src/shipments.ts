import { asRecord, pickNumber, pickProductLines, pickRecipientProducts, pickString, toIso, type ProductLine, type RecipientProducts } from './parse'

/** Khớp `ShipmentResponse` / events camelCase từ `shipments.controller.ts`. */

export const SHIPMENT_STATUSES = [
  'awaiting_pickup',
  'in_transit',
  'out_for_delivery',
  'delivery_failed',
  'returning_to_warehouse',
  'delivered',
  'returned_to_warehouse',
  'cancelled',
  'lost',
] as const

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number]

export const DELIVERY_FAILURE_REASONS = [
  'customer_unreachable',
  'customer_rescheduled',
  'wrong_address',
  'area_inaccessible',
  'customer_refused',
  'other',
] as const

export type DeliveryFailureReason = (typeof DELIVERY_FAILURE_REASONS)[number]

/** AOFP-771 — ca hãng tới kho lấy hàng (GHN). Mã ca đổi theo ngày. */
export type PickupShift = {
  id: number
  title: string
  from: string
  to: string
}

/** Phần của một đơn trong kiện bị hãng làm mất, và câu trả lời của khách. */
export type ParcelLoss = {
  id: string
  items: { sku: string; quantity: number }[]
  amountVnd: number
  inStock: boolean
  state: 'waiting' | 'resending' | 'declined'
  byCustomer: boolean
  resendOrderCode: string | null
  resendGroupId: string | null
}

export type Shipment = {
  /** AOFP-771 — ca đã hẹn với hãng; null = không hẹn theo ca. */
  pickupShift?: PickupShift | null
  id: string
  shipmentCode: string
  orderGroupId: string
  orderGroupCode?: string | null
  status: ShipmentStatus | string
  attemptCount: number
  maxAttempts: number
  lastFailureReason: string | null
  /** Hạn giao (giờ hành chính) — BE set lúc tạo vận đơn; null = vận đơn cũ. */
  dueAt: string | null
  deliveredAt: string | null
  returnedAt: string | null
  /** (14/10/2026) Sớm nhất được bấm giao lại (khoảng chờ giữa 2 lần giao); trước giờ này phải gửi `override_reason`. */
  nextAttemptNotBefore?: string | null
  /** (14/10/2026) BE đã gắn cờ quá hạn giao (cron 15 phút). */
  isOverdue?: boolean
  /** (14/10/2026) Mã vận đơn hiển thị (`SHP-…`, GHN thì là mã nội bộ — mã GHN ở từng kiện). */
  trackingCode?: string | null
  carrierCode?: string | null
  carrierName?: string | null
  /** Tài xế do hãng báo về (Ahamove / GHN) — không còn shipper của shop. */
  shipperName?: string | null
  shipperPhone?: string | null
  serviceCode?: string | null
  serviceName?: string | null
  /** true khi hãng là API (GHN). Nút giao nội bộ bị backend từ chối. */
  carrierManaged?: boolean
  carrierStatus?: string | null
  carrierStatusLabel?: string | null
  carrierBookingError?: string | null
  carrierIncident?: string | null
  /** AOFP-325 — sự cố hãng bằng tiếng Việt. */
  carrierIncidentLabel?: string | null
  estimatedCostVnd?: number | null
  tripCode?: string | null
  pickupAt?: string | null
  /** Người nhận của nhóm đơn (BE tự đọc từ đơn); null khi không đọc được. */
  recipientAddress?: string | null
  /** 23/12/2026 — tên người nhận trên đơn. */
  recipientName?: string | null
  /** 23/12/2026 — sản phẩm của các đơn còn hiệu lực; BE cũ không trả. */
  products?: ProductLine[]
  /** 24/12/2026 — sản phẩm chia theo tên người nhận; BE cũ không trả. */
  recipientProducts?: RecipientProducts[]
  /** Các sàn có đơn còn hiệu lực trong nhóm của vận đơn; thiếu thì không biết. */
  platforms?: string[]
  toLocation?: {
    street: string | null
    wardName: string | null
    provinceName: string | null
    phone: string | null
  } | null
  carrierParcels?: {
    parcelNo: number
    carrierOrderCode: string | null
    sortCode: string | null
    feeTotalVnd: number | null
    carrierStatus?: string | null
    carrierStatusLabel: string | null
    bookingError: string | null
    recipientName?: string | null
    orderId?: string | null
    /** Mọi đơn có hàng trong kiện (kiện gộp nhiều đơn); thiếu thì chỉ `orderId`. */
    orderIds?: string[]
    /** Shipper thu của khách ở kiện này. */
    codAmountVnd?: number
    /** Lần giao thứ mấy của chính kiện này; từ 2 là giao lại nguyên kiện. */
    tripNo?: number
    /** Mã hãng của lần giao trước, còn dán trên kiện. */
    previousOrderCode?: string | null
    /** 'waiting' = kiện ở kho chờ quyết định, 'restock' = đã chọn nhập lại kho. */
    backState?: 'waiting' | 'restock' | null
    /** AOFP-771 — giờ kho bàn giao kiện cho hãng. */
    handedOverAt?: string | null
    /** Hãng đã báo mất / hỏng, Điều phối chưa xác nhận. */
    canConfirmLost?: boolean
    lostConfirmedAt?: string | null
    lostNote?: string | null
    losses?: ParcelLoss[]
  }[]
  version: number
  createdAt: string | null
  updatedAt: string | null
}

/** Quá hạn giao khi còn đang xử lý và dueAt đã qua. Hàng đang hoàn về kho không còn là việc giao nên không tính. */
export function isShipmentDeliveryOverdue(shipment: Shipment): boolean {
  if (!shipment.dueAt) return false
  if (
    shipment.status === 'delivered' ||
    shipment.status === 'returning_to_warehouse' ||
    shipment.status === 'returned_to_warehouse' ||
    shipment.status === 'cancelled' ||
    shipment.status === 'lost'
  ) {
    return false
  }
  const due = Date.parse(shipment.dueAt)
  return Number.isFinite(due) && due < Date.now()
}

export type ShipmentEvent = {
  id: string
  eventType: string
  statusFrom: string | null
  statusTo: string
  attemptNo: number | null
  actorId: string
  actorRole: number | string | null
  reasonCode: string | null
  reasonLabel: string | null
  note: string | null
  occurredAt: string | null
}

export type FailureReasonOption = {
  code: DeliveryFailureReason | string
  label: string
}

export type ShipmentListResult = {
  items: Shipment[]
  total: number
  page: number
  limit: number
}

export const SHIPMENT_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  packed: { vi: 'Chờ giao', en: 'Ready to ship' },
  awaiting_pickup: { vi: 'Chờ hãng lấy', en: 'Awaiting pickup' },
  in_transit: { vi: 'Đang trung chuyển', en: 'In transit' },
  out_for_delivery: { vi: 'Đang giao', en: 'Out for delivery' },
  delivery_failed: { vi: 'Giao thất bại', en: 'Delivery failed' },
  returning_to_warehouse: { vi: 'Đang hoàn về', en: 'Returning' },
  delivered: { vi: 'Đã giao', en: 'Delivered' },
  returned_to_warehouse: { vi: 'Đã về kho', en: 'Returned to WH' },
  cancelled: { vi: 'Đã huỷ ở hãng', en: 'Cancelled at carrier' },
  lost: { vi: 'Mất hàng', en: 'Lost' },
}

export const SHIPMENT_ERROR_MESSAGES: Record<string, string> = {
  SHP_GROUP_NOT_READY: 'Nhóm đơn chưa đóng gói xong — chỉ bắt đầu giao khi trạng thái packed.',
  SHP_ALREADY_EXISTS: 'Nhóm đơn đã có vận đơn. Mở vận đơn sẵn có, không tạo thêm.',
  SHP_INVALID_TRANSITION: 'Không làm được bước này ở trạng thái hiện tại. Tải lại rồi thử nút đúng.',
  SHP_STATE_CONFLICT: 'Dữ liệu vừa đổi (người khác đang thao tác). Tải lại rồi bấm lại.',
  SHP_NOTE_REQUIRED: 'Chọn «Lý do khác» thì bắt buộc ghi chú.',
  SHP_RETRY_TOO_EARLY:
    'Chưa tới giờ giao lại. Muốn giao sớm hơn phải ghi lý do (tối thiểu 3 ký tự).',
  SHP_INVALID_RESCHEDULE: 'Giờ hẹn giao lại phải ở tương lai.',
  SHP_NOT_FOUND: 'Không tìm thấy vận đơn.',
  SHP_INVALID_ID: 'Mã vận đơn không hợp lệ.',
  SHP_MANAGED_BY_CARRIER:
    'Vận đơn do hãng quản lý. Dùng nút mô phỏng GHN, không bấm giao thành công / thất bại / giao lại.',
  SHP_NOT_CARRIER_SHIPMENT: 'Thao tác hãng chỉ dùng cho vận đơn GHN.',
  SHP_CARRIER_NOT_BOOKED:
    'Vận đơn này chưa có mã vận đơn ở hãng nên chưa cập nhật, in nhãn hay mô phỏng trạng thái được. Thường là vận đơn cũ hoặc hãng chưa nhận đơn — hãy thử với vận đơn tạo mới.',
  SHP_CARRIER_CANCEL_NOT_ALLOWED: 'Chỉ huỷ được khi vận đơn còn chờ hãng lấy hàng.',
  SHP_CARRIER_CANCEL_REJECTED: 'Hãng từ chối huỷ vận đơn.',
  SHP_CARRIER_SIMULATION_DISABLED: 'Nút mô phỏng GHN đang tắt trên máy chủ.',
  SHP_CARRIER_STATUS_INVALID: 'Trạng thái mô phỏng không hợp lệ.',
  SHP_TO_LOCATION_LOCKED: 'Mọi kiện đã có mã hãng — không sửa địa chỉ được nữa.',
  SHP_LOST_NOT_ALLOWED: 'Hãng chưa báo mất hoặc hỏng kiện này, hoặc kiện đã được xác nhận mất. Tải lại để xem.',
  SHP_LOST_ALREADY_ANSWERED: 'Phần hàng này đã có câu trả lời. Tải lại để xem.',
  SHP_CARRIER_REQUIRED: 'Chọn hãng và dịch vụ vận chuyển trước khi tạo vận đơn.',
  SHP_EXPRESS_CARRIER_REQUIRED:
    'Đơn hỏa tốc chỉ giao qua Ahamove — bỏ chọn hãng, tạo vận đơn riêng, không gộp chuyến.',
  SHP_AHAMOVE_EXPRESS_ONLY: 'Ahamove chỉ dùng cho đơn hỏa tốc. Đơn thường giao qua GHN.',
  SHP_EXPRESS_HANDOVER_EXPIRED:
    'Đơn hỏa tốc đã quá 4 giờ kể từ lúc khách đặt mà chưa bàn giao — không giao nữa, hệ thống sẽ tự hủy đơn.',
  SHP_PICKUP_SHIFT_UNAVAILABLE: 'Ca lấy hàng không còn nhận nữa. Chọn ca khác.',
  SHP_PICKUP_ALREADY_BOOKED: 'Đã hẹn ca với hãng cho vận đơn này, không đổi giờ riêng được.',
}

/** AOFP-771 — ca đã hẹn đã hết giờ: đặt lại ở hãng phải chọn ca mới. */
export function shiftExpired(shipment: Shipment, nowMs: number): boolean {
  return Boolean(shipment.pickupShift) && Date.parse(shipment.pickupShift?.to ?? '') <= nowMs
}

/** AOFP-771 — kho đã bàn giao hết kiện có mã cho hãng: không còn gì để hẹn ca. */
export function allHandedOver(shipment: Shipment): boolean {
  const booked = (shipment.carrierParcels ?? []).filter((p) => p.carrierOrderCode)
  return booked.length > 0 && booked.every((p) => p.handedOverAt)
}

/** AOFP-771 — đã qua ca mà còn kiện chưa bàn giao cho hãng. */
export function pickupMissed(shipment: Shipment, nowMs: number): boolean {
  return shipment.status === 'awaiting_pickup' && shiftExpired(shipment, nowMs) && !allHandedOver(shipment)
}

export function mapPickupShift(raw: unknown): PickupShift | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickNumber(row.id)
  const from = toIso(row.from)
  const to = toIso(row.to)
  if (!id || !from || !to) return null
  return { id, title: pickString(row.title), from, to }
}

export function mapShipment(raw: unknown): Shipment | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  return {
    id,
    shipmentCode: pickString(row.shipmentCode, row.shipment_code),
    orderGroupId: pickString(row.orderGroupId, row.order_group_id),
    orderGroupCode: pickString(row.orderGroupCode, row.order_group_code) || null,
    status: (SHIPMENT_STATUSES as readonly string[]).includes(pickString(row.status))
      ? (pickString(row.status) as ShipmentStatus)
      : 'out_for_delivery',
    attemptCount: pickNumber(row.attemptCount, row.attempt_count),
    maxAttempts: pickNumber(row.maxAttempts, row.max_attempts) || 2,
    lastFailureReason: pickString(row.lastFailureReason, row.last_failure_reason) || null,
    dueAt: toIso(row.dueAt) ?? toIso(row.due_at),
    deliveredAt: toIso(row.deliveredAt) ?? toIso(row.delivered_at),
    returnedAt: toIso(row.returnedAt) ?? toIso(row.returned_at),
    nextAttemptNotBefore:
      toIso(row.nextAttemptNotBefore) ?? toIso(row.next_attempt_not_before),
    isOverdue: row.isOverdue === true || row.is_overdue === true,
    trackingCode: pickString(row.trackingCode, row.tracking_code) || null,
    carrierCode: pickString(row.carrierCode, row.carrier_code) || null,
    carrierName: pickString(row.carrierName, row.carrier_name) || null,
    shipperName: pickString(row.shipperName, row.shipper_name) || null,
    shipperPhone: pickString(row.shipperPhone, row.shipper_phone) || null,
    serviceCode: pickString(row.serviceCode, row.service_code) || null,
    serviceName: pickString(row.serviceName, row.service_name) || null,
    carrierManaged: row.carrierManaged === true || row.carrier_managed === true,
    carrierStatus: pickString(row.carrierStatus, row.carrier_status) || null,
    carrierStatusLabel: pickString(row.carrierStatusLabel, row.carrier_status_label) || null,
    carrierBookingError: pickString(row.carrierBookingError, row.carrier_booking_error) || null,
    carrierIncident: pickString(row.carrierIncident, row.carrier_incident) || null,
    carrierIncidentLabel: pickString(row.carrierIncidentLabel) || null,
    estimatedCostVnd:
      typeof row.estimatedCostVnd === 'number'
        ? row.estimatedCostVnd
        : typeof row.estimated_cost_vnd === 'number'
          ? row.estimated_cost_vnd
          : null,
    tripCode: pickString(row.tripCode, row.trip_code) || null,
    pickupAt: toIso(row.pickupAt) ?? toIso(row.pickup_at),
    pickupShift: mapPickupShift(row.pickupShift),
    recipientAddress: pickString(row.recipientAddress, row.recipient_address) || null,
    recipientName: pickString(row.recipientName, row.recipient_name) || null,
    products: pickProductLines(row.products),
    recipientProducts: pickRecipientProducts(row.recipientProducts),
    platforms: stringList(row.platforms),
    toLocation: mapToLocation(row.toLocation ?? row.to_location),
    carrierParcels: mapCarrierParcels(row.carrierParcels ?? row.carrier_parcels),
    version: pickNumber(row.version, row.__v),
    createdAt: toIso(row.createdAt) ?? toIso(row.created_at),
    updatedAt: toIso(row.updatedAt) ?? toIso(row.updated_at),
  }
}

function mapToLocation(raw: unknown): Shipment['toLocation'] {
  const row = asRecord(raw)
  if (!row) return null
  return {
    street: pickString(row.street) || null,
    wardName: pickString(row.wardName, row.ward_name) || null,
    provinceName: pickString(row.provinceName, row.province_name) || null,
    phone: pickString(row.phone) || null,
  }
}

function mapCarrierParcels(raw: unknown): Shipment['carrierParcels'] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    return [
      {
        parcelNo: pickNumber(row.parcelNo, row.parcel_no),
        carrierOrderCode: pickString(row.carrierOrderCode, row.carrier_order_code) || null,
        sortCode: pickString(row.sortCode, row.sort_code) || null,
        feeTotalVnd:
          typeof row.feeTotalVnd === 'number'
            ? row.feeTotalVnd
            : typeof row.fee_total_vnd === 'number'
              ? row.fee_total_vnd
              : null,
        carrierStatus: pickString(row.carrierStatus, row.carrier_status) || null,
        carrierStatusLabel: pickString(row.carrierStatusLabel, row.carrier_status_label) || null,
        bookingError: pickString(row.bookingError, row.booking_error) || null,
        recipientName: pickString(row.recipientName, row.recipient_name) || null,
        orderId: pickString(row.orderId, row.order_id) || null,
        orderIds: stringList(row.orderIds ?? row.order_ids),
        codAmountVnd: pickNumber(row.codAmountVnd),
        tripNo: pickNumber(row.tripNo) || 1,
        previousOrderCode: pickString(row.previousOrderCode) || null,
        backState: row.backState === 'waiting' || row.backState === 'restock' ? row.backState : null,
        handedOverAt: pickString(row.handedOverAt, row.handed_over_at) || null,
        canConfirmLost: row.canConfirmLost === true,
        lostConfirmedAt: toIso(row.lostConfirmedAt),
        lostNote: pickString(row.lostNote) || null,
        losses: mapLosses(row.losses),
      },
    ]
  })
}

function mapLosses(raw: unknown): ParcelLoss[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    const id = row ? pickString(row.id) : ''
    if (!row || !id) return []
    const state = pickString(row.state)
    return [
      {
        id,
        items: (Array.isArray(row.items) ? row.items : []).flatMap((entry) => {
          const line = asRecord(entry)
          return line ? [{ sku: pickString(line.sku), quantity: pickNumber(line.quantity) }] : []
        }),
        amountVnd: pickNumber(row.amountVnd),
        inStock: row.inStock !== false,
        state: state === 'resending' || state === 'declined' ? state : 'waiting',
        byCustomer: row.byCustomer === true,
        resendOrderCode: pickString(row.resendOrderCode) || null,
        resendGroupId: pickString(row.resendGroupId) || null,
      },
    ]
  })
}

/** Danh sách chuỗi không rỗng; không phải mảng thì undefined. */
function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.length > 0) : undefined
}

export function mapEvent(raw: unknown): ShipmentEvent | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  const actorRole = row.actorRole ?? row.actor_role
  return {
    id,
    eventType: pickString(row.eventType, row.event_type),
    statusFrom: pickString(row.statusFrom, row.status_from) || null,
    statusTo: pickString(row.statusTo, row.status_to),
    attemptNo:
      typeof row.attemptNo === 'number'
        ? row.attemptNo
        : typeof row.attempt_no === 'number'
          ? row.attempt_no
          : null,
    actorId: pickString(row.actorId, row.actor_id),
    actorRole:
      typeof actorRole === 'number' || typeof actorRole === 'string' ? actorRole : null,
    reasonCode: pickString(row.reasonCode, row.reason_code) || null,
    reasonLabel: pickString(row.reasonLabel, row.reason_label) || null,
    note: pickString(row.note) || null,
    occurredAt: toIso(row.occurredAt) ?? toIso(row.occurred_at),
  }
}

/** Tab của danh sách vận đơn: tab đầu là nhóm đã đóng gói chưa có vận đơn. */
export type QueueTab = 'packed' | ShipmentStatus

export const SHIPMENT_TABS: { id: QueueTab; vi: string; en: string }[] = [
  { id: 'packed', vi: 'Chờ tạo vận đơn', en: 'No shipment yet' },
  { id: 'awaiting_pickup', vi: 'Chờ hãng lấy', en: 'Awaiting pickup' },
  { id: 'out_for_delivery', vi: 'Đang giao', en: 'Out for delivery' },
  { id: 'delivery_failed', vi: 'Giao thất bại', en: 'Failed' },
  { id: 'returning_to_warehouse', vi: 'Đang hoàn về', en: 'Returning' },
  { id: 'delivered', vi: 'Đã giao', en: 'Delivered' },
  { id: 'returned_to_warehouse', vi: 'Đã về kho', en: 'Back at WH' },
  { id: 'cancelled', vi: 'Huỷ, mất hàng', en: 'Cancelled, lost' },
]

/**
 * Tab chứa vận đơn có trạng thái này. "Trung chuyển" (hãng đã lấy hàng, đang đi qua các kho) không có tab riêng:
 * hàng đã nằm trong tay hãng và đang tới người nhận nên xếp chung "Đang giao"; dòng vẫn ghi đúng trạng thái.
 * Vận đơn mất hết hàng cũng là vận đơn kết thúc không giao được nên nằm chung tab với vận đơn huỷ.
 */
export function tabOfShipmentStatus(status: string): QueueTab {
  if (status === 'lost') return 'cancelled'
  return (status === 'in_transit' ? 'out_for_delivery' : status) as QueueTab
}

/** Sự kiện vận đơn (BE `ShipmentEventType`) → câu cho người đọc, không hiện mã máy. */
export const SHIPMENT_EVENT_LABELS: Record<string, { vi: string; en: string }> = {
  start_delivery: { vi: 'Bắt đầu giao', en: 'Delivery started' },
  redelivery_created: { vi: 'Giao lại nguyên kiện', en: 'Redelivery created' },
  redelivery_cancelled: { vi: 'Hủy lần giao lại', en: 'Redelivery cancelled' },
  restock_chosen: { vi: 'Chuyển kho kiểm để nhập lại', en: 'Sent to inspection' },
  delivered: { vi: 'Giao thành công', en: 'Delivered' },
  delivery_failed: { vi: 'Giao thất bại', en: 'Delivery failed' },
  retry: { vi: 'Giao lại', en: 'Retry delivery' },
  auto_return: { vi: 'Tự chuyển hoàn về kho', en: 'Auto return' },
  return_received: { vi: 'Kho đã nhận hàng hoàn', en: 'Return received' },
  legacy_backfill: { vi: 'Tạo bù vận đơn cũ', en: 'Restored legacy shipment' },
  legacy_return: { vi: 'Hoàn hàng (luồng cũ)', en: 'Legacy return' },
  carrier_booked: { vi: 'Đã tạo vận đơn ở hãng', en: 'Booked with carrier' },
  carrier_status: { vi: 'Hãng cập nhật trạng thái', en: 'Carrier status update' },
  carrier_cancelled: { vi: 'Đã huỷ ở hãng', en: 'Cancelled at carrier' },
  carrier_incident: { vi: 'Hãng báo sự cố', en: 'Carrier incident' },
  pickup_shift_changed: { vi: 'Đổi ca lấy hàng', en: 'Pickup shift changed' },
  handed_over: { vi: 'Bàn giao kiện cho hãng', en: 'Handed over to carrier' },
  parcel_lost: { vi: 'Xác nhận mất kiện', en: 'Parcel confirmed lost' },
  lost_answered: { vi: 'Khách trả lời về kiện mất', en: 'Customer answered about the lost parcel' },
}

export function eventLabel(eventType: string, vi: boolean): string {
  const known = SHIPMENT_EVENT_LABELS[eventType]
  if (!known) return vi ? 'Cập nhật vận đơn' : 'Shipment update'
  return vi ? known.vi : known.en
}

export type ExpressClock = { label: string; tone: 'ok' | 'soon' | 'late' }

export function formatRemain(ms: number, vi: boolean): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  if (minutes < 60) return vi ? `${String(minutes)} phút` : `${String(minutes)} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (rest === 0) return vi ? `${String(hours)} giờ` : `${String(hours)}h`
  return vi ? `${String(hours)} giờ ${String(rest)} phút` : `${String(hours)}h ${String(rest)}m`
}

/** Đếm ngược hạn giao. Còn ≤ 15 phút thì vàng, quá hạn thì đỏ. */
export function deliveryCountdown(iso: string | null, nowMs: number, vi: boolean): ExpressClock | null {
  if (!iso) return null
  const remainMs = new Date(iso).getTime() - nowMs
  if (!Number.isFinite(remainMs)) return null
  const late = remainMs <= 0
  const soon = !late && remainMs <= 15 * 60 * 1000
  const amount = formatRemain(Math.abs(remainMs), vi)
  const label = late
    ? vi
      ? `Quá hạn giao ${amount}`
      : `${amount} past delivery`
    : vi
      ? `Còn ${amount} để giao`
      : `${amount} left to deliver`
  return { label, tone: late ? 'late' : soon ? 'soon' : 'ok' }
}

/** Nhãn SLA còn lại / quá hạn cạnh mã kiện (chỉ khi có dueAt). */
export function deliverySlaBadge(
  dueAt: string | null,
  overdue: boolean,
  vi: boolean,
): { label: string; tone: 'ok' | 'soon' | 'overdue' } | null {
  if (!dueAt) return null
  if (overdue) {
    return { label: vi ? 'Quá hạn giao' : 'Overdue', tone: 'overdue' }
  }
  const ms = Date.parse(dueAt) - Date.now()
  if (!Number.isFinite(ms) || ms < 0) {
    return { label: vi ? 'Quá hạn giao' : 'Overdue', tone: 'overdue' }
  }
  const hours = Math.ceil(ms / 3_600_000)
  if (hours <= 4) {
    return {
      label: vi ? `Còn ~${String(hours)}h` : `~${String(hours)}h left`,
      tone: 'soon',
    }
  }
  const days = Math.ceil(hours / 24)
  if (hours >= 24) {
    return {
      label: vi ? `Còn ~${String(days)} ngày` : `~${String(days)}d left`,
      tone: 'ok',
    }
  }
  return {
    label: vi ? `Còn ~${String(hours)}h` : `~${String(hours)}h left`,
    tone: 'ok',
  }
}
