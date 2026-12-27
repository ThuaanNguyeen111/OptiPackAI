import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CalendarDays, X } from 'lucide-react'
import type { DashboardPlatform } from '../../api/dashboard.api'
import { spanDays, type DateRange, type RangePreset } from '../../lib/dashboard-range'
import { fullRange } from '../../lib/dashboard-dates'
import { platformName } from '../../lib/platforms'
import { Button } from '../ui/Button'
import { RangeCalendar } from './RangeCalendar'

type Option<T extends string> = { value: T; label: ReactNode; name?: string; menu?: boolean }

/**
 * Nhóm nút chọn một. Phím mũi tên chuyển lựa chọn, Home / End về đầu, cuối; cả nhóm chỉ một điểm Tab.
 * Nền đậm trượt sang nút vừa chọn, để mắt theo được là đã đổi từ đâu sang đâu.
 */
function ScopeGroup<T extends string>({
  label, value, options, onPick, className, expanded,
}: {
  label: string
  value: T
  options: Option<T>[]
  onPick: (value: T) => void
  className?: string
  /** Bảng lịch của lựa chọn `menu` đang mở. */
  expanded?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const move = (): void => {
      const chosen = element.querySelector<HTMLElement>('[aria-checked="true"]')
      if (!pill.current || !chosen) return
      pill.current.style.width = `${chosen.offsetWidth}px`
      pill.current.style.transform = `translateX(${chosen.offsetLeft}px)`
    }
    move()
    const observer = new ResizeObserver(move)
    observer.observe(element)
    return () => observer.disconnect()
  }, [value])

  const onKeyDown = (event: KeyboardEvent): void => {
    const at = options.findIndex((option) => option.value === value)
    const next = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const target = options[(next + options.length) % options.length]
    if (!target) return
    box.current?.querySelectorAll<HTMLElement>('[role="radio"]')[options.indexOf(target)]?.focus()
    // Mục mở lịch thì chờ Enter, để lướt phím qua không bật lịch.
    if (!target.menu) onPick(target.value)
  }
  return (
    <div ref={box} role="radiogroup" aria-label={label} className={`ov-segment ov-scope-group ${className ?? ''}`} onKeyDown={onKeyDown}>
      <span ref={pill} className="ov-pill" aria-hidden />
      {options.map((option) => (
        <Button
          key={option.value}
          variant="ghost"
          size="sm"
          role="radio"
          aria-checked={option.value === value}
          aria-label={option.name}
          aria-haspopup={option.menu ? 'dialog' : undefined}
          aria-expanded={option.menu ? expanded : undefined}
          tabIndex={option.value === value ? 0 : -1}
          onClick={() => onPick(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}

/** Thanh phạm vi chung của Tổng quan và Báo cáo: đang xem ngày nào, sàn nào. */
export function ScopeBar({
  vi, preset, range, before, today, firstOrderDay, customFrom, customTo, platform, platforms, onPreset, onCustom, onPlatform,
}: {
  vi: boolean
  preset: RangePreset
  range: DateRange | null
  /** Khoảng ngày đang so sánh, đã viết thành chữ; null thì không so. */
  before: string | null
  today: string
  firstOrderDay: string | null
  customFrom: string
  customTo: string
  platform: DashboardPlatform | ''
  /** Rỗng: phần đang xem không lọc theo sàn được, ẩn nhóm nút sàn. */
  platforms: readonly DashboardPlatform[]
  onPreset: (preset: RangePreset) => void
  onCustom: (from: string, to: string) => void
  onPlatform: (platform: DashboardPlatform | '') => void
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const close = useCallback((focus: boolean) => {
    setOpen(false)
    if (focus) root.current?.querySelector<HTMLElement>('[aria-haspopup="dialog"]')?.focus()
  }, [])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent): void => {
      const target = event.target as Element
      if (!target.closest('.ov-calendar, [aria-haspopup="dialog"]')) close(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open, close])

  const count = range ? spanDays(range.firstDay, range.lastDay) : 0
  const written = !range ? '' : preset === 'today' ? `${t('Hôm nay', 'Today')}, ${fullRange(range.firstDay, range.lastDay, vi)}` : fullRange(range.firstDay, range.lastDay, vi, true)
  const side = !range
    ? ''
    : preset === 'all'
      ? firstOrderDay ? t(`${count} ngày, tính từ đơn đầu tiên`, `${count} days, since the first order`) : t('Chưa có đơn nào', 'No orders yet')
      : [preset === 'custom' ? t(`${count} ngày`, `${count} days`) : '', before ? t(`so với ${before}`, `compared to ${before}`) : ''].filter(Boolean).join(', ')

  return (
    <div className="ov-scope" ref={root}>
      <div className="ov-scope-dates">
        <ScopeGroup<RangePreset>
          label={t('Khoảng ngày', 'Date range')}
          value={preset}
          expanded={open}
          onPick={(next) => {
            if (next === 'custom') setOpen(!open)
            else {
              setOpen(false)
              onPreset(next)
            }
          }}
          options={[
            { value: 'today', label: t('Hôm nay', 'Today') },
            { value: '7', label: t('7 ngày', '7 days') },
            { value: '30', label: t('30 ngày', '30 days') },
            { value: 'all', label: t('Tất cả', 'All time') },
            { value: 'custom', menu: true, name: t('Tuỳ chọn, mở lịch', 'Custom, open the calendar'), label: <><CalendarDays aria-hidden className="ov-scope-icon" />{t('Tuỳ chọn', 'Custom')}</> },
          ]}
        />
        <p key={written} className="ov-scope-range" aria-live="polite"><strong>{written}</strong>{side ? <span>{side}</span> : null}</p>
        {open ? (
          <RangeCalendar
            {...{ vi, today, firstOrderDay }}
            from={preset === 'custom' ? customFrom : (range?.firstDay ?? customFrom)}
            to={preset === 'custom' ? customTo : (range?.lastDay ?? customTo)}
            onClose={() => close(true)}
            onApply={(from, to) => {
              onCustom(from, to)
              close(true)
            }}
          />
        ) : null}
      </div>
      {platforms.length ? <ScopeGroup<DashboardPlatform | ''>
        className="ov-scope-platforms"
        label={t('Sàn', 'Platform')}
        value={platform}
        // Bấm lại sàn đang lọc là bỏ lọc; bấm "Tất cả sàn" cũng vậy.
        onPick={(next) => onPlatform(next === platform ? '' : next)}
        options={[
          { value: '', name: t('Tất cả sàn', 'All platforms'), label: <span>{t('Tất cả', 'All')}<span className="ov-scope-long"> {t('sàn', 'platforms')}</span></span> },
          ...platforms.map((code) => ({
            value: code,
            name: code === platform ? t(`Chỉ xem ${platformName(code)}, bấm để bỏ lọc`, `Only ${platformName(code)}, press to clear`) : platformName(code),
            label: <>{platformName(code)}{code === platform ? <X aria-hidden className="ov-scope-clear" /> : null}</>,
          })),
        ]}
      /> : null}
    </div>
  )
}
