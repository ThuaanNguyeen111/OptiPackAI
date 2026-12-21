import type { DashboardActionQueue, DashboardSummary } from '@optipack/ops-core/dashboard';

export type RangePreset = 'today' | '7d' | '30d';
export const RANGE_OPTIONS: { value: RangePreset; label: string }[] = [
  { value: 'today', label: 'Hôm nay' },
  { value: '7d', label: '7 ngày' },
  { value: '30d', label: '30 ngày' },
];

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

/** Khoảng ngày như web: Hôm nay = từ 0 giờ giờ Việt Nam; 7/30 ngày = lùi N×24 giờ tới bây giờ. */
export function rangeFor(preset: RangePreset, now: number): { from: string; to: string } {
  const from = preset === 'today'
    ? Math.floor((now + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS
    : now - (preset === '7d' ? 7 : 30) * DAY_MS;
  return { from: new Date(from).toISOString(), to: new Date(now).toISOString() };
}

type QueueKey = keyof DashboardActionQueue;
export type Tile = { key: QueueKey; label: string; path: string };

/** Ô «Cần xử lý ngay» (chép thứ tự + đường dẫn từ web DashboardPage). */
export const URGENT_TILES: { danger: Tile[]; warning: Tile[] } = {
  danger: [
    { key: 'expressOverdue', label: 'Hỏa tốc quá hạn', path: '/app/order-groups' },
    { key: 'deliveryFailed', label: 'Giao thất bại', path: '/app/shipping?tab=delivery_failed' },
    { key: 'carrierBookingErrors', label: 'Lỗi đặt vận đơn', path: '/app/shipping?tab=awaiting_pickup&issue=booking' },
    { key: 'marketplaceWritebackFailed', label: 'Ghi ngược sàn lỗi', path: '/app/orders' },
  ],
  warning: [
    { key: 'expressDueSoon', label: 'Hỏa tốc sắp hạn', path: '/app/order-groups' },
    { key: 'partialNeedsReview', label: 'Thiếu hàng cần duyệt', path: '/app/order-groups' },
    { key: 'plansWithHeldParcels', label: 'Kiện lệch cân', path: '/app/packing' },
    { key: 'stockShortageGroups', label: 'Nhóm thiếu tồn', path: '/app/order-groups' },
  ],
};

/** «Việc theo bước»: 4 chặng, mỗi chặng vài dòng đếm. */
export const STAGE_CARDS: { title: string; tone: 'pick' | 'pack' | 'ship' | 'return'; rows: Tile[] }[] = [
  { title: 'Lấy hàng', tone: 'pick', rows: [
    { key: 'awaitingPick', label: 'Chờ lấy hàng', path: '/app/order-groups' },
    { key: 'picking', label: 'Đang lấy hàng', path: '/app/order-groups' },
  ] },
  { title: 'Đóng gói', tone: 'pack', rows: [
    { key: 'plansAwaitingApproval', label: 'Kế hoạch chờ duyệt', path: '/app/packing' },
    { key: 'plansAwaitingPacking', label: 'Chờ đóng gói', path: '/app/packing' },
  ] },
  { title: 'Giao hàng', tone: 'ship', rows: [
    { key: 'readyToShip', label: 'Chờ giao', path: '/app/shipping?tab=packed' },
    { key: 'shipmentsInFlight', label: 'Đang giao', path: '/app/shipping?tab=out_for_delivery' },
  ] },
  { title: 'Hoàn và hủy', tone: 'return', rows: [
    { key: 'returningToWarehouse', label: 'Đang hoàn kho', path: '/app/shipping?tab=returning_to_warehouse' },
    { key: 'ordersAwaitingCancelConfirm', label: 'Chờ xác nhận hủy', path: '/app/orders' },
    { key: 'returnsToReview', label: 'Phiếu trả chờ duyệt', path: '/app/returns' },
    { key: 'returnsToReceive', label: 'Phiếu trả chờ nhận', path: '/app/returns' },
    { key: 'returnsToInspect', label: 'Phiếu trả chờ kiểm', path: '/app/returns' },
  ] },
];

export function percent(rate: number | null): string {
  return rate === null ? '—' : `${(rate * 100).toFixed(1).replace('.', ',')}%`;
}

/** Thay đổi so với kỳ trước: null khi kỳ trước = 0 (không chia được). */
export function changeRate(current: number, previous: number): number | null {
  return previous === 0 ? null : (current - previous) / previous;
}

/** Trục Y của biểu đồ theo ngày: ít nhất 2, làm tròn lên số chẵn (khớp web). */
export function chartMax(daily: DashboardSummary['sales']['daily']): number {
  const peak = Math.max(0, ...daily.flatMap((day) => [day.ordersReceived, day.ordersDelivered]));
  const top = Math.max(2, peak);
  return top % 2 === 0 ? top : top + 1;
}

export type PackingReport = { parcels: number; groups: number; issues: number };

/** `GET /packing/reports/summary` → phần Tổng quan cần (kiện, nhóm, sự cố hàng). */
export function readPackingReport(raw: unknown): PackingReport | null {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null;
  const report = typeof body?.report === 'object' && body.report !== null ? (body.report as Record<string, unknown>) : null;
  if (!report) return null;
  const n = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  const issues = typeof report.issues === 'object' && report.issues !== null ? (report.issues as Record<string, unknown>) : {};
  return { parcels: n(report.parcels), groups: n(report.groups), issues: n(issues.damaged) + n(issues.missing) + n(issues.wrongItem) };
}
