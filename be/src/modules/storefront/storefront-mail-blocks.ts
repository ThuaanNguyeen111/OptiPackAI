import { escapeMailText as esc, type MailBrand } from './storefront-mail-brand';

/**
 * 16/12/2026 — các khối dựng sẵn cho email khách theo nhận diện từng shop (storefront-mail-brand.ts):
 * nhãn nhỏ + tiêu đề, đoạn văn, bảng thông tin, bảng sản phẩm, dòng tiền, ô lưu ý, nút.
 * Mọi chuỗi truyền vào là chữ thường (chưa escape); hàm tự escape.
 */

export function formatVnd(value: number): string {
  // 21/12/2026 (Thuận chốt) — giá dạng 80,000₫ cho khớp website AURELLE / Chợ Phiên.
  return `${Math.round(value).toLocaleString('en-US')}₫`;
}

/** Giờ Việt Nam "14:30, 16/12/2026". */
export function formatVnDateTime(at: Date): string {
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hour12: false,
  }).formatToParts(at);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('hour')}:${get('minute')}, ${get('day')}/${get('month')}/${get('year')}`;
}

/** "720000123" → "#720000123"; mã đã có tiền tố (KA-…) giữ nguyên. */
export function orderLabel(orderNumber: string): string {
  const trimmed = orderNumber.trim();
  return /^\d+$/.test(trimmed) ? `#${trimmed}` : trimmed;
}

export interface MailItemLine {
  productName: string;
  variant?: string;
  quantity: number;
  /** Có = hiện cột thành tiền. */
  amount?: number;
  /** Có = hiện thêm 1 dòng chữ nhỏ dưới tên (VD lý do trả hàng). */
  note?: string;
}

export function mailBlocks(brand: MailBrand) {
  const muted = `color:${brand.muted}`;
  return {
    heading(eyebrow: string, title: string): string {
      return `<p style="margin:0 0 6px;${muted};font-size:12px;letter-spacing:1px;text-transform:uppercase">${esc(eyebrow)}</p>
<p style="margin:0 0 18px;font-size:21px;line-height:1.3;color:${brand.ink}"><strong>${esc(title)}</strong></p>`;
    },
    greeting(name: string): string {
      return `<p style="margin:0 0 12px">Chào ${esc(name)},</p>`;
    },
    /** Đoạn văn; `html` = đã escape sẵn (cho phép <strong>). */
    paragraph(text: string, html = false): string {
      return `<p style="margin:0 0 16px">${html ? text : esc(text)}</p>`;
    },
    facts(rows: [string, string][]): string {
      if (rows.length === 0) return '';
      const body = rows.map(([label, value], i) => `<tr>
<td style="padding:9px 0;${i > 0 ? `border-top:1px solid ${brand.line};` : ''}${muted};font-size:14px;width:40%;vertical-align:top">${esc(label)}</td>
<td style="padding:9px 0;${i > 0 ? `border-top:1px solid ${brand.line};` : ''}font-size:14px;vertical-align:top"><strong>${esc(value)}</strong></td></tr>`).join('');
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border-top:1px solid ${brand.line};border-bottom:1px solid ${brand.line}">${body}</table>`;
    },
    items(title: string, lines: MailItemLine[], quantityLabel = 'SL'): string {
      if (lines.length === 0) return '';
      const withAmount = lines.some((l) => l.amount !== undefined);
      const rows = lines.map((l) => `<tr>
<td style="padding:10px 0;border-top:1px solid ${brand.line};font-size:14px;vertical-align:top">${esc(l.productName)}${l.variant?.trim() ? `<br><span style="${muted};font-size:13px">${esc(l.variant.trim())}</span>` : ''}${l.note ? `<br><span style="${muted};font-size:13px">${esc(l.note)}</span>` : ''}</td>
<td style="padding:10px 0 10px 12px;border-top:1px solid ${brand.line};font-size:14px;text-align:center;vertical-align:top;white-space:nowrap">${String(l.quantity)}</td>
${withAmount ? `<td style="padding:10px 0 10px 12px;border-top:1px solid ${brand.line};font-size:14px;text-align:right;vertical-align:top;white-space:nowrap">${l.amount !== undefined ? formatVnd(l.amount) : ''}</td>` : ''}</tr>`).join('');
      return `<p style="margin:0 0 6px;${muted};font-size:12px;letter-spacing:1px;text-transform:uppercase">${esc(title)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px">
<tr><td style="padding:0 0 6px;${muted};font-size:12px">Sản phẩm</td><td style="padding:0 0 6px 12px;${muted};font-size:12px;text-align:center">${esc(quantityLabel)}</td>${withAmount ? `<td style="padding:0 0 6px 12px;${muted};font-size:12px;text-align:right">Thành tiền</td>` : ''}</tr>
${rows}</table>`;
    },
    /** Dòng tiền; dòng cuối in đậm (tổng). */
    totals(rows: [string, string][]): string {
      if (rows.length === 0) return '';
      const body = rows.map(([label, value], i) => {
        const last = i === rows.length - 1;
        return `<tr><td style="padding:${last ? '10px 0 0' : '3px 0'};font-size:${last ? '15px' : '14px'};${last ? `border-top:1px solid ${brand.ink}` : muted}">${last ? `<strong>${esc(label)}</strong>` : esc(label)}</td>
<td style="padding:${last ? '10px 0 0' : '3px 0'};font-size:${last ? '15px' : '14px'};text-align:right;white-space:nowrap;${last ? `border-top:1px solid ${brand.ink}` : ''}">${last ? `<strong>${esc(value)}</strong>` : esc(value)}</td></tr>`;
      }).join('');
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">${body}</table>`;
    },
    /** Một con số nổi bật (VD số tiền hoàn). */
    highlight(label: string, value: string, sub?: string): string {
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid ${brand.line}"><tr><td style="padding:14px 16px">
<span style="${muted};font-size:12px;letter-spacing:1px;text-transform:uppercase">${esc(label)}</span><br>
<span style="font-size:24px;color:${brand.ink}"><strong>${esc(value)}</strong></span>${sub ? `<br><span style="${muted};font-size:13px">${esc(sub)}</span>` : ''}</td></tr></table>`;
    },
    /** Khối địa chỉ / ghi chú có tiêu đề nhỏ. */
    box(title: string, lines: string[]): string {
      const content = lines.filter((l) => l.trim()).map((l) => esc(l)).join('<br>');
      if (!content) return '';
      return `<p style="margin:0 0 6px;${muted};font-size:12px;letter-spacing:1px;text-transform:uppercase">${esc(title)}</p>
<p style="margin:0 0 18px;font-size:14px">${content}</p>`;
    },
    notice(text: string, html = false): string {
      return `<p style="margin:0 0 20px;padding:12px 14px;background:${brand.noticeBg};color:${brand.noticeInk};font-size:14px">${html ? text : esc(text)}</p>`;
    },
    button(href: string, label: string): string {
      return `<p style="margin:4px 0 0">${brand.button(href, label)}</p>`;
    },
  };
}
