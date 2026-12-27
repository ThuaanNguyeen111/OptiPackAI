import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, spanDays } from '../../lib/dashboard-range'
import { fullRange } from '../../lib/dashboard-dates'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { dayMonth, weekday } from './overview-format'

const MAX_DAYS = 366
const monthOf = (day: string): string => day.slice(0, 7)
const shiftMonth = (month: string, by: number): string => {
  const at = new Date(`${month}-01T00:00:00Z`)
  at.setUTCMonth(at.getUTCMonth() + by)
  return at.toISOString().slice(0, 7)
}
const lastOf = (month: string): string => addDays(`${shiftMonth(month, 1)}-01`, -1)
const isDay = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text)

/** Lịch chọn từ ngày đến ngày: bấm ngày đầu, bấm ngày cuối, xem trước số ngày rồi mới áp dụng. */
export function RangeCalendar({
  vi, from, to, today, firstOrderDay, onApply, onClose,
}: {
  vi: boolean
  from: string
  to: string
  today: string
  firstOrderDay: string | null
  onApply: (from: string, to: string) => void
  onClose: () => void
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const [start, setStart] = useState(from)
  /** '' khi mới bấm ngày đầu, chờ ngày cuối. */
  const [end, setEnd] = useState(to)
  const [hover, setHover] = useState<string | null>(null)
  const [focus, setFocus] = useState(to)
  const [month, setMonth] = useState(monthOf(to))
  const grid = useRef<HTMLDivElement>(null)
  const moved = useRef(false)

  useEffect(() => {
    if (moved.current) grid.current?.querySelector<HTMLElement>(`[data-day="${focus}"]`)?.focus()
  }, [focus, month])

  const tail = end || hover || start
  const [first, last] = start <= tail ? [start, tail] : [tail, start]
  const complete = isDay(start) && isDay(end)
  const count = isDay(first) && isDay(last) ? spanDays(first, last) : 0
  const problem = !complete ? null
    : start > end ? t('Ngày bắt đầu đang sau ngày kết thúc', 'The start is after the end')
      : end > today ? t('Ngày kết thúc chưa tới', 'The end is in the future')
        : count > MAX_DAYS ? t(`Chọn tối đa ${MAX_DAYS} ngày. Muốn xem dài hơn thì bấm Tất cả`, `Pick up to ${MAX_DAYS} days, or use All time`) : null

  const pick = (day: string): void => {
    setHover(null)
    setFocus(day)
    if (end || !start) {
      setStart(day)
      setEnd('')
    } else if (day < start) {
      setEnd(start)
      setStart(day)
    } else setEnd(day)
  }
  const show = (next: string): void => {
    if (next <= monthOf(today)) setMonth(next)
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
    const page = { PageUp: -1, PageDown: 1 }[event.key]
    if (by === undefined && page === undefined) return
    event.preventDefault()
    const sameDay = `${shiftMonth(monthOf(focus), page ?? 0)}-${focus.slice(8)}`
    const wanted = by !== undefined ? addDays(focus, by) : sameDay > lastOf(monthOf(sameDay)) ? lastOf(monthOf(sameDay)) : sameDay
    const next = wanted > today ? today : wanted
    moved.current = true
    setFocus(next)
    if (!end) setHover(next)
    if (monthOf(next) > month || monthOf(next) < shiftMonth(month, -1)) setMonth(monthOf(next))
  }

  const table = (shown: string) => {
    const lead = (new Date(`${shown}-01T00:00:00Z`).getUTCDay() + 6) % 7
    const size = Number(lastOf(shown).slice(8))
    return (
      <div key={shown} className="ov-month" role="group" aria-label={t(`Tháng ${Number(shown.slice(5))} năm ${shown.slice(0, 4)}`, shown)}>
        <p>{t(`Tháng ${Number(shown.slice(5))}`, `Month ${Number(shown.slice(5))}`)} <span>{shown.slice(0, 4)}</span></p>
        <div className="ov-days">
          {Array.from({ length: 7 }, (_, i) => <span key={i} aria-hidden>{weekday(`2026-06-0${i + 1}`, vi, true)}</span>)}
          {Array.from({ length: size }, (_, i) => {
            const day = `${shown}-${String(i + 1).padStart(2, '0')}`
            const inside = day >= first && day <= last
            const edge = day === first || day === last
            return (
              <Button
                key={day}
                variant="ghost"
                size="sm"
                data-day={day}
                data-inside={inside || undefined}
                data-first={day === first || undefined}
                data-last={day === last || undefined}
                data-today={day === today || undefined}
                style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
                disabled={day > today}
                tabIndex={day === focus ? 0 : -1}
                aria-pressed={edge}
                aria-label={`${weekday(day, vi)}, ${dayMonth(day)}${day === first ? t(', ngày bắt đầu', ', start') : ''}${day === last && end ? t(', ngày kết thúc', ', end') : ''}`}
                onMouseEnter={() => (end ? undefined : setHover(day))}
                onClick={() => pick(day)}
              >
                {i + 1}
              </Button>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div
      className="ov-calendar"
      role="dialog"
      aria-label={t('Chọn khoảng ngày', 'Pick a date range')}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
    >
      <div className="ov-calendar-inputs">
        <Input type="date" label={t('Từ ngày', 'From')} value={start} max={today} autoFocus
          onChange={(event) => { setStart(event.target.value); if (isDay(event.target.value)) show(shiftMonth(monthOf(event.target.value), 1) > monthOf(today) ? monthOf(today) : shiftMonth(monthOf(event.target.value), 1)) }} />
        <Input type="date" label={t('Đến ngày', 'To')} value={end} max={today}
          onChange={(event) => { setEnd(event.target.value); if (isDay(event.target.value)) show(monthOf(event.target.value)) }} />
      </div>
      <div className="ov-months" ref={grid} onKeyDown={onKeyDown} onMouseLeave={() => setHover(null)}>
        <Button variant="ghost" size="sm" iconOnly aria-label={t('Tháng trước', 'Previous month')} onClick={() => show(shiftMonth(month, -1))}><ChevronLeft /></Button>
        <Button variant="ghost" size="sm" iconOnly aria-label={t('Tháng sau', 'Next month')} disabled={month >= monthOf(today)} onClick={() => show(shiftMonth(month, 1))}><ChevronRight /></Button>
        {table(shiftMonth(month, -1))}
        {table(month)}
      </div>
      <div className="ov-calendar-foot">
        <p aria-live="polite" data-problem={problem ? true : undefined}>
          {problem ?? (end
            ? <><strong>{fullRange(first, last, vi, true)}</strong> {firstOrderDay && last < firstOrderDay ? t(`Trước đơn đầu tiên (${dayMonth(firstOrderDay)}) nên không có số`, `Before the first order (${dayMonth(firstOrderDay)})`) : ''}</>
            : t(`Bắt đầu ${isDay(start) ? dayMonth(start) : ''}, chọn tiếp ngày kết thúc`, `Starts ${isDay(start) ? dayMonth(start) : ''}, pick the end`))}
        </p>
        <Button size="sm" disabled={!complete || problem !== null} onClick={() => onApply(start, end)}>
          {complete && !problem ? t(`Xem ${count} ngày`, `Show ${count} days`) : t('Xem', 'Show')}
        </Button>
      </div>
    </div>
  )
}
