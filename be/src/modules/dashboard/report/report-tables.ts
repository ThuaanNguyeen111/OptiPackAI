import { PRODUCT_CATEGORY_LABELS } from '../../../common/enums/product-category.enum';
import { UserRole } from '../../../common/enums/user-role.enum';
import type { DashboardSummary } from '../dashboard.service';
import type { OrdersByDay } from '../money/money.service';
import type { OperationsReport } from '../operations/operations.service';

/**
 * Nội dung file xuất của trang Báo cáo vận hành. Hàm thuần: đổi đúng các số đang trả cho màn hình thành bảng,
 * ba định dạng (Excel, PDF, CSV) cùng đọc từ đây nên không thể lệch nhau. Công thức giống `fe/src/lib/report-model.ts`.
 */

export const REPORT_SECTIONS = ['handling', 'shipping', 'packaging', 'warehouse'] as const;
export type ReportSectionId = (typeof REPORT_SECTIONS)[number];
export const REPORT_FORMATS = ['xlsx', 'pdf', 'csv'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** `rate`: 0 đến 1. `decimal`: tối đa 1 chữ số lẻ. `date`: "2026-12-20". `diff`: chênh lệch so với khoảng trước. */
export type CellKind = 'text' | 'count' | 'vnd' | 'rate' | 'decimal' | 'date' | 'diff';
/** Cách gọi mức chênh lệch, cùng từ với web. */
export type ChangeKind = 'time' | 'price' | 'count' | 'rate';
export const CHANGE_WORDS: Record<ChangeKind, readonly [more: string, less: string]> = {
  time: ['lâu hơn', 'nhanh hơn'], price: ['đắt hơn', 'rẻ hơn'], count: ['nhiều hơn', 'ít hơn'], rate: ['cao hơn', 'thấp hơn'],
};
export interface Cell {
  kind: CellKind;
  value: string | number | null;
  /** Chữ thay cho ô trống, mặc định "Chưa có". */
  empty?: string;
  /** Của ô `diff`. */
  change?: { kind: ChangeKind; unit: string; decimals: 0 | 1 };
}

export interface ReportTable {
  /** Dùng trong tên file CSV. */
  slug: string;
  title: string;
  columns: string[];
  rows: Cell[][];
  total?: Cell[];
  /** Ô tổng tính lại được từ bảng: 'sum' cộng cột, '3/1' lấy tổng cột 3 chia tổng cột 1. */
  totals?: Record<number, 'sum' | `${number}/${number}`>;
  note?: string;
  /** Câu hiện khi bảng không có dòng nào. */
  none?: string;
  /** Bề rộng từng cột, tính bằng phần của 511 (bề ngang trang A4). Bảng cùng loại dùng chung một bộ. */
  layout: number[];
  /** Bảng hẹp: PDF đặt hai bảng cạnh nhau. */
  narrow?: boolean;
  /** Bảng theo ngày: PDF đặt cạnh biểu đồ, dài thì chia hai cột. */
  timed?: boolean;
  /** Vẽ thanh ngang ở cột trống này theo số của cột `of`. */
  bar?: { column: number; of: number; color: string };
  /** Excel: cột chữ này chiếm hai cột của trang tính. */
  broad?: number;
  /** Dòng cần xử lý, chữ đỏ ở cột số. */
  alert?: boolean;
}

/** Cột theo thời gian, vẽ từ một bảng của cùng mục. */
export interface ReportChart { title: string; table: string; label: number; column: number; color: string }
export interface ReportSection { id: ReportSectionId | 'summary'; slug: string; title: string; sheet: string; tables: ReportTable[]; charts: ReportChart[] }

interface Source { summary: DashboardSummary; operations: OperationsReport }
export interface ReportData extends Source {
  orders: OrdersByDay;
  /** Khoảng ngày liền trước, cùng độ dài. null: xem "Tất cả" hoặc không có gì để so. */
  previous: (Source & { /** "7 ngày trước", "Hôm qua" */ name: string }) | null;
}

const MISSING = 'Chưa có';
const KINDS = { box: 'Thùng', mailer: 'Túi niêm phong', cushioning: 'Vật tư chèn', bag: 'Túi zip' } as const;
/** Mọi bảng so sánh dùng chung bộ cột này nên các con số thẳng nhau suốt báo cáo. */
const COMPARE = [196, 95, 95, 125];
const COLOR = { shipping: '#2d8078', packaging: '#c49a62', pick: '#3b6ea5', pack: '#8b5c9e' } as const;

const text = (value: string): Cell => ({ kind: 'text', value });
const count = (value: number | null): Cell => ({ kind: 'count', value });
const vnd = (value: number | null): Cell => ({ kind: 'vnd', value: value === null ? null : Math.round(value) });
const decimal = (value: number | null): Cell => ({ kind: 'decimal', value });
const rate = (value: number | null): Cell => ({ kind: 'rate', value });
const over = (part: number, whole: number): number | null => (whole ? part / whole : null);
const share = (part: number, whole: number): Cell => rate(over(part, whole));
const sum = <T>(rows: readonly T[], pick: (row: T) => number): number => rows.reduce((total, row) => total + pick(row), 0);
const named = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);

interface Metric { name: string; read: (source: Source) => number | null; as: (value: number | null) => Cell; change: ChangeKind; unit?: string }

/** Bảng "Chỉ số, Đang xem, 7 ngày trước, Chênh lệch". Không có khoảng trước thì chỉ còn hai cột đầu, vẫn đúng vị trí cũ. */
function compare(data: ReportData, slug: string, title: string, metrics: readonly Metric[], note?: string): ReportTable {
  const { previous } = data;
  const line = ({ name, read, as, change, unit }: Metric): Cell[] => {
    const now = read(data);
    if (!previous) return [text(name), as(now)];
    const before = read(previous);
    // Trừ hai số đúng như đang hiện, để người đọc tự trừ cũng ra cùng kết quả.
    const unitOf = change === 'rate' ? 1000 : change === 'price' ? 1 : 10;
    const gap = now === null || before === null ? null : ((Math.round(now * unitOf) - Math.round(before * unitOf)) / unitOf) * (change === 'rate' ? 100 : 1);
    return [text(name), as(now), as(before), { kind: 'diff', value: gap, empty: 'Không so được', change: { kind: change, unit: unit ?? (change === 'time' ? 'giờ' : change === 'price' ? '₫' : change === 'rate' ? 'điểm %' : ''), decimals: ['vnd', 'count'].includes(as(1).kind) ? 0 : 1 } }];
  };
  return {
    slug, title, layout: previous ? COMPARE : COMPARE.slice(0, 2), rows: metrics.map(line),
    columns: previous ? ['Chỉ số', 'Đang xem', named(previous.name), 'Chênh lệch'] : ['Chỉ số', 'Đang xem'],
    ...(note ? { note } : {}),
  };
}

// ------------------------------------------------------------ Các số dùng chung với web

/** Từng chặng làm tròn 0,1 giờ rồi mới cộng, để ba chặng cộng lại đúng bằng tổng đang ghi. */
const STAGES = [['placedToPacked', 'Đặt đến đóng xong'], ['packedToShipped', 'Đóng xong đến gửi'], ['shippedToDelivered', 'Gửi đến giao']] as const;
const stage = ({ operations: { completion } }: Source, key: (typeof STAGES)[number][0]): number | null => (completion ? Math.round(completion[key] / 6) / 10 : null);
const lead = (source: Source): number | null => (source.operations.completion ? Math.round(sum(STAGES, ([key]) => (stage(source, key) ?? 0) * 10)) / 10 : null);
const feeEach = ({ summary: s }: Source): number | null => over(s.costs.shippingCostVnd, s.delivery.shipmentsCreated);
const packagingEach = ({ summary: s }: Source): number | null => over(s.costs.packagingCostVnd, s.costs.ordersPacked);
/** Phần không rõ người làm không có ngày làm nên không tính vào trung bình. */
const known = ({ operations }: Source): OperationsReport['staff'] => operations.staff.filter((s) => s.id);
const unitsEach = (source: Source): number | null => over(sum(known(source), (s) => s.units), sum(known(source), (s) => s.pickDays));
const parcelsEach = (source: Source): number | null => over(sum(known(source), (s) => s.parcels), sum(known(source), (s) => s.packDays));
const issueCount = ({ operations: { issues: i } }: Source): number => i.damaged + i.missing + i.wrongItem;

const REASONS: Record<string, string> = {
  PRODUCT_MORE_FRAGILE_THAN_EXPECTED: 'Xem lại mức độ dễ vỡ',
  ITEM_DIMENSION_WRONG: 'Đo lại kích thước', BOX_TOO_TIGHT: 'Đo lại kích thước', BOX_TOO_LOOSE: 'Đo lại kích thước',
  ITEM_WEIGHT_WRONG: 'Cân lại', PRODUCT_WEIGHT_WRONG: 'Cân lại',
  ITEM_DAMAGED: 'Hỏng khi đóng gói',
};
/** Cùng mã, cùng vấn đề thì cộng số lần. Lý do khác giữ nguyên câu của hệ thống. */
function reviews({ operations: { packing } }: Source): { rows: { code: string; what: string; times: number }[]; other: string[] } {
  const found = new Map<string, { code: string; what: string; times: number }>();
  const other: string[] = [];
  packing.suggestionItems.forEach(({ code, reason, count: times }, i) => {
    const what = REASONS[reason];
    if (!what || !code) { const line = packing.suggestions[i]; if (line) other.push(line); return; }
    const key = `${what}|${code}`;
    found.set(key, { code, what, times: (found.get(key)?.times ?? 0) + times });
  });
  return { rows: [...found.values()].sort((a, b) => b.times - a.times), other };
}

// ------------------------------------------------------------ Tóm tắt

const WAITING = [['approve', 'chờ chấp nhận kế hoạch'], ['pick', 'chưa lấy xong hàng'], ['pack', 'đang đóng gói'], ['shortage', 'thiếu hàng']] as const;

function summaryTables(data: ReportData): ReportTable[] {
  const { operations, summary } = data;
  const last = operations.backlog.days.at(-1);
  const wait = operations.backlog.toPack;
  const { steps } = wait;
  const made = steps ? WAITING.filter(([key]) => steps[key] > 0).map(([key, name]) => `${String(steps[key])} ${name}`).join(', ') : '';
  const { rows } = reviews(data);
  const todo: Cell[][] = [
    ...(wait.stuck > 0 ? [[text(`Đơn chờ đóng quá ${String(wait.stuckAfterDays)} ngày`), count(wait.stuck), text(wait.oldestDays === null ? '' : `Đơn chờ lâu nhất ${String(wait.oldestDays)} ngày`)]] : []),
    ...(summary.express.late > 0 ? [[text('Đơn hỏa tốc giao trễ'), count(summary.express.late), text(`Trên ${String(summary.express.onTime + summary.express.late)} đơn đã có kết quả`)]] : []),
    ...(rows.length > 0 ? [[text('Mã hàng cần xem lại'), count(new Set(rows.map((r) => r.code)).size), text('Danh sách ở mục Năng suất kho')]] : []),
  ];
  return [
    compare(data, 'chi-so-chinh', 'Chỉ số chính', [
      { name: 'Thời gian hoàn tất đơn (giờ)', read: lead, as: decimal, change: 'time' },
      { name: 'Phí mỗi vận đơn (₫)', read: feeEach, as: vnd, change: 'price' },
      { name: 'Bao bì mỗi đơn (₫)', read: packagingEach, as: vnd, change: 'price' },
      { name: 'Kiện mỗi người mỗi ngày', read: parcelsEach, as: decimal, change: 'count', unit: 'kiện' },
    ], operations.completion ? `Thời gian hoàn tất là trung bình của ${num(operations.completion.orders)} đơn đã giao${wait.stuck > 0 ? `, chưa gồm ${num(wait.stuck)} đơn quá hạn` : ''}.` : undefined),
    ...(last ? [{
      slug: 'don-dang-xu-ly', title: 'Đơn đang xử lý', columns: ['Khâu', 'Số đơn', 'Gồm'], layout: [196, 95, 220],
      rows: [[text('Chờ đóng'), count(last.toPack), text(made)], [text('Chờ gửi'), count(last.toShip), text('')], [text('Đang giao'), count(last.delivering), text('')]],
      total: [text('Tổng'), count(last.toPack + last.toShip + last.delivering), text('')], totals: { 1: 'sum' as const },
    }] : []),
    { slug: 'viec-can-xu-ly', title: 'Việc cần xử lý', columns: ['Việc', 'Số lượng', 'Chi tiết'], layout: [196, 95, 220], rows: todo, alert: true, none: 'Không có việc nào cần xử lý theo số liệu của khoảng ngày này.' },
  ];
}

// ------------------------------------------------------------ 4 mục

function handling(data: ReportData): ReportTable[] {
  const { ordersReceived, progress } = data.orders.total;
  const { express } = data.summary;
  const step = (name: string, value: number): Cell[] => [text(name), count(value), share(value, ordersReceived)];
  return [
    compare(data, 'thoi-gian-xu-ly', 'Thời gian xử lý trung bình', [
      ...STAGES.map(([key, name]): Metric => ({ name: `${name} (giờ)`, read: (s) => stage(s, key), as: decimal, change: 'time' })),
      { name: 'Từ lúc đặt đến lúc giao (giờ)', read: lead, as: decimal, change: 'time' },
      { name: 'Hỏa tốc đúng hẹn', read: ({ summary: { express: e } }) => over(e.onTime, e.onTime + e.late), as: rate, change: 'rate' },
    ], `${data.operations.completion ? `Trung bình của ${num(data.operations.completion.orders)} đơn đã giao. ` : ''}"Gửi" là lúc tạo vận đơn, chưa phải lúc hãng tới lấy. Đơn Lazada, Tiki tính từ lúc đơn về OptiPack.`),
    {
      slug: 'don-di-toi-dau', title: 'Đơn nhận đã đi tới đâu', narrow: true, layout: [110, 60, 73],
      columns: ['Bước', 'Số đơn', 'Phần đơn nhận'],
      rows: [step('Nhận', ordersReceived), step('Đã đóng gói', progress.packed), step('Đã gửi đi', progress.shipped), step('Đã giao', progress.delivered)],
    },
    {
      slug: 'don-hoa-toc', title: 'Đơn hỏa tốc', narrow: true, layout: [110, 60, 73],
      columns: ['Kết quả', 'Số đơn', 'Phần tổng số'], none: 'Không có đơn hỏa tốc nào trong khoảng ngày này.',
      rows: express.total === 0 ? [] : [['Đúng hẹn', express.onTime], ['Trễ', express.late], ['Chưa đến hạn', express.pending]].map(([name, value]) => [text(String(name)), count(Number(value)), share(Number(value), express.total)]),
      total: [text('Tổng'), count(express.total), share(express.total, express.total)], totals: { 1: 'sum' },
    },
  ];
}

/** Cùng một hãng có lúc ghi "ghn", có lúc "GHN": gộp lại như trên web. */
function carriers({ operations }: Source): { name: string; shipments: number; feeVnd: number; delivered: number; firstAttempts: number; avgDeliveryHours: number | null }[] {
  const groups = new Map<string, OperationsReport['shipping']['byCarrier']>();
  for (const row of operations.shipping.byCarrier) {
    const code = row.code.trim().toUpperCase();
    groups.set(code, [...(groups.get(code) ?? []), row]);
  }
  return [...groups].map(([code, same]) => {
    const timed = same.filter((c) => c.avgDeliveryHours !== null && c.delivered > 0);
    return {
      name: (same.find((c) => c.code === code && c.name) ?? same.find((c) => c.name))?.name ?? (code || 'Không ghi hãng'),
      shipments: sum(same, (c) => c.shipments), feeVnd: sum(same, (c) => c.feeVnd), delivered: sum(same, (c) => c.delivered), firstAttempts: sum(same, (c) => c.firstAttempts),
      avgDeliveryHours: timed.length > 0 ? sum(timed, (c) => (c.avgDeliveryHours ?? 0) * c.delivered) / sum(timed, (c) => c.delivered) : null,
    };
  }).sort((a, b) => b.shipments - a.shipments);
}

function shipping(data: ReportData): ReportTable[] {
  const { trend } = data.operations.shipping;
  const step = trendStep(trend.length);
  const rows = carriers(data);
  const line = (c: ReturnType<typeof carriers>[number]): Cell[] => [
    text(c.name), count(c.shipments), vnd(c.feeVnd), vnd(over(c.feeVnd, c.shipments)), count(c.delivered), share(c.firstAttempts, c.delivered), decimal(c.avgDeliveryHours),
  ];
  return [
    compare(data, 'van-don-va-phi', 'Vận đơn và phí vận chuyển', [
      { name: 'Vận đơn đã tạo', read: (s) => s.summary.delivery.shipmentsCreated, as: count, change: 'count', unit: 'vận đơn' },
      { name: 'Vận đơn đã giao', read: (s) => s.summary.delivery.shipmentsDelivered, as: count, change: 'count', unit: 'vận đơn' },
      { name: 'Giao thành công lần đầu', read: (s) => s.summary.delivery.firstAttemptSuccessRate, as: rate, change: 'rate' },
      { name: 'Thời gian giao trung bình (giờ)', read: (s) => s.summary.delivery.avgDeliveryHours, as: decimal, change: 'time' },
      { name: 'Kiện quay về kho', read: (s) => s.summary.delivery.returnedToWarehouse, as: count, change: 'count', unit: 'kiện' },
      { name: 'Tổng phí hãng thu (₫)', read: (s) => (s.summary.delivery.shipmentsCreated ? s.summary.costs.shippingCostVnd : null), as: vnd, change: 'count', unit: '₫' },
      { name: 'Phí mỗi vận đơn (₫)', read: feeEach, as: vnd, change: 'price' },
      { name: 'Số đơn đã gửi', read: (s) => s.summary.costs.ordersShipped, as: count, change: 'count', unit: 'đơn' },
      { name: 'Phí mỗi đơn (₫)', read: ({ summary: { costs } }) => over(costs.shippingCostVnd, costs.ordersShipped), as: vnd, change: 'price' },
    ]),
    {
      slug: 'theo-hang', title: 'So sánh hãng vận chuyển', layout: [146, 55, 70, 70, 55, 55, 60],
      columns: ['Hãng', 'Vận đơn đã gửi', 'Tổng phí (₫)', 'Phí mỗi vận đơn (₫)', 'Vận đơn đã giao', 'Giao lần đầu', 'Thời gian giao (giờ)'],
      rows: rows.map(line), none: 'Không có vận đơn nào trong khoảng ngày này.',
      ...(rows.length > 1 ? {
        total: line({ name: 'Tất cả hãng', shipments: sum(rows, (c) => c.shipments), feeVnd: sum(rows, (c) => c.feeVnd), delivered: sum(rows, (c) => c.delivered), firstAttempts: sum(rows, (c) => c.firstAttempts), avgDeliveryHours: data.summary.delivery.avgDeliveryHours }),
        totals: { 1: 'sum' as const, 2: 'sum' as const, 3: '2/1' as const, 4: 'sum' as const },
      } : {}),
      note: 'Vận đơn đã giao gồm cả vận đơn gửi từ trước khoảng ngày này. Thời gian giao tính từ lúc tạo vận đơn tới lúc giao xong.',
    },
    timeTable(`phi-theo-${step}`, `Phí vận chuyển theo ${STEPS[step].name} tạo vận đơn`, step, 'Vận đơn đã gửi', 'Phí hãng thu (₫)', trend.map((d) => ({ date: d.date, orders: d.shipments, costVnd: d.feeVnd })), 'Không có vận đơn nào trong khoảng ngày này.'),
  ];
}

type TrendStep = 'ngay' | 'tuan' | 'thang';
const STEPS: Record<TrendStep, { name: string; column: string }> = {
  ngay: { name: 'ngày', column: 'Ngày' }, tuan: { name: 'tuần', column: 'Tuần' }, thang: { name: 'tháng', column: 'Tháng' },
};
/** Cùng mốc gộp với biểu đồ trên web: quá 60 ngày thì theo tuần, quá 26 tuần thì theo tháng. */
const trendStep = (days: number): TrendStep => (days <= 60 ? 'ngay' : days <= 182 ? 'tuan' : 'thang');

interface TrendDay { date: string; orders: number; costVnd: number }
function timeTable(slug: string, title: string, step: TrendStep, orders: string, cost: string, trend: readonly TrendDay[], none: string): ReportTable {
  const nothing = trend.every((d) => d.orders === 0 && d.costVnd === 0);
  return {
    slug, title, timed: true, layout: [83, 80, 80], columns: [STEPS[step].column, orders, cost],
    none, rows: nothing ? [] : groupTrend(trend, step).map((g) => [step === 'ngay' ? { kind: 'date', value: g.label } : text(g.label), count(g.orders), vnd(g.costVnd)]),
    total: [text('Tổng'), count(sum(trend, (d) => d.orders)), vnd(sum(trend, (d) => d.costVnd))], totals: { 1: 'sum', 2: 'sum' },
  };
}

/** Tuần bắt đầu từ thứ Hai. Tuần đầu, tuần cuối chỉ ghi những ngày nằm trong khoảng. */
export function groupTrend(trend: readonly TrendDay[], step: TrendStep): { label: string; orders: number; costVnd: number }[] {
  const groups = new Map<string, { first: string; last: string; orders: number; costVnd: number }>();
  for (const day of trend) {
    const monday = new Date(`${day.date}T00:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const key = step === 'ngay' ? day.date : step === 'tuan' ? monday.toISOString().slice(0, 10) : day.date.slice(0, 7);
    const found = groups.get(key);
    groups.set(key, { first: found?.first ?? day.date, last: day.date, orders: (found?.orders ?? 0) + day.orders, costVnd: (found?.costVnd ?? 0) + day.costVnd });
  }
  const slashed = (value: string): string => value.split('-').reverse().join('/');
  return [...groups].map(([key, g]) => ({
    label: step === 'ngay' ? key : step === 'thang' ? slashed(key) : g.first === g.last ? slashed(g.first.slice(5)) : `${slashed(g.first.slice(5))} đến ${slashed(g.last.slice(5))}`, orders: g.orders, costVnd: g.costVnd,
  }));
}

const used = ({ operations }: Source): { all: number; reused: number } => ({ all: sum(operations.materials, (m) => m.used), reused: sum(operations.materials, (m) => m.reused) });

function packaging(data: ReportData): ReportTable[] {
  const { trend, byCategory } = data.operations;
  // Tốn nhất đứng trước, chưa có giá đứng cuối.
  const materials = [...data.operations.materials].sort((a, b) => (b.costVnd ?? -1) - (a.costVnd ?? -1));
  const step = trendStep(trend.length);
  return [
    compare(data, 'tong-hop', 'Tổng hợp', [
      { name: 'Tổng tiền bao bì (₫)', read: ({ summary: { costs } }) => (costs.ordersPacked ? costs.packagingCostVnd : null), as: vnd, change: 'count', unit: '₫' },
      { name: 'Số đơn đã đóng', read: (s) => s.summary.costs.ordersPacked, as: count, change: 'count', unit: 'đơn' },
      { name: 'Bao bì mỗi đơn (₫)', read: packagingEach, as: vnd, change: 'price' },
      { name: 'Tỷ lệ tái sử dụng', read: (s) => over(used(s).reused, used(s).all), as: rate, change: 'rate' },
      { name: 'Tiết kiệm nhờ tái sử dụng (₫)', read: (s) => sum(s.operations.materials, (m) => m.savedVnd), as: vnd, change: 'count', unit: '₫' },
    ], 'Thùng tái sử dụng vẫn tính đủ giá, vì lúc thu hồi đã cộng lại giá thùng. Tiền tiết kiệm chỉ để xem.'),
    {
      slug: 'theo-loai', title: 'Chi phí theo vật liệu', layout: [238, 0, 70, 36, 36, 40, 58, 33],
      columns: ['Vật liệu', 'Mã', 'Loại', 'Đã dùng', 'Mới', 'Tái sử dụng', 'Thành tiền (₫)', ''], bar: { column: 7, of: 6, color: COLOR.packaging },
      rows: materials.map((m) => [text(m.name), text(m.code), text(KINDS[m.kind]), count(m.used), count(m.fresh), count(m.reused), { ...vnd(m.costVnd), empty: 'Chưa tính' }, text('')]),
      none: 'Chưa đóng kiện nào trong khoảng ngày này.',
      ...(materials.length > 0 ? {
        total: [text('Tổng'), text(''), text(''), count(sum(materials, (m) => m.used)), count(sum(materials, (m) => m.fresh)), count(sum(materials, (m) => m.reused)), vnd(sum(materials, (m) => m.costVnd ?? 0)), text('')],
        totals: { 3: 'sum' as const, 4: 'sum' as const, 5: 'sum' as const, 6: 'sum' as const },
      } : {}),
      ...(materials.some((m) => m.costVnd === null) ? { note: 'Túi zip ghi "Chưa tính" khi mọi kiện đều niêm phong từ trước lúc có giá túi.' } : {}),
    },
    {
      slug: 'theo-loai-hang', title: 'Bao bì theo loại hàng', layout: [146, 65, 65, 80, 80, 75],
      columns: ['Loại hàng', 'Số đơn', 'Số kiện', 'Tiền bao bì (₫)', 'Tiền mỗi đơn (₫)', 'Kiện đi túi niêm phong'], none: 'Chưa đóng kiện nào trong khoảng ngày này.',
      rows: byCategory.map((c) => [text(categoryName(c.category)), count(c.orders), count(c.parcels), vnd(c.packagingCostVnd), vnd(c.avgPerOrderVnd), rate(c.mailerRate)]),
      note: 'Kiện có nhiều loại hàng thì tiền chia theo thể tích từng món. Đơn, kiện có nhiều loại hàng được đếm ở mỗi loại nên cộng các dòng có thể lớn hơn tổng.',
    },
    timeTable(`theo-${step}`, `Tiền bao bì theo ${STEPS[step].name} đóng xong`, step, 'Số đơn đã đóng', 'Tiền bao bì (₫)', trend, 'Chưa đóng kiện nào trong khoảng ngày này.'),
  ];
}

/** Quản trị luôn đứng cuối, không xếp hạng. Bằng nhau thì cùng hạng, như trên web. */
function ranking(data: ReportData, job: 'pick' | 'pack'): ReportTable {
  const pick = job === 'pick';
  const unit = pick ? 'món' : 'kiện';
  const average = pick ? unitsEach(data) : parcelsEach(data);
  const shown = (value: number): number => Math.round(value * 10) / 10;
  const people = known(data)
    .map((s) => ({ name: s.name ?? 'Tài khoản đã xóa', admin: s.role === UserRole.ADMIN, total: pick ? s.units : s.parcels, days: pick ? s.pickDays : s.packDays }))
    .filter((s) => s.days > 0).map((s) => ({ ...s, each: s.total / s.days }))
    .sort((a, b) => Number(a.admin) - Number(b.admin) || shown(b.each) - shown(a.each) || b.total - a.total);
  const versus = (each: number): string => {
    const gap = shown(shown(each) - shown(average ?? each));
    return gap === 0 ? 'bằng' : gap > 0 ? `hơn ${num(gap)}` : `kém ${num(-gap)}`;
  };
  return {
    slug: pick ? 'lay-hang' : 'dong-goi', title: pick ? 'Năng suất lấy hàng' : 'Năng suất đóng gói', layout: [34, 162, 80, 60, 55, 50, 70],
    columns: ['Hạng', 'Nhân viên', `${named(unit)} mỗi ngày`, '', `Tổng ${unit}`, 'Số ngày làm', 'So với trung bình'], bar: { column: 3, of: 2, color: pick ? COLOR.pick : COLOR.pack },
    rows: people.map((s) => [s.admin ? text('') : count(people.findIndex((o) => shown(o.each) === shown(s.each)) + 1), text(s.admin ? `${s.name} (Quản trị)` : s.name), decimal(s.each), text(''), count(s.total), count(s.days), text(versus(s.each))]),
    none: pick ? 'Chưa ai lấy hàng trong khoảng ngày này.' : 'Chưa ai đóng gói trong khoảng ngày này.',
    ...(people.length > 0 ? {
      total: [text(''), text('Cả kho'), decimal(average), text(''), count(sum(people, (s) => s.total)), count(sum(people, (s) => s.days)), text('')],
      totals: { 2: '4/5' as const, 4: 'sum' as const, 5: 'sum' as const },
    } : {}),
  };
}

function warehouse(data: ReportData): ReportTable[] {
  const { packing } = data.operations;
  const { rows, other } = reviews(data);
  return [
    ranking(data, 'pick'),
    ranking(data, 'pack'),
    { ...compare(data, 'ket-qua-dong-goi', 'Kết quả đóng gói', [
      { name: 'Kiện đã đóng', read: (s) => s.operations.packing.parcels, as: count, change: 'count', unit: 'kiện' },
      { name: 'Nhóm đơn quét đủ từng món', read: (s) => s.operations.packing.scanRate, as: rate, change: 'rate' },
      { name: 'Kiện có ảnh niêm phong', read: (s) => s.operations.packing.sealPhotoRate, as: rate, change: 'rate' },
      { name: 'Hàng hỏng khi đóng gói', read: (s) => s.operations.issues.damaged, as: count, change: 'count', unit: 'lần' },
      { name: 'Thiếu hàng khi đóng gói', read: (s) => s.operations.issues.missing, as: count, change: 'count', unit: 'lần' },
      { name: 'Sai hàng khi đóng gói', read: (s) => s.operations.issues.wrongItem, as: count, change: 'count', unit: 'lần' },
      { name: 'Sự cố trên 100 kiện', read: (s) => { const each = over(issueCount(s), s.operations.packing.parcels); return each === null ? null : each * 100; }, as: decimal, change: 'count', unit: 'sự cố' },
    ]), ...(data.previous ? {} : { narrow: true, layout: [170, 73] }) }, // không có khoảng trước thì chỉ hai cột, đứng cạnh bảng sau cho gọn
    {
      slug: 'lam-theo-goi-y', title: 'Kế hoạch đóng gói so với gợi ý', narrow: true, layout: [96, 74, 73],
      columns: ['Kết quả', 'Số kế hoạch', 'Phần tổng số'], none: 'Chưa có kế hoạch đóng gói nào trong khoảng ngày này.',
      rows: packing.plans === 0 ? [] : [['Làm theo gợi ý', packing.followed], ['Đã chỉnh', packing.adjusted], ['Đã từ chối', packing.rejected]].map(([name, value]) => [text(String(name)), count(Number(value)), share(Number(value), packing.plans)]),
      total: [text('Tổng'), count(packing.plans), share(packing.plans, packing.plans)], totals: { 1: 'sum' },
    },
    {
      slug: 'ma-can-xem-lai', title: 'Mã hàng cần xem lại', ...(rows.length <= 10 ? { narrow: true, layout: [99, 96, 48] } : { layout: [196, 195, 120] }), broad: 1, columns: ['Mã', 'Vấn đề', 'Số lần'], none: 'Không có mã nào bị báo trong khoảng ngày này.',
      rows: rows.map((r) => [text(r.code), text(r.what), count(r.times)]),
      ...(other.length > 0 ? { note: other.join(' ') } : {}),
    },
  ];
}

const categoryName = (code: string): string => named((PRODUCT_CATEGORY_LABELS as Record<string, string | undefined>)[code] ?? 'chưa rõ loại');

/** Chỉ vẽ tiền theo thời gian: thấy ngay ngày nào tăng vọt, điều mà bảng số không cho thấy. */
function chartsOf(id: ReportSectionId, tables: readonly ReportTable[]): ReportChart[] {
  const table = tables.find((t) => t.timed);
  if (!table || (id !== 'shipping' && id !== 'packaging')) return [];
  return [{ title: table.title, table: table.slug, label: 0, column: 2, color: id === 'shipping' ? COLOR.shipping : COLOR.packaging }];
}

const BUILDERS: Record<ReportSectionId, { slug: string; title: string; sheet: string; build: (data: ReportData) => ReportTable[] }> = {
  handling: { slug: '02-xu-ly-don', title: 'Xử lý đơn', sheet: 'Xử lý đơn', build: handling },
  shipping: { slug: '03-van-chuyen', title: 'Vận chuyển', sheet: 'Vận chuyển', build: shipping },
  packaging: { slug: '04-chi-phi-bao-bi', title: 'Chi phí bao bì', sheet: 'Bao bì', build: packaging },
  warehouse: { slug: '05-nang-suat-kho', title: 'Năng suất kho', sheet: 'Năng suất kho', build: warehouse },
};

/** Bỏ một cột, bề rộng của nó trả lại cho cột tên. Công thức dòng tổng, cột vẽ thanh trỏ lại cho đúng. */
export function withoutColumn(t: ReportTable, gone: number): ReportTable {
  const drop = <T>(list: readonly T[]): T[] => list.filter((_, i) => i !== gone);
  const move = (i: number): number => (i > gone ? i - 1 : i);
  const layout = drop(t.layout);
  const name = t.columns[0] === 'Hạng' ? 1 : 0;
  layout[name] = (layout[name] ?? 0) + (t.layout[gone] ?? 0);
  const { bar, totals, total, ...rest } = t;
  return {
    ...rest, layout, columns: drop(t.columns), rows: t.rows.map(drop), ...(total ? { total: drop(total) } : {}),
    ...(bar && bar.column !== gone ? { bar: { ...bar, column: move(bar.column), of: move(bar.of) } } : {}),
    ...(totals ? { totals: Object.fromEntries(Object.entries(totals).filter(([i]) => Number(i) !== gone).map(([i, how]) => [move(Number(i)), how === 'sum' ? how : how.split('/').map((x) => move(Number(x))).join('/')])) as NonNullable<ReportTable['totals']> } : {}),
  };
}

/** Tóm tắt luôn đứng đầu, sau đó là các mục được chọn. */
export function reportSections(data: ReportData, ids: readonly ReportSectionId[], withCharts = true): ReportSection[] {
  // Không kèm biểu đồ thì bỏ hẳn cột vẽ thanh.
  const plain = (t: ReportTable): ReportTable => (withCharts || !t.bar ? t : withoutColumn(t, t.bar.column));
  // Bảng không có dòng nào chỉ còn một câu, không kẻ dòng tổng toàn số 0.
  const tidy = (t: ReportTable): ReportTable => (t.rows.length > 0 ? t : { ...t, total: undefined, totals: undefined });
  return [
    { id: 'summary', slug: '01-tom-tat', title: 'Tóm tắt', sheet: 'Tóm tắt', tables: summaryTables(data), charts: [] },
    ...REPORT_SECTIONS.filter((id) => ids.includes(id)).map((id): ReportSection => {
      const tables = BUILDERS[id].build(data).map((t) => tidy(plain(t)));
      return { id, slug: BUILDERS[id].slug, title: BUILDERS[id].title, sheet: BUILDERS[id].sheet, tables, charts: withCharts ? chartsOf(id, tables) : [] };
    }),
  ];
}

export const num = (value: number, decimals = 1): string => value.toLocaleString('vi-VN', { maximumFractionDigits: decimals });

/** Chữ hiện trong PDF: số kiểu Việt Nam, chưa có dữ liệu ghi "Chưa có", chênh lệch ghi như trên web. */
export function cellText({ kind, value, empty, change }: Cell): string {
  if (value === null) return empty ?? MISSING;
  if (kind === 'date') return String(value).split('-').reverse().join('/');
  if (typeof value === 'string') return value;
  if (kind === 'rate') return `${num(value * 100)}%`;
  if (kind === 'diff' && change) {
    const size = Math.abs(value);
    const shown = change.kind === 'time' && size > 0 && size < 0.95 ? `${String(Math.max(1, Math.round(size * 60)))} phút` : `${num(size, change.decimals)} ${change.unit}`.trim();
    return size < 1e-6 || shown.startsWith('0 ') || shown === '0' ? 'không đổi' : `${CHANGE_WORDS[change.kind][value > 0 ? 0 : 1]} ${shown}`;
  }
  return num(value, kind === 'decimal' ? 1 : 0);
}
