import type { DashboardActionQueue } from '@optipack/ops-core/dashboard';
import type { DashboardMoney, MoneyLine, MoneyPeriod, OrdersDay } from '@optipack/ops-core/dashboard-money';
import { chartRange, resolveDateRange, type DateRange, type RangePreset } from '@optipack/ops-core/dashboard-range';

export const RANGE_OPTIONS: { value: RangePreset; label: string }[] = [
  { value: 'today', label: 'Hôm nay' },
  { value: '7', label: '7 ngày' },
  { value: '30', label: '30 ngày' },
  { value: 'custom', label: 'Tuỳ chọn' },
];

export type ApiRange = { from: string; to: string; platform?: string };

/** Khoảng ngày và tham số gọi API, cùng cách tính với web (fe/src/hooks/useDashboardRange.ts). */
export function overviewQueries(preset: RangePreset, customFrom: string, customTo: string, platform: string, now: Date): {
  range: DateRange;
  singleDay: boolean;
  query: ApiRange;
  /** Chỉ xem một ngày thì biểu đồ vẽ 7 ngày để có cái mà so. */
  chartQuery: ApiRange;
} | null {
  const range = resolveDateRange(preset, customFrom, customTo, now);
  if (!range) return null;
  const wide = chartRange(range);
  const by = platform ? { platform } : {};
  return {
    range,
    singleDay: range.firstDay === range.lastDay,
    query: { from: range.from, to: range.to, ...by },
    chartQuery: { from: wide.from, to: wide.to, ...by },
  };
}

type QueueKey = keyof DashboardActionQueue;
export type Tile = { key: QueueKey; label: string; path: string };

/** Ô «Cần xử lý ngay» (thứ tự, chữ và bộ lọc như web WorkSections). Ô ghi ngược sàn lỗi đã ẩn ở web nên app cũng bỏ. */
export const URGENT_TILES: { danger: Tile[]; warning: Tile[] } = {
  danger: [
    { key: 'expressOverdue', label: 'Hỏa tốc quá hạn', path: '/app/order-groups?express=1&overdue=1' },
    { key: 'deliveryFailed', label: 'Giao thất bại', path: '/app/shipping?tab=delivery_failed' },
    { key: 'carrierBookingErrors', label: 'Lỗi đặt vận đơn', path: '/app/shipping?tab=awaiting_pickup&issue=booking' },
  ],
  warning: [
    { key: 'expressDueSoon', label: 'Hỏa tốc sắp hạn', path: '/app/order-groups?express=1&due_soon=1' },
    { key: 'partialNeedsReview', label: 'Thiếu hàng cần duyệt', path: '/app/order-groups?status=partial_needs_review' },
    { key: 'plansWithHeldParcels', label: 'Kiện lệch cân', path: '/app/packing' },
    { key: 'stockShortageGroups', label: 'Nhóm thiếu tồn', path: '/app/order-groups?shortage=1' },
  ],
};

/** «Việc theo bước»: 4 chặng, mỗi chặng vài dòng đếm. */
export const STAGE_CARDS: { title: string; tone: 'pick' | 'pack' | 'ship' | 'return'; rows: Tile[] }[] = [
  { title: 'Lấy hàng', tone: 'pick', rows: [
    { key: 'awaitingPick', label: 'Chờ lấy hàng', path: '/app/order-groups?status=awaiting_packaging' },
    { key: 'picking', label: 'Đang lấy hàng', path: '/app/order-groups?status=picking' },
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
    { key: 'ordersAwaitingCancelConfirm', label: 'Chờ xác nhận hủy', path: '/app/orders?need_cancel_confirm=true' },
    { key: 'returnsToReview', label: 'Phiếu trả chờ duyệt', path: '/app/returns?status=requested' },
    { key: 'returnsToReceive', label: 'Phiếu trả chờ nhận', path: '/app/returns?status=awaiting_receipt' },
    { key: 'returnsToInspect', label: 'Phiếu trả chờ kiểm', path: '/app/returns?status=received' },
  ] },
];

export function percent(rate: number | null): string {
  return rate === null ? '—' : `${(rate * 100).toFixed(1).replace('.', ',')}%`;
}

// ---------------------------------------------------------------- khung tiền

/** Tên khoản đúng như khung tiền trên web (fe MoneySection). */
export const MONEY_NAMES: Record<MoneyLine, string> = {
  revenue: 'Doanh thu sau hoàn trả',
  packaging: 'Bao bì và vật tư đóng gói',
  return_shipping: 'Phí vận chuyển hàng trả và hàng đổi',
  shipping_difference: 'Chênh lệch phí vận chuyển',
  compensation: 'Bồi thường từ hãng vận chuyển',
  box_recovered: 'Bao bì thu hồi dùng lại được',
};

export type MoneyRow = { line: MoneyLine; amount: number };

/** Hai bên của khung tiền: chênh lệch phí vận chuyển đổi bên theo dấu, các khoản khác cố định một bên. */
export function moneySides(totals: MoneyPeriod['totals']): { costs: MoneyRow[]; offsets: MoneyRow[]; costTotal: number; offsetTotal: number } {
  const rows = (['packaging', 'return_shipping', 'shipping_difference', 'compensation', 'box_recovered'] as const).map((line) => ({ line, amount: totals[line] }));
  const isCost = (row: MoneyRow) => row.line === 'packaging' || row.line === 'return_shipping' || (row.line === 'shipping_difference' && row.amount < 0);
  const sum = (list: MoneyRow[]) => list.reduce((total, row) => total + row.amount, 0);
  const costs = rows.filter(isCost).sort((a, b) => a.amount - b.amount);
  const offsets = rows.filter((row) => !isCost(row)).sort((a, b) => b.amount - a.amount);
  return { costs, offsets, costTotal: sum(costs), offsetTotal: sum(offsets) };
}

const NOT_COUNTED: [keyof DashboardMoney['notCounted'], string][] = [
  ['ordersInTransit', 'đơn đang vận chuyển'],
  ['returnsNotInspected', 'phiếu trả chờ kiểm'],
  ['damagedUnits', 'sản phẩm không đạt, chưa có giá nhập'],
  ['lostParcelsWithoutCompensation', 'kiện mất hoặc hỏng chờ bồi thường'],
  ['groupsMissingCarrierFee', 'nhóm đơn hãng chưa báo phí'],
];

export function notCountedText(notCounted: DashboardMoney['notCounted']): string {
  return NOT_COUNTED.filter(([key]) => notCounted[key] > 0).map(([key, name]) => `${String(notCounted[key])} ${name}`).join(', ');
}

// ---------------------------------------------------------------- biểu đồ

export type ChartUnit = 'orders' | 'money';

/** Trục Y: 4–5 mốc tròn (1, 2, 2,5, 5 × 10ⁿ); số đơn chỉ lấy mốc nguyên. */
export function chartScale(peak: number, whole: boolean): { max: number; ticks: number[] } {
  if (peak <= 0) return { max: 1, ticks: [0, 1] };
  const raw = peak / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * power).find((value) => value >= raw && (!whole || Number.isInteger(value))) ?? 1;
  const count = Math.ceil(peak / step - 1e-9);
  return { max: count * step, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}

/** Hai cột của một ngày: đơn nhận / đã giao, hoặc doanh thu đặt hàng / đã giao (triệu đồng). */
export function dayBars(day: OrdersDay, unit: ChartUnit): [number, number] {
  return unit === 'money' ? [day.receivedVnd / 1e6, Math.max(0, day.revenueNetVnd) / 1e6] : [day.ordersReceived, day.ordersDelivered];
}

/** Ngày cao nhất theo cột thứ nhất; không có đơn nào thì null. */
export function peakDay(days: OrdersDay[], unit: ChartUnit): number | null {
  let best: number | null = null;
  days.forEach((day, i) => {
    const value = dayBars(day, unit)[0];
    if (value > 0 && (best === null || value > dayBars(days[best], unit)[0])) best = i;
  });
  return best;
}

/** Ngày có nhãn dưới trục: kỳ ngắn ghi đủ, kỳ dài cách 5 ngày một lần tính từ ngày cuối. */
export function showsDate(index: number, count: number): boolean {
  return count <= 14 || (count - 1 - index) % 5 === 0;
}

// ---------------------------------------------------------------- lịch chọn ngày

/** Lưới tháng, tuần bắt đầu từ Thứ Hai; ô trống là null. `month` dạng "2026-12". */
export function monthGrid(month: string): (string | null)[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  return [...cells, ...Array<null>((7 - (cells.length % 7)) % 7).fill(null)];
}

export function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
}

/** Chạm lần đầu là ngày bắt đầu, lần hai là ngày cuối; chạm ngược thì tự đổi chỗ, chạm lần ba thì chọn lại. */
export function pickDay(current: { from: string; to: string | null }, day: string): { from: string; to: string | null } {
  if (current.to !== null) return { from: day, to: null };
  return day < current.from ? { from: day, to: current.from } : { from: current.from, to: day };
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
