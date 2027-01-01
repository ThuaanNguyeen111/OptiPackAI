import { num } from '../components/dashboard/overview-format'
import type { Figure } from './report-model'

/* So với khoảng ngày trước bằng chênh lệch thật: "lâu hơn 8,8 giờ", "rẻ hơn 4.962 ₫", "ít hơn 1,2 kiện". */

/** Cách gọi mức chênh lệch: thời gian, giá của một đơn vị, số đếm được. */
export type ChangeKind = 'time' | 'price' | 'count'
export type ChangeStyle = { show: (value: number) => string; kind?: ChangeKind; /** Tên đơn vị khi `show` không ghi, ví dụ "kiện". */ unit?: string; /** Chính số này là tỷ lệ nên chênh lệch ghi bằng điểm %. */ points?: boolean }

const WORDS: Record<ChangeKind | 'rate', readonly [more: readonly [string, string], less: readonly [string, string]]> = {
  time: [['lâu hơn', 'slower by'], ['nhanh hơn', 'faster by']],
  price: [['đắt hơn', 'dearer by'], ['rẻ hơn', 'cheaper by']],
  count: [['nhiều hơn', 'more by'], ['ít hơn', 'fewer by']],
  rate: [['cao hơn', 'higher by'], ['thấp hơn', 'lower by']],
}

/** Dưới một giờ thì đọc bằng phút, "0,1 giờ" khó hình dung. */
export const hoursText = (vi: boolean) => (value: number): string => (value > 0 && value < 0.95 ? `${Math.max(1, Math.round(value * 60))} ${vi ? 'phút' : 'min'}` : `${num(value, 1)} ${vi ? 'giờ' : 'h'}`)
export const rateText = (value: number): string => `${num(value * 100, 1)}%`

/** Trừ hai số đúng như đang hiện, để người xem tự trừ cũng ra cùng kết quả. null: thiếu một trong hai số. */
export function changeText({ now, before }: Figure, { show, kind = 'count', unit, points }: ChangeStyle, vi: boolean): { way: 'up' | 'down' | null; text: string } | null {
  if (now === null || before === null) return null
  const unitOf = points ? 1000 : kind === 'price' ? 1 : 10
  const gap = (Math.round(now * unitOf) - Math.round(before * unitOf)) / unitOf
  const shown = points ? `${num(Math.abs(gap) * 100, 1)} ${vi ? 'điểm %' : 'pts'}` : `${show(Math.abs(gap))}${unit ? ` ${unit}` : ''}`
  if (Math.abs(gap) < 1e-6 || shown.startsWith('0 ') || shown === '0') return { way: null, text: vi ? 'không đổi' : 'no change' }
  const way = gap > 0 ? 'up' : 'down'
  return { way, text: `${WORDS[points ? 'rate' : kind][way === 'up' ? 0 : 1][vi ? 0 : 1]} ${shown}` }
}

/** Tên khoảng ngày so sánh theo độ dài thật: "7 ngày trước", "hôm qua", "ngày trước đó". */
export function beforeName(days: number, isToday: boolean, vi: boolean): string {
  if (isToday) return vi ? 'hôm qua' : 'yesterday'
  return days === 1 ? (vi ? 'ngày trước đó' : 'the day before') : vi ? `${num(days)} ngày trước` : `the ${num(days)} days before`
}
