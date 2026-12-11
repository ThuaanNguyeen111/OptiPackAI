import { escapeMailText as esc, mailBrandFor, renderBrandedMail } from './storefront-mail-brand';
import { formatVnd } from './aurelle-short-shipped-mail';

/**
 * 11/12/2026 — 2 email hỏa tốc thiếu hàng (Thuận duyệt nội dung). Hàm thuần: dựng tiêu đề + HTML theo
 * nhận diện của shop (storefront-mail-brand.ts); bên gửi nằm ở mock server (short-shipped-mailer.ts).
 *  - Đơn nhiều món: hỏi khách nhận phần còn lại hay hủy trước hạn (30 phút), quá hạn đơn tự hủy.
 *  - Đơn không còn món giao được (1 món): đã hủy, xin lỗi. Biến thể `timeout`: khách không chọn kịp.
 */
export interface ExpressMailLine {
  productName: string;
  variant: string;
  short: number;
}

export interface ExpressAskInput {
  storeCode: string;
  storeName?: string;
  orderNumber: string;
  customerName: string;
  lines: ExpressMailLine[];
  totalAmount: number;
  shortAmount: number;
  deadline: Date;
  orderUrl: string;
}

export interface ExpressCancelledInput {
  storeCode: string;
  storeName?: string;
  orderNumber: string;
  customerName: string;
  lines: ExpressMailLine[];
  /** qc = hàng không đạt kiểm tra, không còn món giao được; timeout = khách không chọn trước hạn. */
  reason: 'qc' | 'timeout';
  orderUrl: string;
}

/** "720000123" → "#720000123"; mã đã có tiền tố giữ nguyên. */
export function orderLabel(orderNumber: string): string {
  const trimmed = orderNumber.trim();
  return /^\d+$/.test(trimmed) ? `#${trimmed}` : trimmed;
}

/** Giờ Việt Nam "15:40". */
export function formatVnClock(at: Date): string {
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false }).format(at);
}

function productList(lines: ExpressMailLine[]): string {
  const names = lines.map((l) => {
    const variant = l.variant.trim() ? ` ${l.variant.trim()}` : '';
    const count = l.short > 1 ? ` (${String(l.short)} cái)` : '';
    return `<strong>${esc(l.productName)}${esc(variant)}${esc(count)}</strong>`;
  });
  if (names.length <= 1) return names[0] ?? 'một sản phẩm';
  return `${names.slice(0, -1).join(', ')} và ${names[names.length - 1] ?? ''}`;
}

export function buildExpressAskEmail(input: ExpressAskInput): { subject: string; html: string } {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const label = orderLabel(input.orderNumber);
  const clock = formatVnClock(input.deadline);
  const due = Math.max(0, Math.round(input.totalAmount - input.shortAmount));
  const subject = `Đơn ${label} — cần bạn xác nhận trước ${clock}`;
  const body = `<p style="margin:0 0 6px;color:${brand.muted};font-size:12px;letter-spacing:1px;text-transform:uppercase">Đơn hỏa tốc ${esc(label)}</p>
<p style="margin:0 0 16px;font-size:20px;line-height:1.3"><strong>Cần bạn xác nhận trước ${esc(clock)}</strong></p>
<p style="margin:0 0 12px">Chào ${esc(input.customerName)},</p>
<p style="margin:0 0 16px">Trong lúc kiểm tra chất lượng trước khi giao, sản phẩm ${productList(input.lines)} không đạt tiêu chuẩn và hiện chưa có hàng thay thế. Để đơn hỏa tốc vẫn kịp giao, bạn chọn giúp:</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid ${brand.line}">
<tr><td style="padding:12px 14px;border-bottom:1px solid ${brand.line}"><strong>Nhận các sản phẩm còn lại</strong><br>
<span style="color:${brand.muted};font-size:14px">Số tiền cần trả khi nhận hàng còn <strong style="color:${brand.ink}">${formatVnd(due)}</strong> (đã trừ ${formatVnd(input.shortAmount)}, phí giao giữ nguyên).</span></td></tr>
<tr><td style="padding:12px 14px"><strong>Hủy đơn</strong><br>
<span style="color:${brand.muted};font-size:14px">Bạn không phải trả gì.</span></td></tr>
</table>
<p style="margin:0 0 22px">${brand.button(input.orderUrl, 'Chọn trên trang đơn hàng')}</p>
<p style="margin:0;padding:12px 14px;background:${brand.noticeBg};color:${brand.noticeInk};font-size:14px">Nếu chưa nhận được lựa chọn của bạn trước <strong>${esc(clock)}</strong>, đơn sẽ tự hủy để bạn không phải chờ.</p>`;
  return {
    subject,
    html: renderBrandedMail(brand, { preheader: `Chọn nhận các sản phẩm còn lại hoặc hủy đơn trước ${clock}.`, bodyHtml: body }),
  };
}

export function buildExpressCancelledEmail(input: ExpressCancelledInput): { subject: string; html: string } {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const label = orderLabel(input.orderNumber);
  const subject = `Đơn ${label} đã được hủy`;
  const why = input.reason === 'timeout'
    ? `Shop chưa nhận được lựa chọn của bạn trong thời hạn cho đơn hỏa tốc ${esc(label)}, nên đơn đã được hủy để bạn không phải chờ.`
    : `Trong lúc kiểm tra chất lượng trước khi giao, sản phẩm ${productList(input.lines)} không đạt tiêu chuẩn và hiện chưa có hàng thay thế, nên shop không thể giao trong khung giờ hỏa tốc.`;
  const body = `<p style="margin:0 0 6px;color:${brand.muted};font-size:12px;letter-spacing:1px;text-transform:uppercase">Đơn hỏa tốc ${esc(label)}</p>
<p style="margin:0 0 16px;font-size:20px;line-height:1.3"><strong>Đơn ${esc(label)} đã được hủy</strong></p>
<p style="margin:0 0 12px">Chào ${esc(input.customerName)},</p>
<p style="margin:0 0 12px">${why}</p>
<p style="margin:0 0 12px">Đơn đã được hủy; đơn thanh toán khi nhận hàng nên bạn không bị trừ tiền.</p>
<p style="margin:0 0 22px">Shop xin lỗi vì sự bất tiện này.</p>
<p style="margin:0">${brand.button(input.orderUrl, 'Xem đơn hàng')}</p>`;
  return {
    subject,
    html: renderBrandedMail(brand, { preheader: 'Bạn không bị trừ tiền cho đơn này.', bodyHtml: body }),
  };
}
