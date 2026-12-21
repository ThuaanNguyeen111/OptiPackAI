/**
 * ===================================================================
 * 21/12/2026 (Thuận chốt) — ĐIỀN SẴN THÔNG TIN NHẬN HÀNG Ở TRANG THANH TOÁN (demo)
 * ===================================================================
 * Đơn thứ N (đếm ở BE: GET /storefront/orders/next-sequence — cộng đơn của CẢ 2 sàn, nên AURELLE và
 * Chợ Phiên luôn hiện giống hệt nhau; Thuận chốt 21/12/2026 16:16):
 *   - Tên: "Thuận " + tên theo N trong danh sách bên dưới (N=1 Thuận Minh, N=2 Thuận Anh, N=3 Thuận Khoa…;
 *     hết 30 tên thì quay lại đầu) — cùng N thì cùng tên, tải lại trang không đổi
 *   - SĐT: 0377111111 + (N − 1)  → đơn 1: 0377111111, đơn 2: 0377111112
 *   - Tỉnh TP.HCM, phường Bình Lợi Trung (trang Thanh toán tự chọn)
 *   - Số nhà: "47/(10 + N) Nguyễn Văn Đậu Phường Bình Lợi Trung Quận Bình Thạnh"
 * Chỉ điền sẵn — mọi ô vẫn sửa được. GHN staging đã nhận đúng chuỗi số nhà này (Thuận chạy
 * scripts/ghn-check-demo-address.ts ngày 21/12/2026, 47/11–47/13 đều ✅).
 * ===================================================================
 */
export const DEMO_PROVINCE_NAME = 'Hồ Chí Minh'
export const DEMO_WARD_NAME = 'Bình Lợi Trung'

const GIVEN_NAMES = [
  'Minh', 'Anh', 'Khoa', 'Linh', 'Huy', 'Nam', 'Long', 'Phúc', 'Bảo', 'Quân',
  'Tâm', 'Vy', 'Hân', 'Nhi', 'Trâm', 'Khang', 'Duy', 'Đạt', 'Hiếu', 'Kiên',
  'Lâm', 'Phát', 'Sơn', 'Thảo', 'Uyên', 'Vinh', 'Yến', 'Hòa', 'Châu', 'Ngọc',
]

export interface DemoCheckoutPrefill {
  recipientName: string
  phone: string
  street: string
}

/** `sequence` = số thứ tự đơn sắp đặt (≥ 1). Cùng `sequence` luôn ra cùng tên/SĐT/số nhà. */
export function demoCheckoutPrefill(sequence: number): DemoCheckoutPrefill {
  const n = Math.max(1, Math.floor(sequence))
  const given = GIVEN_NAMES[(n - 1) % GIVEN_NAMES.length] ?? 'Minh'
  return {
    recipientName: `Thuận ${given}`,
    phone: `0${String(377111111 + n - 1)}`,
    street: `47/${String(10 + n)} Nguyễn Văn Đậu Phường Bình Lợi Trung Quận Bình Thạnh`,
  }
}
