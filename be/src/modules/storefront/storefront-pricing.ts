/** Mức dự phòng khi Ahamove không báo giá được (lỗi mạng, chưa cấu hình). Bình thường khách trả đúng giá Ahamove báo. */
export const EXPRESS_SHIPPING_FEE = 45_000;
/** Mức dự phòng khi GHN không báo giá được. Bình thường khách trả đúng giá GHN báo. */
export const STANDARD_SHIPPING_FEE = 30_000;

/**
 * 25/12/2026 — mọi đơn đều trả ship (đã bỏ miễn ship từ 1 triệu). `shippingFee` là giá hãng báo lúc đặt và
 * được khóa theo đơn: đóng gói xong hãng tính khác thì khách vẫn trả đúng số này.
 */
export function calculateOrderTotal(subtotal: number, discountAmount: number, shippingFee: number): { shippingFee: number; total: number } {
  return { shippingFee, total: Math.max(0, subtotal - discountAmount) + shippingFee };
}
