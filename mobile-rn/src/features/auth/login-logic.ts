// Câu chữ giống trang đăng nhập web (fe/src/pages/LoginPage.tsx) và app Flutter (login_logic.dart).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(value: string): string | undefined {
  const v = value.trim();
  if (!v) return 'Vui lòng nhập email.';
  if (!EMAIL_RE.test(v)) return 'Email không hợp lệ.';
  return undefined;
}

export function validatePassword(value: string): string | undefined {
  if (!value) return 'Vui lòng nhập mật khẩu.';
  if (value.length < 6) return 'Mật khẩu tối thiểu 6 ký tự.';
  return undefined;
}

/** Mã xác thực 2 lớp: đúng 6 chữ số. */
export function isValidTotp(value: string): boolean {
  return /^\d{6}$/.test(value.trim());
}

export const ACCOUNT_LOCKED_MESSAGE =
  'Tài khoản đã bị khóa do chưa đổi mật khẩu trong 72 giờ. Vui lòng liên hệ Admin để được mở khóa.';

/** BE báo khoá cứng bằng message có chữ "72 giờ" (INTEGRATION_GUIDE.md mục 5). */
export function isAccountLockedMessage(message: string): boolean {
  return message.includes('72 giờ');
}

// Chép từ fe/src/lib/password.ts — cùng luật với ChangePasswordDto của BE.
const BE_PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/;

export function validateNewPassword(password: string): string | undefined {
  if (!password) return 'Vui lòng nhập mật khẩu mới.';
  if (password.length < 8) return 'Mật khẩu mới phải từ 8 ký tự trở lên.';
  if (!BE_PASSWORD_PATTERN.test(password)) return 'Mật khẩu mới phải chứa chữ hoa, chữ thường, số và ký tự đặc biệt.';
  return undefined;
}

/** Đổi mật khẩu: lỗi theo từng ô, rỗng khi hợp lệ. */
export function validatePasswordChange(
  current: string,
  next: string,
  confirm: string,
): { current?: string; next?: string; confirm?: string } {
  const errors: { current?: string; next?: string; confirm?: string } = {};
  if (!current) errors.current = 'Vui lòng nhập mật khẩu hiện tại.';
  const nextError = validateNewPassword(next);
  if (nextError) errors.next = nextError;
  if (next !== confirm) errors.confirm = 'Mật khẩu xác nhận không khớp.';
  return errors;
}
