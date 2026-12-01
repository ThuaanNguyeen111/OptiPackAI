/**
 * ===================================================================
 * 01/12/2026 — TRẠNG THÁI ĐƠN AHAMOVE → TRẠNG THÁI KIỂU GHN
 * ===================================================================
 * Nguồn: developers-stg.ahamove.com/docs/order-status-flow và /docs/webhook (đọc 01/12/2026).
 * Luồng xử lý sự kiện hãng của OptiPack (processCarrierEvent, nút mô phỏng, đồng bộ) đọc
 * trạng thái theo bộ mã GHN → đổi trạng thái Ahamove sang mã GHN tương đương để dùng lại
 * nguyên luồng đó (đơn vẫn ghi đúng hãng Ahamove trên vận đơn).
 *
 *   IDLE / ASSIGNING / CONFIRMING / PAYING       → ready_to_pick (chờ tài xế nhận)
 *   ACCEPTED (BOARDED / ARRIVED)                 → picking       (tài xế đang tới lấy)
 *   IN PROCESS (COMPLETING)                      → delivering    (đã lấy hàng, đang giao)
 *   IN PROCESS + điểm giao FAILED                → delivery_fail
 *   COMPLETED + điểm giao COMPLETED (hoặc trống) → delivered
 *   COMPLETED + điểm giao FAILED                 → delivery_fail
 *   sub_status IN_RETURN                         → returning     (tài xế mang hàng về kho)
 *   sub_status RETURNED                          → returned      (kho vẫn phải quét nhận hàng hoàn)
 *   CANCELLED (kể cả tự huỷ vì không có tài xế)  → cancel        (luồng "đặt lại kiện đã huỷ")
 * Lưu ý của Ahamove: COMPLETED KHÔNG có nghĩa là khách đã nhận — phải xem trạng thái điểm giao.
 * Hàm thuần, không I/O.
 * ===================================================================
 */

/** Điểm lấy/giao trong đơn Ahamove (chỉ các trường OptiPack đọc). */
export interface AhamovePathPoint {
  address?: string;
  status?: string;
  tracking_number?: string;
  fail_comment?: string;
  complete_time?: number;
  fail_time?: number;
  return_time?: number;
}

/** Đơn Ahamove — dạng chung của Get Order Detail, Create Order (`order`) và webhook. */
export interface AhamoveOrder {
  _id?: string;
  status?: string;
  sub_status?: string;
  path?: AhamovePathPoint[];
  cancel_comment?: string;
  cancel_by_user?: boolean;
  supplier_id?: string;
  supplier_name?: string;
  service_id?: string;
  create_time?: number;
  order_time?: number;
  accept_time?: number;
  board_time?: number;
  pickup_time?: number;
  complete_time?: number;
  cancel_time?: number;
  distance?: number;
  duration?: number;
  total_price?: number;
  total_pay?: number;
  shared_link?: string;
  [key: string]: unknown;
}

export interface MappedAhamoveStatus {
  /** Mã trạng thái kiểu GHN (xem carrier-status.util.ts của shipments); null = không nhận ra. */
  status: string | null;
  /** Thời điểm của sự kiện mới nhất trong đơn; null khi đơn không có mốc giờ nào. */
  at: Date | null;
  reason: string | null;
  driverName: string | null;
  driverPhone: string | null;
}

const WAITING = ['IDLE', 'ASSIGNING', 'CONFIRMING', 'PAYING'];

/** Mã đơn trong callback: điểm giao thứ i của đơn nhiều điểm có hậu tố `-i` (VD 26ABCDEF-1). */
export function ahamoveRootOrderId(id: string): string {
  return id.trim().replace(/-\d+$/, '');
}

/** Điểm giao đầu tiên (Ahamove: path[0] là điểm lấy hàng). */
export function ahamoveDropPoint(order: AhamoveOrder): AhamovePathPoint | null {
  return order.path?.[1] ?? null;
}

/** SĐT tài xế Ahamove dạng 84xxxxxxxxx → 0xxxxxxxxx; chuỗi khác giữ nguyên. */
export function ahamovePhoneToLocal(phone: string | null | undefined): string | null {
  const p = phone?.trim();
  if (!p) return null;
  return /^84\d{9,10}$/.test(p) ? `0${p.slice(2)}` : p;
}

/** Mốc giờ Ahamove là giây Unix (số thực); 0 = chưa có. */
function latestTime(order: AhamoveOrder): Date | null {
  const drop = ahamoveDropPoint(order);
  const stamps = [
    order.create_time, order.order_time, order.accept_time, order.board_time, order.pickup_time,
    order.complete_time, order.cancel_time, drop?.complete_time, drop?.fail_time, drop?.return_time,
  ].filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0);
  if (stamps.length === 0) return null;
  return new Date(Math.round(Math.max(...stamps) * 1000));
}

function statusOf(order: AhamoveOrder): string | null {
  const status = (order.status ?? '').trim().toUpperCase();
  const sub = (order.sub_status ?? '').trim().toUpperCase();
  const drop = (ahamoveDropPoint(order)?.status ?? '').trim().toUpperCase();
  if (status === 'CANCELLED') return 'cancel';
  if (sub === 'RETURNED') return 'returned';
  if (sub === 'IN_RETURN') return 'returning';
  if (WAITING.includes(status)) return 'ready_to_pick';
  if (status === 'ACCEPTED') return 'picking';
  if (status === 'IN PROCESS' || status === 'IN_PROCESS') return drop === 'FAILED' ? 'delivery_fail' : 'delivering';
  if (status === 'COMPLETED') return drop === 'FAILED' ? 'delivery_fail' : 'delivered';
  return null;
}

export function mapAhamoveOrder(order: AhamoveOrder): MappedAhamoveStatus {
  const status = statusOf(order);
  const drop = ahamoveDropPoint(order);
  const reasonText = status === 'cancel' ? order.cancel_comment : drop?.fail_comment;
  const reason = reasonText?.trim() ? reasonText.trim() : null;
  const driverName = order.supplier_name?.trim() ? order.supplier_name.trim() : null;
  return { status, at: latestTime(order), reason, driverName, driverPhone: ahamovePhoneToLocal(order.supplier_id) };
}
