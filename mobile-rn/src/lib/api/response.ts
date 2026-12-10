import { ApiError } from './api-error';

export const isId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
export const readText = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
export const readCount = (value: unknown): number | null => (
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
);

export function readRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('Máy chủ trả dữ liệu không hợp lệ.', { status: 422 });
  }
  return value as Record<string, unknown>;
}

export function readList(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new ApiError('Máy chủ trả danh sách không hợp lệ.', { status: 422 });
  return value;
}
