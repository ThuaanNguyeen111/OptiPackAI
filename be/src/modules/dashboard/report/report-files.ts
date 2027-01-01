import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import PDFDocument from 'pdfkit';
import { addXlsxCharts, chartData, niceMax, XLSX_CHART, type ChartData, type PlacedChart, type SheetCharts } from './report-charts';
import { cellText, CHANGE_WORDS, num, withoutColumn, type Cell, type ReportSection, type ReportTable } from './report-tables';

/** Ba cách ghi cùng một nội dung (`report-tables.ts`) ra file. Hàm thuần, không đụng DB. */

export interface ReportHeading {
  /** Tên, địa chỉ cửa hàng ở Cài đặt giao hàng; chưa nhập thì null và không hiện. */
  store: string | null;
  address: string | null;
  /** "Từ 20/12/2026 đến 26/12/2026" */
  days: string;
  /** "7 ngày trước: 13/12/2026 đến 19/12/2026"; không so thì null. */
  against: string | null;
  /** "Tất cả sàn" */
  platform: string;
  /** "17:30 ngày 26/12/2026" */
  createdAt: string;
  createdBy: string;
  /** Logo OptiPack AI, PNG vuông; không đọc được thì null, file vẫn xuất. */
  logo: Buffer | null;
}

const TITLE = 'Báo cáo vận hành';
const SIGNERS = ['Người lập báo cáo', 'Chủ cửa hàng'] as const;
const SIGN_DATE = 'Ngày ...... tháng ...... năm ............';
const SIGN_HINT = '(Ký và ghi rõ họ tên)';
const NONE = 'Chưa có dữ liệu trong khoảng ngày này.';

const isNumeric = (table: ReportTable, column: number): boolean => {
  // Ô trống (hạng của Quản trị) là chữ, nên nhìn cả cột chứ không chỉ dòng đầu.
  return [...table.rows, ...(table.total ? [table.total] : [])].some((r) => { const kind = r[column]?.kind; return kind !== undefined && kind !== 'text' && kind !== 'date'; });
};

// ------------------------------------------------------------ Excel

const FACE = { name: 'Calibri', family: 2, size: 11 } as const;
const GREY = { argb: 'FF5B6B70' };
const HEAD_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF3ED' } };
const LINE = { style: 'thin', color: { argb: 'FF8FA39E' } } as const;
const HAIR = { style: 'hair', color: { argb: 'FFC9D5D1' } } as const;

/** Chênh lệch là số thật có dấu, chữ "lâu hơn", "rẻ hơn" nằm trong định dạng nên ô vẫn cộng trừ được. */
function formatOf({ kind, change }: Cell): string {
  if (kind === 'rate') return '0.0%';
  if (kind === 'decimal') return '#,##0.0';
  if (kind === 'date') return 'dd/mm/yyyy';
  if (kind !== 'diff' || !change) return '#,##0';
  const [more, less] = CHANGE_WORDS[change.kind];
  const digits = change.decimals ? '#,##0.0' : '#,##0';
  const unit = change.unit ? `" ${change.unit}"` : '';
  return `"${more} "${digits}${unit};"${less} "${digits}${unit};"không đổi"`;
}

const letter = (index: number): string => String.fromCharCode(65 + index);
/** Số làm tròn đúng như đang hiện, để người mở file cộng trừ ra đúng số họ thấy. */
const rounded = ({ kind, value, change }: Cell): string | number | null =>
  typeof value !== 'number' ? value : kind === 'decimal' || (kind === 'diff' && change?.decimals === 1) ? Math.round(value * 10) / 10 : kind === 'rate' ? Math.round(value * 1000) / 1000 : Math.round(value);

/** Trang A4 đứng trừ lề, tính bằng điểm. */
const PAPER = { width: 595 - 72, height: 842 - 108 } as const;
const ROW = 18;
const LINE_HEIGHT = 14.5;

export async function toXlsx(sections: readonly ReportSection[], heading: ReportHeading): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = 'OptiPack AI';
  book.title = `${TITLE}. ${heading.days}`;
  const placed: SheetCharts[] = [];
  for (const [at, section] of sections.entries()) {
    const sheet = book.addWorksheet(section.sheet, {
      views: [{ showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: 'portrait', horizontalCentered: true, margins: { left: 0.5, right: 0.5, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 } },
      headerFooter: { oddHeader: `&L&9${TITLE}&R&9${heading.days}`, oddFooter: '&L&9OptiPack AI&R&9Trang &P trên &N', differentFirst: at === 0, firstHeader: '', firstFooter: '&L&9OptiPack AI&R&9Trang &P trên &N' },
    });
    // Bảng xếp hạng có cột Hạng hẹp đứng đầu; bảng khác trong cùng trang gộp hai cột đầu cho ô tên.
    const lead = section.tables.some((t) => t.columns[0] === 'Hạng');
    const span = (table: ReportTable, i: number): number => ((lead && i === 0 && table.columns[0] !== 'Hạng') || table.broad === i ? 2 : 1);
    /** Cột thứ mấy (từ 0) của trang tính là chỗ bắt đầu cột i của bảng; i = số cột thì ra bề rộng bảng. */
    const shift = (table: ReportTable, i: number): number => table.columns.slice(0, i).reduce((n, _, k) => n + span(table, k), 0);
    const across = Math.max(...section.tables.map((t) => shift(t, t.columns.length)), 4);
    const widths = Array.from({ length: across }, (_, i) => (lead ? [7, 30][i] ?? 14 : i === 0 ? 34 : 14));
    // Bảng ít cột thì tên cột nằm gọn một dòng.
    for (const t of section.tables) if (t.columns.length <= 4) t.columns.forEach((name, i) => { const k = shift(t, i); if (i > 0 && span(t, i) === 1) widths[k] = Math.max(widths[k] ?? 14, Math.ceil(glyphs(name) * 1.05 + 2)); });
    // Bảng nhiều cột: tên cột chỉ dài hơn ô một chút thì nới cột, kẻo hai tên đứng sát nhau. Tên dài hẳn thì xuống dòng.
    for (const t of section.tables) if (t.columns.length > 4) t.columns.forEach((name, i) => { const need = Math.ceil(glyphs(name) * 1.05 + 2); if (i > 0 && span(t, i) === 1 && need <= 21) widths[shift(t, i)] = Math.max(widths[shift(t, i)] ?? 14, need); });
    /** Chiều cao dòng chỉ tính được khi đã biết bề rộng mọi cột, nên để cuối mới đặt. */
    const later: (() => void)[] = [];
    /** Khối phải đứng trọn trong một trang in: dòng đầu của mỗi bảng, mỗi biểu đồ, và dòng không được tách khỏi dòng trên. */
    const starts: number[] = [];
    const say = (value: string, font: Partial<ExcelJS.Font>, height: number = ROW): ExcelJS.Row => {
      const row = sheet.addRow([value]);
      sheet.mergeCells(row.number, 1, row.number, across);
      row.getCell(1).font = { ...FACE, ...font };
      row.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
      row.height = height;
      return row;
    };
    if (at === 0) {
      const first = sheet.addRow([]);
      first.height = 42;
      if (heading.logo) sheet.addImage(book.addImage({ buffer: heading.logo as unknown as ExcelJS.Buffer, extension: 'png' }), { tl: { col: 0.05, row: 0.08 }, ext: { width: 46, height: 46 }, editAs: 'absolute' });
      sheet.mergeCells(1, 1, 1, across);
      first.getCell(1).value = [heading.store ?? 'OptiPack AI', ...(heading.address ? [heading.address] : [])].join('\n');
      first.getCell(1).font = { ...FACE, bold: true };
      // Thụt lề chừa chỗ cho logo chỉ có tác dụng khi ô căn trái rõ ràng.
      first.getCell(1).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, ...(heading.logo ? { indent: 6 } : {}) };
    }
    say(at === 0 ? TITLE : `${TITLE}: ${section.title}`, { bold: true, size: at === 0 ? 17 : 14 }, 26);
    say([heading.days, heading.platform].join(', '), {});
    if (heading.against) say(`So với ${heading.against.charAt(0).toLowerCase()}${heading.against.slice(1)}`, { color: GREY });
    if (at === 0) say(`Tạo lúc ${heading.createdAt}. Người xuất: ${heading.createdBy}`, { color: GREY });

    const charts: PlacedChart[] = [];
    section.tables.forEach((table) => {
      sheet.addRow([]).height = 15;
      starts.push(sheet.rowCount + 1);
      say(table.title, { bold: true, size: 12 }, 20);
      const chart = section.charts.find((c) => c.table === table.slug);
      if (table.rows.length === 0) { say(table.none ?? NONE, { color: GREY }); return; }
      const cellAt = (row: ExcelJS.Row, i: number): ExcelJS.Cell => row.getCell(shift(table, i) + 1);
      // Cột chữ đứng cuối thì gộp ra hết bề ngang, chữ dài khỏi xuống nhiều dòng.
      const end = table.columns.length - 1;
      const until = (i: number): number => (i === end && end > 1 && !isNumeric(table, i) ? across : shift(table, i) + span(table, i));
      /** Chữ đứng ngay sau cột số và số đứng ngay trước thanh thì thụt vào, nếu không hai cột dính liền nhau. */
      const indent = (i: number): number => ((i > 0 && !isNumeric(table, i) && isNumeric(table, i - 1)) || table.bar?.column === i + 1 ? 1 : 0);
      const place = (i: number, wrap: boolean): Partial<ExcelJS.Alignment> => ({ vertical: 'middle', wrapText: wrap, horizontal: isNumeric(table, i) ? 'right' : 'left', ...(indent(i) ? { indent: indent(i) } : {}) });
      const join = (row: ExcelJS.Row): void => { table.columns.forEach((_, i) => { if (until(i) - shift(table, i) > 1) sheet.mergeCells(row.number, shift(table, i) + 1, row.number, until(i)); }); };
      const fit = (row: ExcelJS.Row, values: readonly string[], bold: boolean): void => {
        later.push(() => {
          const tall = Math.max(...values.map((v, i) => (bold || !isNumeric(table, i) ? lines(v, widths.slice(shift(table, i), until(i)).reduce((a, b) => a + b, 0) - indent(i) * 1.3, bold) : 1)));
          row.height = ROW + (tall - 1) * LINE_HEIGHT;
        });
      };
      const head = sheet.addRow([]);
      join(head);
      table.columns.forEach((name, i) => {
        const cell = cellAt(head, i);
        cell.value = name;
        cell.font = { ...FACE, bold: true };
        cell.fill = HEAD_FILL;
        cell.border = { bottom: LINE };
        cell.alignment = place(i, true);
      });
      fit(head, table.columns, true);
      const first = sheet.rowCount + 1;
      const write = (cells: readonly Cell[], total: boolean): void => {
        const row = sheet.addRow([]);
        join(row);
        cells.forEach((c, i) => {
          const cell = cellAt(row, i);
          const value = rounded(c);
          const how = total ? table.totals?.[i] : undefined;
          const gap = c.kind === 'diff' && typeof value === 'number' && typeof cells[1]?.value === 'number' && typeof cells[2]?.value === 'number';
          if (gap) cell.value = { formula: `${c.change?.kind === 'rate' ? '100*' : ''}(${letter(shift(table, 1))}${String(row.number)}-${letter(shift(table, 2))}${String(row.number)})`, result: value };
          else if (how) cell.value = { formula: totalFormula(how, (n) => letter(shift(table, n)), first, row.number, i), result: value ?? 0 };
          else if (c.kind === 'date') cell.value = new Date(`${String(c.value)}T00:00:00Z`);
          else cell.value = value ?? cellText(c);
          cell.alignment = place(i, !isNumeric(table, i));
          if (c.value !== null && c.kind !== 'text') cell.numFmt = formatOf(c);
          cell.font = { ...FACE, bold: total || (table.alert === true && i === 1), ...(table.alert && i === 1 ? { color: { argb: 'FFB91C1C' } } : {}), ...(c.value === null ? { color: GREY } : {}) };
          cell.border = total ? { top: LINE } : { bottom: HAIR };
          if (c.kind === 'diff') widths[shift(table, i)] = Math.max(widths[shift(table, i)] ?? 14, cellText(c).length + 4);
        });
        fit(row, cells.map(cellText), false);
      };
      table.rows.forEach((row) => { write(row, false); });
      const last = sheet.rowCount;
      if (table.total) write(table.total, true);
      if (table.bar) {
        const [show, of] = [letter(shift(table, table.bar.column)), letter(shift(table, table.bar.of))];
        for (let r = first; r <= last; r += 1) { const cell = sheet.getCell(`${show}${String(r)}`); cell.value = { formula: `N(${of}${String(r)})`, result: Number(rounded(table.rows[r - first]?.[table.bar.of] ?? { kind: 'count', value: 0 })) }; cell.numFmt = ';;;'; }
        // Thanh dữ liệu có sẵn của Excel, luôn bắt đầu từ 0.
        sheet.addConditionalFormatting({ ref: `${show}${String(first)}:${show}${String(last)}`, rules: [{ type: 'dataBar', priority: 1, gradient: false, border: false, showValue: false, minLength: 0, maxLength: 100, cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: { argb: `FF${table.bar.color.slice(1).toUpperCase()}` } } as unknown as ExcelJS.DataBarRuleType] });
      }
      if (table.note) {
        const { note } = table;
        const row = say(note, { italic: true, color: GREY });
        row.getCell(1).alignment = { horizontal: 'left', wrapText: true, vertical: 'middle' };
        later.push(() => { row.height = ROW + (lines(note, widths.reduce((a, b) => a + b, 0) * 0.92, false) - 1) * LINE_HEIGHT; });
      }
      const data = chart ? chartData(chart, section.tables) : null;
      if (data) {
        sheet.addRow([]).height = 15;
        starts.push(sheet.rowCount + 1);
        charts.push({ data, firstRow: first, at: { column: 0, offset: 4, row: sheet.rowCount } });
        for (let i = 0; i < Math.ceil((XLSX_CHART.height * 0.75) / 15) + 1; i += 1) sheet.addRow([]).height = 15;
      }
    });
    if (at === sections.length - 1) {
      // Chỗ ký nối liền bảng cuối, không mở khối mới, nên không bao giờ sang trang một mình.
      sheet.addRow([]).height = 15;
      const half = Math.ceil(across / 2);
      for (const pair of [SIGNERS, [SIGN_DATE, SIGN_DATE], [SIGN_HINT, SIGN_HINT]] as const) {
        const row = sheet.addRow([]);
        row.height = ROW;
        sheet.mergeCells(row.number, 1, row.number, half);
        sheet.mergeCells(row.number, half + 1, row.number, across);
        pair.forEach((value, i) => { const cell = row.getCell(i === 0 ? 1 : half + 1); cell.value = value; cell.font = { ...FACE, bold: pair === SIGNERS, ...(pair === SIGNERS ? {} : { color: GREY }) }; cell.alignment = { horizontal: 'center', vertical: 'middle' }; });
      }
      sheet.addRow([]).height = 54;
    }
    later.forEach((set) => { set(); });
    widths.forEach((width, i) => { sheet.getColumn(i + 1).width = width; });
    // Đặt tỷ lệ in thay cho "vừa bề ngang": khi bật "vừa bề ngang" thì Excel bỏ qua chỗ ngắt trang đặt sẵn.
    const widest = Math.min(1, PAPER.width / (widths.reduce((a, w) => a + w * 7 + 5, 0) * 0.75)) * 0.94;
    const fitted = (scale: number): number[] => pageBreaks(sheet, starts, (PAPER.height / scale) * 0.96);
    // Thu nhỏ thêm tối đa 20% nếu nhờ vậy bớt được một trang, đỡ trang cuối chỉ có vài dòng.
    const scale = [1, 0.95, 0.9, 0.85, 0.8].map((k) => widest * k).reduce((best, k) => (fitted(k).length < fitted(best).length ? k : best), widest);
    sheet.pageSetup.scale = Math.floor(scale * 100);
    sheet.pageSetup.printArea = `A1:${letter(across - 1)}${String(sheet.rowCount)}`;
    fitted(scale).forEach((row) => { sheet.getRow(row - 1).addPageBreak(); });
    placed.push({ sheetName: section.sheet, charts });
  }
  return addXlsxCharts(Buffer.from(await book.xlsx.writeBuffer()), placed);
}

/** Dòng đầu của từng trang sau. Ngắt trang đứng giữa hai khối. Khối dài hơn một trang thì chẻ, và luôn để ít nhất 4 dòng cuối đi cùng nhau. */
function pageBreaks(sheet: ExcelJS.Worksheet, starts: readonly number[], page: number): number[] {
  const end = sheet.rowCount;
  const high = (from: number, to: number): number => { let all = 0; for (let r = from; r <= to; r += 1) all += sheet.getRow(r).height; return all; };
  const cuts: number[] = [];
  let top = 1;
  starts.forEach((from, i) => {
    const to = (starts[i + 1] ?? end + 1) - 1;
    if (high(top, to) <= page) return;
    const room = page - high(top, from - 1);
    if (from > top && (high(from, to) <= page || room < page * 0.35)) { cuts.push(from); top = from; }
    while (high(top, to) > page) {
      let row = top;
      while (high(top, row) <= page) row += 1;
      top = Math.min(row, i === starts.length - 1 ? to - 8 : to - 4);
      cuts.push(top);
    }
  });
  return cuts;
}

/** Bề rộng chữ Calibri so với chữ số, đủ để biết chữ có xuống dòng hay không. */
const GLYPHS: readonly [RegExp, number][] = [[/[ilíìỉĩịjI.,:;'|!]/, 0.5], [/[tfr()\- /·]/, 0.68], [/[mwMW]/, 1.6]];
const glyphs = (value: string): number => Array.from(value).reduce((all, c) => all + (GLYPHS.find(([shape]) => shape.test(c))?.[1] ?? (c === c.toLowerCase() ? 0.93 : 1.14)), 0);

/** Số dòng của một ô, xuống dòng ở khoảng trắng như Excel. */
function lines(value: string, width: number, bold: boolean): number {
  const room = width - 0.8;
  let [count, used] = [1, 0];
  for (const word of value.split(' ')) {
    const wide = glyphs(word) * (bold ? 1.04 : 1);
    if (used > 0 && used + 0.45 + wide > room) { count += 1; used = wide; } else used += (used > 0 ? 0.45 : 0) + wide;
  }
  return count;
}

function totalFormula(how: 'sum' | `${number}/${number}`, column: (index: number) => string, first: number, row: number, i: number): string {
  if (how === 'sum') return `SUM(${column(i)}${String(first)}:${column(i)}${String(row - 1)})`;
  const [top, by] = how.split('/').map((n) => `${column(Number(n))}${String(row)}`);
  return `IF(${by ?? ''}=0,0,${top ?? ''}/${by ?? ''})`;
}

// ------------------------------------------------------------ CSV

/** Bảng thô: số viết trần (tỷ lệ 0 đến 1), có BOM để Excel đọc đúng dấu. Cột chỉ để vẽ thanh thì bỏ. */
export function toCsv(table: ReportTable): string {
  const quote = (value: string): string => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const field = (cell: Cell): string => {
    const value = rounded(cell);
    if (value === null) return quote(cellText(cell));
    if (typeof value === 'number') return String(value);
    // Ô chữ mở đầu bằng = + - @ bị Excel hiểu là công thức.
    return quote(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
  };
  const keep = <T>(row: readonly T[]): T[] => row.filter((_, i) => i !== table.bar?.column);
  const names = keep(table.columns).map((name, i) => quote(name === 'Chênh lệch' && i === 3 ? 'Chênh lệch (đang xem trừ khoảng trước, tỷ lệ tính bằng điểm %)' : name));
  const rows = [names, ...table.rows.map((r) => keep(r).map(field)), ...(table.total ? [keep(table.total).map(field)] : [])];
  return `\uFEFF${rows.map((l) => l.join(',')).join('\r\n')}\r\n`;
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

const FONT = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf');
const FONT_BOLD = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSansCondensed-Bold.ttf');
const INK = '#14282d';
const MUTED = '#52636a';
const RULE = '#d3ddd9';
const TINT = '#eaf3ed';
const ALERT = '#b91c1c';
const MARGIN = 42;
/** 4 cỡ chữ của cả file. */
const TEXT = { title: 17, section: 12, table: 10, body: 8.5 } as const;
const GAP = 25;
const BLOCK = 15;
const PAD = 4;
const PLOT = 110;

export async function toPdf(sections: readonly ReportSection[], heading: ReportHeading): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 0 }, bufferPages: true, lang: 'vi', info: { Title: `${TITLE}. ${heading.days}`, Author: heading.store ?? 'OptiPack AI' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => { resolve(Buffer.concat(chunks)); });
    doc.on('error', reject);
  });
  doc.registerFont('vn', FONT);
  doc.registerFont('vn-bold', FONT_BOLD);
  const width = doc.page.width - MARGIN * 2;
  const half = (width - GAP) / 2;
  const head = MARGIN + 22;
  const bottom = doc.page.height - MARGIN - 20;
  let y = MARGIN;
  const newPage = (): void => { doc.addPage(); y = head; };
  interface Style { bold?: boolean; size?: number; color?: string; align?: 'left' | 'right' | 'center' }
  const write = (value: string, x: number, at: number, w: number, o: Style = {}): number => {
    doc.font(o.bold ? 'vn-bold' : 'vn').fontSize(o.size ?? TEXT.body).fillColor(o.color ?? INK);
    doc.text(value, x, at, { width: w, align: o.align ?? 'left', lineGap: 1.5 });
    return doc.y;
  };
  const heightOf = (value: string, w: number, bold = false, size: number = TEXT.body): number => doc.font(bold ? 'vn-bold' : 'vn').fontSize(size).heightOfString(value || ' ', { width: w, lineGap: 1.5 });
  const line = (x: number, at: number, w: number, color: string, thick = 0.5): void => { doc.moveTo(x, at).lineTo(x + w, at).lineWidth(thick).strokeColor(color).stroke(); };

  // ---- Bảng: đo trước rồi mới vẽ, nên biết chắc có vừa trang không.
  const plan = (table: ReportTable, w: number) => {
    // Bộ cột tính trên 511 (hoặc 243 cho nửa trang); bảng ít cột hơn thì giữ nguyên vị trí, không kéo giãn.
    const scale = w / (w < width ? 243 : 511);
    const columns = table.layout.map((n) => n * scale);
    const left = columns.map((_, i) => columns.slice(0, i).reduce((a, b) => a + b, 0));
    const span = columns.reduce((a, b) => a + b, 0);
    const inner = (i: number): number => (columns[i] ?? 0) - PAD * 2;
    const tall = (values: readonly string[], bold: boolean): number => Math.max(...values.map((v, i) => heightOf(v, inner(i), bold))) + 4;
    const rows = table.rows.map((r) => ({ values: r.map(cellText), cells: r, bold: false }));
    const total = table.total ? { values: table.total.map(cellText), cells: table.total, bold: true } : null;
    const all = [...rows, ...(total ? [total] : [])].map((r) => ({ ...r, high: tall(r.values, r.bold) }));
    const top = table.rows.length > 0 ? tall(table.columns, true) : 0;
    const title = heightOf(table.title, w, true, TEXT.table) + 5;
    const under = table.rows.length === 0 ? heightOf(table.none ?? NONE, w) : 0;
    const note = table.note && (table.rows.length > 0 || !table.none) ? heightOf(table.note, w) + 5 : 0;
    return { table, columns, left, span, inner, all, top, title, note, under, height: title + top + under + all.reduce((a, r) => a + r.high, 0) + note };
  };
  type Plan = ReturnType<typeof plan>;

  const drawHead = (p: Plan, x: number, at: number): number => {
    doc.rect(x, at, p.span, p.top).fill(TINT);
    p.table.columns.forEach((name, i) => {
      const h = heightOf(name, p.inner(i), true);
      write(name, x + (p.left[i] ?? 0) + PAD, at + (p.top - h) / 2 + 0.75, p.inner(i), { bold: true, align: isNumeric(p.table, i) ? 'right' : 'left' });
    });
    line(x, at + p.top, p.span, INK, 0.8);
    return at + p.top;
  };
  const drawRow = (p: Plan, row: Plan['all'][number], x: number, at: number): number => {
    if (row.bold) line(x, at, p.span, INK, 0.8);
    row.values.forEach((v, i) => {
      const red = p.table.alert === true && i === 1;
      write(v, x + (p.left[i] ?? 0) + PAD, at + 2.5, p.inner(i), { bold: row.bold || red, align: isNumeric(p.table, i) ? 'right' : 'left', color: red ? ALERT : row.cells[i]?.value === null ? MUTED : INK });
    });
    const { bar } = p.table;
    if (bar && !row.bold) {
      const most = Math.max(...p.table.rows.map((r) => Number(r[bar.of]?.value ?? 0)));
      const value = Number(row.cells[bar.of]?.value ?? 0);
      if (value > 0) doc.rect(x + (p.left[bar.column] ?? 0) + PAD, at + 4, Math.max(0.75, (value / most) * p.inner(bar.column)), 7).fill(bar.color);
    }
    if (!row.bold) line(x, at + row.high, p.span, RULE);
    return at + row.high;
  };

  /** Vẽ một bảng từ vị trí đang đứng, dài quá thì sang trang và lặp tên cột. Hai dòng cuối, dòng tổng, ghi chú và phần `tail` luôn đi cùng nhau. */
  const drawTable = (p: Plan, x: number, w: number, tail = 0): void => {
    y = write(p.table.title, x, y, w, { bold: true, size: TEXT.table }) + 3;
    if (p.table.rows.length === 0) y = write(p.table.none ?? NONE, x, y, w, { color: MUTED });
    else y = drawHead(p, x, y);
    p.all.forEach((row, i) => {
      const rest = p.all.slice(i).reduce((a, r) => a + r.high, 0) + p.note + tail;
      const need = i >= p.all.length - 3 && i > 0 ? (i === p.all.length - 3 ? rest : row.high) : row.high;
      if (y + need > bottom) { newPage(); y = drawHead(p, x, y); }
      y = drawRow(p, row, x, y);
    });
    if (p.note > 0) y = write(p.table.note ?? '', x, y + 5, w, { color: MUTED });
  };

  /** Cột theo ngày, vẽ bằng nét nên phóng to không vỡ; trục luôn bắt đầu từ 0. */
  const drawChart = (data: ChartData, x: number, at: number, w: number, high: number): void => {
    const max = Math.max(...data.values);
    const [by, unit] = max >= 1e6 ? [1e6, 'triệu ₫'] : max >= 1e3 ? [1e3, 'nghìn ₫'] : [1, '₫'];
    write(unit, x, at + 3, w, { color: MUTED });
    const [top, plot, axis] = [at + 22, high - 40, 30];
    const limit = niceMax(max / by);
    for (let i = 0; i <= 4; i += 1) {
      const level = top + plot - (plot * i) / 4;
      line(x + axis, level, w - axis, i === 0 ? INK : RULE);
      write(num((limit * i) / 4, 2), x, level - 5.5, axis - 6, { color: MUTED, align: 'right' });
    }
    const slot = (w - axis) / data.labels.length;
    const each = Math.ceil(data.labels.length / Math.max(1, Math.floor((w - axis) / 34)));
    const thick = Math.min(slot * 0.68, 28);
    const peak = data.values.indexOf(max);
    data.labels.forEach((label, i) => {
      const middle = x + axis + slot * (i + 0.5);
      const tall = ((data.values[i] ?? 0) / by / limit) * plot;
      if (tall > 0) doc.rect(middle - thick / 2, top + plot - tall, thick, tall).fill(data.chart.color);
      if (i === peak) doc.font('vn-bold').fontSize(TEXT.body).fillColor(INK).text(num(max / by), middle - 30, top + plot - tall - 12, { width: 60, align: 'center', lineBreak: false });
      if (i % each === 0) doc.font('vn').fontSize(TEXT.body).fillColor(MUTED).text(label, middle - 25, top + plot + 5, { width: 50, align: 'center', lineBreak: false });
    });
  };

  // ---- Khối: một phần tử của trang, tự biết mình cao bao nhiêu.
  interface Block { height: number; least: number; draw: (tail: number) => void }
  const tableBlock = (table: ReportTable): Block => {
    const p = plan(table, width);
    return { height: p.height, least: p.title + p.top + p.under + p.all.slice(0, 3).reduce((a, r) => a + r.high, 0) + (p.all.length <= 3 ? p.note : 0), draw: (tail) => { drawTable(p, MARGIN, width, tail); } };
  };
  const pairBlock = (one: ReportTable, two: ReportTable): Block => {
    const [a, b] = [plan(one, half), plan(two, half)];
    const height = Math.max(a.height, b.height);
    return { height, least: height, draw: () => { const top = y; drawTable(a, MARGIN, half); const end = y; y = top; drawTable(b, MARGIN + half + GAP, half); y = Math.max(end, y); } };
  };
  const timeBlock = (table: ReportTable, data: ChartData | null): Block[] => {
    const p = plan(table, half);
    const short = table.rows.length <= 12;
    if (short) return [{ height: p.height, least: p.height, draw: () => {
      const top = y;
      drawTable(p, MARGIN, half);
      if (data) drawChart(data, MARGIN + half + GAP, top + p.title, half, Math.max(p.height - p.title, PLOT));
    } }];
    // Nhiều ngày: hình trải hết bề ngang, bảng chia hai cột cho khỏi dài.
    const body = p.all.filter((r) => !r.bold);
    const total = p.all.find((r) => r.bold);
    const split = Math.ceil((body.length + 1) / 2);
    const sides = [body.slice(0, split), [...body.slice(split), ...(total ? [total] : [])]];
    const tall = Math.max(...sides.map((rows) => rows.reduce((a, r) => a + r.high, 0)));
    const height = p.title + p.top + tall;
    const title = (): void => { y = write(table.title, MARGIN, y, width, { bold: true, size: TEXT.table }) + 3; };
    // Hình và bảng là hai khối: hình lấp chỗ trống cuối trang, bảng sang trang sau thì ghi lại tên.
    return [...(data ? [{ height: p.title + PLOT + 34, least: p.title + PLOT + 34, draw: (): void => { title(); drawChart(data, MARGIN, y, width, PLOT + 34); y += PLOT + 29; } }] : []), { height, least: height, draw: () => {
      if (!data || y <= head) title();
      const top = y;
      sides.forEach((rows, i) => { const x = MARGIN + i * (half + GAP); let at = drawHead(p, x, top); rows.forEach((r) => { at = drawRow(p, r, x, at); }); });
      y = top + p.top + tall;
    } }];
  };
  const signHeight = 90;
  const drawSign = (): void => {
    y += BLOCK + 6;
    SIGNERS.forEach((name, i) => {
      const x = MARGIN + i * (half + GAP);
      write(name, x, y, half, { bold: true, align: 'center' });
      write(SIGN_DATE, x, y + 14, half, { align: 'center', color: MUTED });
      write(SIGN_HINT, x, y + 28, half, { align: 'center', color: MUTED });
    });
    y += signHeight - BLOCK - 6;
  };

  // ---- Đầu báo cáo
  if (heading.logo) doc.image(heading.logo, MARGIN, y, { width: 34, height: 34 });
  const beside = MARGIN + (heading.logo ? 44 : 0);
  if (heading.address && heading.store) {
    write(heading.store, beside, y + 4, width - 44, { bold: true, size: TEXT.table });
    write(heading.address, beside, y + 19, width - 44, { color: MUTED });
  } else write(heading.store ?? 'OptiPack AI', beside, y + 11, width - 44, { bold: true, size: TEXT.table });
  line(MARGIN, y + 44, width, INK, 1.2);
  y += 56;
  const top = y;
  y = write(TITLE, MARGIN, y, width * 0.62, { bold: true, size: TEXT.title }) + 2;
  y = write(`${heading.days}, ${heading.platform.charAt(0).toLowerCase()}${heading.platform.slice(1)}`, MARGIN, y, width * 0.62);
  if (heading.against) y = write(`So với ${heading.against.charAt(0).toLowerCase()}${heading.against.slice(1)}`, MARGIN, y, width * 0.62, { color: MUTED });
  write(`Tạo lúc ${heading.createdAt}\nNgười xuất: ${heading.createdBy}`, MARGIN + width * 0.62, top + 23, width * 0.38, { color: MUTED, align: 'right' });
  y += 18;

  // Cột có bề rộng 0 (mã vật liệu) chỉ dành cho Excel và CSV.
  const shown = sections.map((s) => ({ ...s, tables: s.tables.map((t) => t.layout.reduceRight((left, w, i) => (w === 0 ? withoutColumn(left, i) : left), t)) }));
  shown.forEach((section, s) => {
    const blocks: Block[] = [];
    for (let i = 0; i < section.tables.length; i += 1) {
      const table = section.tables[i];
      const next = section.tables[i + 1];
      if (!table) continue;
      if (table.narrow && next?.narrow) { blocks.push(pairBlock(table, next)); i += 1; } else if (table.timed) {
        const chart = section.charts.find((c) => c.table === table.slug);
        blocks.push(...timeBlock(table, chart ? chartData(chart, section.tables) : null));
      } else blocks.push(tableBlock(table));
    }
    const name = TEXT.section + 12;
    blocks.forEach((block, i) => {
      const end = s === shown.length - 1 && i === blocks.length - 1;
      const tail = end ? signHeight : 0;
      const need = (i === 0 ? name : 0) + block.height + tail;
      const room = bottom - y;
      const page = bottom - head;
      // Không vừa: còn nhiều chỗ thì chẻ bảng dài, còn ít thì sang trang.
      if (y > head && need > room && (room < page * 0.35 || (i === 0 ? name : 0) + block.least > room)) newPage();
      if (i === 0) {
        if (y > head) y += 4;
        y = write(section.title, MARGIN, y, width, { bold: true, size: TEXT.section }) + 7;
      }
      block.draw(tail);
      y += BLOCK;
      if (end) { y -= BLOCK; drawSign(); }
    });
  });

  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i += 1) {
    doc.switchToPage(pages.start + i);
    if (i > 0) {
      write(TITLE, MARGIN, MARGIN - 8, half, { color: MUTED });
      write(`${heading.days}, ${heading.platform.charAt(0).toLowerCase()}${heading.platform.slice(1)}`, MARGIN + half, MARGIN - 8, width - half, { color: MUTED, align: 'right' });
      line(MARGIN, MARGIN + 7, width, RULE);
    }
    const at = doc.page.height - MARGIN;
    line(MARGIN, at - 8, width, RULE);
    write('OptiPack AI', MARGIN, at, half, { color: MUTED });
    write(`Trang ${String(i + 1)} trên ${String(pages.count)}`, MARGIN + half, at, width - half, { color: MUTED, align: 'right' });
  }
  doc.end();
  return done;
}
