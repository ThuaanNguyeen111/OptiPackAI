import { DEFAULT_MAIL_LOGO_URL, renderOptiPackEmail } from './mail-layout';

/**
 * Email tài khoản của OptiPackAI.
 * 16/12/2026 — chuyển sang khung chung mail-layout.ts (màu web nhân viên, logo qua URL công khai thay cho
 * ảnh base64 mà Gmail không hiện). Nội dung giữ đúng ý các mẫu cũ, chỉ trình bày lại cho rõ.
 */
const BRAND_NAME = 'OptiPackAI';

interface MailOut {
  subject: string;
  html: string;
}

//!=============================================
// 1. MẬT KHẨU TẠM — Admin tạo tài khoản mới hoặc cấp lại mật khẩu tạm.
//!=============================================
export function welcomeTempPasswordTemplate(params: {
  name: string;
  email: string;
  temporaryPassword: string;
  loginUrl: string;
  /** created = tài khoản mới (mặc định); reset = Admin cấp lại mật khẩu tạm. */
  reason?: 'created' | 'reset';
  logoUrl?: string;
}): MailOut {
  const reset = params.reason === 'reset';
  const html = renderOptiPackEmail(
    {
      preheader: reset
        ? `Mật khẩu tạm mới cho tài khoản ${params.email}`
        : `Tài khoản OptiPackAI của bạn đã sẵn sàng — ${params.email}`,
      greeting: `Chào ${params.name},`,
      title: reset ? 'Mật khẩu tạm mới cho tài khoản của bạn' : 'Tài khoản OptiPackAI của bạn đã sẵn sàng',
      paragraphs: [
        reset
          ? 'Quản trị viên vừa cấp lại mật khẩu tạm cho tài khoản OptiPackAI của bạn. Mật khẩu cũ không còn dùng được.'
          : 'Quản trị viên vừa tạo tài khoản OptiPackAI cho bạn. Dùng thông tin dưới đây để đăng nhập lần đầu.',
      ],
      highlight: [
        { label: 'Email đăng nhập', value: params.email },
        { label: 'Mật khẩu tạm', value: params.temporaryPassword },
      ],
      action: {
        tone: 'danger',
        title: 'Lưu ý',
        text: 'Đổi mật khẩu trong vòng 72 giờ. Quá thời hạn này, tài khoản sẽ bị khóa.',
      },
      cta: { label: 'Đăng nhập', url: params.loginUrl },
    },
    params.logoUrl ?? DEFAULT_MAIL_LOGO_URL,
  );
  return {
    subject: reset ? `Mật khẩu tạm mới cho tài khoản ${BRAND_NAME}` : `Tài khoản ${BRAND_NAME} của bạn đã sẵn sàng`,
    html,
  };
}

//!=============================================
// 2. QUÊN MẬT KHẨU
//!=============================================
export function passwordResetTemplate(params: {
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
  logoUrl?: string;
}): MailOut {
  const html = renderOptiPackEmail(
    {
      preheader: `Liên kết đặt lại mật khẩu, hiệu lực ${String(params.expiresInMinutes)} phút`,
      greeting: `Chào ${params.name},`,
      title: 'Yêu cầu đặt lại mật khẩu',
      paragraphs: ['Hệ thống vừa nhận yêu cầu đặt lại mật khẩu cho tài khoản OptiPackAI của bạn. Bấm nút dưới đây để đặt mật khẩu mới.'],
      cta: { label: 'Đặt lại mật khẩu', url: params.resetUrl },
      afterCta: `Liên kết hết hạn sau ${String(params.expiresInMinutes)} phút và chỉ dùng được một lần.`,
      action: {
        title: 'Không phải bạn yêu cầu?',
        text: 'Bỏ qua email này. Mật khẩu hiện tại của bạn vẫn giữ nguyên.',
      },
    },
    params.logoUrl ?? DEFAULT_MAIL_LOGO_URL,
  );
  return { subject: `Đặt lại mật khẩu ${BRAND_NAME}`, html };
}

//!=============================================
// 3. TÀI KHOẢN BỊ KHÓA (quá 72 giờ chưa đổi mật khẩu tạm)
//!=============================================
export function accountLockedTemplate(params: { name: string; logoUrl?: string }): MailOut {
  const html = renderOptiPackEmail(
    {
      preheader: 'Tài khoản của bạn đã bị tạm khóa do chưa đổi mật khẩu tạm',
      severity: 'critical',
      badgeLabel: 'Tài khoản bị khóa',
      greeting: `Chào ${params.name},`,
      title: 'Tài khoản của bạn đã bị khóa',
      paragraphs: ['Tài khoản OptiPackAI của bạn đã bị khóa do chưa đổi mật khẩu tạm trong vòng 72 giờ.'],
      action: { text: 'Liên hệ Quản trị viên để được mở khóa và cấp lại mật khẩu tạm.' },
    },
    params.logoUrl ?? DEFAULT_MAIL_LOGO_URL,
  );
  return { subject: `Tài khoản ${BRAND_NAME} đã bị khóa`, html };
}

//!=============================================
// 4. BẬT XÁC THỰC 2 LỚP
//!=============================================
export function mfaEnabledTemplate(params: { name: string; logoUrl?: string }): MailOut {
  const html = renderOptiPackEmail(
    {
      preheader: 'Xác thực 2 lớp đã được bật cho tài khoản của bạn',
      severity: 'success',
      badgeLabel: 'Bảo mật tài khoản',
      greeting: `Chào ${params.name},`,
      title: 'Xác thực 2 lớp đã được bật',
      paragraphs: ['Xác thực 2 lớp (MFA) vừa được bật cho tài khoản OptiPackAI của bạn. Từ lần đăng nhập sau, hệ thống sẽ yêu cầu mã xác thực.'],
      action: { tone: 'danger', title: 'Không phải bạn thực hiện?', text: 'Liên hệ Quản trị viên ngay.' },
    },
    params.logoUrl ?? DEFAULT_MAIL_LOGO_URL,
  );
  return { subject: `Xác thực 2 lớp (MFA) đã được bật — ${BRAND_NAME}`, html };
}

//!=============================================
// 5. TẮT XÁC THỰC 2 LỚP (Admin tắt hộ)
//!=============================================
export function mfaDisabledTemplate(params: { name: string; logoUrl?: string }): MailOut {
  const html = renderOptiPackEmail(
    {
      preheader: 'Quản trị viên vừa tắt xác thực 2 lớp trên tài khoản của bạn',
      severity: 'warning',
      badgeLabel: 'Bảo mật tài khoản',
      greeting: `Chào ${params.name},`,
      title: 'Xác thực 2 lớp đã được tắt',
      paragraphs: [
        'Quản trị viên vừa tắt xác thực 2 lớp (MFA) trên tài khoản của bạn. Lần đăng nhập tiếp theo sẽ không yêu cầu mã xác thực.',
        'Bạn có thể vào trang hồ sơ để bật lại MFA bất cứ lúc nào.',
      ],
      action: { tone: 'danger', title: 'Không phải bạn yêu cầu?', text: 'Liên hệ Quản trị viên ngay.' },
    },
    params.logoUrl ?? DEFAULT_MAIL_LOGO_URL,
  );
  return { subject: `Xác thực 2 lớp (MFA) đã được tắt — ${BRAND_NAME}`, html };
}
