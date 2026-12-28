import { UserRole, type UserRole as Role } from './auth'
import { ORDER_STATUSES, sellerCanCancel, type MarketplaceOrderDetail, type MarketplaceOrderListItem, type MarketplaceOrderStatus } from '@optipack/ops-core/orders'

export * from '@optipack/ops-core/orders'

/** Chi tiết đơn kèm cách trả và tiền thu hộ (`GET /orders/:id`). */
export type OrderDetail = MarketplaceOrderDetail & {
  /** null khi sàn không cho biết. */
  paymentMethod?: string | null
  /** Tiền hãng thu hộ của đơn, đã trừ phần giao thiếu; 0 khi không thu hộ. */
  codAmountVnd?: number
}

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

export type MarketplaceLabels = {
  platformOrderId: string
  shippingLabelUrl: string | null
  shippingStampUrl: string | null
}

export function canSellerCancelOrder(
  order: Pick<MarketplaceOrderDetail, 'platform' | 'status' | 'origin' | 'sellerCanceled'>,
  role: Role | null | undefined,
): boolean {
  return (role === UserRole.ADMIN || role === UserRole.STORE_OWNER) && sellerCanCancel(order)
}

export type ListOrdersResponse = {
  orders: MarketplaceOrderListItem[]
  nextCursor: string | null
}

export type ListOrdersParams = {
  shop_id?: string
  status?: MarketplaceOrderStatus
  /** 21/12/2026 — lọc theo bước kho (trạng thái nhóm), khớp cột Trạng thái. */
  progress?: string
  /** 22/12/2026 — ô tìm thông minh (BE): tên sàn, mã đơn, mã nhóm, tên / SĐT người nhận. */
  q?: string
  /** Chỉ đơn khách xin hủy đang chờ xác nhận. */
  need_cancel_confirm?: true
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

