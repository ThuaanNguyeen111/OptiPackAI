// Port từ mobile/test/login_logic_test.dart (phần kiểm tra nhập liệu; con cú chưa chuyển).
import {
  isAccountLockedMessage,
  isValidTotp,
  validateEmail,
  validateNewPassword,
  validatePassword,
  validatePasswordChange,
} from '@/features/auth/login-logic';

describe('kiểm tra nhập liệu (cùng câu chữ với web)', () => {
  it('email', () => {
    expect(validateEmail('')).toBe('Vui lòng nhập email.');
    expect(validateEmail('   ')).toBe('Vui lòng nhập email.');
    expect(validateEmail('abc')).toBe('Email không hợp lệ.');
    expect(validateEmail(' kho@optipack.vn ')).toBeUndefined();
  });

  it('mật khẩu tối thiểu 6 ký tự', () => {
    expect(validatePassword('')).toBe('Vui lòng nhập mật khẩu.');
    expect(validatePassword('12345')).toBe('Mật khẩu tối thiểu 6 ký tự.');
    expect(validatePassword('123456')).toBeUndefined();
  });

  it('mã xác thực đúng 6 chữ số', () => {
    expect(isValidTotp('123456')).toBe(true);
    expect(isValidTotp(' 123456 ')).toBe(true);
    expect(isValidTotp('12345')).toBe(false);
    expect(isValidTotp('12345a')).toBe(false);
  });

  it('nhận ra tài khoản bị khóa cứng 72 giờ', () => {
    expect(isAccountLockedMessage('Tài khoản bị khóa do chưa đổi mật khẩu trong 72 giờ')).toBe(true);
    expect(isAccountLockedMessage('Sai mật khẩu')).toBe(false);
  });

  it('mật khẩu mới theo luật BE (8 ký tự, hoa, thường, số, ký tự đặc biệt)', () => {
    expect(validateNewPassword('Ab1@')).toBe('Mật khẩu mới phải từ 8 ký tự trở lên.');
    expect(validateNewPassword('abcdefgh')).toBe('Mật khẩu mới phải chứa chữ hoa, chữ thường, số và ký tự đặc biệt.');
    expect(validateNewPassword('Kho@2026')).toBeUndefined();
  });

  it('đổi mật khẩu: báo lỗi từng ô, khớp xác nhận', () => {
    expect(validatePasswordChange('', 'Kho@2026', 'Kho@2027')).toEqual({
      current: 'Vui lòng nhập mật khẩu hiện tại.',
      confirm: 'Mật khẩu xác nhận không khớp.',
    });
    expect(validatePasswordChange('cu', 'Kho@2026', 'Kho@2026')).toEqual({});
  });
});
