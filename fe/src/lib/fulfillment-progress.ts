import type { MarketplaceOrderStatus } from '../types/marketplace-orders'

/** Cùng nhãn với `OrderFulfillmentProgress` — bước đang chờ (hoặc bước cuối nếu đã xong). */
export const FULFILLMENT_PROGRESS_STEP_LABELS: Record<
  string,
  { vi: string; en: string }
> = {
  received: { vi: 'Nhận đơn', en: 'Order received' },
  'pick-start': { vi: 'Bắt đầu lấy hàng', en: 'Picking started' },
  picked: { vi: 'Hoàn thành lấy hàng', en: 'Picking completed' },
  plan: { vi: 'Có kế hoạch đóng gói', en: 'Packing plan ready' },
  approved: { vi: 'Chấp nhận kế hoạch', en: 'Plan accepted' },
  'pack-start': { vi: 'Bắt đầu đóng gói', en: 'Packing started' },
  packed: { vi: 'Hoàn thành đóng gói', en: 'Packing completed' },
  shipped: { vi: 'Bàn giao vận chuyển', en: 'Handed to carrier' },
  delivered: { vi: 'Giao thành công', en: 'Delivered' },
  review: { vi: 'Thiếu hàng — chờ quyết định', en: 'Shortage review' },
  returning: { vi: 'Đang chờ duyệt trả hàng', en: 'Return pending approval' },
  returned: { vi: 'Hoàn hàng', en: 'Returned' },
  canceled: { vi: 'Đơn đã hủy', en: 'Order canceled' },
}

const MARKETPLACE_OVERRIDES = new Set<string>([
  'unpaid',
  'canceled',
  'returned',
  'failed',
  'lost',
  'lost_by_3pl',
  'damaged_by_3pl',
  'failed_delivery',
  'shipped_back',
  'shipped_back_success',
  'shipped_back_failed',
  'package_scrapped',
])

const GROUP_TO_CURRENT_STEP: Record<string, string> = {
  awaiting_packaging: 'pick-start',
  picking: 'picked',
  picked: 'plan',
  pending_approval: 'approved',
  approved_for_packing: 'pack-start',
  packed: 'shipped',
  shipped: 'delivered',
  delivered: 'delivered',
  partial_needs_review: 'review',
  returning: 'returning',
  returned: 'returned',
  canceled: 'canceled',
}

export function marketplaceStatusOverridesProgress(
  status: MarketplaceOrderStatus | string,
): boolean {
  return MARKETPLACE_OVERRIDES.has(status)
}

/** Bước tiến trình đang chờ, khớp cột trạng thái danh sách đơn với timeline chi tiết. */
export function currentFulfillmentProgressStep(
  fulfillmentStatus: string | null | undefined,
): string {
  if (!fulfillmentStatus) return 'pick-start'
  return GROUP_TO_CURRENT_STEP[fulfillmentStatus] ?? 'pick-start'
}

export function fulfillmentProgressLabel(
  fulfillmentStatus: string | null | undefined,
  locale: 'vi' | 'en',
): string {
  const step = currentFulfillmentProgressStep(fulfillmentStatus)
  return FULFILLMENT_PROGRESS_STEP_LABELS[step]?.[locale] ?? step
}

/**
 * 21/12/2026 (Thuận chốt) — cột Trạng thái + ô lọc trang Đơn hàng ghi bước nhóm ĐANG Ở (trước đây ghi «bước kế tiếp
 * đang chờ»: nhóm đã giao cho hãng mà ghi «Giao thành công»). Trùng tên với trang Nhóm đơn. Thứ tự = thứ tự ô lọc.
 */
export const GROUP_CURRENT_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  awaiting_packaging: { vi: 'Chờ lấy hàng', en: 'To pick' },
  picking: { vi: 'Đang lấy hàng', en: 'Picking' },
  partial_needs_review: { vi: 'Thiếu hàng', en: 'Shortage' },
  picked: { vi: 'Đã lấy xong', en: 'Picked' },
  pending_approval: { vi: 'Chờ chấp nhận kế hoạch', en: 'Plan to accept' },
  approved_for_packing: { vi: 'Đang đóng gói', en: 'Packing' },
  packed: { vi: 'Đã đóng gói', en: 'Packed' },
  shipped: { vi: 'Đã giao vận', en: 'Shipped' },
  delivered: { vi: 'Đã giao', en: 'Delivered' },
  returning: { vi: 'Chờ duyệt trả', en: 'Return pending' },
  returned: { vi: 'Hoàn hàng', en: 'Returned' },
  canceled: { vi: 'Đã hủy', en: 'Canceled' },
}

/** Nhãn bước hiện tại của nhóm; đơn chưa có nhóm = «Chờ lấy hàng». */
export function groupCurrentStatusLabel(fulfillmentStatus: string | null | undefined, locale: 'vi' | 'en'): string {
  const key = fulfillmentStatus || 'awaiting_packaging'
  return GROUP_CURRENT_STATUS_LABELS[key]?.[locale] ?? key
}
