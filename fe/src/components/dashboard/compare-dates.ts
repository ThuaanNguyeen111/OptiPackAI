import { addDays, vnToday } from '../../lib/dashboard-range'
import { dayRange, num } from './overview-format'

/** Hai mốc khoảng ngày so sánh máy chủ trả về; `previousTo` không tính chính nó. */
export type ComparedRange = { previousFrom: string; previousTo: string; generatedAt: string }

/** Tên khoảng ngày so sánh: "13/12 – 19/12", xem Hôm nay thì là "hôm qua". Thiếu mốc thì "trước đó". */
export function comparedDays(range: ComparedRange | undefined, vi: boolean): string {
  const from = Date.parse(range?.previousFrom ?? '')
  const to = Date.parse(range?.previousTo ?? '')
  if (Number.isNaN(from) || Number.isNaN(to)) return vi ? 'trước đó' : 'before'
  const first = vnToday(new Date(from))
  const last = vnToday(new Date(to - 1))
  const seen = Date.parse(range?.generatedAt ?? '')
  if (first === last && !Number.isNaN(seen) && addDays(last, 1) === vnToday(new Date(seen))) return vi ? 'hôm qua' : 'yesterday'
  return dayRange(first, last)
}

export type Comparison = {
  /** Chỉ có khi ghi được phần trăm. */
  way: 'up' | 'down' | null
  /** "tăng 14%", "không đổi"; rỗng khi ghi thẳng số cũ. */
  rate: string
  /** "so với 13/12 – 19/12", "13/12 – 19/12 chưa có", "13/12 – 19/12: −203.000 ₫". */
  days: string
}

/** Ghi thẳng số của khoảng ngày trước. `shown`: số đó đã viết thành chữ; null: chưa có số. */
export const beforeText = (shown: string | null, days: string, vi: boolean): string =>
  shown === null ? (vi ? `${days} chưa có` : `no figure for ${days}`) : `${days}: ${shown}`

/**
 * So với khoảng ngày trước. Số trước bằng 0, âm, hoặc phần trăm từ 1.000 trở lên thì phần trăm
 * không giúp gì cho người xem nên ghi thẳng số cũ.
 */
export function compare(now: number, before: number, shown: string, days: string, vi: boolean): Comparison {
  const plain = { way: null, rate: '' } as const
  const versus = vi ? `so với ${days}` : `vs ${days}`
  if (now === before) return { way: null, rate: vi ? 'không đổi' : 'no change', days: versus }
  if (before === 0) return { ...plain, days: beforeText(null, days, vi) }
  const rate = Math.round((now / before - 1) * 100)
  if (before < 0 || Math.abs(rate) >= 1000) return { ...plain, days: beforeText(shown, days, vi) }
  if (rate === 0) return { way: null, rate: vi ? 'không đổi' : 'no change', days: versus }
  const word = rate > 0 ? (vi ? 'tăng' : 'up') : vi ? 'giảm' : 'down'
  return { way: rate > 0 ? 'up' : 'down', rate: `${word} ${num(Math.abs(rate))}%`, days: versus }
}

export const comparisonText = (c: Comparison): string => (c.rate ? `${c.rate} ${c.days}` : c.days)

export const sentence = (text: string): string => text.charAt(0).toLocaleUpperCase('vi') + text.slice(1)
