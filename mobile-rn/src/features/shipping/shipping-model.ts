import { UserRole } from '@/features/auth/auth-models';
import { groupStatusLabels, type PickGroup } from '@/features/picking/picking-model';
import { carrierBookingProblems, humanCarrierError } from '@optipack/ops-core/carrier-display';
import { SHIPMENT_TABS, allHandedOver, mapShipment, tabOfShipmentStatus, type QueueTab, type Shipment } from '@optipack/ops-core/shipments';
import { ApiError } from '@/lib/api/api-error';

/** Thao tác hằng ngày trên một vận đơn ở app; việc hiếm (giao chung chuyến, sửa địa chỉ, huỷ ở hãng…) mở bản web. */
export type ShipmentAction = 'pickup' | 'shift' | 'deliver' | 'fail' | 'retry' | 'sync' | 'receiveReturn';

const COORDINATORS: UserRole[] = [UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN];
/** Khớp `@Roles` của BE (`shipments.controller.ts`): nhận hàng hoàn là việc của kho. */
const RECEIVERS: UserRole[] = [UserRole.WAREHOUSE_STAFF, UserRole.ADMIN];

export function canReceiveReturn(role: UserRole): boolean {
  return RECEIVERS.includes(role);
}

/** Thao tác hiện cho vận đơn này, theo trạng thái + vai trò. Hãng quản lý (GHN) thì không bấm giao tay. */
export function shipmentActions(shipment: Shipment, role: UserRole): ShipmentAction[] {
  const actions: ShipmentAction[] = [];
  const coordinator = COORDINATORS.includes(role);
  const { status, carrierManaged } = shipment;
  // Đã hẹn ca với hãng thì đổi ca, không hẹn giờ riêng (BE chặn). Kiện chưa có mã hãng: tạo lại trên web.
  if (coordinator && status === 'awaiting_pickup') {
    if (!shipment.pickupShift) actions.push('pickup');
    else if (!allHandedOver(shipment) && (shipment.carrierParcels ?? []).every((parcel) => parcel.carrierOrderCode)) actions.push('shift');
  }
  if (coordinator && !carrierManaged && status === 'out_for_delivery') actions.push('deliver', 'fail');
  if (coordinator && !carrierManaged && status === 'delivery_failed') actions.push('retry');
  if (coordinator && carrierManaged && status !== 'delivered' && status !== 'cancelled' && status !== 'returned_to_warehouse' && status !== 'lost') {
    actions.push('sync');
  }
  if (canReceiveReturn(role) && status === 'returning_to_warehouse') actions.push('receiveReturn');
  return actions;
}

/** Giao lại sớm hơn khoảng chờ thì BE bắt lý do (3–300 ký tự). */
export function retryNeedsReason(shipment: Pick<Shipment, 'nextAttemptNotBefore'>, now: number): boolean {
  const at = shipment.nextAttemptNotBefore ? Date.parse(shipment.nextAttemptNotBefore) : NaN;
  return Number.isFinite(at) && at > now;
}

/** `GET /shipments` trả mảng hoặc `{ items }`. */
export function readShipmentList(value: unknown): Shipment[] {
  const items = Array.isArray(value) ? value : (value as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) throw new ApiError('Máy chủ trả danh sách không hợp lệ.', { status: 422 });
  return items.map(mapShipment).filter((item): item is Shipment => item !== null);
}

export function readShipment(value: unknown): Shipment {
  const shipment = mapShipment(value);
  if (!shipment) throw new ApiError('Máy chủ không trả vận đơn hợp lệ.', { status: 422 });
  return shipment;
}

const norm = (value: string | null | undefined) => (value ?? '').trim().toUpperCase();

/** Mã quét/gõ khớp vận đơn nào trong danh sách đang có: mã SHP, mã nhóm, mã hãng của từng kiện. */
export function findShipment(rows: Shipment[], code: string): Shipment | null {
  const want = norm(code);
  if (!want) return null;
  return rows.find((row) => [row.shipmentCode, row.trackingCode, row.orderGroupCode, row.id,
    ...(row.carrierParcels ?? []).map((parcel) => parcel.carrierOrderCode)].some((value) => norm(value) === want)) ?? null;
}

/** Vận đơn rơi vào tab nào (trung chuyển xếp chung "Đang giao", như web). */
export function shipmentTab(shipment: Pick<Shipment, 'status'>): QueueTab {
  return tabOfShipmentStatus(shipment.status);
}

/** Ca vừa chọn đã đóng: phải tải lại danh sách ca. Lỗi khác thì giữ nguyên ca người dùng chọn. */
export const shiftClosed = (err: unknown): boolean => err instanceof ApiError && err.errorCode === 'SHP_PICKUP_SHIFT_UNAVAILABLE';

export { formatVnd } from '@/lib/format';

/** Mốc hẹn: các giờ chẵn còn lại trong ngày (8–17h) và sáng/chiều mai. */
export function pickupSlots(now: Date): { label: string; at: Date }[] {
  const slots: { label: string; at: Date }[] = [];
  for (let hour = 8; hour <= 17; hour += 1) {
    const at = new Date(now);
    at.setHours(hour, 0, 0, 0);
    if (at.getTime() > now.getTime() + 30 * 60_000) slots.push({ label: `Hôm nay ${hour}:00`, at });
  }
  for (const hour of [9, 14]) {
    const at = new Date(now);
    at.setDate(at.getDate() + 1);
    at.setHours(hour, 0, 0, 0);
    slots.push({ label: `Mai ${hour}:00`, at });
  }
  return slots;
}

/** Mã quét ở màn Vận chuyển là mã nhóm: `NG-…` trên màn, hoặc id 24 ký tự in thành mã vạch trên phiếu đơn hàng. */
export function looksLikeGroupCode(code: string): boolean {
  const value = code.trim();
  return /^NG-/i.test(value) || /^[0-9a-f]{24}$/i.test(value);
}

export type GroupShippingStep =
  | { kind: 'shipment'; id: string }
  | { kind: 'create'; groupId: string }
  | { kind: 'wait'; text: string };

/** Quét mã nhóm: đã có vận đơn → mở vận đơn (in nhãn); đóng gói xong → tạo vận đơn & in nhãn; chưa xong → nói nhóm đang ở đâu. */
export function shippingStepFor(group: PickGroup, shipments: Shipment[]): GroupShippingStep {
  const live = shipments.find((shipment) => shipment.status !== 'cancelled' && shipment.status !== 'lost');
  if (live) return { kind: 'shipment', id: live.id };
  if (group.status === 'packed') return { kind: 'create', groupId: group.id };
  const step = groupStatusLabels[group.status] ?? group.status;
  const next = group.status === 'canceled' ? 'Nhóm đã huỷ nên không tạo vận đơn.' : 'Đóng gói xong mới tạo được vận đơn và in nhãn.';
  return { kind: 'wait', text: `Nhóm ${group.code} đang ở bước «${step}». ${next}` };
}

/**
 * Câu lỗi đặt hãng của vận đơn (Tổng quan đếm «Lỗi đặt vận đơn» theo `carrierBookingError`).
 * Lỗi theo kiện đọc được thì dùng; không có thì lấy lỗi chung của vận đơn. Rỗng = không lỗi.
 */
export function bookingProblems(shipment: Shipment): string[] {
  const problems = carrierBookingProblems(shipment, true);
  if (problems.length > 0 || !shipment.carrierBookingError) return problems;
  const reason = humanCarrierError(shipment.carrierBookingError);
  const sentence = `Chưa tạo được vận đơn ${shipment.carrierName ?? 'ở hãng'}`;
  return [reason ? `${sentence}: ${reason}` : sentence];
}

/** Màn Vận chuyển mở từ Tổng quan: `?tab=` chọn tab, `?issue=booking` chỉ hiện vận đơn đặt hãng lỗi. null = không có gì để áp. */
export function readShippingParams(params: { tab?: string | string[]; issue?: string | string[] }): { tab: QueueTab; bookingOnly: boolean } | null {
  const tab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const issue = Array.isArray(params.issue) ? params.issue[0] : params.issue;
  if (issue === 'booking') return { tab: 'awaiting_pickup', bookingOnly: true };
  const known = SHIPMENT_TABS.find((option) => option.id === tab);
  return known ? { tab: known.id, bookingOnly: false } : null;
}
