import type { OrdersBucket, OrdersDay } from '../api/dashboard.api'

/** Mỗi cột của biểu đồ là một ngày, một tuần (từ thứ Hai) hoặc một tháng. */
export type PlotStep = 'day' | 'week' | 'month'
/** `until`: ngày cuối của cột khi gộp; `date` là ngày đầu. */
export type PlotDay = OrdersDay & { until?: string }

/** Quá 60 ngày thì gộp tuần, quá 26 tuần thì gộp tháng: cột mảnh hơn nữa sẽ không đọc được số. */
export const plotStep = (days: number): PlotStep => (days <= 60 ? 'day' : days <= 182 ? 'week' : 'month')

function weekKey(date: string): string {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7))
  return at.toISOString().slice(0, 10)
}

/** Khóa của cột chứa ngày này: chính ngày đó, thứ Hai đầu tuần, hoặc tháng. */
export const groupKey = (date: string, step: PlotStep): string => (step === 'day' ? date : step === 'week' ? weekKey(date) : date.slice(0, 7))

const addAll = <T extends object>(a: T, b: T): T =>
  Object.fromEntries(Object.keys({ ...a, ...b }).map((key) => [key, ((a as Record<string, number>)[key] ?? 0) + ((b as Record<string, number>)[key] ?? 0)])) as T

function addBucket(a: OrdersBucket, b: OrdersBucket): OrdersBucket {
  const { byPlatform: pa, whereNow: wa, receivedAgo: ra, progress: ga, ...na } = a
  const { byPlatform: pb, whereNow: wb, receivedAgo: rb, progress: gb, ...nb } = b
  const codes = [...new Set([...pa, ...pb].map((row) => row.platform))]
  return {
    ...addAll(na, nb),
    whereNow: addAll(wa, wb),
    receivedAgo: addAll(ra, rb),
    progress: addAll(ga, gb),
    byPlatform: codes.map((platform) => {
      const rows = [...pa, ...pb].filter((row) => row.platform === platform).map((row) => ({ ...row, platform: 0 as never }))
      return { ...rows.slice(1).reduce(addAll, rows[0]!), platform }
    }),
  }
}

/** Cộng các ngày cùng tuần hoặc cùng tháng thành một cột. */
export function groupDays(days: OrdersDay[], step: PlotStep): PlotDay[] {
  if (step === 'day') return days
  const groups = new Map<string, PlotDay>()
  for (const day of days) {
    const key = groupKey(day.date, step)
    const { date, ...bucket } = day
    const found = groups.get(key)
    groups.set(key, found ? { ...addBucket(found, bucket), date: found.date, until: date } : { ...day, until: date })
  }
  return [...groups.values()]
}

export type StepWords = { one: string; this: string; previous: string; next: string; grouped: string }
export function stepWords(step: PlotStep, vi: boolean): StepWords {
  if (vi) {
    const one = { day: 'ngày', week: 'tuần', month: 'tháng' }[step]
    return { one, this: step === 'day' ? 'Hôm nay' : `${one === 'tuần' ? 'Tuần' : 'Tháng'} này`, previous: `${one[0]!.toUpperCase()}${one.slice(1)} trước`, next: `${one[0]!.toUpperCase()}${one.slice(1)} sau`, grouped: `Mỗi cột là một ${one}` }
  }
  return { one: step, this: step === 'day' ? 'Today' : `This ${step}`, previous: `Previous ${step}`, next: `Next ${step}`, grouped: `One column per ${step}` }
}
