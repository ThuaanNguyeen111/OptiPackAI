/**
 * 23/12/2026 (AOFP-787, Việt chốt) — Khách tự hủy đơn tới lúc nào: kho lấy món đầu tiên khỏi kệ thì khóa.
 * OptiPack báo mốc đó bằng `processing` (`tracking_stage`). Hai ngoại lệ vẫn hủy được dù đã lấy hàng,
 * vì lỗi ở phía shop và chính website đang mời khách chọn: chờ khách trả lời giao thiếu, hàng tạm hết.
 */
export interface CancellableOrder {
  status: string;
  fulfillment_status: string;
  tracking_stage?: string | null;
  short_ship_confirmation?: { status: string } | null;
  backorder?: unknown;
}

const isWaitingToPack = (order: CancellableOrder): boolean =>
  order.status === 'pending' && order.fulfillment_status === 'awaiting_packaging';

export function canCustomerCancel(order: CancellableOrder): boolean {
  if (!isWaitingToPack(order)) return false;
  return order.tracking_stage !== 'processing' || order.short_ship_confirmation?.status === 'pending' || Boolean(order.backorder);
}

/** Đơn chưa đóng gói nhưng kho đã lấy hàng → website nói rõ vì sao không còn nút hủy. */
export function isCancelLockedByPicking(order: CancellableOrder): boolean {
  return isWaitingToPack(order) && !canCustomerCancel(order);
}

/** Điều kiện Mongo tương ứng `canCustomerCancel`, dùng trong lệnh hủy nguyên tử. */
export const CUSTOMER_CANCELLABLE_FILTER: Record<string, unknown> = {
  status: 'pending',
  fulfillment_status: 'awaiting_packaging',
  $or: [
    { tracking_stage: { $ne: 'processing' } },
    { 'short_ship_confirmation.status': 'pending' },
    { backorder: { $ne: null } },
  ],
};

export const PICKING_LOCK_MESSAGE = 'Kho đã lấy hàng cho đơn này nên bạn không tự hủy được nữa. Cần hủy gấp, vui lòng liên hệ cửa hàng.';
