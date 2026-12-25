/** Cách viết số ở trang Tổng quan: dấu chấm ngăn nghìn, dấu trừ thật (−). */
export function num(value: number, digits = 0): string {
  return Math.abs(value).toLocaleString('vi-VN', { maximumFractionDigits: digits })
}

/** 11100000 → "11.100.000"; -350 → "−350". */
export function money(value: number): string {
  const rounded = Math.round(value)
  return (rounded < 0 ? '−' : '') + num(rounded)
}

export const vnd = (value: number): string => `${money(value)} ₫`

/** Khoản cộng, trừ: luôn có dấu, riêng 0 thì không. */
export const signed = (value: number): string => (Math.round(value) > 0 ? '+' : '') + money(value)

export const percent = (part: number, whole: number): string => `${whole ? num((part / whole) * 100) : '0'}%`

export const signedPercent = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}%`

/** Lệch bao nhiêu phần trăm so với trung bình; trung bình 0 thì coi như không lệch. */
export const versusAverage = (value: number, average: number): number =>
  average ? Math.round((value / average - 1) * 100) : 0

export type Change = { text: string; versusPrevious: boolean }

/** So với kỳ trước theo độ lớn: "tăng 14%", "không đổi", "kỳ trước 0". */
export function change(now: number, before: number, vi: boolean): Change {
  if (!before) return { text: now ? (vi ? 'kỳ trước 0' : 'previous 0') : vi ? 'không đổi' : 'no change', versusPrevious: false }
  const rate = Math.round(((now - before) / Math.abs(before)) * 100)
  if (rate === 0) return { text: vi ? 'không đổi' : 'no change', versusPrevious: false }
  const word = rate > 0 ? (vi ? 'tăng' : 'up') : vi ? 'giảm' : 'down'
  return { text: `${word} ${num(rate)}%`, versusPrevious: true }
}

/** "2026-12-22" → "22/12". */
export const dayMonth = (date: string): string => `${date.slice(8, 10)}/${date.slice(5, 7)}`

const WEEKDAYS = {
  vi: ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'],
  viShort: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  enShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
}

export function weekday(date: string, vi: boolean, short = false): string {
  const names = WEEKDAYS[vi ? (short ? 'viShort' : 'vi') : short ? 'enShort' : 'en']
  return names[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? ''
}

/** Ngày giờ ISO → ngày/tháng theo giờ Việt Nam. */
export function isoDayMonth(iso: string): string {
  const at = Date.parse(iso)
  return Number.isNaN(at) ? '' : dayMonth(new Date(at + 7 * 60 * 60 * 1000).toISOString())
}

export const dayRange = (first: string, last: string): string =>
  first === last ? dayMonth(first) : `${dayMonth(first)} – ${dayMonth(last)}`
