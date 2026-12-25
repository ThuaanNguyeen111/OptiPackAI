import type { HistoryItem } from '../api/history.api'
import { formatCurrency } from '../utils/format'
import { hideActivityIds } from '../utils/activity-details'
import { addDays, vnToday } from './dashboard-range'
import { vnDateTime, vnDayStart, vnNextDayStart } from './vn-day'

/** Khoảng ngày theo giờ Việt Nam. API không tính chính mốc `to` nên gửi 0 giờ ngày kế sau. */
export function historyDayRange(from: string, to: string): { from?: string; to?: string } {
  return {
    ...(from ? { from: vnDayStart(from) } : {}),
    ...(to ? { to: vnNextDayStart(to) } : {}),
  }
}

/** Ngày Việt Nam của một mốc, dạng "2026-12-25"; '' khi giờ sai. */
export function vnDayOf(iso: string): string {
  const [, date = ''] = vnDateTime(iso).split(' ')
  return date.split('/').reverse().join('-')
}

export function dayHeading(day: string, vi: boolean, now: Date): string {
  if (!day) return vi ? 'Không rõ ngày' : 'Unknown date'
  const label = new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`))
  const today = vnToday(now)
  const near = day === today ? (vi ? 'Hôm nay, ' : 'Today, ') : day === addDays(today, -1) ? (vi ? 'Hôm qua, ' : 'Yesterday, ') : ''
  return near ? near + label.charAt(0).toLocaleLowerCase('vi-VN') + label.slice(1) : label.charAt(0).toLocaleUpperCase('vi-VN') + label.slice(1)
}

export function groupByDay(items: HistoryItem[]): { day: string; items: HistoryItem[] }[] {
  const groups: { day: string; items: HistoryItem[] }[] = []
  for (const item of items) {
    const day = vnDayOf(item.occurredAt)
    const last = groups[groups.length - 1]
    if (last?.day === day) last.items.push(item)
    else groups.push({ day, items: [item] })
  }
  return groups
}

const MONEY_ACTIONS = new Set(['return.shipping_fee_updated', 'shipment.compensation_updated'])

/** Dòng sửa tiền: số cũ, số mới. null là chưa nhập, không phải 0 ₫. */
export function moneyChange(item: HistoryItem, vi: boolean): { from: string; to: string } | null {
  const details = item.details ?? {}
  if (!MONEY_ACTIONS.has(item.action) || !('fromVnd' in details) || !('toVnd' in details)) return null
  const text = (value: unknown): string => (typeof value === 'number' ? formatCurrency(value) : vi ? 'chưa nhập' : 'not entered')
  return { from: text(details.fromVnd), to: text(details.toVnd) }
}

/** Câu chính. Dòng sửa tiền bỏ phần "(số cũ → số mới)" vì đã hiện riêng ở cột tiền. */
export function historySentence(item: HistoryItem, vi: boolean): string {
  const summary = moneyChange(item, vi) ? item.summary.replace(/ \([^()]*→[^()]*\)$/, '') : item.summary
  return hideActivityIds(summary) || (vi ? 'Thao tác đã ghi nhận' : 'Activity recorded')
}

/** Mã nhóm để hiện. Nhóm cũ chưa có mã thì dùng đuôi id như trước. */
export function groupLabel(code: string | null | undefined, id: string): string {
  if (code) return code
  const text = id.trim()
  return text.length > 10 && !text.toUpperCase().startsWith('NG-') ? `…${text.slice(-10)}` : text
}
