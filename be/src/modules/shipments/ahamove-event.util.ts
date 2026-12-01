import { type AhamoveOrder, ahamoveDropPoint, ahamoveRootOrderId, mapAhamoveOrder } from '../carriers/utils/ahamove-status.util';
import type { CarrierEventPayload } from './shipments.service';

export interface AhamoveCarrierEvent {
  orderCode: string;
  payload: CarrierEventPayload;
  driverName: string | null;
  driverPhone: string | null;
}

/**
 * 01/12/2026 — callback Ahamove (cả đơn) → sự kiện hãng theo khuôn GHN mà processCarrierEvent
 * đọc. Mã đơn bỏ hậu tố `-i` của điểm giao. Trạng thái không nhận ra / thiếu mã → null (bỏ qua).
 */
export function ahamoveEventPayload(order: AhamoveOrder): AhamoveCarrierEvent | null {
  const id = typeof order._id === 'string' ? ahamoveRootOrderId(order._id) : '';
  if (!id) return null;
  const mapped = mapAhamoveOrder(order);
  if (!mapped.status) return null;
  const tracking = ahamoveDropPoint(order)?.tracking_number;
  const payload: CarrierEventPayload = {
    OrderCode: id,
    ...(tracking ? { ClientOrderCode: tracking } : {}),
    Type: 'switch_status',
    Status: mapped.status,
    Time: (mapped.at ?? new Date()).toISOString(),
    ...(mapped.reason ? { Reason: mapped.reason } : {}),
  };
  return { orderCode: id, payload, driverName: mapped.driverName, driverPhone: mapped.driverPhone };
}
