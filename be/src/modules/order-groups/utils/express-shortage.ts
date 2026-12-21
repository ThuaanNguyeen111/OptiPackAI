/**
 * HỎA TỐC THIẾU HÀNG (đơn website AURELLE / Chợ Phiên).
 * Bắt đầu lúc nhân viên lấy hàng bấm "Báo thiếu" (món hỏng, không còn món cùng mã để thay), KHÔNG chờ Packaging Staff:
 *  - còn món giao được → hỏi khách (email + website) tối đa EXPRESS_CONFIRM_MINUTES phút: nhận phần còn lại (COD trừ phần
 *    thiếu, phí giao giữ nguyên) hoặc hủy; quá hạn = TỰ HỦY cả đơn;
 *  - không còn món nào (đơn 1 món, hoặc mọi món đều thiếu) → hủy ngay, gửi mail xin lỗi.
 * Đơn thường: chờ 24 giờ, quá hạn tự giao phần có sẵn.
 */
export const EXPRESS_CONFIRM_MINUTES = 30;

/** Lý do báo website khi hỏa tốc không còn món nào giao được (website chọn mẫu email "đã hủy"). */
export const EXPRESS_QC_CANCEL_REASON = 'Sản phẩm không đạt kiểm tra chất lượng và chưa có hàng thay thế — không kịp giao trong khung giờ hỏa tốc';

/** Lý do báo website khi nhóm hỏa tốc quá hạn đóng gói mà chưa đóng xong → tự hủy. */
export const EXPRESS_PACK_OVERDUE_CANCEL_REASON = 'Kho không kịp đóng gói trong khung giờ hỏa tốc — đơn hỏa tốc tự hủy';

/** Lý do báo website khi khách không chọn trong 30 phút. */
export const EXPRESS_TIMEOUT_CANCEL_REASON = 'Chưa nhận được lựa chọn của khách trong thời hạn — đơn hỏa tốc tự hủy';

/** Lý do kèm thông báo giao thiếu hỏa tốc (website hiện trong khung hỏi khách). */
export const EXPRESS_SHORT_REASON = 'Sản phẩm không đạt kiểm tra chất lượng và chưa có hàng thay thế';

// Chức năng: Hỏa tốc: số lượng mỗi SKU còn được thiếu khi «Hoàn tất lấy hàng» (khách đã đồng ý nhận phần còn lại).
/**
 * Số lượng mỗi SKU nhóm còn được phép thiếu khi "Hoàn tất lấy hàng" (khách đã đồng ý nhận phần còn lại).
 * VD đơn 3 áo + 1 quần, áo thiếu 1, khách đồng ý → cho lấy xong với 2 áo + 1 quần.
 */
export function applyShortAllowance(ordered: Map<string, number>, allowance: { sku: string; quantity: number }[]): Map<string, number> {
  const out = new Map(ordered);
  for (const a of allowance) {
    const cur = out.get(a.sku);
    if (cur === undefined) continue;
    out.set(a.sku, Math.max(0, cur - a.quantity));
  }
  return out;
}
