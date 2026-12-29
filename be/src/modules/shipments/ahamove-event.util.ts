import { type AhamoveOrder, ahamoveDropPoint, ahamoveRootOrderId, ahamoveStopIndex, isAhamoveTrip, mapAhamoveOrder } from '../carriers/utils/ahamove-status.util';
import type { CarrierEventPayload } from './shipments.service';

export interface AhamoveCarrierEvent {
  orderCode: string;
  payload: CarrierEventPayload;
  driverName: string | null;
  driverPhone: string | null;
}

/**
 * 01/12/2026 — callback Ahamove (cả đơn) → sự kiện hãng theo khuôn GHN mà processCarrierEvent
 * đọc. Trạng thái không nhận ra / thiếu mã → mảng rỗng (bỏ qua).
 *
 * AOFP-769 — đơn nhiều điểm giao ra MỖI ĐIỂM một sự kiện, mã `{mã đơn}-{số điểm}` = mã hãng lưu trên
 * kiện. Đơn thường ra một sự kiện mang mã đơn (bỏ hậu tố). Tài liệu Ahamove không nói callback từng
 * điểm có kèm đủ `path` hay chỉ điểm đó: nếu chỉ có một điểm thì `stopCode` giữ mã có hậu tố, nơi gọi
 * dùng nó khi mã đó đúng là một kiện của chuyến.
 */
export function ahamoveEvents(order: AhamoveOrder): (AhamoveCarrierEvent & { stopCode: string | null })[] {
  const id = typeof order._id === 'string' ? order._id.trim() : '';
  const root = ahamoveRootOrderId(id);
  if (!root) return [];
  const trip = isAhamoveTrip(order);
  const stops = trip ? (order.path ?? []).slice(1).map((_, i) => i + 1) : [1];
  return stops.flatMap((stop) => {
    const mapped = mapAhamoveOrder(order, stop);
    if (!mapped.status) return [];
    const orderCode = trip ? `${root}-${String(stop)}` : root;
    const tracking = ahamoveDropPoint(order, stop)?.tracking_number;
    const payload: CarrierEventPayload = {
      OrderCode: orderCode,
      ...(tracking ? { ClientOrderCode: tracking } : {}),
      Type: 'switch_status',
      Status: mapped.status,
      Time: (mapped.at ?? new Date()).toISOString(),
      ...(mapped.reason ? { Reason: mapped.reason } : {}),
    };
    return [{ orderCode, payload, driverName: mapped.driverName, driverPhone: mapped.driverPhone, stopCode: !trip && ahamoveStopIndex(id) !== null ? id : null }];
  });
}
