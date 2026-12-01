import { ApiError } from './api/api-error';

/** Câu báo lỗi cho người dùng: message của BE nếu có, còn lại câu chung (không lộ lỗi kỹ thuật). */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.name === 'GoogleSignInFailed') return err.message;
  return 'Đã có lỗi xảy ra. Thử lại.';
}
