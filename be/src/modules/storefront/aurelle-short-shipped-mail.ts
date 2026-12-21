import { mailBrandFor, renderBrandedMail, type MailBrand } from './storefront-mail-brand';
import { mailBlocks } from './storefront-mail-blocks';

/**
 * 26/11/2026 — Email báo khách AURELLE khi kho giao thiếu (OptiPack gửi `short_shipped`).
 * Hàm thuần: chỉ dựng tiêu đề + HTML từ dữ liệu đơn, không gửi (bên gửi nằm ở mock server
 * `scripts/aurelle-portal/short-shipped-mailer.ts`). Phí ship giữ nguyên, chỉ trừ tiền món thiếu.
 */

export interface ShortShippedMailLine {
  productName: string;
  variant: string;
  ordered: number;
  short: number;
  unitPrice: number;
}

export interface ShortShippedMailInput {
  customerName: string;
  orderNumber: string;
  lines: ShortShippedMailLine[];
  totalAmount: number;
  shortAmount: number;
  /** Thiếu toàn bộ → website đã hủy đơn. */
  cancelled: boolean;
  orderUrl: string;
  /** 27/11/2026 — có = shop chờ khách đồng ý / hủy tới mốc này rồi mới đóng gói. */
  confirmDeadline?: Date | null;
  /** 11/12/2026 — tên shop in đầu email (AURELLE, Chợ Phiên…). Bỏ trống = STOREFRONT_NAME / AURELLE. */
  storeName?: string;
  /** 16/12/2026 — mã shop (aurelle, chophien) để dựng đúng khung email của shop. */
  storeCode?: string;
}

/**
 * 16/12/2026 — khung email theo nhận diện shop (storefront-mail-brand.ts) như các email khách khác.
 * Có `storeCode` (mock truyền MOCK_STORE_CODE) → đúng khung AURELLE / Chợ Phiên; không có → khung mặc định
 * mang tên shop (storeName / STOREFRONT_NAME / AURELLE).
 */
function brandOf(storeCode: string | undefined, storeName: string | undefined): MailBrand {
  const filled = (value: string | undefined): string | undefined => {
    const trimmed = value?.trim() ?? '';
    return trimmed.length > 0 ? trimmed : undefined;
  };
  if (storeCode?.trim()) return mailBrandFor(storeCode, storeName);
  const name = filled(storeName) ?? filled(process.env.STOREFRONT_NAME) ?? 'AURELLE';
  return name.toLowerCase() === 'aurelle' ? mailBrandFor('aurelle') : mailBrandFor('custom', name);
}

/** 27/11/2026 — giờ Việt Nam dạng "14:30 ngày 27/11". */
export function formatVnDeadline(at: Date): string {
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    hour12: false,
  }).formatToParts(at);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('hour')}:${get('minute')} ngày ${get('day')}/${get('month')}`;
}

export function formatVnd(value: number): string {
  // 21/12/2026 (Thuận chốt) — giá dạng 80,000₫ cho khớp website AURELLE / Chợ Phiên.
  return `${Math.round(value).toLocaleString('en-US')}₫`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildShortShippedEmail(input: ShortShippedMailInput): { subject: string; html: string } {
  const brand = brandOf(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const lines = input.lines.filter((l) => l.short > 0);
  const due = Math.max(0, Math.round(input.totalAmount - input.shortAmount));
  const order = escapeHtml(input.orderNumber);
  const subject = input.cancelled
    ? `Đơn ${input.orderNumber} đã bị hủy do hết hàng`
    : `Đơn ${input.orderNumber} được giao thiếu ${String(lines.reduce((s, l) => s + l.short, 0))} sản phẩm`;

  const rows = lines
    .map(
      (l) => `<tr>
  <td style="padding:10px 0;border-top:1px solid ${brand.line};font-size:14px">${escapeHtml(l.productName)}${l.variant.trim() ? `<br><span style="color:${brand.muted};font-size:13px">${escapeHtml(l.variant)}</span>` : ''}</td>
  <td style="padding:10px 0 10px 10px;border-top:1px solid ${brand.line};font-size:14px;text-align:center">${String(l.ordered)}</td>
  <td style="padding:10px 0 10px 10px;border-top:1px solid ${brand.line};font-size:14px;text-align:center">${String(l.ordered - l.short)}</td>
  <td style="padding:10px 0 10px 10px;border-top:1px solid ${brand.line};font-size:14px;text-align:right;white-space:nowrap">${formatVnd(l.unitPrice * l.short)}</td>
</tr>`,
    )
    .join('');

  const money = input.cancelled
    ? b.notice('Đơn hàng thanh toán khi nhận hàng (COD) nên bạn chưa bị trừ tiền.')
    : `${b.totals([
      ['Tổng đơn ban đầu', formatVnd(input.totalAmount)],
      ['Giảm trừ phần giao thiếu', `− ${formatVnd(input.shortAmount)}`],
      ['Số tiền cần trả khi nhận hàng', formatVnd(due)],
    ])}
<p style="margin:-8px 0 18px;color:${brand.muted};font-size:13px">Phí vận chuyển giữ nguyên vì đơn vẫn được giao trong một kiện.</p>`;

  const waiting = !input.cancelled && input.confirmDeadline ? input.confirmDeadline : null;
  const intro = input.cancelled
    ? `Rất tiếc, kho không còn hàng cho đơn <strong>${order}</strong> nên đơn đã được hủy.`
    : waiting
      ? `Kho không đủ hàng cho một số sản phẩm trong đơn <strong>${order}</strong>. Shop có thể giao phần có sẵn và không tính tiền phần thiếu — nhưng cần bạn xác nhận trước.`
      : `Kho không đủ hàng cho một số sản phẩm trong đơn <strong>${order}</strong>. Chúng tôi sẽ giao phần có sẵn và không tính tiền phần thiếu.`;
  const ask = waiting
    ? b.notice(`Vui lòng mở trang đơn hàng và chọn <strong>Đồng ý nhận phần có sẵn</strong> hoặc <strong>Hủy đơn</strong> trước <strong>${formatVnDeadline(waiting)}</strong>. Nếu không nhận được phản hồi, shop sẽ giao phần có sẵn; bạn vẫn có thể từ chối nhận khi shipper giao mà không mất phí.`, true)
    : '';

  const body = `${b.heading(`Đơn hàng ${input.orderNumber}`, input.cancelled ? 'Đơn hàng đã bị hủy do hết hàng' : waiting ? 'Cần bạn xác nhận giao thiếu' : 'Đơn hàng được giao thiếu')}
${b.greeting(input.customerName)}
${b.paragraph(intro, true)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px">
<tr><td style="padding:0 0 6px;color:${brand.muted};font-size:12px">Sản phẩm</td><td style="padding:0 0 6px 10px;color:${brand.muted};font-size:12px;text-align:center">Đặt</td><td style="padding:0 0 6px 10px;color:${brand.muted};font-size:12px;text-align:center">Giao</td><td style="padding:0 0 6px 10px;color:${brand.muted};font-size:12px;text-align:right">Giảm trừ</td></tr>
${rows}
</table>
${money}
${ask}
${b.paragraph('Xin lỗi vì sự bất tiện này.')}
${b.button(input.orderUrl, waiting ? 'Xác nhận trên trang đơn hàng' : 'Xem chi tiết đơn hàng')}`;
  return {
    subject,
    html: renderBrandedMail(brand, {
      preheader: input.cancelled ? 'Đơn thanh toán khi nhận hàng nên bạn chưa bị trừ tiền.' : `Số tiền cần trả khi nhận hàng: ${formatVnd(due)}.`,
      bodyHtml: body,
    }),
  };
}

export interface BackorderMailInput {
  customerName: string;
  orderNumber: string;
  lines: { productName: string; variant: string; missing: number }[];
  orderUrl: string;
  /** 11/12/2026 — như ShortShippedMailInput.storeName. */
  storeName?: string;
  storeCode?: string;
}

/** 27/11/2026 — kho lấy lại mà tồn không đủ: báo khách đơn đang chờ bổ sung hàng, có thể hủy miễn phí. */
export function buildBackorderEmail(input: BackorderMailInput): { subject: string; html: string } {
  const brand = brandOf(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const order = escapeHtml(input.orderNumber);
  const subject = `Đơn ${input.orderNumber} đang chờ shop bổ sung hàng`;
  const body = `${b.heading(`Đơn hàng ${input.orderNumber}`, 'Đang chờ shop bổ sung hàng')}
${b.greeting(input.customerName)}
${b.paragraph(`Một số sản phẩm trong đơn <strong>${order}</strong> hiện tạm hết hàng. Shop đang bổ sung và sẽ giao ngay khi có đủ hàng.`, true)}
${b.items('Sản phẩm đang thiếu', input.lines.map((l) => ({ productName: l.productName, variant: l.variant, quantity: l.missing })), 'Thiếu')}
${b.notice('Nếu không muốn chờ, bạn có thể <strong>hủy đơn miễn phí</strong> trên trang đơn hàng. Đơn thanh toán khi nhận hàng (COD) nên bạn chưa bị trừ tiền.', true)}
${b.paragraph('Xin lỗi vì sự chậm trễ này.')}
${b.button(input.orderUrl, 'Xem đơn hàng')}`;
  return { subject, html: renderBrandedMail(brand, { preheader: 'Bạn có thể hủy đơn miễn phí nếu không muốn chờ.', bodyHtml: body }) };
}
