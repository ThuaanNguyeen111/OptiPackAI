import { PRODUCT_CATEGORY_LABELS } from '../../../common/enums/product-category.enum';
import type { DashboardSummary } from '../dashboard.service';
import type { OrdersByDay } from '../money/money.service';
import type { OperationsReport } from '../operations/operations.service';
import { MarketplacePlatform, PLATFORM_LABELS } from '../../marketplace-integration/enums/platform.enum';

/**
 * 26/12/2026 — Nội dung file xuất của trang Báo cáo. Hàm thuần: đổi đúng các số đang trả cho màn hình thành bảng,
 * ba định dạng (Excel, PDF, CSV) cùng đọc từ đây nên không thể lệch nhau.
 */

export const REPORT_SECTIONS = ['channels', 'handling', 'shipping', 'packaging', 'warehouse'] as const;
export type ReportSectionId = (typeof REPORT_SECTIONS)[number];
export const REPORT_FORMATS = ['xlsx', 'pdf', 'csv'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** `rate`: 0 đến 1. `decimal`: tối đa 1 chữ số lẻ (giờ, phút, số mỗi ngày). */
export type CellKind = 'text' | 'count' | 'vnd' | 'rate' | 'decimal';
export interface Cell {
  kind: CellKind;
  value: string | number | null;
  /** Chữ thay cho ô trống, mặc định "Chưa có". */
  empty?: string;
}

export interface ReportTable {
  /** Dùng trong tên file CSV. */
  slug: string;
  title: string;
  columns: string[];
  rows: Cell[][];
  total?: Cell[];
  note?: string;
  /** Bảng hẹp: PDF đặt hai bảng cạnh nhau. */
  narrow?: boolean;
}

/** Hình vẽ từ một bảng của cùng mục. `bar`: thanh ngang để so sánh; `column`: cột theo thời gian. */
export interface ReportChart {
  title: string;
  kind: 'bar' | 'column';
  /** `slug` của bảng nguồn. */
  table: string;
  /** Cột làm tên của từng thanh, cột. */
  label: number;
  series: { column: number; color: string }[];
  /** Chỉ vẽ mấy dòng đầu. */
  top?: number;
}

export interface ReportSection { id: ReportSectionId; slug: string; title: string; tables: ReportTable[]; charts: ReportChart[] }

export interface ReportData { orders: OrdersByDay; summary: DashboardSummary; operations: OperationsReport }

const MISSING = 'Chưa có';
/** Sàn đang chạy, đúng thứ tự trên màn hình. */
const PLATFORMS = [MarketplacePlatform.AURELLE, MarketplacePlatform.CHOPHIEN, MarketplacePlatform.LAZADA, MarketplacePlatform.TIKI] as const;
const KINDS = { box: 'Thùng', mailer: 'Túi niêm phong', cushioning: 'Vật tư chèn', bag: 'Túi zip' } as const;

const text = (value: string): Cell => ({ kind: 'text', value });
const count = (value: number | null): Cell => ({ kind: 'count', value });
const vnd = (value: number | null): Cell => ({ kind: 'vnd', value: value === null ? null : Math.round(value) });
const decimal = (value: number | null): Cell => ({ kind: 'decimal', value: value === null ? null : Math.round(value * 10) / 10 });
const rate = (value: number | null): Cell => ({ kind: 'rate', value });
const share = (part: number, whole: number): Cell => rate(whole ? part / whole : null);
const each = (part: number, whole: number): Cell => decimal(whole ? part / whole : null);
const hours = (minutes: number | null): Cell => decimal(minutes === null ? null : minutes / 60);
const sum = <T>(rows: readonly T[], pick: (row: T) => number): number => rows.reduce((total, row) => total + pick(row), 0);

function channels({ orders, summary }: ReportData): ReportTable[] {
  const { total } = orders;
  const shown = PLATFORMS.filter((p) => !summary.range.platform || p === summary.range.platform);
  const line = (name: string, b: { ordersReceived: number; canceled: number; ordersDelivered: number; unitsSold: number; receivedVnd: number; revenueNetVnd: number; ordersCounted: number }): Cell[] => [
    text(name), count(b.ordersReceived), count(b.canceled), share(b.canceled, b.ordersReceived), count(b.ordersDelivered), count(b.unitsSold),
    vnd(b.receivedVnd), vnd(b.revenueNetVnd), vnd(b.ordersCounted ? b.receivedVnd / b.ordersCounted : null),
  ];
  return [{
    slug: 'ket-qua',
    title: 'Kết quả từng kênh bán',
    columns: ['Kênh bán', 'Đơn nhận', 'Đơn hủy', 'Tỷ lệ hủy', 'Đơn giao', 'Số món', 'Doanh thu đặt hàng', 'Doanh thu đã giao', 'Trung bình mỗi đơn'],
    rows: shown.map((platform) => {
      const row = total.byPlatform.find((r) => r.platform === (platform as string));
      return line(PLATFORM_LABELS[platform], {
        ordersReceived: row?.ordersReceived ?? 0, canceled: row?.ordersCanceled ?? 0, ordersDelivered: row?.ordersDelivered ?? 0, unitsSold: row?.unitsSold ?? 0,
        receivedVnd: row?.receivedVnd ?? 0, revenueNetVnd: row?.revenueNetVnd ?? 0, ordersCounted: row?.ordersCounted ?? 0,
      });
    }),
    ...(shown.length > 1 ? { total: line('Tất cả sàn', { ...total, canceled: total.whereNow.canceled }) } : {}),
    note: 'Doanh thu đặt hàng: tiền của các đơn khách đặt, không gồm đơn hủy và đơn chờ thanh toán. Doanh thu đã giao: tiền của các đơn giao xong, đã trừ tiền hoàn. Đơn giao gồm cả đơn nhận từ trước khoảng ngày này.',
  }];
}

function handling({ orders, summary, operations }: ReportData): ReportTable[] {
  const { ordersReceived, progress } = orders.total;
  const { completion } = operations;
  const { express } = summary;
  const step = (name: string, value: number): Cell[] => [text(name), count(value), share(value, ordersReceived)];
  return [
    {
      slug: 'don-di-toi-dau', title: 'Đơn nhận đã đi tới đâu', narrow: true,
      columns: ['Bước', 'Số đơn', 'Phần đơn nhận'],
      rows: [step('Nhận', ordersReceived), step('Đã đóng gói', progress.packed), step('Đã gửi đi', progress.shipped), step('Đã giao', progress.delivered)],
      total: step('Tỷ lệ hoàn tất đơn', progress.delivered),
    },
    {
      slug: 'thoi-gian-hoan-thanh', title: 'Thời gian hoàn thành đơn', narrow: true,
      columns: ['Chặng', 'Trung bình (giờ)'],
      rows: [
        [text('Đặt đến đóng xong'), hours(completion?.placedToPacked ?? null)],
        [text('Đóng xong đến gửi'), hours(completion?.packedToShipped ?? null)],
        [text('Gửi đến giao'), hours(completion?.shippedToDelivered ?? null)],
      ],
      total: [text('Từ lúc đặt đến lúc giao'), hours(completion ? completion.placedToPacked + completion.packedToShipped + completion.shippedToDelivered : null)],
      note: `Trung bình của ${String(completion?.orders ?? 0)} đơn đã giao. "Gửi" là lúc tạo vận đơn, chưa phải lúc hãng tới lấy. Đơn Lazada, Tiki tính từ lúc đơn về OptiPack.`,
    },
    {
      slug: 'don-hoa-toc', title: 'Đơn hỏa tốc',
      columns: ['Tổng', 'Đúng hạn', 'Trễ', 'Chưa đến hạn', 'Tỷ lệ đúng hạn'],
      rows: [[count(express.total), count(express.onTime), count(express.late), count(express.pending), share(express.onTime, express.onTime + express.late)]],
      note: 'Tỷ lệ đúng hạn chỉ tính đơn đã có kết quả, không tính đơn chưa đến hạn.',
    },
  ];
}

function shipping({ summary, operations }: ReportData): ReportTable[] {
  const { delivery, costs } = summary;
  const { byCarrier, trend } = operations.shipping;
  const step = trendStep(trend.length);
  const carrierLine = (name: string, c: { shipments: number; feeVnd: number; delivered: number; firstAttempts: number; avgDeliveryHours: number | null }): Cell[] => [
    text(name), count(c.shipments), vnd(c.feeVnd), vnd(c.shipments ? c.feeVnd / c.shipments : null), count(c.delivered), share(c.firstAttempts, c.delivered), decimal(c.avgDeliveryHours),
  ];
  return [
    {
      slug: 'van-don', title: 'Vận đơn', narrow: true,
      columns: ['Chỉ số', 'Giá trị'],
      rows: [
        [text('Đã tạo'), count(delivery.shipmentsCreated)],
        [text('Đã giao'), count(delivery.shipmentsDelivered)],
        [text('Giao thành công lần đầu'), rate(delivery.firstAttemptSuccessRate)],
        [text('Thời gian giao trung bình (giờ)'), decimal(delivery.avgDeliveryHours)],
        [text('Kiện quay về kho'), count(delivery.returnedToWarehouse)],
      ],
    },
    {
      slug: 'phi-van-chuyen', title: 'Phí vận chuyển hãng thu', narrow: true,
      columns: ['Chỉ số', 'Giá trị'],
      rows: [
        [text('Tổng phí (₫)'), vnd(costs.ordersShipped ? costs.shippingCostVnd : null)],
        [text('Số đơn đã gửi'), count(costs.ordersShipped)],
        [text('Phí mỗi đơn (₫)'), vnd(costs.shippingCostPerOrderVnd)],
      ],
    },
    {
      slug: 'theo-hang', title: 'So các hãng vận chuyển',
      columns: ['Hãng', 'Vận đơn đã gửi', 'Tổng phí (₫)', 'Phí mỗi vận đơn (₫)', 'Vận đơn đã giao', 'Giao lần đầu', 'Giờ giao trung bình'],
      rows: byCarrier.map((c) => carrierLine(c.name ?? 'Không ghi hãng', c)),
      ...(byCarrier.length > 1 ? {
        total: carrierLine('Tất cả hãng', {
          shipments: sum(byCarrier, (c) => c.shipments), feeVnd: sum(byCarrier, (c) => c.feeVnd), delivered: sum(byCarrier, (c) => c.delivered),
          firstAttempts: sum(byCarrier, (c) => c.firstAttempts), avgDeliveryHours: delivery.avgDeliveryHours,
        }),
      } : {}),
      note: 'Vận đơn đã giao gồm cả vận đơn gửi từ trước khoảng ngày này. Giờ giao tính từ lúc tạo vận đơn tới lúc giao xong.',
    },
    {
      slug: `phi-theo-${step}`, title: `Phí vận chuyển theo ${STEPS[step].name} tạo vận đơn`,
      columns: [STEPS[step].column, 'Vận đơn đã gửi', 'Phí hãng thu (₫)'],
      rows: groupTrend(trend.map((d) => ({ date: d.date, orders: d.shipments, costVnd: d.feeVnd })), step).map((g) => [text(g.label), count(g.orders), vnd(g.costVnd)]),
      total: [text('Tổng'), count(sum(trend, (d) => d.shipments)), vnd(sum(trend, (d) => d.feeVnd))],
    },
  ];
}

type TrendStep = 'ngay' | 'tuan' | 'thang';
const STEPS: Record<TrendStep, { name: string; column: string }> = {
  ngay: { name: 'ngày', column: 'Ngày' }, tuan: { name: 'tuần', column: 'Tuần' }, thang: { name: 'tháng', column: 'Tháng' },
};
/** Cùng mốc gộp với biểu đồ trên web: quá 60 ngày thì theo tuần, quá 26 tuần thì theo tháng. */
const trendStep = (days: number): TrendStep => (days <= 60 ? 'ngay' : days <= 182 ? 'tuan' : 'thang');

/** Tuần bắt đầu từ thứ Hai. Tuần đầu, tuần cuối chỉ ghi những ngày nằm trong khoảng. Gộp tuần chỉ dùng dưới nửa năm nên không cần ghi năm. */
export function groupTrend(trend: readonly { date: string; orders: number; costVnd: number }[], step: TrendStep): { label: string; orders: number; costVnd: number }[] {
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
    label: step === 'thang' ? slashed(key) : step === 'ngay' ? slashed(g.first) : g.first === g.last ? slashed(g.first.slice(5)) : `${slashed(g.first.slice(5))} đến ${slashed(g.last.slice(5))}`, orders: g.orders, costVnd: g.costVnd,
  }));
}

function packaging({ summary, operations }: ReportData): ReportTable[] {
  const { costs } = summary;
  const { trend, byCategory } = operations;
  // Tốn nhất đứng trước, chưa có giá đứng cuối.
  const materials = [...operations.materials].sort((a, b) => (b.costVnd ?? -1) - (a.costVnd ?? -1));
  const step = trendStep(trend.length);
  const grouped = groupTrend(trend, step);
  return [
    {
      slug: 'tong-hop', title: 'Tiền bao bì', narrow: true,
      columns: ['Chỉ số', 'Giá trị'],
      rows: [
        [text('Tổng tiền bao bì (₫)'), vnd(costs.ordersPacked ? costs.packagingCostVnd : null)],
        [text('Số đơn đã đóng'), count(costs.ordersPacked)],
        [text('Tiền mỗi đơn (₫)'), vnd(costs.packagingCostPerOrderVnd)],
        [text('Tỷ lệ tái sử dụng'), share(sum(materials, (m) => m.reused), sum(materials, (m) => m.used))],
        [text('Tiết kiệm nhờ tái sử dụng (₫)'), vnd(sum(materials, (m) => m.savedVnd))],
      ],
      note: 'Thùng tái sử dụng vẫn tính đủ giá, vì lúc thu hồi đã cộng lại giá thùng. Tiền tiết kiệm chỉ để xem.',
    },
    {
      slug: 'theo-loai', title: 'Số lượng dùng theo loại',
      columns: ['Mã', 'Vật liệu', 'Loại', 'Đã dùng', 'Mới', 'Tái sử dụng', 'Thành tiền (₫)', 'Tiết kiệm (₫)'],
      rows: materials.map((m) => [text(m.code), text(m.name), text(KINDS[m.kind]), count(m.used), count(m.fresh), count(m.reused), { ...vnd(m.costVnd), empty: 'Chưa tính' }, vnd(m.savedVnd)]),
      ...(materials.length > 0 ? {
        total: [
          text('Tổng'), text(''), text(''), count(sum(materials, (m) => m.used)), count(sum(materials, (m) => m.fresh)), count(sum(materials, (m) => m.reused)),
          vnd(sum(materials, (m) => m.costVnd ?? 0)), vnd(sum(materials, (m) => m.savedVnd)),
        ],
      } : {}),
      ...(materials.some((m) => m.costVnd === null) ? { note: 'Túi zip ghi "Chưa tính" khi mọi kiện đều niêm phong từ trước lúc có giá túi.' } : {}),
    },
    {
      slug: 'theo-loai-hang', title: 'Tiền bao bì theo loại hàng',
      columns: ['Loại hàng', 'Số đơn', 'Số kiện', 'Tiền bao bì (₫)', 'Tiền mỗi đơn (₫)', 'Kiện đi túi niêm phong'],
      rows: byCategory.map((c) => [text(categoryName(c.category)), count(c.orders), count(c.parcels), vnd(c.packagingCostVnd), vnd(c.avgPerOrderVnd), rate(c.mailerRate)]),
      note: 'Kiện có nhiều loại hàng thì tiền chia theo thể tích từng món. Đơn, kiện có nhiều loại hàng được đếm ở mỗi loại nên cộng các dòng có thể lớn hơn tổng.',
    },
    {
      slug: `theo-${step}`, title: `Tiền bao bì theo ${STEPS[step].name} đóng xong`,
      columns: [STEPS[step].column, 'Số đơn đã đóng', 'Tiền bao bì (₫)'],
      rows: grouped.map((g) => [text(g.label), count(g.orders), vnd(g.costVnd)]),
      total: [text('Tổng'), count(sum(trend, (d) => d.orders)), vnd(sum(trend, (d) => d.costVnd))],
    },
  ];
}

function warehouse({ operations }: ReportData): ReportTable[] {
  const { staff, packing, issues } = operations;
  return [
    {
      slug: 'nhan-vien', title: 'Theo nhân viên',
      columns: ['Nhân viên', 'Món đã lấy', 'Món mỗi ngày làm', 'Lấy trung bình (phút)', 'Kiện đã đóng', 'Nhóm đã đóng', 'Kiện mỗi ngày làm', 'Đóng trung bình (phút)'],
      rows: staff.map((s) => [
        text(s.name ?? 'Không rõ người'), count(s.units), each(s.units, s.pickDays), decimal(s.pickMinutes),
        count(s.parcels), count(s.packGroups), each(s.parcels, s.packDays), decimal(s.packMinutes),
      ]),
      ...(staff.length > 0 ? {
        total: [
          text('Tất cả nhân viên'), count(sum(staff, (s) => s.units)), each(sum(staff, (s) => s.units), sum(staff, (s) => s.pickDays)), decimal(operations.pickMinutes),
          count(packing.parcels), count(packing.groups), each(packing.parcels, sum(staff, (s) => s.packDays)), decimal(operations.packMinutes),
        ],
      } : {}),
      note: 'Ngày làm là ngày có lấy hoặc đóng ít nhất một lần. Thời gian lấy tính từ lúc bấm "Bắt đầu lấy hàng" tới lần quét cuối.',
    },
    {
      slug: 'ket-qua-dong-goi', title: 'Kết quả đóng gói', narrow: true,
      columns: ['Chỉ số', 'Giá trị'],
      rows: [
        [text('Kiện đã đóng'), count(packing.parcels)],
        [text('Từ số nhóm đơn'), count(packing.groups)],
        [text('Từ số đơn'), count(packing.orders)],
        [text('Tỷ lệ quét'), rate(packing.scanRate)],
        [text('Kiện có ảnh'), rate(packing.sealPhotoRate)],
      ],
    },
    {
      slug: 'lam-theo-goi-y', title: 'Kế hoạch làm đúng theo gợi ý', narrow: true,
      columns: ['Kết quả', 'Số kế hoạch', 'Tỷ lệ'],
      rows: [
        [text('Làm theo gợi ý'), count(packing.followed), share(packing.followed, packing.plans)],
        [text('Đã chỉnh'), count(packing.adjusted), share(packing.adjusted, packing.plans)],
        [text('Đã từ chối'), count(packing.rejected), share(packing.rejected, packing.plans)],
      ],
      total: [text('Tổng'), count(packing.plans), share(packing.plans, packing.plans)],
      ...(packing.suggestions.length > 0 ? { note: packing.suggestions.join(' ') } : {}),
    },
    {
      slug: 'su-co', title: 'Sự cố hàng hóa khi đóng gói', narrow: true,
      columns: ['Loại', 'Số lần'],
      rows: [[text('Hỏng'), count(issues.damaged)], [text('Thiếu'), count(issues.missing)], [text('Sai hàng'), count(issues.wrongItem)]],
      total: [text('Tổng'), count(issues.damaged + issues.missing + issues.wrongItem)],
    },
  ];
}

const categoryName = (code: string): string => {
  const name = (PRODUCT_CATEGORY_LABELS as Record<string, string | undefined>)[code] ?? 'chưa rõ loại';
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** Cùng màu với biểu đồ trên web. */
const COLOR = { placed: '#32665d', delivered: '#c9733f', shipping: '#2d8078', packaging: '#c49a62', pick: '#3b6ea5', pack: '#8b5c9e' } as const;

/** Bảng theo thời gian đổi tên theo mốc gộp, nên tìm theo phần đầu của `slug`. */
function chartsOf(id: ReportSectionId, tables: readonly ReportTable[]): ReportChart[] {
  const timed = (start: string): string => tables.find((t) => Object.keys(STEPS).some((s) => t.slug === `${start}${s}`))?.slug ?? '';
  const over = (slug: string): string => slug.endsWith('ngay') ? 'ngày' : slug.endsWith('tuan') ? 'tuần' : 'tháng';
  switch (id) {
    case 'channels':
      return [{ title: 'Doanh thu từng kênh bán', kind: 'bar', table: 'ket-qua', label: 0, series: [{ column: 6, color: COLOR.placed }, { column: 7, color: COLOR.delivered }] }];
    case 'handling':
      return [
        { title: 'Đơn nhận đã đi tới đâu', kind: 'bar', table: 'don-di-toi-dau', label: 0, series: [{ column: 1, color: COLOR.placed }] },
        { title: 'Thời gian từng chặng (giờ)', kind: 'bar', table: 'thoi-gian-hoan-thanh', label: 0, series: [{ column: 1, color: COLOR.shipping }] },
      ];
    case 'shipping':
      return [
        { title: `Phí hãng thu theo ${over(timed('phi-theo-'))}`, kind: 'column', table: timed('phi-theo-'), label: 0, series: [{ column: 2, color: COLOR.shipping }] },
        { title: 'Phí mỗi vận đơn của từng hãng', kind: 'bar', table: 'theo-hang', label: 0, series: [{ column: 3, color: COLOR.shipping }], top: 8 },
      ];
    case 'packaging':
      return [
        { title: `Tiền bao bì theo ${over(timed('theo-'))}`, kind: 'column', table: timed('theo-'), label: 0, series: [{ column: 2, color: COLOR.packaging }] },
        { title: 'Tiền theo vật liệu, tốn nhất trước', kind: 'bar', table: 'theo-loai', label: 1, series: [{ column: 6, color: COLOR.packaging }], top: 8 },
      ];
    case 'warehouse':
      return [
        { title: 'Món đã lấy của từng nhân viên', kind: 'bar', table: 'nhan-vien', label: 0, series: [{ column: 1, color: COLOR.pick }], top: 10 },
        { title: 'Kiện đã đóng của từng nhân viên', kind: 'bar', table: 'nhan-vien', label: 0, series: [{ column: 4, color: COLOR.pack }], top: 10 },
      ];
  }
}

const BUILDERS: Record<ReportSectionId, { slug: string; title: string; build: (data: ReportData) => ReportTable[] }> = {
  channels: { slug: '01-kenh-ban', title: 'Kênh bán', build: channels },
  handling: { slug: '02-xu-ly-don', title: 'Hiệu suất xử lý đơn', build: handling },
  shipping: { slug: '03-van-chuyen', title: 'Vận chuyển', build: shipping },
  packaging: { slug: '04-chi-phi-bao-bi', title: 'Chi phí bao bì', build: packaging },
  warehouse: { slug: '05-hieu-qua-kho', title: 'Hiệu quả kho', build: warehouse },
};

export function reportSections(data: ReportData, ids: readonly ReportSectionId[], withCharts = true): ReportSection[] {
  return REPORT_SECTIONS.filter((id) => ids.includes(id)).map((id) => {
    const tables = BUILDERS[id].build(data);
    return { id, slug: BUILDERS[id].slug, title: BUILDERS[id].title, tables, charts: withCharts ? chartsOf(id, tables) : [] };
  });
}

/** Chữ hiện trong PDF: số kiểu Việt Nam, chưa có dữ liệu ghi "Chưa có". */
export function cellText({ kind, value, empty }: Cell): string {
  if (value === null) return empty ?? MISSING;
  if (typeof value === 'string') return value;
  if (kind === 'rate') return `${(value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
  return value.toLocaleString('vi-VN', { maximumFractionDigits: kind === 'decimal' ? 1 : 0 });
}
