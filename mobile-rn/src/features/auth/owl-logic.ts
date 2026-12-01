import { validateEmail } from './login-logic';

export type OwlMood = 'idle' | 'greet' | 'watch' | 'shy' | 'error' | 'ok' | 'welcome';
export type OwlState = { mood: OwlMood; message: string };

export const OWL_GREETING = 'Xin chào! Mình là cú OptiPack — nhập email để bắt đầu nhé.';
/** Cú chào bao lâu rồi mới theo dõi form (như web). */
export const OWL_GREET_MS = 3200;

/**
 * Cú đổi biểu cảm theo tình trạng form, cùng câu chữ với trang đăng nhập web.
 * Ưu tiên: lỗi (luôn hiện ngay) → đang chào → đang gõ mật khẩu (che mắt) → đang gõ email → form hợp lệ → mặc định.
 * Chép từ deriveOwl trong mobile/lib/features/auth/login/login_logic.dart.
 */
export function deriveOwl(input: {
  email: string;
  password: string;
  formError?: string;
  emailError?: string;
  passwordError?: string;
  emailFocused?: boolean;
  passwordFocused?: boolean;
  greetDone?: boolean;
}): OwlState {
  const { email, password, formError, emailError, passwordError } = input;
  const error = formError ?? emailError ?? passwordError;
  if (error) return { mood: 'error', message: error };
  if (input.greetDone === false) return { mood: 'greet', message: OWL_GREETING };
  if (input.passwordFocused) return { mood: 'shy', message: 'Mình che mắt để bạn gõ mật khẩu nhé.' };
  if (input.emailFocused) return { mood: 'watch', message: 'Email công việc của bạn…' };
  const validEmail = !validateEmail(email);
  if (validEmail && password.length >= 6) return { mood: 'ok', message: 'Ổn rồi — bấm Đăng nhập khi sẵn sàng!' };
  if (validEmail) return { mood: 'ok', message: 'Email hợp lệ rồi. Tiếp tục với mật khẩu nhé.' };
  return { mood: 'idle', message: 'Nhập email và mật khẩu để vào hệ thống.' };
}

export function welcomeOwl(mustChangePassword: boolean): OwlState {
  return {
    mood: 'welcome',
    message: mustChangePassword
      ? 'Chào mừng trở lại! Bấm bên dưới để đổi mật khẩu nhé.'
      : 'Chào mừng trở lại! Bấm bên dưới để vào trang làm việc.',
  };
}
