import { GroupFulfillmentStatus } from '../enums/group-fulfillment-status.enum';

/** Chưa đóng gói xong — hạn đóng gói còn tính. */
export const PRE_PACK_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.AWAITING_PACKAGING,
  GroupFulfillmentStatus.PENDING_APPROVAL,
  GroupFulfillmentStatus.APPROVED_FOR_PACKING,
  GroupFulfillmentStatus.PICKING,
  GroupFulfillmentStatus.PICKED,
  GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
];

/**
 * 25/12/2026 — nhóm hỏa tốc quá hạn đóng gói mà CHƯA đóng xong, tính tại `now`. Số "Hỏa tốc quá hạn" ở Tổng quan
 * và bộ lọc `is_overdue` của danh sách nhóm đơn cùng dùng hàm này nên luôn khớp nhau.
 * Khác cờ `is_overdue` trong DB: cờ giữ nguyên cả sau khi đóng xong, giao xong, và bật cả khi giao trễ.
 */
export function expressPackOverdue(now: Date): Record<string, unknown> {
  return { order_priority: 'express', fulfillment_status: { $in: PRE_PACK_STATUSES }, packaging_deadline: { $lt: now } };
}
