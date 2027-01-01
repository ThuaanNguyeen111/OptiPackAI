import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { UserRole } from '../../../common/enums/user-role.enum';
import { chartData, niceMax } from './report-charts';
import { toCsv, toCsvFiles, toPdf, toXlsx, type ReportHeading } from './report-files';
import { groupTrend, reportSections, REPORT_SECTIONS, cellText, withoutColumn, type Cell, type ReportData, type ReportTable } from './report-tables';

const person = (name: string, units: number, pickDays: number, parcels: number, packDays: number, role = UserRole.WAREHOUSE_STAFF): Record<string, unknown> => ({ id: name, name, role, units, pickGroups: 1, pickMinutes: null, pickDays, parcels, packGroups: 1, packMinutes: null, packDays });
/** Một cửa hàng đang chạy: nhiều vật liệu, nhiều ngày, đủ để PDF phải sang trang. */
const DATA = {
  orders: { total: { ordersReceived: 62, progress: { packed: 40, shipped: 33, delivered: 23 } } },
  previous: null,
  summary: {
    range: { platform: null }, express: { total: 5, onTime: 3, late: 1, pending: 1 },
    delivery: { shipmentsCreated: 40, shipmentsDelivered: 33, firstAttemptSuccessRate: 0.9123, avgDeliveryHours: 28.44, returnedToWarehouse: 2 },
    costs: { ordersPacked: 40, ordersShipped: 33, packagingCostVnd: 312_400, packagingCostPerOrderVnd: 7_810, shippingCostVnd: 990_000, shippingCostPerOrderVnd: 30_000 },
  },
  operations: {
    backlog: { days: [{ date: '2026-12-31', toPack: 9, toShip: 2, delivering: 7 }], ordersWithoutTime: 0, toPack: { total: 9, stuck: 4, stuckAfterDays: 3, oldestDays: 11, steps: { approve: 3, pick: 5, pack: 1, shortage: 0 } } },
    completion: { orders: 23, placedToPacked: 312, packedToShipped: 95, shippedToDelivered: 1706 },
    materials: Array.from({ length: 14 }, (_, i) => ({ code: `BOX-${String(i)}`, name: i === 3 ? 'Thùng carton 3 lớp cỡ lớn dành cho hàng cồng kềnh, in một mặt' : `Thùng số ${String(i)}`, kind: i === 13 ? 'bag' : 'box', used: 10 + i, fresh: 8, reused: 2 + i, costVnd: i === 13 ? null : 24_000 * i, savedVnd: 1_000 * i })),
    staff: [
      // Trung bình mỗi ngày: 24 · 20,04 · 19,96 (hai người này cùng hiện "20") · quản trị 30
      person('Nguyễn Thị Hoàng Anh', 120, 5, 30, 4), person('Bình', 501, 25, 0, 0), person('Chi', 499, 25, 6, 1), person('Quản trị kho', 60, 2, 4, 1, UserRole.ADMIN),
      { ...person('', 4, 1, 0, 0), id: '', name: null },
    ],
    pickMinutes: 6.25, packMinutes: 11.5,
    packing: { parcels: 30, groups: 28, orders: 29, scanRate: 0.95, sealPhotoRate: null, plans: 30, followed: 24, adjusted: 5, rejected: 1, suggestions: ['câu 1', 'câu 2', 'Xem lại cài đặt lót đáy.'], suggestionItems: [
      { type: 'sku', code: 'AO-1', reason: 'BOX_TOO_TIGHT', count: 2 }, { type: 'sku', code: 'AO-1', reason: 'BOX_TOO_LOOSE', count: 3 }, { type: 'settings', code: null, reason: 'LA', count: 1 },
    ] },
    issues: { damaged: 1, missing: 2, wrongItem: 0 },
    trend: Array.from({ length: 31 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, orders: i % 4, costVnd: (i % 4) * 7_810, parcels: i % 4, units: i % 5 })),
    byCategory: [
      { category: 't_shirt', orders: 20, parcels: 20, packagingCostVnd: 60_000, avgPerOrderVnd: 3_000, mailerRate: 0.6 },
      { category: 'jacket', orders: 12, parcels: 14, packagingCostVnd: 84_000, avgPerOrderVnd: 7_000, mailerRate: 0 },
      { category: 'unknown', orders: 1, parcels: 1, packagingCostVnd: 5_000, avgPerOrderVnd: 5_000, mailerRate: 0 },
    ],
    shipping: {
      byCarrier: [
        { code: 'ghn', name: 'GHN', shipments: 30, feeVnd: 690_000, delivered: 25, firstAttempts: 23, avgDeliveryHours: 30.2 },
        { code: 'ahamove', name: 'Ahamove', shipments: 10, feeVnd: 300_000, delivered: 8, firstAttempts: 8, avgDeliveryHours: 1.4 },
      ],
      trend: Array.from({ length: 31 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, shipments: i % 3, orders: i % 3, feeVnd: (i % 3) * 23_000, delivered: 1 })),
    },
  },
} as unknown as ReportData;
const HEADING: ReportHeading = {
  store: 'Cửa hàng thử', address: '12 Đường số 1', days: 'Từ 01/12/2026 đến 31/12/2026', against: '31 ngày trước: 31/10/2026 đến 30/11/2026', platform: 'Tất cả sàn',
  createdAt: '17:30 ngày 31/12/2026', createdBy: 'Thuận', logo: readFileSync(join(__dirname, '../../../../assets/logo/logo-icon-64.png')),
};
/** Khoảng trước: cùng số, riêng thời gian, phí, tỷ lệ khác đi để có chênh lệch. */
const WITH_PREVIOUS: ReportData = {
  ...DATA,
  previous: {
    ...DATA, name: '31 ngày trước',
    summary: { ...DATA.summary, delivery: { ...DATA.summary.delivery, firstAttemptSuccessRate: 0.95, shipmentsCreated: 33 }, express: { ...DATA.summary.express, onTime: 0, late: 0 } },
    operations: { ...DATA.operations, completion: { ...DATA.operations.completion, placedToPacked: 191 } as never },
  },
};

const textCell = (value: string): Cell => ({ kind: 'text', value });
const words = (table: ReportTable | undefined): string[][] => (table?.rows ?? []).map((r) => r.map(cellText));

describe('file báo cáo', () => {
  const sections = reportSections(DATA, REPORT_SECTIONS);
  const all = sections.flatMap((s) => s.tables);
  const table = (slug: string, data: ReportData = DATA): ReportTable | undefined => reportSections(data, REPORT_SECTIONS).flatMap((s) => s.tables).find((t) => t.slug === slug);

  it('Tóm tắt luôn có và đứng đầu; chỉ lấy mục được chọn, theo thứ tự trên màn hình', () => {
    expect(reportSections(DATA, ['warehouse', 'handling']).map((s) => s.id)).toEqual(['summary', 'handling', 'warehouse']);
    expect(sections.map((s) => s.title)).toEqual(['Tóm tắt', 'Xử lý đơn', 'Vận chuyển', 'Chi phí bao bì', 'Năng suất kho']);
  });

  it('khoảng không có vận đơn, kiện, đơn hỏa tốc thì ghi một câu, không kẻ bảng toàn số 0', () => {
    const { summary, operations } = DATA;
    const empty: ReportData = {
      ...DATA,
      summary: { ...summary, express: { ...summary.express, total: 0, onTime: 0, late: 0, pending: 0 } },
      operations: {
        ...operations,
        trend: operations.trend.map((d) => ({ ...d, orders: 0, costVnd: 0 })),
        shipping: { ...operations.shipping, trend: operations.shipping.trend.map((d) => ({ ...d, shipments: 0, feeVnd: 0 })) },
        packing: { ...operations.packing, plans: 0, followed: 0, adjusted: 0, rejected: 0 },
      },
    };
    for (const slug of ['phi-theo-ngay', 'theo-ngay', 'don-hoa-toc', 'lam-theo-goi-y']) {
      const found = table(slug, empty);
      expect(found?.rows).toEqual([]);
      expect(found?.none).toBeTruthy();
      expect(found?.total).toBeUndefined();
    }
  });

  it('đơn trong vận đơn đã hủy hết thì vẫn ghi phí hãng thu', () => {
    const fee = DATA.summary.costs.shippingCostVnd;
    const data: ReportData = { ...DATA, summary: { ...DATA.summary, costs: { ...DATA.summary.costs, ordersShipped: 0 } } };
    expect(table('van-don-va-phi', data)?.rows.find((r) => r[0]?.value === 'Tổng phí hãng thu (₫)')?.[1]?.value).toBe(fee);
  });

  it('số thiếu ghi "Chưa có", "Chưa tính", không phải 0', () => {
    expect(words(table('ket-qua-dong-goi'))).toContainEqual(['Kiện có ảnh niêm phong', 'Chưa có']);
    expect(words(table('theo-loai')).at(-1)).toEqual(['Thùng số 13', 'BOX-13', 'Túi zip', '23', '8', '15', 'Chưa tính', '']);
  });

  it('một hãng ghi hoa thường khác nhau là một dòng, không có dòng tổng lặp lại', () => {
    const [ghn] = DATA.operations.shipping.byCarrier;
    const byCarrier = [{ ...ghn, code: 'ghn' }, { ...ghn, code: 'GHN' }];
    const one = table('theo-hang', { ...DATA, operations: { ...DATA.operations, shipping: { ...DATA.operations.shipping, byCarrier: byCarrier as never } } });
    expect(words(one)).toEqual([['GHN', '60', '1.380.000', '23.000', '50', '92%', '30,2']]);
    expect(one?.total).toBeUndefined();
  });

  it('tỷ lệ đơn đã giao tính trên đơn nhận; tổng thời gian bằng ba chặng cộng lại', () => {
    expect(words(table('don-di-toi-dau')).at(-1)).toEqual(['Đã giao', '23', '37,1%']);
    const hours = (table('thoi-gian-xu-ly')?.rows ?? []).map((r) => r[1]?.value as number);
    expect(hours[3]).toBeCloseTo((hours[0] ?? 0) + (hours[1] ?? 0) + (hours[2] ?? 0), 9);
  });

  it('khoảng dài: tiền bao bì gộp theo tuần (từ thứ Hai) hoặc theo tháng, tổng không đổi', () => {
    const trend = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-07'].map((date) => ({ date, orders: 1, costVnd: 1_000 }));
    expect(groupTrend(trend, 'tuan').map((g) => [g.label, g.costVnd])).toEqual([['29/11', 1_000], ['30/11 đến 01/12', 2_000], ['07/12', 1_000]]);
    expect(groupTrend(trend, 'thang').map((g) => [g.label, g.orders])).toEqual([['11/2026', 2], ['12/2026', 2]]);
  });

  it('mọi dòng có đủ số cột, có và không có khoảng trước, có và không có biểu đồ', () => {
    for (const data of [DATA, WITH_PREVIOUS]) for (const charts of [true, false]) {
      for (const t of reportSections(data, REPORT_SECTIONS, charts).flatMap((s) => s.tables)) {
        for (const row of [t.layout, ...t.rows, ...(t.total ? [t.total] : [])]) expect(row).toHaveLength(t.columns.length);
      }
    }
  });

  it('dòng tổng ghi "cộng cột" thì đúng bằng các dòng cộng lại', () => {
    for (const t of all) for (const [i, how] of Object.entries(t.totals ?? {})) {
      if (how === 'sum') expect(t.total?.[Number(i)]?.value).toBe(t.rows.reduce((n, r) => n + Number(r[Number(i)]?.value ?? 0), 0));
    }
  });

  describe('xếp hạng nhân viên', () => {
    it('hai người hiện cùng một số thì cùng hạng, người sau nhảy hạng; quản trị đứng cuối, không có hạng', () => {
      const extra = { ...DATA, operations: { ...DATA.operations, staff: [...DATA.operations.staff, person('Dung', 10, 1, 0, 0)] as never } };
      expect(words(table('lay-hang', extra)).map((r) => [r[0], r[1], r[2]])).toEqual([
        ['1', 'Nguyễn Thị Hoàng Anh', '24'], ['2', 'Bình', '20'], ['2', 'Chi', '20'], ['4', 'Dung', '10'], ['', 'Quản trị kho (Quản trị)', '30'],
      ]);
    });

    it('phần không rõ người làm không tính vào; dòng cuối tên "Cả kho": trung bình là tổng chia tổng ngày', () => {
      const total = table('lay-hang')?.total?.map(cellText);
      expect(total).toEqual(['', 'Cả kho', '20,7', '', '1.180', '57', '']); // 1.180 món trong 57 ngày làm
    });

    it('chênh lệch so với trung bình trừ theo số đang hiện', () => {
      expect(words(table('lay-hang')).map((r) => r[6])).toEqual(['hơn 3,3', 'kém 0,7', 'kém 0,7', 'hơn 9,3']);
    });
  });

  describe('so với khoảng trước', () => {
    const row = (slug: string, name: string): string[] | undefined => words(table(slug, WITH_PREVIOUS)).find((r) => r[0] === name);

    it('có thêm hai cột; chênh lệch trừ hai số đang hiện và dùng đúng từ', () => {
      expect(table('chi-so-chinh', WITH_PREVIOUS)?.columns).toEqual(['Chỉ số', 'Đang xem', '31 ngày trước', 'Chênh lệch']);
      expect(row('thoi-gian-xu-ly', 'Đặt đến đóng xong (giờ)')).toEqual(['Đặt đến đóng xong (giờ)', '5,2', '3,2', 'lâu hơn 2 giờ']);
      expect(row('van-don-va-phi', 'Phí mỗi vận đơn (₫)')).toEqual(['Phí mỗi vận đơn (₫)', '24.750', '30.000', 'rẻ hơn 5.250 ₫']);
      expect(row('van-don-va-phi', 'Giao thành công lần đầu')).toEqual(['Giao thành công lần đầu', '91,2%', '95%', 'thấp hơn 3,8 điểm %']);
      expect(row('tong-hop', 'Số đơn đã đóng')?.[3]).toBe('không đổi');
    });

    it('một bên chưa có số thì ghi "Không so được"', () => {
      expect(row('thoi-gian-xu-ly', 'Hỏa tốc đúng hẹn')).toEqual(['Hỏa tốc đúng hẹn', '75%', 'Chưa có', 'Không so được']);
    });

    it('không có khoảng trước thì chỉ còn hai cột', () => {
      for (const slug of ['chi-so-chinh', 'thoi-gian-xu-ly', 'van-don-va-phi', 'tong-hop', 'ket-qua-dong-goi']) expect(table(slug)?.columns).toEqual(['Chỉ số', 'Đang xem']);
    });
  });

  it('mã cần xem lại: cùng mã, cùng vấn đề thì cộng số lần; lời khác để ở ghi chú', () => {
    expect(words(table('ma-can-xem-lai'))).toEqual([['AO-1', 'Đo lại kích thước', '5']]);
    expect(table('ma-can-xem-lai')?.note).toBe('Xem lại cài đặt lót đáy.');
  });

  it('bỏ một cột thì công thức và thanh trỏ lại đúng cột', () => {
    const t = all.find((x) => x.slug === 'theo-loai');
    if (!t) throw new Error('thiếu bảng');
    const cut = withoutColumn(t, 1);
    expect([cut.columns[1], cut.bar?.column, cut.bar?.of, Object.keys(cut.totals ?? {})]).toEqual(['Loại', 6, 5, ['2', '3', '4', '5']]);
    expect(cut.layout.reduce((a, b) => a + b)).toBe(t.layout.reduce((a, b) => a + b));
  });

  it('CSV: bọc dấu phẩy, chặn ô bị hiểu thành công thức, số viết trần', () => {
    const csv = toCsv({ slug: 'x', title: 'x', layout: [1, 1, 1], columns: ['Tên', 'Tiền', 'Tỷ lệ'], rows: [[textCell('=1+1, "a"'), { kind: 'vnd', value: 1_234_567 }, { kind: 'rate', value: 0.33333 }]] });
    expect(csv).toBe('\uFEFFTên,Tiền,Tỷ lệ\r\n"\'=1+1, ""a""",1234567,0.333\r\n');
  });

  it('CSV: mỗi bảng một file trong zip, cột vẽ thanh không ghi ra', async () => {
    const zip = await JSZip.loadAsync((await toCsvFiles(sections)).body);
    expect(Object.keys(zip.files)).toHaveLength(all.length);
    expect((await zip.file('04-chi-phi-bao-bi_theo-loai.csv')?.async('string'))?.split('\r\n')[0]).toBe('\uFEFFVật liệu,Mã,Loại,Đã dùng,Mới,Tái sử dụng,Thành tiền (₫)');
  });

  it('biểu đồ lấy đúng số của bảng; dưới hai dòng hoặc toàn số 0 thì không vẽ', () => {
    const drawn = sections.flatMap((s) => s.charts.map((chart) => ({ chart, tables: s.tables, data: chartData(chart, s.tables) })));
    expect(drawn.map((d) => d.chart.title)).toEqual(['Phí vận chuyển theo ngày tạo vận đơn', 'Tiền bao bì theo ngày đóng xong']);
    for (const { chart, tables, data } of drawn) {
      const rows = tables.find((t) => t.slug === chart.table)?.rows ?? [];
      expect(rows.length).toBeGreaterThan(1);
      expect(data?.values).toEqual(rows.map((r) => r[chart.column]?.value ?? 0));
      expect(rows[0]?.[chart.column]?.kind).not.toBe('text');
    }
    const chart = { title: 'x', table: 't', label: 0, column: 1, color: '#000000' };
    const with_ = (...values: (number | null)[]): ReportTable[] => [{ slug: 't', title: 't', layout: [1, 1], columns: ['a', 'b'], rows: values.map((value) => [textCell('a'), { kind: 'count', value }]) }];
    expect(chartData(chart, with_(5))).toBeNull();
    expect(chartData(chart, with_(0, null))).toBeNull();
    expect(chartData(chart, with_(0, 5))?.values).toEqual([0, 5]);
  });

  it('đỉnh trục tròn số và không thấp hơn số lớn nhất', () => {
    expect([23.43, 46, 80, 1.15, 624].map(niceMax)).toEqual([24, 80, 80, 1.2, 800].map((n) => expect.closeTo(n, 6) as number));
  });

  describe('Excel', () => {
    const open = async (data: ReportData, heading: ReportHeading = HEADING, charts = true): Promise<{ zip: JSZip; book: ExcelJS.Workbook }> => {
      const body = await toXlsx(reportSections(data, REPORT_SECTIONS, charts), heading);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(body as never);
      return { zip: await JSZip.loadAsync(body), book };
    };
    const files = (zip: JSZip, shape: RegExp): string[] => Object.keys(zip.files).filter((f) => shape.test(f));

    it('biểu đồ trỏ đúng ô trong bảng; không kèm biểu đồ thì file không có biểu đồ', async () => {
      const { zip, book } = await open(DATA);
      expect(files(zip, /charts\/chart\d+\.xml$/)).toHaveLength(2);
      const first = (await zip.file('xl/charts/chart1.xml')?.async('string')) ?? '';
      const [, column, from, to] = /<c:val>.*?'Vận chuyển'!\$([A-Z])\$(\d+):\$[A-Z]\$(\d+)<\/c:f>/.exec(first) ?? [];
      const sheet = book.getWorksheet('Vận chuyển');
      const cells = Array.from({ length: Number(to) - Number(from) + 1 }, (_, i) => sheet?.getCell(`${column ?? ''}${String(Number(from) + i)}`).value);
      expect(cells).toEqual(DATA.operations.shipping.trend.map((d) => d.feeVnd));
      const plain = await open(DATA, HEADING, false);
      expect(files(plain.zip, /charts\//)).toEqual([]);
    });

    it('chênh lệch là công thức trừ hai ô bên trái; dòng tổng là công thức cộng', async () => {
      const { book } = await open(WITH_PREVIOUS);
      const formulas: string[] = [];
      book.getWorksheet('Vận chuyển')?.eachRow((r) => { r.eachCell((c) => { if (c.formula) formulas.push(c.formula); }); });
      expect(formulas).toEqual(expect.arrayContaining(['(B7-C7)', '100*(B9-C9)']));
      expect(formulas.some((f) => f.startsWith('SUM('))).toBe(true);
    });

    it('chỗ ký không bao giờ sang trang một mình: dòng ngay trên khối ký không có ngắt trang', async () => {
      for (const data of [DATA, WITH_PREVIOUS]) {
        const sheet = (await open(data)).book.getWorksheet('Năng suất kho');
        const signAt = Array.from({ length: sheet?.rowCount ?? 0 }, (_, i) => i + 1).find((r) => sheet?.getCell(r, 1).value === 'Người lập báo cáo') ?? 0;
        expect(signAt).toBeGreaterThan(0);
        const breaks = ((sheet as unknown as { rowBreaks?: { id: number }[] }).rowBreaks ?? []).map((b) => b.id);
        expect(breaks.filter((id) => id >= signAt - 3)).toEqual([]);
      }
    });

    it('ô đầu trang căn trái và thụt vào cho logo; thiếu tên cửa hàng, logo vẫn ghi được', async () => {
      const cell = (await open(DATA)).book.worksheets[0]?.getCell('A1');
      expect(cell?.alignment).toMatchObject({ horizontal: 'left', indent: 6 });
      expect(cell?.value).toBe('Cửa hàng thử\n12 Đường số 1');
      const bare = await open(DATA, { ...HEADING, store: null, address: null, logo: null });
      expect(bare.book.worksheets[0]?.getCell('A1').value).toBe('OptiPack AI');
      expect(files(bare.zip, /media\//)).toEqual([]);
    });
  });

  it('ghi được PDF, kể cả khi thiếu tên cửa hàng, logo, khoảng trước', async () => {
    const [full, bare] = await Promise.all([toPdf(reportSections(WITH_PREVIOUS, REPORT_SECTIONS), HEADING), toPdf(sections, { ...HEADING, store: null, address: null, logo: null, against: null })]);
    for (const pdf of [full, bare]) expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    if (process.env.OUT) { writeFileSync(`${process.env.OUT}/r.pdf`, full); writeFileSync(`${process.env.OUT}/r.xlsx`, await toXlsx(reportSections(WITH_PREVIOUS, REPORT_SECTIONS), HEADING)); }
  });
});
