/** Đơn sàn: kiểu, nhãn trạng thái, luật hủy phía người bán. Dùng chung web (fe) và app (mobile-rn). */
import { isStorefrontPlatform } from './platforms'

/** Mã 24 hex là id nội bộ, không phải mã đọc được: thay bằng `fallback`. */
export function displayRef(code: string | null | undefined, fallback = '—'): string {
  const value = code?.trim()
  return value && !/^[\da-f]{24}$/i.test(value) ? value : fallback
}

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

export function displayOrderNumber(order: {
  platformOrderId: string
  platformOrderNumber?: string
}): string {
  return displayRef(order.platformOrderNumber?.trim() || order.platformOrderId)
}

/** Luật hủy đơn phía người bán, trừ vai trò (web/app tự kiểm Admin hoặc chủ shop). */
export function sellerCanCancel(order: Pick<MarketplaceOrderDetail, 'platform' | 'status' | 'origin' | 'sellerCanceled'>): boolean {
  if (!isStorefrontPlatform(order.platform)) return false
  if (order.origin === 'replacement') return false
  if (order.sellerCanceled) return false
  return isSellerCancelStatus(order.status)
}
