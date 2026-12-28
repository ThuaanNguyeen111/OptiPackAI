import JSZip from 'jszip';
import type { ReportChart, ReportTable } from './report-tables';

/**
 * 28/12/2026 — Biểu đồ trong file xuất. Số lấy thẳng từ ô của bảng cùng mục nên hình và bảng không thể lệch nhau.
 * Excel: biểu đồ thật trỏ vào ô, sửa ô thì hình đổi theo. ExcelJS không ghi được biểu đồ nên ghép thẳng vào file .xlsx.
 */

export interface ChartSeries { name: string; column: number; color: string; values: number[] }
export interface ChartData { chart: ReportChart; labels: string[]; series: ChartSeries[]; money: boolean }

/** Biểu đồ dưới 2 dòng hoặc toàn số 0 thì không vẽ. */
export function chartData(chart: ReportChart, tables: readonly ReportTable[]): ChartData | null {
  const table = tables.find((t) => t.slug === chart.table);
  if (!table) return null;
  const rows = table.rows.slice(0, chart.top ?? table.rows.length);
  const series = chart.series.map(({ column, color }): ChartSeries => ({
    name: (table.columns[column] ?? '').replace(/ \(.+\)$/, ''), column, color,
    values: rows.map((r) => { const value = r[column]?.value; return typeof value === 'number' ? value : 0; }),
  }));
  if (rows.length < 2 || series.every((s) => s.values.every((v) => v === 0))) return null;
  return {
    chart, series, money: rows[0]?.[chart.series[0]?.column ?? 0]?.kind === 'vnd',
    labels: rows.map((r) => shortDate(String(r[chart.label]?.value ?? ''))),
  };
}

/** "01/12/2026", "01/12 đến 07/12" thành "01/12" cho vừa trục; chữ khác giữ nguyên. */
const shortDate = (label: string): string => label.replace(/^(\d\d\/\d\d)(\/\d{4}| đến .+)$/, '$1');

/** Đỉnh trục tròn số, chia đều 4 mốc từ 0. `max` lớn hơn 0. */
export function niceMax(max: number): number {
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 3, 4, 5, 6, 8, 10].map((n) => n * power).find((n) => n >= raw * (1 - 1e-9)) ?? raw) * 4;
}

// ------------------------------------------------------------ Excel

export interface PlacedChart {
  data: ChartData;
  /** Dòng của ô đầu tiên trong bảng nguồn (đếm từ 1). */
  firstRow: number;
  /** Góc trên trái: cột, phần dư trong cột (điểm ảnh), dòng (đếm từ 0). */
  at: { column: number; offset: number; row: number };
}
export interface SheetCharts { sheetName: string; charts: PlacedChart[] }

export const XLSX_CHART = { width: 470, height: 280, gap: 20, rows: 15 } as const;
const EMU = 9_525; // một điểm ảnh
const NS = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const columnName = (index: number): string => (index < 26 ? '' : columnName(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));
const paint = (color: string): string => `<a:solidFill><a:srgbClr val="${color.slice(1).toUpperCase()}"/></a:solidFill>`;
const words = (size: number, color: string, bold = false): string => `<a:defRPr sz="${String(size)}" b="${bold ? '1' : '0'}">${paint(color)}</a:defRPr>`;
const textStyle = (size: number, color: string): string => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr>${words(size, color)}</a:pPr><a:endParaRPr lang="vi-VN"/></a:p></c:txPr>`;

function chartXml({ data, firstRow }: PlacedChart, sheetName: string): string {
  const { chart, labels, series } = data;
  const bar = chart.kind === 'bar';
  const cell = (column: number, row: number): string => `'${sheetName.replace(/'/g, "''")}'!$${columnName(column)}$${String(row)}`;
  const range = (column: number): string => `${cell(column, firstRow)}:$${columnName(column)}$${String(firstRow + labels.length - 1)}`;
  const names = `<c:ptCount val="${String(labels.length)}"/>${labels.map((l, i) => `<c:pt idx="${String(i)}"><c:v>${escape(l)}</c:v></c:pt>`).join('')}`;
  const category = `<c:strRef><c:f>${escape(range(chart.label))}</c:f><c:strCache>${names}</c:strCache></c:strRef>`;
  // Trục ngày ghi khoảng 6 nhãn cho khỏi chồng chữ.
  const skip = bar ? '' : `<c:tickLblSkip val="${String(Math.ceil(labels.length / 6))}"/>`;
  const body = series.map((s, i) => `<c:ser><c:idx val="${String(i)}"/><c:order val="${String(i)}"/><c:tx><c:v>${escape(s.name)}</c:v></c:tx><c:spPr>${paint(s.color)}</c:spPr><c:invertIfNegative val="0"/>`
    + (bar ? `<c:dLbls>${textStyle(800, '#14282d')}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>` : '')
    + `<c:cat>${category}</c:cat><c:val><c:numRef><c:f>${escape(range(s.column))}</c:f><c:numCache><c:formatCode>#,##0</c:formatCode><c:ptCount val="${String(s.values.length)}"/>`
    + `${s.values.map((v, k) => `<c:pt idx="${String(k)}"><c:v>${String(v)}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val></c:ser>`).join('');
  return `${HEAD}<c:chartSpace ${NS}><c:roundedCorners val="0"/><c:chart>`
    + `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr>${words(1100, '#14282d', true)}</a:pPr><a:r><a:rPr lang="vi-VN" sz="1100" b="1">${paint('#14282d')}</a:rPr><a:t>${escape(chart.title + (data.money ? ' (₫)' : ''))}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    + `<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="${bar ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${body}`
    + `<c:gapWidth val="${bar ? '60' : '40'}"/><c:axId val="111"/><c:axId val="112"/></c:barChart>`
    + `<c:catAx><c:axId val="111"/><c:scaling><c:orientation val="${bar ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${bar ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln w="9525">${paint('#c9d5d1')}</a:ln></c:spPr>${textStyle(800, '#14282d')}<c:crossAx val="112"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/>${skip}<c:noMultiLvlLbl val="1"/></c:catAx>`
    + `<c:valAx><c:axId val="112"/><c:scaling><c:orientation val="minMax"/><c:min val="0"/></c:scaling><c:delete val="${bar ? '1' : '0'}"/><c:axPos val="${bar ? 't' : 'l'}"/>${bar ? '' : `<c:majorGridlines><c:spPr><a:ln w="6350">${paint('#dfe7e4')}</a:ln></c:spPr></c:majorGridlines>`}<c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${textStyle(800, '#5b6b70')}<c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx></c:plotArea>`
    + `${series.length > 1 ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${textStyle(800, '#14282d')}</c:legend>` : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr>${paint('#ffffff')}<a:ln w="9525">${paint('#c9d5d1')}</a:ln></c:spPr></c:chartSpace>`;
}

function drawingXml(charts: readonly PlacedChart[]): string {
  const frame = ({ at, data }: PlacedChart, i: number): string => `<xdr:oneCellAnchor><xdr:from><xdr:col>${String(at.column)}</xdr:col><xdr:colOff>${String(at.offset * EMU)}</xdr:colOff><xdr:row>${String(at.row)}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>`
    + `<xdr:ext cx="${String(XLSX_CHART.width * EMU)}" cy="${String(XLSX_CHART.height * EMU)}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${String(i + 2)}" name="Biểu đồ ${String(i + 1)}" descr="${escape(data.chart.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>`
    + `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${String(i + 1)}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;
  return `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${RELS}">${charts.map(frame).join('')}</xdr:wsDr>`;
}

const relations = (rows: readonly { type: string; target: string }[]): string =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rows.map((r, i) => `<Relationship Id="rId${String(i + 1)}" Type="${RELS}/${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;

/** `sheets[i]` là trang tính thứ i+1 do ExcelJS vừa ghi (không có hình hay liên kết nên chưa có file quan hệ riêng). */
export async function addXlsxCharts(book: Buffer, sheets: readonly SheetCharts[]): Promise<Buffer> {
  if (sheets.every((s) => s.charts.length === 0)) return book;
  const zip = await JSZip.loadAsync(book);
  const read = async (path: string): Promise<string> => {
    const file = zip.file(path);
    if (!file) throw new Error(`Thiếu ${path} trong file Excel`);
    return file.async('string');
  };
  const types: string[] = [];
  let made = 0;
  for (const [i, sheet] of sheets.entries()) {
    if (sheet.charts.length === 0) continue;
    const n = String(i + 1);
    const targets = sheet.charts.map((placed) => {
      made += 1;
      zip.file(`xl/charts/chart${String(made)}.xml`, chartXml(placed, sheet.sheetName));
      types.push(`<Override PartName="/xl/charts/chart${String(made)}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
      return { type: 'chart', target: `../charts/chart${String(made)}.xml` };
    });
    zip.file(`xl/drawings/drawing${n}.xml`, drawingXml(sheet.charts));
    zip.file(`xl/drawings/_rels/drawing${n}.xml.rels`, relations(targets));
    types.push(`<Override PartName="/xl/drawings/drawing${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    zip.file(`xl/worksheets/_rels/sheet${n}.xml.rels`, relations([{ type: 'drawing', target: `../drawings/drawing${n}.xml` }]));
    const path = `xl/worksheets/sheet${n}.xml`;
    const xml = await read(path);
    zip.file(path, xml.replace('</worksheet>', `<drawing xmlns:r="${RELS}" r:id="rId1"/></worksheet>`));
  }
  zip.file('[Content_Types].xml', (await read('[Content_Types].xml')).replace('</Types>', `${types.join('')}</Types>`));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
