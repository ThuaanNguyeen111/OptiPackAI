import { writeFileSync } from 'node:fs';
import { toCsv, toPdf, toXlsx } from './report-files';
import { groupTrend, reportSections, REPORT_SECTIONS, cellText, type ReportData } from './report-tables';

const platformRow = (platform: string, n: number) => ({ platform, ordersReceived: n, ordersCanceled: 2, ordersDelivered: n - 3, unitsSold: n * 2, receivedVnd: n * 412_000, revenueNetVnd: n * 380_000, ordersCounted: n - 2 });
/** Một cửa hàng đang chạy: nhiều vật liệu, nhiều ngày, đủ để PDF phải sang trang. */
const DATA = {
  orders: {
    total: {
      ordersReceived: 62, ordersCounted: 54, ordersDelivered: 41, unitsSold: 124, receivedVnd: 25_544_000, revenueNetVnd: 19_800_000, whereNow: { canceled: 8 }, progress: { packed: 40, shipped: 33, delivered: 23 },
      byPlatform: [platformRow('aurelle', 30), platformRow('chophien', 12), platformRow('lazada', 15)],
    },
  },
  summary: {
    range: { platform: null }, express: { total: 5, onTime: 3, late: 1, pending: 1 },
    delivery: { shipmentsCreated: 40, shipmentsDelivered: 33, firstAttemptSuccessRate: 0.9123, avgDeliveryHours: 28.44, returnedToWarehouse: 2 },
    costs: { ordersPacked: 40, ordersShipped: 33, packagingCostVnd: 312_400, packagingCostPerOrderVnd: 7_810, shippingCostVnd: 990_000, shippingCostPerOrderVnd: 30_000 },
  },
  operations: {
    completion: { orders: 23, placedToPacked: 312, packedToShipped: 95, shippedToDelivered: 1706 },
    materials: Array.from({ length: 14 }, (_, i) => ({ code: `BOX-${String(i)}`, name: i === 3 ? 'Thùng carton 3 lớp cỡ lớn dành cho hàng cồng kềnh, in một mặt' : `Thùng số ${String(i)}`, kind: i === 13 ? 'bag' : 'box', used: 10 + i, fresh: 8, reused: 2 + i, costVnd: i === 13 ? null : 24_000 * i, savedVnd: 1_000 * i })),
    staff: [
      { id: 'a', name: 'Nguyễn Thị Hoàng Anh', units: 120, pickGroups: 20, pickMinutes: 6.25, pickDays: 5, parcels: 30, packGroups: 28, packMinutes: 11.5, packDays: 4 },
      { id: '', name: null, units: 4, pickGroups: 1, pickMinutes: null, pickDays: 1, parcels: 0, packGroups: 0, packMinutes: null, packDays: 0 },
    ],
    pickMinutes: 6.25, packMinutes: 11.5,
    packing: { parcels: 30, groups: 28, orders: 29, scanRate: 0.95, sealPhotoRate: null, plans: 30, followed: 24, adjusted: 5, rejected: 1, suggestions: [] },
    issues: { damaged: 1, missing: 2, wrongItem: 0 },
    trend: Array.from({ length: 31 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, orders: i % 4, costVnd: (i % 4) * 7_810, parcels: i % 4, units: i % 5 })),
    shipping: { byCarrier: [], trend: [] },
  },
} as unknown as ReportData;
const HEADING = { scope: 'Từ 01/12/2026 đến 31/12/2026, tất cả sàn', createdAt: '17:30 ngày 26/12/2026' };

describe('file báo cáo', () => {
  const sections = reportSections(DATA, REPORT_SECTIONS);
  const table = (slug: string) => sections.flatMap((s) => s.tables).find((t) => t.slug === slug);

  it('chỉ lấy mục được chọn, luôn theo thứ tự trên màn hình', () => {
    expect(reportSections(DATA, ['warehouse', 'channels']).map((s) => s.id)).toEqual(['channels', 'warehouse']);
  });

  it('kênh bán: sàn chưa có đơn vẫn có dòng, tỷ lệ hủy để "Chưa có" chứ không phải 0%', () => {
    const rows = table('ket-qua')?.rows.map((r) => r.map(cellText)) ?? [];
    expect(rows.map((r) => r[0])).toEqual(['AURELLE', 'Chợ Phiên', 'Lazada', 'Tiki']);
    expect(rows[3]?.slice(1, 4)).toEqual(['0', '0', 'Chưa có']);
  });

  it('lọc một sàn: chỉ dòng của sàn đó, không có dòng tổng lặp lại', () => {
    const one = reportSections({ ...DATA, summary: { ...DATA.summary, range: { ...DATA.summary.range, platform: 'lazada' as never } } }, ['channels'])[0]?.tables[0];
    expect(one?.rows).toHaveLength(1);
    expect(one?.total).toBeUndefined();
  });

  it('tỷ lệ hoàn tất = đã giao trên đơn nhận; tổng thời gian = cộng ba chặng', () => {
    expect(table('don-di-toi-dau')?.total?.map(cellText)).toEqual(['Tỷ lệ hoàn tất đơn', '23', '37,1%']);
    expect(table('thoi-gian-hoan-thanh')?.total?.map(cellText)).toEqual(['Từ lúc đặt đến lúc giao', '35,2']);
  });

  it('khoảng dài: tiền bao bì gộp theo tuần (từ thứ Hai) hoặc theo tháng, tổng không đổi', () => {
    const trend = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-07'].map((date) => ({ date, orders: 1, costVnd: 1_000 }));
    expect(groupTrend(trend, 'tuan').map((g) => [g.label, g.costVnd])).toEqual([['29/11/2026', 1_000], ['30/11/2026 đến 01/12/2026', 2_000], ['07/12/2026', 1_000]]);
    expect(groupTrend(trend, 'thang').map((g) => [g.label, g.orders])).toEqual([['11/2026', 2], ['12/2026', 2]]);
  });

  it('mọi dòng có đủ số cột', () => {
    for (const t of sections.flatMap((s) => s.tables)) for (const row of [...t.rows, ...(t.total ? [t.total] : [])]) expect(row).toHaveLength(t.columns.length);
  });

  it('CSV: bọc dấu phẩy, chặn ô bị hiểu thành công thức, số viết trần', () => {
    const csv = toCsv({ slug: 'x', title: 'x', columns: ['Tên', 'Tiền', 'Tỷ lệ'], rows: [[{ kind: 'text', value: '=1+1, "a"' }, { kind: 'vnd', value: 1_234_567 }, { kind: 'rate', value: 0.33333 }]] });
    expect(csv).toBe('\uFEFFTên,Tiền,Tỷ lệ\r\n"\'=1+1, ""a""",1234567,0.3333\r\n');
  });

  it('ghi được Excel và PDF', async () => {
    const [xlsx, pdf] = [await toXlsx(sections, HEADING), await toPdf(sections, HEADING)];
    expect(xlsx.subarray(0, 2).toString()).toBe('PK');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    if (process.env.OUT) { writeFileSync(`${process.env.OUT}/r.pdf`, pdf); writeFileSync(`${process.env.OUT}/r.xlsx`, xlsx); }
  });
});
