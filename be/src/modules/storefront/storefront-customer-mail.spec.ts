import {
  buildDeliveredEmail, buildDeliveryFailedEmail, buildOrderCancelledEmail, buildOrderPlacedEmail,
  buildReturnCompletedEmail, buildReturnRequestedEmail, buildSharedDeliveryEmail,
} from './storefront-customer-mail';
import { storefrontIdentity } from './storefront-identity';

const base = { storeCode: 'aurelle', customerName: 'Lan <b>', orderNumber: 'KA-ABC123', url: 'https://aurelle.vn/account/orders/1' };
const items = [{ productName: 'Áo sơ mi lụa', variant: 'Trắng / M', quantity: 2, amount: 900000 }];

describe('16/12/2026 — email khách website', () => {
  it('#1 đặt hàng: đủ mã đơn, sản phẩm, tổng tiền, địa chỉ, COD; escape tên khách; chân email tự động', () => {
    const { subject, html } = buildOrderPlacedEmail({
      ...base, placedAt: new Date('2026-12-16T03:00:00Z'), items, subtotal: 900000, shippingFee: 30000, discount: 0, total: 930000,
      deliveryOption: 'standard', address: { recipientName: 'Lan', phone: '0912345678', addressLine: '12 Lê Lợi', ward: 'Bến Nghé', province: 'TP.HCM' },
    });
    expect(subject).toBe('Đặt hàng thành công — đơn KA-ABC123');
    expect(html).toContain('Áo sơ mi lụa');
    expect(html).toContain(`${(930000).toLocaleString('en-US')}₫`);
    expect(html).toContain('Thanh toán khi nhận hàng (COD)');
    expect(html).toContain('12 Lê Lợi, Bến Nghé, TP.HCM');
    expect(html).toContain('Lan &lt;b&gt;');
    expect(html).not.toContain('Giảm giá');
    expect(html).toContain('Đây là email tự động, vui lòng không trả lời.');
    expect(html).toContain('© 2026 AURELLE');
  });

  it('#3 giao thành công: nêu hạn trả hàng', () => {
    const { subject, html } = buildDeliveredEmail({ ...base, deliveredAt: new Date(), items, total: 930000, returnWindowDays: 15 });
    expect(subject).toBe('Đơn KA-ABC123 đã được giao thành công');
    expect(html).toContain('trong 15 ngày');
  });

  it('#4 giao thất bại: có lý do + hãng khi có, bỏ khi không có', () => {
    const full = buildDeliveryFailedEmail({ ...base, failedAt: new Date(), reason: 'Khách không nghe máy', carrier: 'GHN', trackingCode: 'LBX7KQ', phone: '0912345678' });
    expect(full.html).toContain('Khách không nghe máy');
    expect(full.html).toContain('LBX7KQ');
    expect(full.html).toContain('0912345678');
    const bare = buildDeliveryFailedEmail({ ...base, failedAt: new Date() });
    expect(bare.html).not.toContain('Lý do');
    expect(bare.html).not.toContain('Mã vận đơn');
  });

  it('#5 hủy: phân biệt khách hủy / shop hủy, có lý do', () => {
    const customer = buildOrderCancelledEmail({ ...base, source: 'customer', reason: null, items, total: 930000 });
    expect(customer.html).toContain('Theo yêu cầu của bạn');
    expect(customer.html).not.toContain('Lý do');
    const seller = buildOrderCancelledEmail({ ...base, storeCode: 'chophien', source: 'seller', reason: 'Hết hàng', items, total: 930000 });
    expect(seller.html).toContain('shop đã hủy đơn');
    expect(seller.html).toContain('Hết hàng');
    expect(seller.html).toContain('#c42a32');
    expect(seller.html).toContain('© 2026 Chợ Phiên');
  });

  it('#6 yêu cầu trả hàng: hình thức + lý do từng món; đổi hàng ghi "đổi hàng"', () => {
    const r = buildReturnRequestedEmail({ ...base, type: 'return_refund', requestedAt: new Date(), items: [{ productName: 'Áo', quantity: 1, note: 'Lý do: Không vừa size' }] });
    expect(r.subject).toBe('Đã nhận yêu cầu trả hàng — đơn KA-ABC123');
    expect(r.html).toContain('Không vừa size');
    const ex = buildReturnRequestedEmail({ ...base, type: 'exchange', requestedAt: new Date(), items: [{ productName: 'Áo', quantity: 1 }], exchangeItems: [{ productName: 'Áo', variant: 'L', quantity: 1 }] });
    expect(ex.subject).toContain('đổi hàng');
    expect(ex.html).toContain('Đổi sang');
  });

  it('đi chung kiện: nêu đơn kia, số tiền thu một lần; không rõ số tiền thì không ghi', () => {
    const others = [{ number: 'KA-XYZ789', shop: 'Chợ Phiên' }];
    const { subject, html } = buildSharedDeliveryEmail({ ...base, others, collectAmount: 430000 });
    expect(subject).toBe('Đơn KA-ABC123 được giao chung kiện với đơn khác của bạn');
    expect(html).toContain('KA-XYZ789 (Chợ Phiên)');
    expect(html).toContain(`${(430000).toLocaleString('en-US')}₫`);
    expect(buildSharedDeliveryEmail({ ...base, others, collectAmount: null }).html).not.toContain('Shipper thu một lần');
  });

  it('#8 hoàn tất: có tiền hoàn thì ghi số tiền; đổi hàng không ghi số tiền', () => {
    const refund = buildReturnCompletedEmail({ ...base, type: 'return_refund', refundAmount: 450000, items });
    expect(refund.subject).toBe(`Đã hoàn ${(450000).toLocaleString('en-US')}₫ — đơn KA-ABC123`);
    expect(refund.html).toContain('phương thức thanh toán ban đầu');
    const exchange = buildReturnCompletedEmail({ ...base, type: 'exchange', refundAmount: 0, items });
    expect(exchange.subject).toBe('Yêu cầu đổi hàng đơn KA-ABC123 đã hoàn tất');
    expect(exchange.html).not.toContain('Số tiền hoàn');
  });
});

describe('storefrontIdentity', () => {
  it('AURELLE đọc biến chung; Chợ Phiên không lấy nhầm tên/link AURELLE từ .env chung', () => {
    const env = { STOREFRONT_NAME: 'AURELLE', STOREFRONT_URL: 'https://aurelle.vn/' } as NodeJS.ProcessEnv;
    expect(storefrontIdentity('aurelle', env)).toEqual({ name: 'AURELLE', url: 'https://aurelle.vn' });
    expect(storefrontIdentity('chophien', env)).toEqual({ name: 'Chợ Phiên', url: 'http://localhost:3002' });
    expect(storefrontIdentity('chophien', { ...env, CHOPHIEN_STOREFRONT_URL: 'https://chophien.vn' }).url).toBe('https://chophien.vn');
  });
});
