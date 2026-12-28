import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import PDFDocument from 'pdfkit';
import { addXlsxCharts, chartData, niceMax, XLSX_CHART, type ChartData, type PlacedChart, type SheetCharts } from './report-charts';
import { cellText, type Cell, type CellKind, type ReportSection, type ReportTable } from './report-tables';

/** 26/12/2026 — Ba cách ghi cùng một nội dung (`report-tables.ts`) ra file. Hàm thuần, không đụng DB. */

export interface ReportHeading {
  /** "Từ 20/12/2026 đến 26/12/2026, tất cả sàn" */
  scope: string;
  /** "17:30 ngày 26/12/2026" */
  createdAt: string;
}

const TITLE = 'Báo cáo cửa hàng';

// ------------------------------------------------------------ Excel

const NUMBER_FORMAT: Record<Exclude<CellKind, 'text'>, string> = { count: '#,##0', vnd: '#,##0', rate: '0.0%', decimal: '#,##0.0' };

const FACE = { name: 'Calibri', family: 2, size: 11 } as const;

export async function toXlsx(sections: readonly ReportSection[], heading: ReportHeading): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = 'OptiPack AI';
  const placed: SheetCharts[] = [];
  for (const section of sections) {
    const sheet = book.addWorksheet(section.title, { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    sheet.addRow([`${TITLE}: ${section.title}`]).font = { ...FACE, bold: true, size: 14 };
    sheet.addRow([heading.scope]);
    sheet.addRow([`Tạo lúc ${heading.createdAt}`]);
    // Biểu đồ đứng trước bảng: chừa sẵn chỗ, đặt vào sau khi biết dòng và độ rộng cột.
    const charts = section.charts.map((c) => chartData(c, section.tables)).filter((c) => c !== null);
    const chartRow = sheet.rowCount + 1;
    if (charts.length > 0) for (let i = 0; i < XLSX_CHART.rows + 1; i += 1) sheet.addRow([]);
    const firstRow = new Map<string, number>();
    const widths: number[] = [];
    const notes: { row: ExcelJS.Row; length: number }[] = [];
    for (const table of section.tables) {
      sheet.addRow([]);
      sheet.addRow([table.title]).font = { ...FACE, bold: true, size: 12 };
      const head = sheet.addRow(table.columns);
      head.font = { ...FACE, bold: true };
      head.eachCell((cell, i) => {
        cell.border = { bottom: { style: 'thin' } };
        cell.alignment = { wrapText: true, vertical: 'bottom', horizontal: isNumeric(table, i - 1) ? 'right' : 'left' };
        widths[i - 1] = Math.max(widths[i - 1] ?? 10, Math.min(24, table.columns[i - 1]?.length ?? 0) + 2);
      });
      const write = (cells: readonly Cell[], bold: boolean): void => {
        const row = sheet.addRow(cells.map((c) => c.value ?? cellText(c)));
        cells.forEach((c, i) => {
          const cell = row.getCell(i + 1);
          if (c.kind !== 'text') {
            cell.alignment = { horizontal: 'right' };
            if (c.value !== null) cell.numFmt = NUMBER_FORMAT[c.kind];
          }
          if (bold) cell.font = { ...FACE, bold: true };
          widths[i] = Math.max(widths[i] ?? 10, Math.min(44, cellText(c).length + 2));
        });
        if (bold) row.eachCell((cell) => { cell.border = { top: { style: 'thin' } }; });
      };
      firstRow.set(table.slug, sheet.rowCount + 1);
      table.rows.forEach((row) => { write(row, false); });
      if (table.total) write(table.total, true);
      if (table.note) notes.push({ row: sheet.addRow([table.note]), length: table.note.length });
    }
    widths.forEach((width, i) => { sheet.getColumn(i + 1).width = width; });
    // Ghi chú dài: gộp ngang hết bảng rộng nhất rồi tự xuống dòng (Excel không tự tính chiều cao ô gộp).
    const across = widths.reduce((a, b) => a + b, 0);
    for (const { row, length } of notes) {
      sheet.mergeCells(row.number, 1, row.number, widths.length);
      row.getCell(1).font = { ...FACE, italic: true, color: { argb: 'FF5B6B70' } };
      row.getCell(1).alignment = { wrapText: true, vertical: 'top' };
      row.height = 15 * Math.ceil((length * 1.1) / across);
    }
    placed.push({
      sheetName: section.title,
      charts: charts.map((data, i): PlacedChart => ({ data, firstRow: firstRow.get(data.chart.table) ?? 1, at: { ...columnAt(widths, i * (XLSX_CHART.width + XLSX_CHART.gap)), row: chartRow } })),
    });
  }
  return addXlsxCharts(Buffer.from(await book.xlsx.writeBuffer()), placed);
}

/** Vị trí ngang (điểm ảnh) rơi vào cột nào. Độ rộng Excel n ký tự = 7n + 5 điểm ảnh; cột ngoài bảng rộng mặc định 64. */
function columnAt(widths: readonly number[], x: number): { column: number; offset: number } {
  let column = 0;
  let left = x;
  for (;;) {
    const width = widths[column] === undefined ? 64 : Math.floor((widths[column] ?? 0) * 7 + 5);
    if (left < width) return { column, offset: left };
    left -= width;
    column += 1;
  }
}

function isNumeric(table: ReportTable, column: number): boolean {
  const cell = table.rows[0]?.[column] ?? table.total?.[column];
  return cell !== undefined && cell.kind !== 'text';
}

// ------------------------------------------------------------ CSV

/** Bảng thô: số viết trần (tỷ lệ 0 đến 1), có BOM để Excel đọc đúng dấu. */
export function toCsv(table: ReportTable): string {
  const quote = (value: string): string => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const field = (cell: Cell): string => {
    const { kind, value } = cell;
    if (value === null) return cellText(cell);
    if (typeof value === 'number') return kind === 'rate' ? String(Math.round(value * 10_000) / 10_000) : String(value);
    // Ô chữ mở đầu bằng = + - @ bị Excel hiểu là công thức.
    return quote(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
  };
  const lines = [table.columns.map(quote), ...table.rows.map((r) => r.map(field)), ...(table.total ? [table.total.map(field)] : [])];
  return `\uFEFF${lines.map((l) => l.join(',')).join('\r\n')}\r\n`;
}

/** Mỗi bảng một file. Chỉ một bảng thì trả thẳng file CSV, nhiều bảng thì nén zip. */
export async function toCsvFiles(sections: readonly ReportSection[]): Promise<{ extension: 'csv' | 'zip'; body: Buffer }> {
  const files = sections.flatMap((s) => s.tables.map((t) => ({ name: `${s.slug}_${t.slug}.csv`, body: toCsv(t) })));
  const only = files.length === 1 ? files[0] : undefined;
  if (only) return { extension: 'csv', body: Buffer.from(only.body, 'utf8') };
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.body);
  return { extension: 'zip', body: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) };
}

// ------------------------------------------------------------ PDF

const FONT = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const FONT_BOLD = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');
const INK = '#14282d';
const MUTED = '#5b6b70';
const RULE = '#c9d5d1';
const MARGIN = 40;
const FOOTER = 34;
const GAP = 24;
const SIZE = 8;

export async function toPdf(sections: readonly ReportSection[], heading: ReportHeading): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 0 }, bufferPages: true, info: { Title: `${TITLE}. ${heading.scope}` } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => { resolve(Buffer.concat(chunks)); });
    doc.on('error', reject);
  });
  doc.registerFont('vn', FONT);
  doc.registerFont('vn-bold', FONT_BOLD);
  const width = doc.page.width - MARGIN * 2;
  const bottom = doc.page.height - MARGIN - FOOTER;
  const write = (value: string, x: number, y: number, w: number, o: { bold?: boolean; size?: number; color?: string; align?: 'left' | 'right' } = {}): number => {
    doc.font(o.bold ? 'vn-bold' : 'vn').fontSize(o.size ?? SIZE).fillColor(o.color ?? INK);
    doc.text(value, x, y, { width: w, align: o.align ?? 'left', lineGap: 1 });
    return doc.y;
  };
  const heightOf = (value: string, w: number, bold = false, size = SIZE): number => doc.font(bold ? 'vn-bold' : 'vn').fontSize(size).heightOfString(value, { width: w, lineGap: 1 });
  const line = (x: number, y: number, w: number, color: string, thick = 0.5): void => {
    doc.moveTo(x, y).lineTo(x + w, y).lineWidth(thick).strokeColor(color).stroke();
  };

  /** Cột đủ rộng cho chữ dài nhất không ngắt; còn thừa thì chia thêm, thiếu thì thu cột rộng nhất. */
  const columnWidths = (table: ReportTable, w: number): number[] => {
    const all = [...table.rows, ...(table.total ? [table.total] : [])];
    const need = table.columns.map((name, i) => {
      doc.font('vn').fontSize(SIZE);
      const words = Math.max(...name.split(' ').map((word) => doc.widthOfString(word)));
      doc.font('vn-bold');
      return Math.max(words, ...all.map((row) => doc.widthOfString(row[i] ? cellText(row[i]) : ''))) + 10;
    });
    let total = need.reduce((a, b) => a + b, 0);
    while (total > w + 0.5) {
      const widest = need.indexOf(Math.max(...need));
      const cut = Math.min(8, total - w);
      need[widest] = (need[widest] ?? 0) - cut;
      total -= cut;
    }
    return need.map((n) => n + (w - total) / need.length);
  };

  const drawTable = (table: ReportTable, x: number, top: number, w: number): number => {
    const columns = columnWidths(table, w);
    const left = columns.map((_, i) => x + columns.slice(0, i).reduce((a, b) => a + b, 0));
    const place = (values: string[], y: number, o: { bold?: boolean; color?: string }): number => {
      const h = Math.max(...values.map((v, i) => heightOf(v, (columns[i] ?? 0) - 6, o.bold)));
      values.forEach((v, i) => {
        const right = isNumeric(table, i);
        write(v, (left[i] ?? 0) + (right ? 6 : 0), y, (columns[i] ?? 0) - 6, { ...o, align: right ? 'right' : 'left' });
      });
      return h;
    };
    const header = (y: number): number => {
      const h = place(table.columns, y, { color: MUTED });
      line(x, y + h + 4, w, INK, 0.8);
      return y + h + 8;
    };
    let y = write(table.title, x, top, w, { bold: true, size: 9.5 }) + 6;
    y = header(y);
    const row = (cells: readonly Cell[], bold: boolean): void => {
      const values = cells.map(cellText);
      const h = Math.max(...values.map((v, i) => heightOf(v, (columns[i] ?? 0) - 6, bold)));
      if (y + h + 6 > bottom) {
        doc.addPage();
        y = header(MARGIN);
      }
      place(values, y, { bold });
      y += h + 4;
      line(x, y, w, RULE);
      y += 4;
    };
    if (table.rows.length === 0) y = write('Chưa có dữ liệu trong khoảng ngày này', x, y, w, { color: MUTED }) + 6;
    table.rows.forEach((r) => { row(r, false); });
    if (table.total) row(table.total, true);
    if (table.note) {
      if (y + heightOf(table.note, w, false, 7) > bottom) {
        doc.addPage();
        y = MARGIN;
      }
      y = write(table.note, x, y + 2, w, { size: 7, color: MUTED });
    }
    return y;
  };
  /** Chiều cao ước lượng để bảng ngắn không bị chẻ đôi; bảng dài thì chỉ cần vừa đầu bảng và vài dòng. */
  const roomFor = (table: ReportTable, w: number): number =>
    52 + Math.min(12, table.rows.length + (table.total ? 1 : 0)) * 19 + (table.note && table.rows.length <= 12 ? heightOf(table.note, w, false, 7) : 0);

  const number = (value: number): string => value.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  const PLOT = 104;
  const barThick = (data: ChartData): number => (data.series.length > 1 ? 7 : 9);
  const barRow = (data: ChartData): number => data.series.length * (barThick(data) + 1) + 7;
  const chartHeight = (data: ChartData): number =>
    16 + (data.series.length > 1 ? 13 : 0) + (data.chart.kind === 'bar' ? data.labels.length * barRow(data) : PLOT + 24);

  /** Hình vẽ bằng nét, phóng to không vỡ. Thanh và cột luôn bắt đầu từ 0. */
  const drawChart = (data: ChartData, x: number, top: number, w: number): void => {
    const { chart, series, labels } = data;
    const max = Math.max(...series.flatMap((s) => s.values));
    const scale = chart.kind === 'bar' || !data.money ? null : max >= 1e6 ? { by: 1e6, name: 'triệu ₫' } : max >= 1e3 ? { by: 1e3, name: 'nghìn ₫' } : null;
    const unit = scale?.name ?? (data.money ? '₫' : '');
    write(chart.title, x, top, w - 50, { bold: true, size: 9 });
    write(unit, x + w - 50, top + 1, 50, { size: 7, color: MUTED, align: 'right' });
    let y = top + 16;
    if (series.length > 1) {
      let left = x;
      for (const s of series) {
        doc.rect(left, y + 1, 7, 7).fill(s.color);
        write(s.name, left + 11, y, 140, { size: 7 });
        left += doc.widthOfString(s.name) + 26;
      }
      y += 13;
    }
    if (chart.kind === 'bar') {
      const name = Math.min(w * 0.4, Math.max(...labels.map((l) => doc.font('vn').fontSize(7.5).widthOfString(l))) + 8);
      const value = Math.max(...series.flatMap((s) => s.values).map((v) => doc.font('vn-bold').fontSize(7.5).widthOfString(number(v)))) + 6;
      const room = w - name - value;
      const [thick, tall] = [barThick(data), barRow(data)];
      labels.forEach((label, i) => {
        const at = y + i * tall;
        doc.font('vn').fontSize(7.5).fillColor(INK).text(label, x, at + (series.length * (thick + 1) - 9) / 2, { width: name - 6, height: 9, ellipsis: true, lineBreak: false });
        series.forEach((s, k) => {
          const length = ((s.values[i] ?? 0) / max) * room;
          const barTop = at + k * (thick + 1);
          if (length > 0) doc.rect(x + name, barTop, Math.max(length, 0.75), thick).fill(s.color);
          write(number(s.values[i] ?? 0), x + name + length + 4, barTop + (thick - 8) / 2, value, { size: 7.5, bold: true });
        });
      });
      return;
    }
    const by = scale?.by ?? 1;
    const limit = niceMax(max / by);
    const axis = 26;
    const plot = w - axis;
    y += 8;
    for (let i = 0; i <= 4; i += 1) {
      const at = y + PLOT - (PLOT * i) / 4;
      line(x + axis, at, plot, i === 0 ? INK : RULE);
      write(number((limit * i) / 4), x, at - 4.5, axis - 5, { size: 6.5, color: MUTED, align: 'right' });
    }
    const slot = plot / labels.length;
    const group = Math.min(slot * 0.72, 26);
    const each = Math.ceil(labels.length / Math.max(1, Math.floor(plot / 32)));
    labels.forEach((label, i) => {
      const middle = x + axis + slot * (i + 0.5);
      series.forEach((s, k) => {
        const tall = ((s.values[i] ?? 0) / by / limit) * PLOT;
        if (tall > 0) doc.rect(middle - group / 2 + (k * group) / series.length, y + PLOT - tall, group / series.length, tall).fill(s.color);
      });
      if (i % each === 0) doc.font('vn').fontSize(6.5).fillColor(MUTED).text(label, middle - 20, y + PLOT + 4, { width: 40, align: 'center', lineBreak: false });
    });
  };

  write(TITLE, MARGIN, MARGIN, width * 0.62, { bold: true, size: 16 });
  const underTitle = write(heading.scope, MARGIN, doc.y + 2, width * 0.62, { size: 9.5 });
  write(`Tạo lúc ${heading.createdAt}\nĐơn vị tiền: ₫`, MARGIN + width * 0.62, MARGIN + 4, width * 0.38, { color: MUTED, align: 'right' });
  line(MARGIN, underTitle + 8, width, INK, 1.2);
  let y = underTitle + 22;

  for (const section of sections) {
    const first = section.tables[0];
    const charts = section.charts.map((c) => chartData(c, section.tables)).filter((c) => c !== null);
    const chartRoom = charts.length > 0 ? Math.max(...charts.map(chartHeight)) + 16 : 0;
    // Có biểu đồ thì tên mục đi cùng biểu đồ, bảng được sang trang; không có thì đi cùng bảng đầu.
    if (first && y + 24 + (chartRoom || roomFor(first, first.narrow ? (width - GAP) / 2 : width)) > bottom) {
      doc.addPage();
      y = MARGIN;
    }
    y = write(section.title, MARGIN, y, width, { bold: true, size: 12.5 }) + 8;
    if (charts.length > 0) {
      const w = charts.length > 1 ? (width - GAP) / 2 : width;
      charts.forEach((c, i) => { drawChart(c, MARGIN + i * (w + GAP), y, w); });
      y += chartRoom;
    }
    for (let i = 0; i < section.tables.length; i += 1) {
      const table = section.tables[i];
      if (!table) continue;
      const next = section.tables[i + 1];
      const pair = table.narrow === true && next?.narrow === true;
      const w = pair || table.narrow ? (width - GAP) / 2 : width;
      if (y > MARGIN && y + Math.max(roomFor(table, w), pair ? roomFor(next, w) : 0) > bottom) {
        doc.addPage();
        y = MARGIN;
      }
      const end = drawTable(table, MARGIN, y, w);
      if (pair) i += 1;
      y = Math.max(end, pair ? drawTable(next, MARGIN + w + GAP, y, w) : 0) + 18;
    }
    y += 6;
  }

  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i += 1) {
    doc.switchToPage(pages.start + i);
    const at = doc.page.height - MARGIN - 14;
    line(MARGIN, at - 8, width, RULE);
    write('OptiPack AI', MARGIN, at, width / 2, { color: MUTED });
    write(`Trang ${String(i + 1)} trên ${String(pages.count)}`, MARGIN + width / 2, at, width / 2, { color: MUTED, align: 'right' });
  }
  doc.end();
  return done;
}
