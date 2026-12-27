import { resolveDateRange as resolveBase, vnToday, type DateRange } from '@optipack/ops-core/dashboard-range'

export { addDays, chartRange, vnToday, type DateRange } from '@optipack/ops-core/dashboard-range'

/** `all`: từ đơn đầu tiên tới hôm nay. */
export const RANGE_PRESETS = ['today', '7', '30', 'all', 'custom'] as const
export type RangePreset = (typeof RANGE_PRESETS)[number]

/** `firstOrderDay`: ngày Việt Nam của đơn đầu tiên; null là chưa có đơn nào, khi đó "Tất cả" chỉ gồm hôm nay. */
export function resolveDateRange(
  preset: RangePreset, customFrom: string, customTo: string, now: Date, firstOrderDay: string | null,
): DateRange | null {
  if (preset !== 'all') return resolveBase(preset, customFrom, customTo, now)
  const lastDay = vnToday(now)
  const firstDay = firstOrderDay && firstOrderDay <= lastDay ? firstOrderDay : lastDay
  return { from: new Date(`${firstDay}T00:00:00+07:00`).toISOString(), to: now.toISOString(), firstDay, lastDay }
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Số ngày của khoảng, tính cả hai đầu. */
export const spanDays = (first: string, last: string): number =>
  Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS) + 1
