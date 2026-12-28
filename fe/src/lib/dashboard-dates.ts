import { dayMonth, weekday } from '../components/dashboard/overview-format'
import type { PlotDay, PlotStep } from './dashboard-group'

/** Khác năm thì phải ghi năm, nếu không "05/12 – 26/12" không biết là 3 tuần hay hơn 1 năm. */
export function fullRange(first: string, last: string, vi: boolean, words = false): string {
  const year = first.slice(0, 4) !== last.slice(0, 4)
  const write = (day: string): string => (year ? `${dayMonth(day)}/${day.slice(0, 4)}` : dayMonth(day))
  if (first === last) return write(first)
  return words ? (vi ? `Từ ${write(first)} đến ${write(last)}` : `${write(first)} to ${write(last)}`) : `${write(first)} – ${write(last)}`
}

/** Tên một cột biểu đồ: "Thứ Hai, 21/12", "Tuần 21/12 – 26/12", "Tháng 12 (01/12 – 26/12)". */
export function plotDayName(day: Pick<PlotDay, 'date' | 'until'>, step: PlotStep, today: string, vi: boolean): string {
  const until = day.until ?? day.date
  if (step === 'day') return `${day.date === today ? (vi ? 'Hôm nay' : 'Today') : weekday(day.date, vi)}, ${dayMonth(day.date)}`
  const span = fullRange(day.date, until, vi)
  if (step === 'week') return `${vi ? 'Tuần' : 'Week'} ${span}`
  return `${vi ? 'Tháng' : 'Month'} ${Number(day.date.slice(5, 7))} (${span})`
}
