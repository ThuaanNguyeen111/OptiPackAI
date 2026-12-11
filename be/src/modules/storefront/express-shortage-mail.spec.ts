import { buildExpressAskEmail, buildExpressCancelledEmail, orderLabel } from './express-shortage-mail';

//!=============================================
// 11/12/2026 — email hỏa tốc thiếu hàng theo nhận diện từng shop.
//!=============================================
describe('express-shortage-mail', () => {
  const base = {
    orderNumber: '720000123',
    customerName: 'Lan',
    lines: [{ productName: 'Áo thun trắng', variant: 'size M', short: 1 }],
    orderUrl: 'http://localhost:3001/account/orders/x',
  };

  it('email hỏi khách: tiêu đề có hạn giờ VN, số tiền sau khi trừ, câu tự hủy, khung AURELLE', () => {
    const mail = buildExpressAskEmail({
      ...base,
      storeCode: 'aurelle',
      totalAmount: 630_000,
      shortAmount: 199_000,
      deadline: new Date('2026-12-11T08:40:00Z'),
    });
    expect(mail.subject).toBe('Đơn #720000123 — cần bạn xác nhận trước 15:40');
    expect(mail.html).toContain('431.000₫');
    expect(mail.html).toContain('đã trừ 199.000₫, phí giao giữ nguyên');
    expect(mail.html).toContain('đơn sẽ tự hủy để bạn không phải chờ');
    expect(mail.html).toContain('Áo thun trắng size M');
    expect(mail.html).toContain('#b58b65');
    expect(mail.html).not.toContain('#c42a32');
  });

  it('email hủy đơn 1 món: lý do kiểm chất lượng, không bị trừ tiền, khung Chợ Phiên', () => {
    const mail = buildExpressCancelledEmail({ ...base, storeCode: 'chophien', reason: 'qc' });
    expect(mail.subject).toBe('Đơn #720000123 đã được hủy');
    expect(mail.html).toContain('không thể giao trong khung giờ hỏa tốc');
    expect(mail.html).toContain('không bị trừ tiền');
    expect(mail.html).toContain('CHỢ PHIÊN');
    expect(mail.html).toContain('#c42a32');
  });

  it('hủy do quá hạn: nói rõ chưa nhận được lựa chọn; tên món được escape', () => {
    const mail = buildExpressCancelledEmail({
      ...base,
      lines: [{ productName: '<b>X</b>', variant: '', short: 1 }],
      storeCode: 'aurelle',
      reason: 'timeout',
    });
    expect(mail.html).toContain('chưa nhận được lựa chọn của bạn');
    const qc = buildExpressCancelledEmail({ ...base, lines: [{ productName: '<b>X</b>', variant: '', short: 1 }], storeCode: 'aurelle', reason: 'qc' });
    expect(qc.html).toContain('&lt;b&gt;X&lt;/b&gt;');
  });

  it('mã đơn chữ giữ nguyên, mã số thêm #', () => {
    expect(orderLabel('AUR-1')).toBe('AUR-1');
    expect(orderLabel(' 820000001 ')).toBe('#820000001');
  });
});
