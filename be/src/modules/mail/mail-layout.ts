/**
 * 16/12/2026 — khung email chung của OptiPackAI (email tài khoản + email thông báo).
 * Theo mẫu Thuận đã duyệt: thanh đầu xanh đậm, thẻ trắng, nhãn mức độ, tiêu đề, phần thông tin
 * chính, bảng chi tiết, ô "Việc cần làm", nút mở trang, chân email.
 * Màu lấy đúng token giao diện web nhân viên (fe/src/styles/tokens.css):
 *   --ui-sidebar #0d3b40 (thanh đầu), --ui-primary #152d35 (chữ chính, nút), --ui-ink-muted #37505a,
 *   --ui-ink-tertiary #5f767e, --ui-line #cbd6d2, --ui-surface-alt #eaf3ed, --ui-link #25665b,
 *   --ui-surface-sunken #f1f6f3 (nền ngoài), warning/danger/info/success + bản nhạt.
 * Email: 1 cột, rộng 600px, style viết thẳng trong thẻ (Gmail bỏ <style>), bảng thay cho div lưới.
 * Logo lấy qua URL công khai (Gmail không hiện ảnh data:base64).
 */
export const DEFAULT_MAIL_LOGO_URL = 'https://optipack.io.vn/brand/optipack-mark.png';

export const MAIL_COLORS = {
  page: '#f1f6f3',
  header: '#0d3b40',
  headerMuted: '#a7c7c5',
  ink: '#152d35',
  muted: '#37505a',
  subtle: '#5f767e',
  faint: '#82979a',
  line: '#cbd6d2',
  lineSoft: '#e4ebe8',
  soft: '#eaf3ed',
  tableHead: '#f8faf9',
  link: '#25665b',
  button: '#152d35',
  danger: '#b91c1c',
} as const;

export type MailSeverity = 'info' | 'warning' | 'critical' | 'success';

const SEVERITY_STYLE: Record<MailSeverity, { fg: string; bg: string; word: string }> = {
  info: { fg: '#1d4ed8', bg: '#dbe7fd', word: 'THÔNG TIN' },
  warning: { fg: '#92580a', bg: '#fdefc8', word: 'CẢNH BÁO' },
  critical: { fg: '#b91c1c', bg: '#fde2e2', word: 'KHẨN' },
  success: { fg: '#047857', bg: '#d1fae5', word: 'HOÀN TẤT' },
};

/** Thoát ký tự HTML cho mọi dữ liệu động (tên, mã SKU, lý do...). */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface MailTableCell {
  text: string;
  /** danger = số cần chú ý (tô đỏ, đậm). */
  tone?: 'danger' | 'muted';
  mono?: boolean;
  bold?: boolean;
}

export interface MailTable {
  title?: string;
  /** width: px cố định; nowrap: không xuống dòng (cột ngắn như mức độ, số lượng). */
  columns: { label: string; align?: 'left' | 'right'; width?: number; nowrap?: boolean }[];
  rows: (string | MailTableCell)[][];
  /** Dòng ghi chú dưới bảng, VD "… và 16 mã khác". */
  note?: string;
}

export interface MailLayoutContent {
  /** Dòng xem trước trong hộp thư (50–100 ký tự). */
  preheader: string;
  severity?: MailSeverity;
  /** Phần sau nhãn mức độ, VD "Cần nhập hàng". */
  badgeLabel?: string;
  /** Lời chào đầu thư, VD "Chào Nguyễn Văn A,". */
  greeting?: string;
  title: string;
  /** Đoạn mô tả ngắn: mỗi phần tử là một đoạn. */
  paragraphs?: string[];
  /** Cặp nhãn – giá trị (Kho, Thời điểm, Mã nhóm...). */
  facts?: [string, string][];
  /** Khối nổi bật dạng ô (VD mật khẩu tạm). Giá trị hiện kiểu chữ đều. */
  highlight?: { label: string; value: string }[];
  table?: MailTable;
  /** Ô "Việc cần làm". */
  action?: { title?: string; text: string; tone?: 'normal' | 'danger' };
  cta?: { label: string; url: string };
  /** Dòng nhỏ dưới nút (VD liên kết hết hạn sau 15 phút). */
  afterCta?: string;
}

function paragraph(text: string): string {
  return `<p style="margin:0 0 10px;font-size:14px;line-height:1.65;color:${MAIL_COLORS.muted};">${escapeHtml(text)}</p>`;
}

function badge(severity: MailSeverity, label?: string): string {
  const s = SEVERITY_STYLE[severity];
  const text = label ? `${s.word} · ${escapeHtml(label)}` : s.word;
  return `<span style="display:inline-block;background:${s.bg};color:${s.fg};font-size:11px;font-weight:700;letter-spacing:.6px;padding:4px 10px;border-radius:999px;">${text}</span>`;
}

function facts(rows: [string, string][]): string {
  const tr = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:${MAIL_COLORS.subtle};font-size:13px;width:140px;vertical-align:top;">${escapeHtml(k)}</td>` +
        `<td style="padding:6px 0;color:${MAIL_COLORS.ink};font-size:13px;font-weight:600;vertical-align:top;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${MAIL_COLORS.line};border-bottom:1px solid ${MAIL_COLORS.line};margin:16px 0;">${tr}</table>`;
}

function highlight(items: { label: string; value: string }[]): string {
  const tr = items
    .map(
      (it, i) =>
        `<tr><td style="padding:13px 16px;${i < items.length - 1 ? `border-bottom:1px solid ${MAIL_COLORS.lineSoft};` : ''}">` +
        `<div style="font-size:12px;color:${MAIL_COLORS.subtle};margin-bottom:3px;">${escapeHtml(it.label)}</div>` +
        `<div style="font-size:15px;color:${MAIL_COLORS.ink};font-weight:600;font-family:Consolas,'SFMono-Regular',Menlo,monospace;">${escapeHtml(it.value)}</div></td></tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${MAIL_COLORS.line};border-radius:8px;margin:16px 0;background:${MAIL_COLORS.tableHead};">${tr}</table>`;
}

function cellHtml(cell: string | MailTableCell, align: 'left' | 'right', nowrap = false): string {
  const c: MailTableCell = typeof cell === 'string' ? { text: cell } : cell;
  const color = c.tone === 'danger' ? MAIL_COLORS.danger : c.tone === 'muted' ? MAIL_COLORS.subtle : MAIL_COLORS.ink;
  const weight = c.bold || c.tone === 'danger' ? '700' : '400';
  const font = c.mono ? "font-family:Consolas,'SFMono-Regular',Menlo,monospace;" : '';
  return `<td style="padding:9px 10px;font-size:13px;color:${color};font-weight:${weight};text-align:${align};border-bottom:1px solid ${MAIL_COLORS.lineSoft};vertical-align:top;${nowrap ? 'white-space:nowrap;' : ''}${font}">${escapeHtml(c.text)}</td>`;
}

function table(t: MailTable): string {
  const th = t.columns
    .map(
      (c) =>
        `<td${c.width ? ` width="${String(c.width)}"` : ''} style="padding:9px 10px;font-size:12px;color:${MAIL_COLORS.subtle};text-align:${c.align ?? 'left'};white-space:nowrap;border-bottom:1px solid ${MAIL_COLORS.line};background:${MAIL_COLORS.tableHead};font-weight:600;">${escapeHtml(c.label)}</td>`,
    )
    .join('');
  const tr = t.rows
    .map((row) => `<tr>${row.map((cell, i) => cellHtml(cell, t.columns[i]?.align ?? 'left', t.columns[i]?.nowrap ?? false)).join('')}</tr>`)
    .join('');
  const title = t.title
    ? `<div style="font-size:13px;font-weight:700;color:${MAIL_COLORS.ink};margin:6px 0 8px;">${escapeHtml(t.title)}</div>`
    : '';
  const note = t.note
    ? `<div style="font-size:12px;color:${MAIL_COLORS.subtle};margin-top:6px;">${escapeHtml(t.note)}</div>`
    : '';
  return `${title}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${MAIL_COLORS.line};border-radius:8px;border-collapse:separate;overflow:hidden;"><tr>${th}</tr>${tr}</table>${note}`;
}

function actionBox(a: NonNullable<MailLayoutContent['action']>): string {
  const bar = a.tone === 'danger' ? MAIL_COLORS.danger : MAIL_COLORS.link;
  const bg = a.tone === 'danger' ? '#fde2e2' : MAIL_COLORS.soft;
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;"><tr>` +
    `<td style="background:${bg};border-left:4px solid ${bar};border-radius:6px;padding:14px 16px;">` +
    `<div style="font-size:13px;font-weight:700;color:${MAIL_COLORS.ink};margin-bottom:4px;">${escapeHtml(a.title ?? 'Việc cần làm')}</div>` +
    `<div style="font-size:14px;color:${MAIL_COLORS.muted};line-height:1.6;">${escapeHtml(a.text)}</div></td></tr></table>`
  );
}

function button(label: string, url: string): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px;"><tr>` +
    `<td style="background:${MAIL_COLORS.button};border-radius:8px;">` +
    `<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:12px 26px;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">${escapeHtml(label)}</a>` +
    `</td></tr></table>`
  );
}

/** Dựng toàn bộ email theo khung OptiPackAI. Mọi chuỗi động đều được thoát HTML. */
export function renderOptiPackEmail(content: MailLayoutContent, logoUrl: string = DEFAULT_MAIL_LOGO_URL): string {
  const parts: string[] = [];
  if (content.severity) parts.push(badge(content.severity, content.badgeLabel));
  if (content.greeting) {
    parts.push(
      `<p style="margin:${content.severity ? '16px' : '0'} 0 4px;font-size:15px;color:${MAIL_COLORS.ink};">${escapeHtml(content.greeting)}</p>`,
    );
  }
  parts.push(
    `<h1 style="margin:${content.severity || content.greeting ? '12px' : '0'} 0 8px;font-size:21px;line-height:1.35;color:${MAIL_COLORS.ink};font-weight:700;">${escapeHtml(content.title)}</h1>`,
  );
  for (const p of content.paragraphs ?? []) parts.push(paragraph(p));
  if (content.highlight?.length) parts.push(highlight(content.highlight));
  if (content.facts?.length) parts.push(facts(content.facts));
  if (content.table?.rows.length) parts.push(table(content.table));
  if (content.action) parts.push(actionBox(content.action));
  if (content.cta) parts.push(button(content.cta.label, content.cta.url));
  if (content.afterCta) {
    parts.push(`<p style="margin:6px 0 0;font-size:12px;color:${MAIL_COLORS.subtle};">${escapeHtml(content.afterCta)}</p>`);
  }

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(content.title)}</title>
</head>
<body style="margin:0;padding:0;background:${MAIL_COLORS.page};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<span style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${MAIL_COLORS.page};">${escapeHtml(content.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${MAIL_COLORS.page};padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;">
<tr><td style="background:${MAIL_COLORS.header};border-radius:10px 10px 0 0;padding:18px 28px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle;width:42px;"><img src="${escapeHtml(logoUrl)}" width="32" height="32" alt="OptiPackAI" style="display:block;border:0;border-radius:16px;"></td>
<td style="vertical-align:middle;color:#ffffff;font-size:17px;font-weight:700;letter-spacing:.2px;">OptiPackAI</td>
<td align="right" style="vertical-align:middle;color:${MAIL_COLORS.headerMuted};font-size:12px;">Hệ thống quản lý đóng gói &amp; giao hàng</td>
</tr></table>
</td></tr>
<tr><td style="background:#ffffff;border:1px solid ${MAIL_COLORS.line};border-top:0;border-radius:0 0 10px 10px;padding:28px 28px 24px;">
${parts.join('\n')}
</td></tr>
<tr><td style="padding:16px 8px 0;color:${MAIL_COLORS.subtle};font-size:12px;line-height:1.6;text-align:center;">
Đây là email tự động, vui lòng không trả lời.<br>
<span style="color:${MAIL_COLORS.faint};">© 2026 OptiPackAI</span>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
