/** Tiền VND gọn: 32.000 ₫. */
export function formatVnd(value: number): string {
  return `${Math.round(value).toLocaleString('vi-VN')} ₫`;
}

/** Cân kiện: 1,25 kg. */
export function formatKg(grams: number): string {
  return `${(grams / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} kg`;
}

/** Giờ + ngày ngắn (14:05 17/12); không có thì chuỗi rỗng. */
export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}
