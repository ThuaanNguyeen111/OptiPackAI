export const EXPRESS_SHIPPING_FEE = 45_000; // 29/10/2026 — giao hỏa tốc 3 giờ; 01/12/2026 chỉ còn là mức dự phòng khi Ahamove không báo giá được
export const STANDARD_SHIPPING_FEE = 30_000;
export const FREE_SHIPPING_THRESHOLD = 1_000_000;

export function calculateShippingFee(subtotal: number): number {
  return subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
}

/**
 * 🔄 29/10/2026 — thêm `deliveryOption`: hỏa tốc 45.000đ (express-delivery.policy.ts); đơn từ
 * 1 triệu miễn phí cả hai cách giao. Không truyền = giao tiêu chuẩn như trước.
 */
export function calculateOrderTotal(
  subtotal: number,
  discountAmount = 0,
  deliveryOption: 'standard' | 'express' = 'standard',
  expressFee = EXPRESS_SHIPPING_FEE, // 01/12/2026 — phí hỏa tốc theo cước Ahamove (express-delivery.policy.ts)
): {
  shippingFee: number;
  total: number;
} {
  const shippingFee = deliveryOption === 'express'
    ? (subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : expressFee)
    : calculateShippingFee(subtotal);
  return {
    shippingFee,
    total: Math.max(0, subtotal - discountAmount) + shippingFee,
  };
}
