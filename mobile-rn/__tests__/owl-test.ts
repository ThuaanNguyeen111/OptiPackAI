// Port nhóm "Biểu cảm của cú" từ mobile/test/login_logic_test.dart.
import { deriveOwl, OWL_GREETING, welcomeOwl } from '@/features/auth/owl-logic';

describe('biểu cảm của cú', () => {
  it('mới vào: chào, kể cả khi chưa gõ gì', () => {
    expect(deriveOwl({ email: '', password: '', greetDone: false })).toEqual({ mood: 'greet', message: OWL_GREETING });
  });

  it('hết giờ chào mà chưa gõ gì thì ở trạng thái nghỉ', () => {
    expect(deriveOwl({ email: '', password: '' }).mood).toBe('idle');
  });

  it('lỗi luôn hiện ngay, kể cả đang chào hoặc đang gõ', () => {
    expect(
      deriveOwl({ email: '', password: '', emailError: 'Vui lòng nhập email.', greetDone: false, passwordFocused: true }),
    ).toEqual({ mood: 'error', message: 'Vui lòng nhập email.' });
  });

  it('thứ tự ưu tiên lỗi: form > email > mật khẩu', () => {
    expect(deriveOwl({ email: '', password: '', formError: 'Sai mật khẩu', emailError: 'e', passwordError: 'p' }).message).toBe(
      'Sai mật khẩu',
    );
    expect(deriveOwl({ email: '', password: '', emailError: 'e', passwordError: 'p' }).message).toBe('e');
    expect(deriveOwl({ email: '', password: '', passwordError: 'p' }).message).toBe('p');
  });

  it('đang gõ mật khẩu: che mắt; đang gõ email: nhìn theo', () => {
    expect(deriveOwl({ email: 'a@b.vn', password: '', passwordFocused: true }).mood).toBe('shy');
    expect(deriveOwl({ email: '', password: '', emailFocused: true }).mood).toBe('watch');
    expect(deriveOwl({ email: '', password: '', emailFocused: true, passwordFocused: true }).mood).toBe('shy');
  });

  it('form hợp lệ thì vui, email hợp lệ thì nhắc nhập mật khẩu', () => {
    expect(deriveOwl({ email: 'ten@congty.vn', password: '123456' })).toEqual({
      mood: 'ok',
      message: 'Ổn rồi — bấm Đăng nhập khi sẵn sàng!',
    });
    expect(deriveOwl({ email: 'ten@congty.vn', password: '123' }).message).toMatch(/^Email hợp lệ rồi/);
  });

  it('chào mừng trở lại: lời khác nhau khi phải đổi mật khẩu', () => {
    expect(welcomeOwl(false).message).toContain('vào trang làm việc');
    expect(welcomeOwl(true).message).toContain('đổi mật khẩu');
    expect(welcomeOwl(false).mood).toBe('welcome');
  });
});
