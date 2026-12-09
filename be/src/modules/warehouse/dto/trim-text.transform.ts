import { Transform } from 'class-transformer';

/**
 * 09/12/2026 — bỏ khoảng trắng đầu/cuối trước khi kiểm tra: chuỗi toàn dấu cách ("   ") thành "" và bị
 * MinLength chặn, "  Kho A  " lưu thành "Kho A".
 */
export const TrimText = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
