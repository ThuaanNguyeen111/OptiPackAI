const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_DAYS = 366

export const RANGE_PRESETS = ['today', '7', '30', 'custom'] as const
export type RangePreset = (typeof RANGE_PRESETS)[number]

/** `from`, `to` gửi API (ISO, `to` không tính); `firstDay`, `lastDay` là ngày Việt Nam để hiện chữ. */
export type DateRange = { from: string; to: string; firstDay: string; lastDay: string }

export function vnToday(now: Date): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

export function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10)
}

const startOf = (day: string): string => new Date(`${day}T00:00:00+07:00`).toISOString()

/** "7 ngày" là hôm nay và 6 ngày trước, tính từ 0 giờ Việt Nam. */
function lastDays(count: number, now: Date): DateRange {
  const lastDay = vnToday(now)
  const firstDay = addDays(lastDay, 1 - count)
  return { from: startOf(firstDay), to: now.toISOString(), firstDay, lastDay }
}

/** null: khoảng ngày tự chọn chưa hợp lệ. */
export function resolveDateRange(preset: RangePreset, customFrom: string, customTo: string, now: Date): DateRange | null {
  if (preset === 'today') return lastDays(1, now)
  if (preset !== 'custom') return lastDays(Number(preset), now)
  if (!customFrom || !customTo || customFrom > customTo || customTo > vnToday(now)) return null
  if (addDays(customFrom, MAX_DAYS) <= customTo) return null
  return { from: startOf(customFrom), to: startOf(addDays(customTo, 1)), firstDay: customFrom, lastDay: customTo }
}

/** Biểu đồ khi chỉ xem một ngày: vẽ 7 ngày kết thúc ở ngày đó để có cái mà so. */
export function chartRange(range: DateRange): DateRange {
  if (range.firstDay !== range.lastDay) return range
  const firstDay = addDays(range.lastDay, -6)
  return { ...range, from: startOf(firstDay), firstDay }
}
