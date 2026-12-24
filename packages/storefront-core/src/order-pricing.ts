/**
 * 25/12/2026 — khách trả đúng giá hãng báo (GHN giao thường, Ahamove hỏa tốc) do BE trả về ở
 * GET /storefront/delivery-options; mọi đơn đều trả ship. Hai số dưới chỉ hiện tạm khi chưa tải được giá.
 */
export const STANDARD_SHIPPING_FEE = 30_000
export const EXPRESS_SHIPPING_FEE = 45_000

export type DeliveryOption = 'standard' | 'express'

/** Phí hiện tạm khi chưa có giá hãng báo. Giá cuối cùng do BE tính lúc đặt. */
export function getShippingFee(option: DeliveryOption = 'standard') {
  return option === 'express' ? EXPRESS_SHIPPING_FEE : STANDARD_SHIPPING_FEE
}
