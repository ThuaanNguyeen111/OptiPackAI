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
  recipientNamesDiffer: boolean
  /**
   * BE: đơn còn hiệu lực ≥ 2 hoặc tên người nhận khác nhau.
   * Không gồm cài đặt `require_scan` — FE tự OR thêm.
   */
  packScanRequired: boolean
  hasMaskedRecipientName: boolean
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
