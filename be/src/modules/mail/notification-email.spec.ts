import { UserRole } from '../../common/enums/user-role.enum';
import { escapeHtml, renderOptiPackEmail } from './mail-layout';
import { welcomeTempPasswordTemplate } from './mail.templates';
import { formatVnDateTime, notificationEmailTemplate } from './notification-email';
import { notificationPageLabel, resolveNotificationEmailPath } from './notification-email-link';

describe('khung email OptiPackAI (16/12/2026)', () => {
  it('thoát HTML mọi dữ liệu động', () => {
    expect(escapeHtml('<b>"A" & \'B\'</b>')).toBe('&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;');
    const html = renderOptiPackEmail({ preheader: 'x', title: '<script>alert(1)</script>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('logo lấy qua URL công khai, không còn ảnh base64', () => {
    const html = renderOptiPackEmail({ preheader: 'x', title: 'T' }, 'https://example.com/logo.png');
    expect(html).toContain('src="https://example.com/logo.png"');
    expect(html).not.toContain('data:image');
  });

  it('mật khẩu tạm: email cấp lại có tiêu đề khác email tạo tài khoản', () => {
    const created = welcomeTempPasswordTemplate({ name: 'A', email: 'a@x.vn', temporaryPassword: 'P@1', loginUrl: 'http://x/login' });
    const reset = welcomeTempPasswordTemplate({ name: 'A', email: 'a@x.vn', temporaryPassword: 'P@1', loginUrl: 'http://x/login', reason: 'reset' });
    expect(created.subject).toContain('đã sẵn sàng');
    expect(reset.subject).toContain('Mật khẩu tạm mới');
    expect(reset.html).toContain('P@1');
  });
});

describe('email thông báo', () => {
  const at = new Date('2026-12-14T19:07:00.000Z');

  it('giờ Việt Nam', () => {
    expect(formatVnDateTime(at)).toBe('02:07, 15/12/2026');
  });

  it('dựng bảng, việc cần làm, nút mở đúng trang theo vai trò người nhận', () => {
    const { subject, html } = notificationEmailTemplate({
      type: 'replenishment_needed',
      severity: 'warning',
      title: '2 ô lấy hàng cần bổ sung (kho WH-1)',
      message: 'm',
      relatedEntityType: 'warehouse',
      relatedEntityId: 'w1',
      recipientRole: UserRole.WAREHOUSE_STAFF,
      frontendUrl: 'https://optipack.io.vn/',
      occurredAt: at,
      details: {
        intro: 'Hai ô sắp hết.',
        facts: [['Kho', 'WH-1']],
        table: { columns: [{ label: 'Ô kệ' }, { label: 'Còn', align: 'right' }], rows: [['A-1', { text: '0', tone: 'danger' }]] },
        action: 'Bổ sung từ khu lưu trữ.',
      },
    });
    expect(subject).toBe('2 ô lấy hàng cần bổ sung (kho WH-1)');
    expect(html).toContain('CẢNH BÁO · Cần bổ sung ô');
    expect(html).toContain('A-1');
    expect(html).toContain('Bổ sung từ khu lưu trữ.');
    expect(html).toContain('href="https://optipack.io.vn/app/inventory?view=replenish"');
    expect(html).toContain('Mở trang Tình trạng kho');
    expect(html).toContain('02:07, 15/12/2026');
  });

  it('không có phần email có cấu trúc thì vẫn dựng từ message', () => {
    const { html } = notificationEmailTemplate({
      type: 'group_auto_canceled', severity: 'info', title: 'Nhóm đơn G1 đã bị hủy', message: 'Toàn bộ đơn đã hủy.',
      recipientRole: UserRole.PACKAGING_STAFF, frontendUrl: 'http://x', occurredAt: at,
    });
    expect(html).toContain('Toàn bộ đơn đã hủy.');
    expect(html).toContain('href="http://x/app/packing"');
  });

  it('đường dẫn trùng logic chuông thông báo của web nhân viên', () => {
    expect(resolveNotificationEmailPath({ type: 'group_ready_to_ship', relatedEntityId: 'g 1' }, UserRole.SHIPPING_COORDINATOR)).toBe('/app/shipping?groupId=g%201');
    expect(resolveNotificationEmailPath({ type: 'sync_failed' }, UserRole.STORE_OWNER)).toBe('/app');
    expect(notificationPageLabel('/app')).toBe('Mở OptiPackAI');
    expect(notificationPageLabel('/app/admin/returns')).toBe('Mở trang Trả hàng');
  });
});
