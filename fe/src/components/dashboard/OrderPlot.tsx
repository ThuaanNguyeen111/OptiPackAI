import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { OrdersDay } from '../../lib/dashboard-money'
import { dayMonth, num, vnd, weekday } from './overview-format'

export type PlotUnit = 'orders' | 'money'

/** Bước chia trục dễ đọc: 1, 2, 2,5, 5, 10 × 10ⁿ; số đơn thì chỉ lấy bước nguyên. */
function niceStep(max: number, whole: boolean): number {
  const raw = max / 4
  const power = 10 ** Math.floor(Math.log10(raw || 1))
  return [1, 2, 2.5, 5, 10].map((k) => k * power).find((step) => step >= raw && (!whole || Number.isInteger(step))) ?? 1
}

/**
 * Biểu đồ "Đơn theo ngày": hai cột mỗi ngày, chọn ngày bằng chuột hoặc phím mũi tên.
 * Phím: ← → đổi ngày, Home / End ngày đầu / cuối, Esc bỏ chọn, Enter mở (`onOpen`).
 */
export function OrderPlot({
  days,
  unit = 'orders',
  today,
  selected,
  hovered,
  onHover,
  onSelect,
  onOpen,
  vi,
  large = false,
  label,
}: {
  days: OrdersDay[]
  unit?: PlotUnit
  today: string
  selected: number | null
  hovered: number | null
  onHover: (index: number | null) => void
  onSelect: (index: number | null) => void
  /** Có thì bấm hoặc Enter sẽ mở ngày đó thay vì chọn tại chỗ. */
  onOpen?: (index: number) => void
  vi: boolean
  large?: boolean
  label: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 640, height: 280 })

  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    // Đo ngay trước lần vẽ đầu, không đợi ResizeObserver: tab chạy nền gọi nó trễ, chữ trong biểu đồ sẽ bị co nhỏ.
    const measure = (): void => {
      if (element.clientWidth > 0) setSize({ width: element.clientWidth, height: element.clientHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const count = days.length
  const isMoney = unit === 'money'
  const { width: W, height: H } = size
  const narrow = W < 520
  const values = days.map((d): [number, number] =>
    isMoney ? [d.receivedVnd / 1e6, d.revenueNetVnd / 1e6] : [d.ordersReceived, d.ordersDelivered],
  )
  const top = Math.max(0, ...values.flat())
  const active = hovered ?? selected
  const L = narrow ? 24 : 28
  const R = narrow ? 50 : 88
  const slot = (W - L - R) / Math.max(1, count)
  const centre = (i: number): number => L + (i + 0.5) * slot

  const indexAt = (clientX: number): number | null => {
    const x = clientX - (box.current?.getBoundingClientRect().left ?? 0) - L
    return x < 0 || x >= slot * count ? null : Math.floor(x / slot)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && onOpen && selected !== null) {
      event.preventDefault()
      onOpen(selected)
      return
    }
    const targets: Record<string, number | null> = {
      ArrowLeft: selected === null ? count - 1 : Math.max(0, selected - 1),
      ArrowRight: selected === null ? 0 : Math.min(count - 1, selected + 1),
      Home: 0,
      End: count - 1,
      Escape: null,
    }
    if (!(event.key in targets)) return
    event.preventDefault()
    onHover(null)
    onSelect(targets[event.key] ?? null)
  }

  const day = active === null ? null : days[active]
  const valueText = !day
    ? vi ? 'Chưa chọn ngày' : 'No day selected'
    : `${weekday(day.date, vi)}, ${dayMonth(day.date)}. ${
        isMoney
          ? vi
            ? `Giá trị đơn hợp lệ ${vnd(day.receivedVnd)}. Doanh thu sau hoàn trả ${vnd(day.revenueNetVnd)}`
            : `Valid orders ${vnd(day.receivedVnd)}. Revenue after refunds ${vnd(day.revenueNetVnd)}`
          : vi
            ? `Đơn tiếp nhận ${day.ordersReceived}. Đơn đã giao ${day.ordersDelivered}`
            : `Received ${day.ordersReceived}. Delivered ${day.ordersDelivered}`
      }${onOpen ? (vi ? '. Nhấn Enter để xem chi tiết' : '. Press Enter for details') : ''}`

  return (
    <div
      ref={box}
      className="ov-plot"
      data-large={large || undefined}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={count}
      aria-valuenow={active === null ? 0 : active + 1}
      aria-valuetext={valueText}
      onKeyDown={onKeyDown}
      onPointerMove={(event) => {
        if (event.pointerType !== 'mouse') return
        const index = indexAt(event.clientX)
        if (index !== hovered) onHover(index)
      }}
      onPointerLeave={() => onHover(null)}
      onClick={(event) => {
        const index = indexAt(event.clientX)
        if (index === null) return
        if (onOpen) onOpen(index)
        else onSelect(selected === index ? null : index)
      }}
    >
      {top > 0 ? (
        <svg aria-hidden viewBox={`0 0 ${W} ${H}`} data-narrow={narrow || undefined}>
          <PlotMarks {...{ days, values, top, W, H, L, R, slot, centre, narrow, isMoney, today, active, vi, large }} />
        </svg>
      ) : (
        <p className="ov-plot-empty">
          {vi ? `Không có đơn nào trong ${count} ngày này` : `No orders in these ${count} days`}
        </p>
      )}
    </div>
  )
}

function PlotMarks({
  days, values, top, W, H, L, R, slot, centre, narrow, isMoney, today, active, vi, large,
}: {
  days: OrdersDay[]
  values: [number, number][]
  top: number
  W: number
  H: number
  L: number
  R: number
  slot: number
  centre: (i: number) => number
  narrow: boolean
  isMoney: boolean
  today: string
  active: number | null
  vi: boolean
  large: boolean
}) {
  const n = days.length
  const step = niceStep(top, !isMoney)
  const max = Math.ceil(top / step - 1e-9) * step
  const T = 36
  const B = n <= 7 ? 38 : 24
  const y = (v: number): number => T + (H - T - B) * (1 - v / max)
  const base = y(0)
  const bar = Math.min(large ? 56 : 40, Math.max(3, slot * 0.37))
  const gap = slot > 30 ? 3 : 1
  const label = (v: number): string => num(v, 1)
  const widest = Math.max(...values.flat().map((v) => label(v).length)) * 6.6
  const every = n <= 7 || slot >= widest * 2 + 4
  const peak = values.reduce((best, v, i) => (v[0] > (values[best]?.[0] ?? 0) ? i : best), 0)
  const words = vi ? { received: ' nhận', delivered: ' giao', average: 'TB', peak: 'Cao nhất', peakIn: 'Nhận cao nhất', today: 'Hôm nay', short: 'Nay', unit: 'triệu ₫' }
    : { received: ' in', delivered: ' out', average: 'Avg', peak: 'Highest', peakIn: 'Most received', today: 'Today', short: 'Today', unit: 'million ₫' }

  const lines: number[] = []
  for (let v = 0; v <= max + 1e-9; v += step) lines.push(v)

  // Hai trung bình gần nhau thì vẽ một đường chung, hai nhãn vẫn tách để không đè lên nhau.
  const averages = [0, 1].map((k) => values.reduce((sum, v) => sum + (v[k] ?? 0), 0) / n)
  const averageY = averages.map(y) as [number, number]
  const merged = Math.abs(averageY[0] - averageY[1]) < 6
  const labelY: [number, number] = [averageY[0] + 4, averageY[1] + 4]
  if (Math.abs(labelY[0] - labelY[1]) < 16) {
    const middle = (labelY[0] + labelY[1]) / 2
    const upper = labelY[0] <= labelY[1] ? 0 : 1
    labelY[upper] = middle - 8
    labelY[1 - upper] = middle + 8
  }
  const series = ['received', 'delivered'] as const
  const tick = n <= 7 ? 1 : ([1, 2, 3, 5, 7].find((k) => k * slot >= 48) ?? 10)
  const tops: [number, number][] = []
  const nameValues = n <= 7 && !isMoney && !narrow

  const barPath = (i: number, k: number): ReactNode => {
    const value = Math.max(0, values[i]?.[k] ?? 0)
    if (!value) return null
    const x = k ? centre(i) + gap / 2 : centre(i) - gap / 2 - bar
    const height = base - y(value)
    const r = Math.min(3, bar / 2, height)
    return (
      <path key={k} className="ov-bar" data-series={series[k]}
        d={`M${x} ${base}V${base - height + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${base}z`} />
    )
  }

  return (
    <>
      {active !== null && active < n ? <rect className="ov-band" x={L + active * slot} y={T - 32} width={slot} height={H - T + 32} rx={4} /> : null}
      {lines.map((v) => (
        <g key={v}>
          <line className={v ? 'ov-rule' : 'ov-zero'} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text x={L - 7} y={y(v) + 4} textAnchor="end">{label(v)}</text>
        </g>
      ))}
      {isMoney ? <text x={0} y={T - 20}>{words.unit}</text> : null}
      {merged ? <line className="ov-average" x1={L} x2={W - R + 2} y1={(averageY[0] + averageY[1]) / 2} y2={(averageY[0] + averageY[1]) / 2} /> : null}
      {series.map((name, k) => (
        <g key={name}>
          {merged ? null : <line className="ov-average" data-series={name} x1={L} x2={W - R + 2} y1={averageY[k]} y2={averageY[k]} />}
          <text className="ov-average-label" data-series={name} x={W - R + 6} y={labelY[k]}>
            {words.average} {label(averages[k] ?? 0)}{narrow ? '' : words[name]}
          </text>
        </g>
      ))}
      {days.map((d, i) => <g key={d.date}>{[0, 1].map((k) => barPath(i, k))}</g>)}
      {days.map((d, i) => {
        const x = centre(i)
        const isPeak = i === peak
        const on = i === active
        const named = isPeak && (nameValues || !every)
        const isToday = d.date === today
        const show = every || isPeak || on
        const spread = slot > 30 ? Math.max((bar + gap) / 2, slot < 34 ? slot / 4 : 0) : 8
        const pair = values[i] ?? [0, 0]
        // Cột rất hẹp: hai số cạnh nhau gần bằng độ cao thì nâng số sau lên một dòng để không dính.
        const tight = every && slot < 34
        const before = tight && i > 0 ? tops[i - 1]?.[1] : undefined
        const raise = (own: number, near: number | undefined): number => (tight && near !== undefined && Math.abs(own - near) < 12 ? Math.min(own, near - 13) : own)
        const first = raise(y(Math.max(0, pair[0])) - 6, before)
        tops[i] = [first, raise(y(Math.max(0, pair[1])) - 6, first)]
        return (
          <g key={d.date} data-on={on || undefined}>
            {show ? [0, 1].map((k) => {
              // Cột sát nhau thì ngày cao nhất chỉ ghi số nhận, tới khi được chọn mới ghi thêm số giao.
              if (!every && isPeak && k === 1 && !on) return null
              const at = named ? x + (k ? gap : n > 7 ? 4 : -gap) : x + (k ? spread : -spread)
              return (
                <text key={k} className="ov-value" x={at} y={tops[i]?.[k]}
                  textAnchor={named ? (k ? 'start' : 'end') : 'middle'}>
                  {label(values[i]?.[k] ?? 0)}{named ? (k ? words.delivered : words.received) : ''}
                </text>
              )
            }) : null}
            {isPeak ? (
              <text className="ov-value ov-peak" y={Math.min(...(tops[i] ?? [0])) - 15} textAnchor={nameValues ? 'end' : 'middle'}
                x={nameValues ? x - gap : Math.min(W - R - (named ? 30 : 38) + (slot < 30 ? 12 : 0), Math.max(L + (named ? 30 : 46), x - (slot > 30 ? spread : 0)))}>
                {named ? words.peak : words.peakIn}
              </text>
            ) : null}
            {n <= 7 ? (
              <>
                <text className="ov-day" data-today={isToday || undefined} x={x} y={base + 16} textAnchor="middle">
                  {isToday ? (slot >= 52 ? words.today : words.short) : weekday(d.date, vi, slot < 70)}
                </text>
                <text data-today={isToday || undefined} x={x} y={base + 32} textAnchor="middle">
                  {slot >= 40 || i === 0 || d.date.endsWith('-01') ? dayMonth(d.date) : Number(d.date.slice(8))}
                </text>
              </>
            ) : (n - 1 - i) % tick === 0 ? (
              <text data-today={isToday || undefined} x={i === n - 1 ? Math.min(x, W - R + 26) : x} y={base + 17} textAnchor="middle">
                {isToday ? words.today : dayMonth(d.date)}
              </text>
            ) : null}
          </g>
        )
      })}
    </>
  )
}
