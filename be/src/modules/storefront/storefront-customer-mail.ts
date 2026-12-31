import { mailBrandFor, renderBrandedMail } from './storefront-mail-brand';
import { formatVnd, formatVnDateTime, mailBlocks, orderLabel, type MailItemLine } from './storefront-mail-blocks';

/**
 * 16/12/2026 — 6 email gửi khách website (AURELLE, Chợ Phiên…) theo nhận diện từng shop (Thuận duyệt danh sách):
 *  #1 Đặt hàng thành công · #3 Giao hàng thành công · #4 Giao hàng không thành công (mỗi lần) ·
 *  #5 Đơn đã bị hủy (khách hủy / shop hủy, kèm lý do) · #6 Đã nhận yêu cầu trả hàng ·
 *  #8 Hoàn tất trả hàng — chỉ gửi lúc `closed`, ghi số tiền hoàn (đổi hàng thì không có số tiền).
 * Hàm thuần: chỉ dựng tiêu đề + HTML. Bên gửi: BE (storefront-customer-mailer.ts — #1, #5 khách hủy, #6)
 * và mock Open API (scripts/aurelle-portal/short-shipped-mailer.ts — #3, #4, #5 shop hủy, #8).
 * Nội dung chỉ lấy từ dữ liệu đơn / yêu cầu; câu chữ chính sách (hủy khi kho chưa lấy hàng, trả hàng 15 ngày,
 * hoàn theo phương thức thanh toán ban đầu) lấy đúng như website đang ghi.
 */

export interface CustomerMailBase {
  storeCode: string;
  storeName?: string;
  customerName: string;
  orderNumber: string;
  /** Trang đơn (hoặc trang yêu cầu trả hàng) trên website. */
  url: string;
}

export interface MailResult { subject: string; html: string }

const COD_NOTE = 'Đơn thanh toán khi nhận hàng (COD) nên bạn không bị trừ tiền.';

function render(input: CustomerMailBase, preheader: string, body: string): string {
  return renderBrandedMail(mailBrandFor(input.storeCode, input.storeName), { preheader, bodyHtml: body });
}

// ---------------------------------------------------------------- #1 Đặt hàng thành công

export interface OrderPlacedMailInput extends CustomerMailBase {
  placedAt: Date;
  items: MailItemLine[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  deliveryOption: 'standard' | 'express';
  promisedDeliveryAt?: Date | null;
  address: { recipientName: string; phone: string; addressLine: string; ward: string; district?: string; province: string };
  customerNote?: string;
}

export function buildOrderPlacedEmail(input: OrderPlacedMailInput): MailResult {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const label = orderLabel(input.orderNumber);
  const delivery = input.deliveryOption === 'express'
    ? `Hỏa tốc${input.promisedDeliveryAt ? ` — dự kiến giao trước ${formatVnDateTime(input.promisedDeliveryAt)}` : ''}`
    : 'Tiêu chuẩn';
  const a = input.address;
  const body = [
    b.heading(`Đơn hàng ${label}`, 'Đặt hàng thành công'),
    b.greeting(input.customerName),
    b.paragraph(`Cảm ơn bạn đã đặt hàng tại ${brand.name}. Shop đã nhận đơn và sẽ chuẩn bị hàng cho bạn.`),
    b.facts([
      ['Mã đơn hàng', label],
      ['Thời gian đặt', formatVnDateTime(input.placedAt)],
      ['Hình thức giao', delivery],
      ['Thanh toán', 'Thanh toán khi nhận hàng (COD)'],
    ]),
    b.items('Sản phẩm', input.items),
    b.totals([
      ['Tạm tính', formatVnd(input.subtotal)],
      ['Phí giao hàng', formatVnd(input.shippingFee)],
      ...(input.discount > 0 ? ([['Giảm giá', `− ${formatVnd(input.discount)}`]] as [string, string][]) : []),
      ['Tổng thanh toán', formatVnd(input.total)],
    ]),
    b.box('Giao đến', [`${a.recipientName} · ${a.phone}`, [a.addressLine, a.ward, a.district ?? '', a.province].filter((x) => x.trim()).join(', ')]),
    input.customerNote?.trim() ? b.box('Ghi chú của bạn', [input.customerNote.trim()]) : '',
    b.notice('Bạn có thể tự hủy đơn trên trang đơn hàng khi kho chưa lấy hàng.'),
    b.button(input.url, 'Xem đơn hàng'),
  ].join('\n');
  return {
    subject: `Đặt hàng thành công — đơn ${label}`,
    html: render(input, `Shop đã nhận đơn ${label}, tổng thanh toán ${formatVnd(input.total)}.`, body),
  };
}

// ---------------------------------------------------------------- #3 Giao hàng thành công

export interface DeliveredMailInput extends CustomerMailBase {
  deliveredAt: Date;
  items: MailItemLine[];
  total: number;
  returnWindowDays: number;
  /** Khách chỉ nhận được một phần: lý do phần còn lại không tới. */
  partialReason?: string | null;
}

export function buildDeliveredEmail(input: DeliveredMailInput): MailResult {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const label = orderLabel(input.orderNumber);
  const body = [
    b.heading(`Đơn hàng ${label}`, input.partialReason ? 'Đã giao một phần đơn hàng' : 'Giao hàng thành công'),
    b.greeting(input.customerName),
    b.paragraph(input.partialReason
      ? `Bạn đã nhận được một phần đơn ${label}. ${input.partialReason} Phần này không tính tiền.`
      : `Đơn ${label} đã được giao tới bạn lúc ${formatVnDateTime(input.deliveredAt)}. Cảm ơn bạn đã mua sắm tại ${brand.name}.`),
    b.items('Sản phẩm đã nhận', input.items),
    b.totals([['Tổng thanh toán', formatVnd(input.total)]]),
    b.notice(`Nếu sản phẩm có vấn đề, bạn có thể gửi yêu cầu trả hàng trên trang đơn hàng trong ${String(input.returnWindowDays)} ngày kể từ khi nhận hàng.`),
    b.button(input.url, 'Xem đơn hàng'),
  ].join('\n');
  return { subject: input.partialReason ? `Đơn ${label} đã giao một phần` : `Đơn ${label} đã được giao thành công`, html: render(input, 'Cảm ơn bạn đã mua sắm cùng shop.', body) };
}

// ---------------------------------------------------------------- #4 Giao hàng không thành công

export interface DeliveryFailedMailInput extends CustomerMailBase {
  failedAt: Date;
  reason?: string | null;
  carrier?: string | null;
  trackingCode?: string | null;
  phone?: string | null;
}

export function buildDeliveryFailedEmail(input: DeliveryFailedMailInput): MailResult {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const label = orderLabel(input.orderNumber);
  const facts: [string, string][] = [['Mã đơn hàng', label], ['Thời điểm', formatVnDateTime(input.failedAt)]];
  if (input.reason?.trim()) facts.push(['Lý do', input.reason.trim()]);
  if (input.carrier?.trim()) facts.push(['Đơn vị vận chuyển', input.carrier.trim()]);
  if (input.trackingCode?.trim()) facts.push(['Mã vận đơn', input.trackingCode.trim()]);
  const phone = input.phone?.trim();
  const body = [
    b.heading(`Đơn hàng ${label}`, 'Giao hàng chưa thành công'),
    b.greeting(input.customerName),
    b.paragraph(`Người giao hàng chưa giao được đơn ${label} cho bạn.`),
    b.facts(facts),
    b.notice(`Shop và đơn vị vận chuyển sẽ sắp xếp giao lại. ${phone ? `Bạn vui lòng để ý điện thoại số ${phone} để nhận cuộc gọi của người giao hàng.` : 'Bạn vui lòng để ý điện thoại để nhận cuộc gọi của người giao hàng.'}`),
    b.button(input.url, 'Xem đơn hàng'),
  ].join('\n');
  return { subject: `Đơn ${label} giao chưa thành công`, html: render(input, 'Shop sẽ sắp xếp giao lại đơn của bạn.', body) };
}

// ---------------------------------------------------------------- Kiện hàng bị thất lạc, hỏi khách

export interface ParcelLostMailInput extends CustomerMailBase {
  items: MailItemLine[];
  inStock: boolean;
}

export function buildParcelLostEmail(input: ParcelLostMailInput): MailResult {
  const b = mailBlocks(mailBrandFor(input.storeCode, input.storeName));
  const label = orderLabel(input.orderNumber);
  const body = [
    b.heading(`Đơn hàng ${label}`, 'Kiện hàng của bạn bị thất lạc'),
    b.greeting(input.customerName),
    b.paragraph(`Đơn vị vận chuyển đã làm mất hàng trong đơn ${label} trên đường giao tới bạn. Shop xin lỗi vì sự cố này.`),
    b.items('Sản phẩm bị mất', input.items),
    b.notice(`Bạn có thể chọn nhận gửi lại đúng các sản phẩm này, không mất thêm phí, hoặc không nhận nữa. Phần không nhận sẽ không tính tiền.${input.inStock ? '' : ' Sản phẩm đang tạm hết hàng nên gửi lại có thể lâu hơn bình thường.'}`),
    b.button(input.url, 'Chọn cách xử lý'),
  ].join('\n');
  return { subject: `Đơn ${label}: kiện hàng bị thất lạc, bạn muốn gửi lại không?`, html: render(input, 'Chọn nhận gửi lại hoặc không nhận nữa.', body) };
}

// ---------------------------------------------------------------- Đơn đi chung kiện với đơn khác

export interface SharedDeliveryMailInput extends CustomerMailBase {
  others: { number: string; shop: string }[];
  /** Tiền shipper thu một lần cho cả kiện; null = không thu, chưa rõ, hoặc hàng nằm ở nhiều kiện. */
  collectAmount: number | null;
}

export function buildSharedDeliveryEmail(input: SharedDeliveryMailInput): MailResult {
  const b = mailBlocks(mailBrandFor(input.storeCode, input.storeName));
  const label = orderLabel(input.orderNumber);
  const others = input.others.map((o) => `${orderLabel(o.number)} (${o.shop})`).join(', ');
  const body = [
    b.heading(`Đơn hàng ${label}`, 'Các đơn của bạn được giao chung một kiện'),
    b.greeting(input.customerName),
    b.paragraph(`Đơn ${label} được đóng chung kiện với đơn ${others} vì cùng người nhận và địa chỉ.`),
    ...(input.collectAmount
      ? [b.notice(`Shipper thu một lần cho cả kiện: ${formatVnd(input.collectAmount)}. Số tiền này đã gồm tất cả các đơn trên.`)]
      : []),
    b.paragraph('Muốn trả một trong các đơn, bạn cứ nhận kiện hàng rồi gửi yêu cầu trả cho đơn đó. Từ chối nhận kiện thì tất cả các đơn đều quay về.'),
    b.button(input.url, 'Xem đơn hàng'),
  ].join('\n');
  return { subject: `Đơn ${label} được giao chung kiện với đơn khác của bạn`, html: render(input, 'Các đơn cùng người nhận được đóng chung kiện.', body) };
}

// ---------------------------------------------------------------- Giao lại sau khi giao thất bại

export interface RedeliveryMailInput extends CustomerMailBase {
  tripNo: number;
  /** Tổng phí khách trả thêm vì các lần giao chưa tới; 0 = shop trả. */
  extraFee: number;
  collectAmount: number | null;
  trackingCode: string | null;
}

export function buildRedeliveryEmail(input: RedeliveryMailInput): MailResult {
  const b = mailBlocks(mailBrandFor(input.storeCode, input.storeName));
  const label = orderLabel(input.orderNumber);
  const body = [
    b.heading(`Đơn hàng ${label}`, 'Đơn hàng được giao lại'),
    b.greeting(input.customerName),
    b.paragraph(`Lần giao trước chưa tới được bạn. Shop đang gửi lại đơn ${label}, đây là lần giao thứ ${String(input.tripNo)}.`),
    b.facts([
      ['Mã đơn hàng', label],
      ...(input.trackingCode ? ([['Mã vận đơn', input.trackingCode]] as [string, string][]) : []),
      ['Phí giao lại', input.extraFee > 0 ? formatVnd(input.extraFee) : 'Shop trả, bạn không phải trả thêm'],
    ]),
    ...(input.collectAmount ? [b.notice(`Bạn trả shipper ${formatVnd(input.collectAmount)} khi nhận hàng.`)] : []),
    b.button(input.url, 'Xem đơn hàng'),
  ].join('\n');
  return { subject: `Đơn ${label} được giao lại`, html: render(input, 'Shop đang gửi lại đơn hàng của bạn.', body) };
}

// ---------------------------------------------------------------- #5 Đơn hàng đã bị hủy

export interface OrderCancelledMailInput extends CustomerMailBase {
  source: 'customer' | 'seller';
  reason?: string | null;
  items: MailItemLine[];
  total: number;
}

export function buildOrderCancelledEmail(input: OrderCancelledMailInput): MailResult {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const label = orderLabel(input.orderNumber);
  const reason = input.reason?.trim() ?? '';
  const intro = input.source === 'customer'
    ? `Theo yêu cầu của bạn, đơn ${label} đã được hủy.`
    : `Rất tiếc, shop đã hủy đơn ${label} của bạn.`;
  const body = [
    b.heading(`Đơn hàng ${label}`, 'Đơn hàng đã được hủy'),
    b.greeting(input.customerName),
    b.paragraph(intro),
    b.facts([
      ['Mã đơn hàng', label],
      ['Người hủy', input.source === 'customer' ? 'Bạn' : 'Shop'],
      ...(reason ? ([['Lý do', reason]] as [string, string][]) : []),
    ]),
    b.items('Sản phẩm trong đơn', input.items),
    b.totals([['Tổng đơn', formatVnd(input.total)]]),
    b.notice(COD_NOTE),
    input.source === 'seller' ? b.paragraph('Shop xin lỗi vì sự bất tiện này.') : '',
    b.button(input.url, 'Xem đơn hàng'),
  ].join('\n');
  return { subject: `Đơn ${label} đã được hủy`, html: render(input, COD_NOTE, body) };
}

// ---------------------------------------------------------------- #6 Đã nhận yêu cầu trả hàng

export type ReturnType = 'return_refund' | 'refund_only' | 'exchange';

const RETURN_TYPE_LABELS: Record<ReturnType, string> = {
  return_refund: 'Trả hàng và hoàn tiền',
  refund_only: 'Chỉ hoàn tiền (không trả hàng)',
  exchange: 'Đổi hàng',
};

const REQUEST_WORD: Record<ReturnType, string> = {
  return_refund: 'trả hàng',
  refund_only: 'hoàn tiền',
  exchange: 'đổi hàng',
};

export interface ReturnRequestedMailInput extends CustomerMailBase {
  type: ReturnType;
  requestedAt: Date;
  /** `note` = lý do của từng món. */
  items: MailItemLine[];
  exchangeItems?: MailItemLine[];
  customerNote?: string;
}

export function buildReturnRequestedEmail(input: ReturnRequestedMailInput): MailResult {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const label = orderLabel(input.orderNumber);
  const word = REQUEST_WORD[input.type];
  const body = [
    b.heading(`Đơn hàng ${label}`, `Đã nhận yêu cầu ${word}`),
    b.greeting(input.customerName),
    b.paragraph(`Shop đã nhận yêu cầu ${word} của bạn cho đơn ${label}.`),
    b.facts([
      ['Mã đơn hàng', label],
      ['Hình thức', RETURN_TYPE_LABELS[input.type]],
      ['Thời gian gửi', formatVnDateTime(input.requestedAt)],
    ]),
    b.items(input.type === 'refund_only' ? 'Sản phẩm cần hoàn tiền' : 'Sản phẩm gửi trả', input.items),
    input.exchangeItems?.length ? b.items('Đổi sang', input.exchangeItems) : '',
    input.customerNote?.trim() ? b.box('Ghi chú của bạn', [input.customerNote.trim()]) : '',
    b.notice(`Shop sẽ xem xét và phản hồi yêu cầu của bạn. Kết quả được cập nhật trên trang yêu cầu ${word}.`),
    b.button(input.url, 'Xem yêu cầu'),
  ].join('\n');
  return { subject: `Đã nhận yêu cầu ${word} — đơn ${label}`, html: render(input, 'Shop sẽ xem xét và phản hồi yêu cầu của bạn.', body) };
}

// ---------------------------------------------------------------- #8 Hoàn tất trả hàng (closed)

export interface ReturnCompletedMailInput extends CustomerMailBase {
  type: ReturnType;
  refundAmount: number;
  refundedAt?: Date | null;
  items: MailItemLine[];
  /** Tên món không được hoàn tiền vì không đạt khi kiểm. */
  notRefunded?: string[];
  decisionNote?: string | null;
}

export function buildReturnCompletedEmail(input: ReturnCompletedMailInput): MailResult {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const label = orderLabel(input.orderNumber);
  const refunded = input.type !== 'exchange' && input.refundAmount > 0;
  const title = refunded ? 'Đã hoàn tiền cho bạn' : `Yêu cầu ${REQUEST_WORD[input.type]} đã hoàn tất`;
  const intro = input.type === 'refund_only'
    ? `Shop đã hoàn tất yêu cầu hoàn tiền của bạn cho đơn ${label}.`
    : `Shop đã nhận hàng bạn gửi trả và hoàn tất yêu cầu ${REQUEST_WORD[input.type]} cho đơn ${label}.`;
  const body = [
    b.heading(`Đơn hàng ${label}`, title),
    b.greeting(input.customerName),
    b.paragraph(intro),
    refunded
      ? b.highlight('Số tiền hoàn', formatVnd(input.refundAmount),
        `Tiền được hoàn theo phương thức thanh toán ban đầu${input.refundedAt ? ` — ngày ${formatVnDateTime(input.refundedAt).split(', ')[1] ?? ''}` : ''}.`)
      : '',
    b.items(input.type === 'refund_only' ? 'Sản phẩm được hoàn tiền' : 'Sản phẩm đã trả', input.items),
    input.type === 'exchange' ? b.notice('Shop đang chuẩn bị sản phẩm mới để giao lại cho bạn, không thu thêm tiền.') : '',
    input.notRefunded?.length ? b.box('Không hoàn tiền', [`Hàng nhận về bị hỏng nên shop không hoàn tiền: ${input.notRefunded.join(', ')}.`]) : '',
    input.decisionNote?.trim() ? b.box('Ghi chú của shop', [input.decisionNote.trim()]) : '',
    b.button(input.url, 'Xem yêu cầu'),
  ].join('\n');
  return {
    subject: refunded ? `Đã hoàn ${formatVnd(input.refundAmount)} — đơn ${label}` : `Yêu cầu ${REQUEST_WORD[input.type]} đơn ${label} đã hoàn tất`,
    html: render(input, refunded ? `Số tiền hoàn: ${formatVnd(input.refundAmount)}.` : `Yêu cầu ${REQUEST_WORD[input.type]} của bạn đã hoàn tất.`, body),
  };
}

// ---------------------------------------------------------------- Quên mật khẩu (16/12/2026)

export interface PasswordResetMailInput {
  storeCode: string;
  storeName?: string;
  customerName: string;
  resetUrl: string;
  expiresInMinutes: number;
}

/** Cùng nội dung email đặt lại mật khẩu của OptiPack (mail.templates.ts), theo khung của shop. */
export function buildCustomerPasswordResetEmail(input: PasswordResetMailInput): MailResult {
  const brand = mailBrandFor(input.storeCode, input.storeName);
  const b = mailBlocks(brand);
  const minutes = String(input.expiresInMinutes);
  const body = [
    b.heading('Tài khoản', 'Yêu cầu đặt lại mật khẩu'),
    b.greeting(input.customerName),
    b.paragraph(`Shop vừa nhận yêu cầu đặt lại mật khẩu cho tài khoản ${brand.name} của bạn. Bấm nút dưới đây để đặt mật khẩu mới.`),
    b.button(input.resetUrl, 'Đặt lại mật khẩu'),
    `<p style="margin:14px 0 20px;color:${brand.muted};font-size:13px">Liên kết hết hạn sau ${minutes} phút và chỉ dùng được một lần.</p>`,
    b.notice('<strong>Không phải bạn yêu cầu?</strong> Bỏ qua email này. Mật khẩu hiện tại của bạn vẫn giữ nguyên.', true),
  ].join('\n');
  return {
    subject: `Đặt lại mật khẩu ${brand.name}`,
    html: renderBrandedMail(brand, { preheader: `Liên kết đặt lại mật khẩu, hiệu lực ${minutes} phút`, bodyHtml: body }),
  };
}
