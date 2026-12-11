import { UserRole, type UserRole as Role } from './auth'
import { isStorefrontPlatform } from '../lib/platforms'
import { displayRef } from '../utils/displayRef'

/** Khớp đủ 19 giá trị Lazada trên BE `OrderStatus` — không đổi logic BE. */
export const ORDER_STATUSES = [
  'unpaid',
  'pending',
  'packed',
  'ready_to_ship',
  'shipped',
  'delivered',
  'canceled',
  'returned',
  'failed',
  'topack',
  'toship',
  'lost',
  'lost_by_3pl',
  'damaged_by_3pl',
  'failed_delivery',
  'shipped_back',
  'shipped_back_success',
  'shipped_back_failed',
  'package_scrapped',
] as const

export type MarketplaceOrderStatus = (typeof ORDER_STATUSES)[number]

export type LazadaConnectResponse = {
  authUrl: string
}

/** `GET /marketplace/:platform/shops` — không kèm token. */
export type ConnectedMarketplaceShop = {
  shopId: string
  shopName: string | null
  environment: 'sandbox' | 'production' | string
  isActive: boolean
  accessTokenExpiresAt: string | null
  refreshTokenExpiresAt: string | null
  lastPolledAt: string | null
  connectedAt: string | null
  disconnectedAt: string | null
}

export type LazadaCallbackResult = {
  platform: string
  shopId: string
  shopName: string | null
  connected: true
}

export type StoredLazadaShop = {
  shopId: string
  shopName: string | null
  connectedAt: string
  /** Có khi danh sách lấy từ GET /marketplace/lazada/shops. */
  isActive?: boolean
  environment?: string
  accessTokenExpiresAt?: string | null
  refreshTokenExpiresAt?: string | null
  lastPolledAt?: string | null
  disconnectedAt?: string | null
  fromServer?: boolean
}

export type MarketplaceOrderListItem = {
  id: string
  platform: string
  shopId: string
  platformOrderId: string
  platformOrderNumber?: string
  status: MarketplaceOrderStatus
  recipientName: string
  recipientCity: string
  isConsolidated: boolean
  consolidatedGroupId: string | null
  consolidatedGroupCode?: string | null
  totalAmount: number
  currency: string
  itemCount: number
  createdAt: string
  /** Bước xử lý nội bộ của nhóm — cùng trục với Tiến trình xử lý. */
  fulfillmentStatus?: string | null
}

export type MarketplaceOrderItem = {
  sku: string
  name: string
  variation: string | null
  status: MarketplaceOrderStatus
  quantity: number
  unitPrice: number
  lineTotal: number
  platformOrderItemIds: string[]
}

export type MarketplaceOrderDetail = MarketplaceOrderListItem & {
  recipientPhone: string
  recipientAddressLine1: string
  recipientAddressLine2: string | null
  recipientPostalCode: string | null
  recipientCountry: string
  items: MarketplaceOrderItem[]
  /** AOFP-23 — chỉ có trên GET /orders/:id, không có trên list. */
  needCancelConfirm?: boolean
  isCancelPending?: boolean
  cancelTriggerTime?: string | null
  reverseOrderId?: string | null
  sellerCanceled?: boolean
  /** Tiền hàng, giảm giá (mã giảm giá), phí vận chuyển — có khi nguồn đơn cung cấp (website AURELLE), null nếu sàn không trả. */
  subtotalAmount?: number | null
  discountAmount?: number | null
  shippingFee?: number | null
  origin?: 'marketplace' | 'replacement'
  /** Giao hỏa tốc (Ahamove) kèm giờ hẹn giao khách. */
  deliveryOption?: 'standard' | 'express'
  promisedDeliveryAt?: string | null
  /** 31/10/2026 — đơn Tiki dropship: trạng thái xác nhận đủ hàng. null với sàn khác. */
  marketplace?: MarketplaceFulfillmentInfo | null
}

export type MarketplaceConfirmationStatus =
  | 'pending'
  | 'confirmed'
  | 'canceled'
  | 'not_required'

export type MarketplaceFulfillmentInfo = {
  fulfillmentType: string | null
  warehouseCode: string | null
  confirmationStatus: MarketplaceConfirmationStatus
  confirmSlaAt: string | null
  confirmError: string | null
}

export type MarketplaceLabels = {
  platformOrderId: string
  shippingLabelUrl: string | null
  shippingStampUrl: string | null
}

export const SELLER_CANCEL_STATUSES = [
  'pending',
  'unpaid',
  'packed',
  'ready_to_ship',
  'topack',
  'toship',
] as const

/** Trạng thái còn hủy được từ phía người bán (khớp `UNFULFILLED_ORDER_STATUSES` ở BE). */
export function isSellerCancelStatus(status: string): boolean {
  return (SELLER_CANCEL_STATUSES as readonly string[]).includes(status)
}

export function canSellerCancelOrder(
  order: Pick<MarketplaceOrderDetail, 'platform' | 'status' | 'origin' | 'sellerCanceled'>,
  role: Role | null | undefined,
): boolean {
  if (role !== UserRole.ADMIN && role !== UserRole.STORE_OWNER) return false
  if (!isStorefrontPlatform(order.platform)) return false
  if (order.origin === 'replacement') return false
  if (order.sellerCanceled) return false
  return isSellerCancelStatus(order.status)
}

export type ListOrdersResponse = {
  orders: MarketplaceOrderListItem[]
  nextCursor: string | null
}

export type ListOrdersParams = {
  shop_id?: string
  status?: MarketplaceOrderStatus
  consolidated_group_id?: string
  consolidated_group_code?: string
  before?: string
  limit?: number
}

export type SyncLazadaResult = {
  fetched: number
  upserted: number
  newlyConsolidated: number
}

export const ORDER_STATUS_LABELS: Record<
  MarketplaceOrderStatus,
  { vi: string; en: string }
> = {
  unpaid: { vi: 'Chưa thanh toán', en: 'Unpaid' },
  pending: { vi: 'Chờ xử lý', en: 'Pending' },
  packed: { vi: 'Đã đóng gói', en: 'Packed' },
  ready_to_ship: { vi: 'Sẵn sàng giao', en: 'Ready to ship' },
  shipped: { vi: 'Đã giao vận', en: 'Shipped' },
  delivered: { vi: 'Đã giao', en: 'Delivered' },
  canceled: { vi: 'Đã hủy', en: 'Canceled' },
  returned: { vi: 'Hoàn hàng', en: 'Returned' },
  failed: { vi: 'Thất bại', en: 'Failed' },
  topack: { vi: 'Chờ đóng gói', en: 'To pack' },
  toship: { vi: 'Chờ giao vận', en: 'To ship' },
  lost: { vi: 'Thất lạc', en: 'Lost' },
  lost_by_3pl: { vi: 'Mất bởi 3PL', en: 'Lost by 3PL' },
  damaged_by_3pl: { vi: 'Hư bởi 3PL', en: 'Damaged by 3PL' },
  failed_delivery: { vi: 'Giao thất bại', en: 'Failed delivery' },
  shipped_back: { vi: 'Đang hoàn về', en: 'Shipped back' },
  shipped_back_success: { vi: 'Hoàn về OK', en: 'Shipped back OK' },
  shipped_back_failed: { vi: 'Hoàn về lỗi', en: 'Shipped back failed' },
  package_scrapped: { vi: 'Hủy kiện', en: 'Package scrapped' },
}

export const LAZADA_OAUTH_MESSAGE_TYPE = 'optipack-lazada-connected'
export const LAZADA_OAUTH_ERROR_TYPE = 'optipack-lazada-connect-error'
export const LAZADA_OAUTH_CHANNEL = 'optipack-lazada-oauth'

export function isMarketplaceOrderStatus(
  value: unknown,
): value is MarketplaceOrderStatus {
  return (
    typeof value === 'string' &&
    (ORDER_STATUSES as readonly string[]).includes(value)
  )
}

export const MARKETPLACE_ORDERS_ERROR_MESSAGES: Record<string, string> = {
  MKT_OAUTH_STATE_INVALID:
    'Phiên kết nối sàn hết hạn hoặc không hợp lệ. Hãy bấm Kết nối lại.',
  MKT_ADAPTER_NOT_REGISTERED: 'Sàn này chưa được hỗ trợ.',
  MKT_SHOP_NOT_CONNECTED:
    'Shop chưa được kết nối hoặc đã bị ngắt. Hãy kết nối shop trước.',
  MKT_TOKEN_EXCHANGE_FAILED:
    'Không lấy được quyền truy cập từ sàn. Hãy kết nối lại shop; với sàn kết nối bằng App ID/Secret, nhờ Admin kiểm tra lại cặp khóa đó.',
  MKT_TOKEN_REFRESH_FAILED:
    'Phiên kết nối shop đã hết hạn. Admin cần kết nối lại shop từ đầu.',
  MKT_TOKEN_DECRYPT_FAILED:
    'Không đọc được token shop đã lưu. Liên hệ phụ trách backend.',
  MKT_WEBHOOK_SIGNATURE_INVALID: 'Chữ ký webhook không hợp lệ.',
  MKT_SHOP_LOOKUP_FAILED: 'Không tìm được shop trong hệ thống.',
  MKT_SERVER_ERROR:
    'Máy chủ không hoàn tất kết nối shop. Hãy bấm Kết nối lại.',
  ORD_SYNC_FAILED:
    'Đồng bộ thất bại, vui lòng thử lại sau hoặc kiểm tra trạng thái shop trên trang quản lý của sàn.',
  ORD_UNSUPPORTED_PLATFORM: 'Sàn này chưa hỗ trợ đồng bộ đơn.',
  ORD_INVALID_ORDER_ID: 'Mã đơn không đúng định dạng.',
  ORD_ORDER_NOT_FOUND: 'Không tìm thấy đơn hàng.',
  ORD_SYNC_SETTINGS_INVALID:
    'Luật chưa hợp lệ. Gộp đơn phải có số điện thoại hoặc địa chỉ. Danh sách không đóng gói phải có trạng thái đã hủy, và không được gồm đơn đang giao bình thường.',
  ORD_SYNC_SETTINGS_CONFLICT:
    'Người khác vừa lưu luật này. Trang đã tải bản mới — xem lại rồi lưu.',
}

export function formatMarketplaceOAuthError(code: string | null): string {
  if (!code) {
    return 'Kết nối shop không thành công. Hãy thử lại.'
  }
  return (
    MARKETPLACE_ORDERS_ERROR_MESSAGES[code] ??
    `Kết nối shop không thành công (${code}).`
  )
}

export function displayOrderNumber(order: {
  platformOrderId: string
  platformOrderNumber?: string
}): string {
  return displayRef(order.platformOrderNumber?.trim() || order.platformOrderId)
}
