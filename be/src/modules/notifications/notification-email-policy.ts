import { NotificationType } from './enums/notification-type.enum';

/**
 * 16/12/2026 — chính sách gửi email thông báo (Thuận chốt):
 *  - Chỉ mức Khẩn (critical) gửi email ngay; email tài khoản (Admin tắt MFA) luôn gửi.
 *  - Mức Cảnh báo / Thông tin: chỉ trong app + push, gom vào email tổng hợp 08:00 mỗi ngày.
 *  - Chống trùng: cùng loại + cùng đối tượng + cùng người nhận đã có email trong 24 giờ thì không gửi lại.
 */
export const EMAIL_DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function shouldEmailImmediately(type: NotificationType, severity: 'info' | 'warning' | 'critical'): boolean {
  return severity === 'critical' || type === NotificationType.MFA_DISABLED;
}
