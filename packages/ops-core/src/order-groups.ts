/** Kiểu + hàm đọc nhóm đơn, dùng chung web (fe) và app (mobile-rn). Dời từ fe/src/types/order-groups.ts + api/order-groups.api.ts. */
import { pickProductLines, pickRecipientProducts, type ProductLine, type RecipientProducts } from './parse'

/** Khớp `OrderGroupResponse` camelCase từ BE `order-groups.controller.ts`. */

export const GROUP_FULFILLMENT_STATUSES = [
  'awaiting_packaging',
  'pending_approval',
  'approved_for_packing',
  'picking',
  'picked',
  'partial_needs_review',
  'packed',
  'shipped',
  'delivered',
  'returning',
  'returned',
  'canceled',
] as const

export type GroupFulfillmentStatus =
  (typeof GROUP_FULFILLMENT_STATUSES)[number]

export type OrderPriority = 'normal' | 'express'

export type ManualLink = {
  linkId: string
  linkedBy: string | null
  linkedAt: string | null
  note: string | null
}

/** Món đang hỏi khách / khách đã đồng ý thiếu (AOFP-563). */
export type ShortItem = { orderId: string; sku: string; quantity: number }

export type CustomerConfirmation = {
  deadlineAt: string
  /** Lúc hệ thống gửi hỏi khách (ISO); null nếu BE cũ không trả. */
  requestedAt: string | null
  /** true = hỏa tốc đang hỏi khách. false = chờ thường (UI cũ, không đếm ngược). */
  express: boolean
  shortItems: ShortItem[]
  orderIds: string[]
}

export type ShortAllowance = {
  pickRound: number
  items: ShortItem[]
}

/** Đơn trong nhóm — chỉ có khi gọi `GET /order-groups/:id`. */
export type GroupOrderLine = {
  sku: string
  name: string
  /** Phân loại hàng (màu, size…). null = sản phẩm không có phân loại. */
  variation: string | null
  quantity: number
  status: string
}

export type GroupOrderView = {
  id: string
  platform: string
  platformOrderId: string
  /** Mã đơn hiển thị (VD KA-MXWVZTAI); thiếu thì dùng platformOrderId. */
  platformOrderNumber?: string
  status: string
  recipientName: string
  recipientPhone: string
  recipientCity: string
  items: GroupOrderLine[]
}

export type StockReservationLine = {
  sellerSku: string
  masterSku: string | null
  stockKey: string
  status: string
  quantityNeeded: number
  quantityPicked: number
  quantityReserved: number
  shortage: number
}

export type StockAvailability = {
  stockKey: string
  masterSku: string | null
  onHand: number
  reserved: number
  available: number
}

const LINK_LOCKED_STATUSES = new Set([
  'shipped',
  'delivered',
  'returned',
  'canceled',
])

export function canManuallyLinkGroup(status: string): boolean {
  return !LINK_LOCKED_STATUSES.has(status)
}

/** 20/12/2026 — vì sao các đơn chung một nhóm (BE tính từ đơn còn hiệu lực). */
export type ConsolidationReason = {
  /** Sàn của các đơn; > 1 = gộp đa sàn. */
  platforms: string[]
  /** Giá trị trùng giữa mọi đơn (null = khác nhau hoặc bị sàn che). */
  sharedPhone: string | null
  sharedAddress: string | null
  sharedCity: string | null
  sameName: boolean
}

export type OrderGroup = {
  id: string
  groupCode?: string | null
  platform: string
  shopId: string
  orderCount: number
  /** Đơn còn xử lý (cùng quy tắc Picking List) — từ BE AOFP-52. */
  activeOrderCount: number
  /** Đơn status canceled — từ BE AOFP-52. */
  canceledOrderCount: number
  fulfillmentStatus: GroupFulfillmentStatus | string
  assignedStaffId: string | null
  /** Người lấy hàng (BE AOFP-605). null = chưa giao. */
  assignedStaffName: string | null
  orderPriority: OrderPriority | string
  packagingDeadline: string | null
  /** Hỏa tốc AURELLE chỉ giao qua Ahamove (tên cũ `requiresSelfDelivery`). Đơn hỏa tốc đánh dấu tay thì false. */
  requiresExpressCarrier: boolean
  /** Giờ hẹn giao khách (ISO). Có khi đơn là hỏa tốc AURELLE. */
  deliveryDeadline: string | null
  isOverdue: boolean
  stockShortage: boolean
  stockShortageItems: StockShortageItem[]
  /** AOFP-329 — báo thiếu hàng gần nhất (null = chưa báo / BE cũ). */
  missingReport: MissingReport | null
  /**
   * Giao thiếu đang chờ khách (null = không chờ).
   * `express: true` = hỏa tốc (đếm ngược + copy riêng trên FE); thường giữ UI cũ.
   * Quá hạn: hỏa tốc BE tự hủy; thường BE tự coi đồng ý giao phần có sẵn.
   */
  customerConfirmation?: CustomerConfirmation | null
  /**
   * AOFP-563 — khách hỏa tốc đã đồng ý thiếu: «Hoàn tất lấy hàng» được thiếu đúng các món này
   * (chỉ lượt lấy hiện tại; khác lượt → null).
   */
  shortAllowance?: ShortAllowance | null
  /** Liên kết tay (null = không có). Liên kết tự động xem `linkedGroupCount`. */
  manualLink: ManualLink | null
  /** Chỉ có ở chi tiết nhóm. Danh sách trả 0. */
  linkedGroupCount: number
  origin: string
  /** Kho nhóm đang lấy hàng. null = chưa gắn (chưa quét). */
  warehouseId: string | null
  orders: GroupOrderView[]
  /** Nhóm kẹt vì SKU chưa có hồ sơ đóng gói (null = không kẹt). */
  packingBlocked: PackingBlocked | null
  assignedPackerId: string | null
  assignedPackerName: string | null
  /** Tên người nhận khác nhau của các đơn còn hiệu lực. */
  recipientNames: string[]
  /** 23/12/2026 — sản phẩm của các đơn còn hiệu lực; BE cũ không trả. */
  products?: ProductLine[]
  /** 24/12/2026 — sản phẩm chia theo tên người nhận; BE cũ không trả. */
  recipientProducts?: RecipientProducts[]
  recipientNamesDiffer: boolean
  /**
   * BE: đơn còn hiệu lực ≥ 2 hoặc tên người nhận khác nhau.
   * Không gồm cài đặt `require_scan` — FE tự OR thêm.
   */
  packScanRequired: boolean
  hasMaskedRecipientName: boolean
  /** null khi nhóm còn < 2 đơn hiệu lực hoặc BE cũ chưa trả. */
  consolidation: ConsolidationReason | null
  splitFromGroupId: string | null
  mergedIntoGroupId: string | null
  consolidationClosed: boolean
  version: number
  createdAt: string
  updatedAt: string
}

export type PackingBlocked = {
  reason: string
  skus: string[]
  at: string | null
}

/** Tách/gộp nhóm chỉ khi nhóm còn ở bước này và chưa quét món nào (BE kiểm lại). */
export const REGROUP_ALLOWED_STATUSES = ['awaiting_packaging', 'picking']

export function canRegroup(status: string): boolean {
  return REGROUP_ALLOWED_STATUSES.includes(status)
}

/** (14/10/2026) Thông tin liên kết tay (`POST /order-groups/:id/link`). */
export type OrderGroupManualLink = {
  linkId: string
  linkedBy: string | null
  linkedAt: string | null
  note: string | null
}

/** Còn ít nhất 1 đơn lấy/đóng được. */
export function hasPackableOrders(
  group: Pick<OrderGroup, 'activeOrderCount'>,
): boolean {
  return group.activeOrderCount > 0
}

/** Có đơn hủy nhưng vẫn còn đơn cần xử lý → badge “Một phần đã hủy”. */
export function isPartiallyCanceledGroup(
  group: Pick<OrderGroup, 'activeOrderCount' | 'canceledOrderCount'>,
): boolean {
  return group.canceledOrderCount > 0 && group.activeOrderCount > 0
}

/** Không còn đơn packable (hủy hết / sự cố) — ẩn khỏi “Cần lấy”. */
export function isFullyInactiveGroup(
  group: Pick<OrderGroup, 'activeOrderCount'>,
): boolean {
  return group.activeOrderCount === 0
}

export type StockShortageItem = {
  sku: string
  needed: number
  reserved: number
  shortage: number
}

export type ListOrderGroupsParams = {
  fulfillment_status?: GroupFulfillmentStatus | string
  platform?: string
  order_priority?: OrderPriority
  assigned_staff_id?: string
  assigned_packer_id?: string
  /** true = chỉ nhóm giao cho tài khoản đang đăng nhập (nhân viên kho / đóng gói). */
  mine?: boolean
  stock_shortage?: boolean
  is_overdue?: boolean
  packing_blocked?: boolean
  /** true = ẩn nhóm dữ liệu mẫu (Admin). */
  hide_demo?: boolean
  /** Mã nhóm nghiệp vụ hoặc mã đơn sàn. */
  q?: string
  before?: string
  limit?: number
}

export type SetPriorityInput = {
  order_priority: OrderPriority
  deadline_hours?: number
}

export type DecidePartialInput = {
  approve: boolean
  expected_version: number
}

export type ScanMethod = 'barcode' | 'manual'

/** Khớp `PackableItem` — hợp đồng snake_case, không camelCase. */
export type MissingReport = {
  sku: string
  quantity: number
  stillNeeded: number
  ordered: number
  note: string | null
  reporterName: string | null
  pickRound: number
  at: string | null
}

export type PackableItem = {
  sku: string
  quantity: number
  length_cm: number
  width_cm: number
  height_cm: number
  weight_kg: number
  is_fragile: boolean
  /** AOFP-327 — số đã quét trong lượt lấy hiện tại (server); null = BE cũ chưa trả. */
  picked_quantity?: number | null
  /** AOFP-563 — số khách đã đồng ý thiếu trên dòng này (0 / thiếu = không cho thiếu). */
  short_allowed_quantity?: number | null
}

export type PickItemInput = {
  sku: string
  scanned_quantity: number
  scan_method: ScanMethod
  warehouse_id: string
  bin_location_id?: string
  client_event_id?: string
}

export type PickItemResult = {
  sku: string
  decrementedBy: number
  remainingStock: number
  /** 21/12/2026 — số xin trừ; ô ít hơn thì BE trừ hết ô (`decrementedBy` < số này). */
  requestedQuantity: number
  /** 21/12/2026 — số còn phải lấy ở ô khác sau lần quét này (0 = đủ). */
  shortBy: number
}

export type ReportMissingInput = {
  sku: string
  missing_quantity: number
  warehouse_id: string
  note?: string
  expected_version: number
}

/** Báo hàng hỏng khi lấy hàng: bỏ món hỏng, lấy món thay — mỗi món hỏng trừ 2 trong kho. */
export type DamagedItemInput = {
  sku: string
  quantity: number
  bin_location_id?: string
  /** true = món hỏng đã quét; false = còn trên kệ (chưa quét). */
  already_scanned: boolean
  /** Ảnh tình trạng CỦA SẢN PHẨM NÀY (bắt buộc 1–3 ảnh, link từ POST /proof-photos). */
  photo_urls: string[]
}

export type ReportDamagedInput = {
  /** Các sản phẩm hỏng của MỘT nhóm đơn. */
  items: DamagedItemInput[]
  warehouse_id: string
  note?: string
  expected_version: number
}

export type TransitionOrderGroupInput = {
  expected_version: number
}

/** Kho lấy hàng trước — không đợi duyệt gợi ý thùng. */
/** Còn ở bước lấy hàng. BE chỉ cho quét / hoàn tất khi `picking`; báo thiếu được ở cả hai. */
export const WAREHOUSE_PICKABLE_STATUSES = [
  'awaiting_packaging',
  'picking',
] as const

/** Đã lấy xong, đang ở khâu đóng gói (tab «Đã lấy — giao gói»). */
export const WAREHOUSE_HANDOFF_STATUSES = [
  'picked',
  'pending_approval',
  'approved_for_packing',
] as const

/** Hàng đợi Warehouse Staff (lọc FE sau GET /order-groups). */
export const WAREHOUSE_STAFF_QUEUE_STATUSES = [
  ...WAREHOUSE_PICKABLE_STATUSES,
  'partial_needs_review',
  ...WAREHOUSE_HANDOFF_STATUSES,
  'packed',
  'shipped',
  'delivered',
  'returned',
] as const

export function isWarehousePickableStatus(status: string): boolean {
  return (WAREHOUSE_PICKABLE_STATUSES as readonly string[]).includes(status)
}

export const GROUP_FULFILLMENT_STATUS_LABELS: Record<
  string,
  { vi: string; en: string }
> = {
  awaiting_packaging: { vi: 'Đơn mới — cần lấy', en: 'New — to pick' },
  pending_approval: {
    vi: 'Chờ chấp nhận kế hoạch',
    en: 'Plan awaiting acceptance',
  },
  approved_for_packing: {
    vi: 'Đang đóng gói',
    en: 'Packing',
  },
  picking: { vi: 'Đang lấy hàng', en: 'Picking' },
  picked: { vi: 'Đã lấy xong — đang tính kế hoạch', en: 'Picked — computing plan' },
  partial_needs_review: {
    vi: 'Thiếu hàng — chờ quyết định',
    en: 'Partial — needs review',
  },
  packed: { vi: 'Đã đóng gói', en: 'Packed' },
  shipped: { vi: 'Đã giao vận', en: 'Shipped' },
  delivered: { vi: 'Đã giao', en: 'Delivered' },
  returning: { vi: 'Đang chờ duyệt trả hàng', en: 'Return pending approval' },
  returned: { vi: 'Hoàn hàng', en: 'Returned' },
  canceled: { vi: 'Đã huỷ', en: 'Canceled' },
}

export const ORDER_GROUPS_ERROR_MESSAGES: Record<string, string> = {
  ORD_GROUP_INVALID_ID: 'Mã nhóm đơn không hợp lệ.',
  ORD_GROUP_NOT_FOUND: 'Không tìm thấy nhóm đơn.',
  ORD_GROUP_INVALID_TRANSITION:
    'BE không cho phép bước này từ trạng thái hiện tại. Luồng đóng gói: duyệt kế hoạch → bắt đầu đóng → quét từng món → niêm phong từng kiện.',
  ORD_GROUP_STATE_CONFLICT:
    'Dữ liệu nhóm đơn đã đổi. Tải lại rồi thao tác tiếp.',
  ORD_GROUP_INSUFFICIENT_STOCK: 'Không đủ tồn kho cho SKU này.',
  ORD_GROUP_WRONG_WAREHOUSE: 'Nhóm đang lấy ở kho khác.',
  ORD_GROUP_ITEM_NOT_IN_GROUP: 'SKU không thuộc nhóm đơn này.',
  ORD_GROUP_NO_STAFF_AVAILABLE: 'Không còn nhân viên trống để gán.',
  ORD_GROUP_STAFF_NOT_FOUND: 'Không tìm thấy nhân viên.',
  ORD_GROUP_STAFF_INACTIVE: 'Nhân viên này đang bị vô hiệu hóa, không gán được việc.',
  ORD_GROUP_ALL_ORDERS_CANCELED:
    'Nhóm đơn này không còn hàng cần lấy (đơn đã hủy hoặc gặp sự cố logistics).',
  ORD_GROUP_LAZADA_PACK_NOT_ALLOWED:
    'Không gửi lại được lên sàn (nhóm chưa đóng gói hoặc đã báo thành công).',
  ORD_GROUP_LINK_SELF: 'Không liên kết một nhóm với chính nó.',
  ORD_GROUP_LINK_NOT_ALLOWED:
    'Không liên kết được — một trong hai nhóm đã giao, đã hoàn hoặc đã hủy.',
  ORD_GROUP_NOT_MANUALLY_LINKED: 'Nhóm này không có liên kết tay để bỏ.',
  ORD_GROUP_STAFF_ON_LEAVE: 'Nhân viên này đang nghỉ phép, không giao việc được.',
  ORD_GROUP_REGROUP_NOT_ALLOWED:
    'Chỉ tách/gộp được khi nhóm còn ở bước chờ lấy hoặc đang lấy hàng.',
  ORD_GROUP_REGROUP_HAS_PICKS:
    'Nhóm đã có món được quét — không tách/gộp được nữa.',
  ORD_GROUP_MERGE_SELF: 'Không gộp một nhóm vào chính nó.',
  ORD_GROUP_MERGE_SCOPE_MISMATCH: 'Chỉ gộp được hai nhóm cùng sàn và cùng shop.',
  ORD_GROUP_MERGE_RECIPIENT_MISMATCH:
    'Hai nhóm khác số điện thoại người nhận — không gộp được.',
}

// ---- Đọc response nhóm đơn (BE trả cả camelCase lẫn snake_case: assign trả bản Mongo thô) ----

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

export function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    if (value != null && typeof value === 'object' && 'toString' in value) {
      const text = String(value)
      if (text && text !== '[object Object]') return text
    }
  }
  return ''
}

export function pickNumber(...values: unknown[]): number {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return 0
}

export function pickBool(value: unknown): boolean {
  return value === true
}

export function toIso(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  if (typeof value === 'string' && value.length > 0) return value
  return null
}

function mapShortItems(raw: unknown): ShortItem[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry) => {
    const row = asRecord(entry)
    if (!row) return []
    const orderId = pickString(row.orderId, row.order_id)
    const sku = pickString(row.sku)
    const quantity = pickNumber(row.quantity)
    if (!orderId || !sku || quantity <= 0) return []
    return [{ orderId, sku, quantity }]
  })
}

function mapCustomerConfirmation(raw: unknown): CustomerConfirmation | null {
  const row = asRecord(raw)
  if (!row) return null
  const deadlineAt = toIso(row.deadlineAt) ?? toIso(row.deadline_at)
  if (!deadlineAt) return null
  const orderIdsRaw = row.orderIds ?? row.order_ids
  const orderIds = Array.isArray(orderIdsRaw)
    ? orderIdsRaw.map((id) => String(id)).filter(Boolean)
    : []
  return {
    deadlineAt,
    requestedAt: toIso(row.requestedAt) ?? toIso(row.requested_at),
    express: row.express === true,
    shortItems: mapShortItems(row.shortItems ?? row.short_items),
    orderIds,
  }
}

function mapShortAllowance(raw: unknown): ShortAllowance | null {
  const row = asRecord(raw)
  if (!row) return null
  const pickRound = pickNumber(row.pickRound, row.pick_round)
  if (!Number.isInteger(pickRound) || pickRound < 0) return null
  return {
    pickRound,
    items: mapShortItems(row.items),
  }
}

/**
 * `GET /order-groups*` trả camelCase (`toResponse`).
 * `POST /order-groups/:id/assign` hiện trả raw Mongoose (snake_case).
 * Map cả 2 shape để trang Warehouse Staff không gãy.
 */
export function mapOrderGroup(raw: unknown): OrderGroup | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  const createdAt = toIso(row.createdAt) ?? toIso(row.created_at) ?? ''
  const updatedAt = toIso(row.updatedAt) ?? toIso(row.updated_at) ?? createdAt
  return {
    id,
    groupCode: pickString(row.groupCode, row.group_code) || null,
    platform: pickString(row.platform),
    shopId: pickString(row.shopId, row.shop_id),
    orderCount: pickNumber(row.orderCount, row.order_count),
    // BE AOFP-52 luôn gửi 2 field này; thiếu (client cũ) → coi toàn bộ orderCount là còn xử lý.
    activeOrderCount:
      typeof row.activeOrderCount === 'number' ||
      typeof row.active_order_count === 'number'
        ? pickNumber(row.activeOrderCount, row.active_order_count)
        : pickNumber(row.orderCount, row.order_count),
    canceledOrderCount: pickNumber(
      row.canceledOrderCount,
      row.canceled_order_count,
    ),
    fulfillmentStatus: pickString(row.fulfillmentStatus, row.fulfillment_status),
    assignedStaffId:
      pickString(row.assignedStaffId, row.assigned_staff_id) || null,
    assignedStaffName:
      pickString(row.assignedStaffName, row.assigned_staff_name) || null,
    orderPriority: pickString(row.orderPriority, row.order_priority) || 'normal',
    packagingDeadline:
      toIso(row.packagingDeadline) ?? toIso(row.packaging_deadline),
    requiresExpressCarrier:
      row.requiresExpressCarrier === true || row.requires_express_carrier === true,
    deliveryDeadline:
      toIso(row.deliveryDeadline) ?? toIso(row.delivery_deadline),
    isOverdue: pickBool(row.isOverdue) || pickBool(row.is_overdue),
    stockShortage:
      row.stockShortage === true || row.stock_shortage === true,
    stockShortageItems: mapShortageItems(
      row.stockShortageItems ?? row.stock_shortage_items,
    ),
    missingReport: mapMissingReport(row.missingReport ?? row.missing_report),
    customerConfirmation: mapCustomerConfirmation(row.customerConfirmation ?? row.customer_confirmation),
    shortAllowance: mapShortAllowance(row.shortAllowance ?? row.short_allowance),
    manualLink: mapManualLink(row.manualLink ?? row.manual_link),
    linkedGroupCount: pickNumber(
      row.linkedGroupCount,
      row.linked_group_count,
    ),
    origin: pickString(row.origin) || 'marketplace',
    warehouseId: pickString(row.warehouseId, row.warehouse_id) || null,
    orders: mapGroupOrders(row.orders),
    packingBlocked: mapPackingBlocked(row.packingBlocked ?? row.packing_blocked),
    assignedPackerId:
      pickString(row.assignedPackerId, row.assigned_packer_id) || null,
    assignedPackerName:
      pickString(row.assignedPackerName, row.assigned_packer_name) || null,
    recipientNames: pickStringList(row.recipientNames ?? row.recipient_names),
    products: pickProductLines(row.products),
    recipientProducts: pickRecipientProducts(row.recipientProducts),
    recipientNamesDiffer:
      row.recipientNamesDiffer === true || row.recipient_names_differ === true,
    packScanRequired:
      row.packScanRequired === true || row.pack_scan_required === true,
    hasMaskedRecipientName:
      row.hasMaskedRecipientName === true ||
      row.has_masked_recipient_name === true,
    consolidation: mapConsolidationReason(row.consolidation),
    splitFromGroupId:
      pickString(row.splitFromGroupId, row.split_from_group_id) || null,
    mergedIntoGroupId:
      pickString(row.mergedIntoGroupId, row.merged_into_group_id) || null,
    consolidationClosed:
      row.consolidationClosed === true || row.consolidation_closed === true,
    version: pickNumber(row.version, row.__v),
    createdAt,
    updatedAt,
  }
}

function mapConsolidationReason(raw: unknown): ConsolidationReason | null {
  const row = asRecord(raw)
  if (!row) return null
  const orNull = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null)
  return {
    platforms: pickStringList(row.platforms),
    sharedPhone: orNull(row.sharedPhone ?? row.shared_phone),
    sharedAddress: orNull(row.sharedAddress ?? row.shared_address),
    sharedCity: orNull(row.sharedCity ?? row.shared_city),
    sameName: row.sameName === true || row.same_name === true,
  }
}

function pickStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  )
}

function mapPackingBlocked(raw: unknown): PackingBlocked | null {
  const row = asRecord(raw)
  if (!row) return null
  return {
    reason: pickString(row.reason),
    skus: pickStringList(row.skus),
    at: toIso(row.at),
  }
}

function mapManualLink(raw: unknown): ManualLink | null {
  const row = asRecord(raw)
  if (!row) return null
  const linkId = pickString(row.linkId, row.link_id, row.manual_link_id)
  if (!linkId) return null
  return {
    linkId,
    linkedBy: pickString(row.linkedBy, row.linked_by) || null,
    linkedAt: toIso(row.linkedAt) ?? toIso(row.linked_at),
    note: pickString(row.note) || null,
  }
}

function mapGroupOrders(raw: unknown): GroupOrderView[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const id = pickString(row.id, row._id)
    if (!id) return []
    const recipient = asRecord(row.recipient)
    return [
      {
        id,
        platform: pickString(row.platform),
        platformOrderId: pickString(
          row.platformOrderId,
          row.platform_order_id,
        ),
        platformOrderNumber:
          pickString(row.platformOrderNumber, row.platform_order_number) || undefined,
        status: pickString(row.status),
        recipientName: pickString(
          recipient?.fullName,
          recipient?.full_name,
        ),
        recipientPhone: pickString(recipient?.phone),
        recipientCity: pickString(recipient?.city),
        items: mapGroupOrderLines(row.items),
      },
    ]
  })
}

function mapGroupOrderLines(raw: unknown): GroupOrderLine[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const sku = pickString(row.sku)
    if (!sku) return []
    return [
      {
        sku,
        name: pickString(row.name),
        variation: pickString(row.variation) || null,
        quantity: pickNumber(row.quantity),
        status: pickString(row.status),
      },
    ]
  })
}

function mapMissingReport(raw: unknown): OrderGroup['missingReport'] {
  const row = asRecord(raw)
  const sku = pickString(row?.sku)
  if (!row || !sku) return null
  return {
    sku,
    quantity: pickNumber(row.quantity),
    stillNeeded: pickNumber(row.stillNeeded ?? row.still_needed),
    ordered: pickNumber(row.ordered),
    note: pickString(row.note) || null,
    reporterName: pickString(row.reporterName ?? row.reporter_name) || null,
    pickRound: pickNumber(row.pickRound ?? row.pick_round),
    at: toIso(row.at),
  }
}

function mapShortageItems(raw: unknown): OrderGroup['stockShortageItems'] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const sku = pickString(row.sku)
    if (!sku) return []
    return [
      {
        sku,
        needed: pickNumber(row.needed),
        reserved: pickNumber(row.reserved),
        shortage: pickNumber(row.shortage),
      },
    ]
  })
}

export function requireOrderGroup(raw: unknown): OrderGroup {
  const mapped = mapOrderGroup(raw)
  if (!mapped) {
    throw new Error('Server không trả đủ dữ liệu nhóm đơn.')
  }
  return mapped
}

export function isPackableItem(value: unknown): value is PackableItem {
  const row = asRecord(value)
  if (!row) return false
  return typeof row.sku === 'string' && row.sku.length > 0
}

export function mapPackableItem(value: unknown): PackableItem | null {
  if (!isPackableItem(value)) return null
  const row = asRecord(value)
  if (!row) return null
  return {
    sku: pickString(row.sku),
    quantity: pickNumber(row.quantity),
    length_cm: pickNumber(row.length_cm),
    width_cm: pickNumber(row.width_cm),
    height_cm: pickNumber(row.height_cm),
    weight_kg: pickNumber(row.weight_kg),
    is_fragile: row.is_fragile === true,
    picked_quantity: typeof row.picked_quantity === 'number' ? row.picked_quantity : null,
    short_allowed_quantity:
      typeof row.short_allowed_quantity === 'number'
        ? row.short_allowed_quantity
        : typeof row.shortAllowedQuantity === 'number'
          ? row.shortAllowedQuantity
          : null,
  }
}

export function extractPackableItems(raw: unknown): PackableItem[] {
  const list = Array.isArray(raw)
    ? raw
    : asRecord(raw) && Array.isArray(asRecord(raw)?.items)
      ? (asRecord(raw)?.items as unknown[])
      : []
  return list
    .map(mapPackableItem)
    .filter((row): row is PackableItem => row !== null)
}

export type StaffSearchItem = {
  staffId: string
  fullName: string
  email: string
  activeWorkload: number
  onLeave: boolean
  onLeaveUntil: string | null
}

export function mapStaffSearchItem(raw: unknown): StaffSearchItem | null {
  const row = asRecord(raw)
  if (!row) return null
  const staffId = pickString(row.staffId, row.staff_id, row.id, row._id)
  if (!staffId) return null
  return {
    staffId,
    fullName: pickString(row.fullName, row.full_name, row.name) || staffId,
    email: pickString(row.email),
    activeWorkload: pickNumber(row.activeWorkload, row.active_workload),
    onLeave: row.onLeave === true || row.on_leave === true,
    onLeaveUntil: toIso(row.onLeaveUntil ?? row.on_leave_until),
  }
}
