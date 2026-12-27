import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { stepWords, type PlotDay, type PlotStep } from '../../lib/dashboard-group'
import { plotDayName } from '../../lib/dashboard-dates'
import { dayMonth, num, vnd, weekday } from './overview-format'

export type PlotUnit = 'orders' | 'money'
type SeriesKey = 'received' | 'delivered' | 'placed' | 'revenue'

/** Lề hai trục, cố định để mũi chỉ của khung chi tiết (.ov-detail trong overview.css) luôn trúng cột. */
const L = 34
const R = 42
/** Trục riêng thì chia tròn; trục tiền dùng chung vạch với trục đơn cần thêm vài bước để cột không bị lùn. */
const ROUND = [1, 2, 2.5, 5, 10]
const SHARED = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]

/** Bước chia trục nhỏ nhất mà vẫn chứa đủ `max` trong `parts` khoảng. */
function axisStep(max: number, parts: number, steps = ROUND, whole = false): number {
  const raw = max / parts
  if (raw <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(raw) + 1e-9)
  return steps.map((k) => k * power).find((s) => s >= raw - 1e-9 && (!whole || Number.isInteger(s))) ?? 1
}

const million = (value: number): number => value / 1e6
/** Từ một tỷ trở lên thì đọc theo tỷ: "17,5 tỷ" ngắn và dễ đọc hơn "17.480 tr". */
const BILLION = 1000
/** "12,4 tr"; dưới 0,1 triệu thì thêm một số lẻ để không thành "0 tr". */
const short = (value: number, vi: boolean): string =>
  !value ? '0' : Math.abs(value) >= BILLION ? `${num(value / BILLION, 1)} ${vi ? 'tỷ' : 'bn'}` : `${num(value, value < 0.1 ? 2 : 1)} ${vi ? 'tr' : 'm'}`
/** Bề rộng gần đúng của chữ 12px, đủ để xếp chữ không đè nhau. */
const textWidth = (text: string): number => text.length * 7.3 + 1

const NAMES: Record<SeriesKey, { vi: string; en: string }> = {
  received: { vi: 'Đơn tiếp nhận', en: 'Orders received' },
  delivered: { vi: 'Đơn đã giao', en: 'Orders delivered' },
  placed: { vi: 'Doanh thu đặt hàng', en: 'Revenue placed' },
  revenue: { vi: 'Doanh thu đã giao', en: 'Revenue delivered' },
}

/** Chú thích: đơn nằm bên trái, tiền nằm bên phải, đúng phía trục của nó. Số trung bình ghi ở đây, vạch nhỏ trên trục chỉ độ cao. */
export function OrderPlotLegend({ days, unit, vi, step = 'day' }: { days: PlotDay[]; unit: PlotUnit; vi: boolean; step?: PlotStep }) {
  const mean = (pick: (day: PlotDay) => number): number => days.reduce((sum, day) => sum + pick(day), 0) / Math.max(1, days.length)
  const items: [SeriesKey, string | null][] = unit === 'orders'
    ? [['received', num(mean((d) => d.ordersReceived), 1)], ['delivered', num(mean((d) => d.ordersDelivered), 1)], ['revenue', null]]
    : [['placed', short(mean((d) => million(d.receivedVnd)), vi)], ['revenue', short(mean((d) => million(d.revenueNetVnd)), vi)]]
  return (
    <ul className="ov-key" data-unit={unit}>
      {items.map(([key, average]) => (
        <li key={key} data-series={key}>
          <i aria-hidden />
          <span>{NAMES[key][vi ? 'vi' : 'en']}</span>
          {average !== null && days.length > 1 ? (
            <small>
              <svg aria-hidden viewBox="0 0 6 10"><path d="M0 0L6 5L0 10z" /></svg>
              {vi ? `TB ${average}` : `Avg ${average}`}<span>{vi ? ` mỗi ${stepWords(step, vi).one}` : ` a ${step}`}</span>
            </small>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * Biểu đồ "Đơn theo ngày". Số đơn: hai cột đặc đọc trục trái, cột viền Doanh thu đã giao đọc trục phải.
 * Số tiền: hai cột tiền cùng đọc trục phải.
 * Phím: ← → đổi ngày, Home / End ngày đầu / cuối, Esc bỏ chọn, Enter mở (`onOpen`).
 */
export function OrderPlot({
  days, step = 'day', unit = 'orders', today, selected, hovered, onHover, onSelect, onOpen, vi, large = false, label,
}: {
  days: PlotDay[]
  /** Mỗi cột là một ngày, một tuần hay một tháng. */
  step?: PlotStep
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
  const active = hovered ?? selected
  const slot = (W - L - R) / Math.max(1, count)
  const layout = barLayout(slot, isMoney, large)
  const top = Math.max(0, ...days.flatMap((d) => (isMoney ? [d.receivedVnd, d.revenueNetVnd] : [d.ordersReceived, d.ordersDelivered, d.revenueNetVnd])))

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
    ? vi ? `Chưa chọn ${stepWords(step, vi).one}` : `No ${step} selected`
    : `${plotDayName(day, step, today, vi)}. ${
        isMoney
          ? vi
            ? `Giá trị đơn hợp lệ ${vnd(day.receivedVnd)}. Doanh thu sau hoàn trả ${vnd(day.revenueNetVnd)}`
            : `Valid orders ${vnd(day.receivedVnd)}. Revenue after refunds ${vnd(day.revenueNetVnd)}`
          : vi
            ? `Đơn tiếp nhận ${day.ordersReceived}. Đơn đã giao ${day.ordersDelivered}. Doanh thu đã giao ${vnd(day.revenueNetVnd)}`
            : `Received ${day.ordersReceived}. Delivered ${day.ordersDelivered}. Revenue delivered ${vnd(day.revenueNetVnd)}`
      }${onOpen ? (vi ? '. Nhấn Enter để xem chi tiết' : '. Press Enter for details') : ''}`

  return (
    <div
      ref={box}
      className="ov-plot"
      data-large={large || undefined}
      data-split={layout.split || undefined}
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
        <svg aria-hidden viewBox={`0 0 ${W} ${H}`}>
          <PlotMarks {...{ days, W, H, slot, layout, isMoney, today, active, vi, step }} />
        </svg>
      ) : (
        <p className="ov-plot-empty">
          {vi ? 'Không có đơn nào trong các ngày này' : 'No orders on these days'}
        </p>
      )}
    </div>
  )
}

type Layout = { bar: number; money: number; offsets: number[]; split: boolean }

/** Ba cột một ngày: hai cột đơn sát nhau, cột tiền tách ra một chút. Mảnh quá thì tách tiền xuống khung dưới. */
function barLayout(slot: number, isMoney: boolean, large: boolean): Layout {
  const near = slot > 30 ? 3 : 1
  const far = slot > 60 ? 8 : slot > 34 ? 5 : 2
  const three = Math.min(large ? 40 : 30, (slot * 0.78 - near - far) / 3)
  const split = !isMoney && three < 3.8
  if (split || isMoney) {
    const bar = Math.min(large ? 56 : 40, Math.max(2.5, slot * 0.37))
    return { bar, money: Math.max(3, slot * 0.6), offsets: [-near / 2 - bar, near / 2], split }
  }
  const start = -(three * 3 + near + far) / 2
  return { bar: three, money: three, offsets: [start, start + three + near, start + three * 2 + near + far], split }
}

type Box = { x0: number; x1: number; y0: number; y1: number }
type Bar = Box & { day: number; series: SeriesKey; value: number }

function PlotMarks({
  days, W, H, slot, layout, isMoney, today, active, vi, step,
}: {
  days: PlotDay[]
  step: PlotStep
  W: number
  H: number
  slot: number
  layout: Layout
  isMoney: boolean
  today: string
  active: number | null
  vi: boolean
}) {
  const n = days.length
  const inBillions = Math.max(0, ...days.flatMap((d) => (isMoney ? [d.receivedVnd, d.revenueNetVnd] : [d.revenueNetVnd]))) >= BILLION * 1e6
  const words = vi
    ? { peak: isMoney ? 'Cao nhất' : 'Nhận cao nhất', today: stepWords(step, vi).this, short: 'Nay', orders: 'đơn', money: inBillions ? 'tỷ ₫' : 'triệu ₫' }
    : { peak: isMoney ? 'Highest' : 'Most received', today: stepWords(step, vi).this, short: 'Today', orders: 'orders', money: inBillions ? 'billion ₫' : 'million ₫' }
  const { split, bar, offsets } = layout
  const right = W - R
  const centre = (i: number): number => L + (i + 0.5) * slot
  const T = 40
  const twoLines = n <= 7 && step === 'day'
  const base = H - (twoLines ? 38 : 24)
  const ordersBase = split ? Math.round(T + (base - T) * 0.56) : base
  const moneyTop = split ? ordersBase + 34 : T

  const orderMax = Math.max(0, ...days.flatMap((d) => [d.ordersReceived, d.ordersDelivered]))
  const moneyMax = Math.max(0, ...days.flatMap((d) => (isMoney ? [million(d.receivedVnd), million(d.revenueNetVnd)] : [million(d.revenueNetVnd)])))
  const orderStep = axisStep(orderMax, split ? 3 : 4, ROUND, true)
  const orderParts = Math.max(1, Math.ceil(orderMax / orderStep - 1e-9))
  // Chung vạch ngang: trục tiền phải có đúng số khoảng của trục đơn.
  const moneyParts = isMoney ? Math.max(1, Math.ceil(moneyMax / axisStep(moneyMax, 4) - 1e-9)) : split ? 2 : orderParts
  const moneyStep = axisStep(moneyMax, moneyParts, isMoney || split ? ROUND : SHARED)
  const scale = (max: number, from: number, to: number) => (v: number): number => to - ((to - from) * Math.max(0, v)) / max
  const orderY = scale(orderStep * orderParts, T, ordersBase)
  const moneyY = scale(moneyStep * moneyParts, moneyTop, base)
  const rows = (parts: number, step: number): number[] => Array.from({ length: parts + 1 }, (_, k) => k * step)

  const series: { key: SeriesKey; at: number; width: number; y: (v: number) => number; base: number; of: (d: PlotDay) => number }[] = isMoney
    ? [
        { key: 'placed', at: offsets[0] ?? 0, width: bar, y: moneyY, base, of: (d) => million(d.receivedVnd) },
        { key: 'revenue', at: offsets[1] ?? 0, width: bar, y: moneyY, base, of: (d) => million(d.revenueNetVnd) },
      ]
    : [
        { key: 'received', at: offsets[0] ?? 0, width: bar, y: orderY, base: ordersBase, of: (d) => d.ordersReceived },
        { key: 'delivered', at: offsets[1] ?? 0, width: bar, y: orderY, base: ordersBase, of: (d) => d.ordersDelivered },
        { key: 'revenue', at: split ? -layout.money / 2 : (offsets[2] ?? 0), width: layout.money, y: moneyY, base, of: (d) => million(d.revenueNetVnd) },
      ]
  const bars: Bar[] = days.flatMap((d, i) =>
    series.map((s) => {
      const value = s.of(d)
      const x0 = centre(i) + s.at
      // Có tiền, có đơn thì phải thấy được cột, dù rất nhỏ so với ngày cao nhất.
      return { day: i, series: s.key, value, x0, x1: x0 + s.width, y0: value > 0 ? Math.min(s.y(value), s.base - 2) : s.base, y1: s.base }
    }),
  )

  // ——— Xếp chữ: mỗi số đặt trên cột của nó, chạm cột hay số khác thì nâng lên ———
  const placed: Box[] = []
  /** Thử lần lượt các chỗ canh ngang trong `starts`, lấy chỗ phải nâng lên ít nhất. */
  const place = (text: string, starts: number[], y: number): { x: number; y: number } => {
    const width = textWidth(text)
    const spots = starts.map((start) => {
      const x = Math.min(right + 4 - width, Math.max(L + 1, start))
      // Chữ được lấn mép cột bên cạnh tối đa 3px (viền chữ che phần đó), còn đè lên chữ khác thì không.
      const hit = (b: Box, at: number, slack: number): boolean => b.x0 < x + width - slack && b.x1 > x + slack && b.y0 < at + 2 && b.y1 > at - 11
      let at = y
      for (let turn = 0; turn < 60; turn += 1) {
        const block = [...bars.filter((b) => b.y0 < b.y1 && hit(b, at, 3)), ...placed.filter((b) => hit(b, at, 0.5))]
        if (!block.length) break
        at = Math.min(at - 1, ...block.map((b) => b.y0 - 3))
      }
      return { x, y: Math.max(11, at) }
    })
    const spot = spots.reduce((best, s) => (s.y > best.y + 1 ? s : best))
    placed.push({ x0: spot.x, x1: spot.x + width, y0: spot.y - 11, y1: spot.y + 2 })
    return spot
  }
  const counts = bars.filter((b) => b.series !== 'revenue' || isMoney)
  const text = (b: Bar): string => (isMoney ? num(inBillions ? b.value / BILLION : b.value, 1) : b.series === 'revenue' ? short(b.value, vi) : num(b.value))
  const widest = Math.max(...counts.map((b) => textWidth(text(b))))
  const every = n <= 7 || slot >= widest * 2 + 2
  const everyMoney = slot >= 74
  const first = isMoney ? 'placed' : 'received'
  const peak = counts.filter((b) => b.series === first).reduce((best, b) => (b.value > best.value ? b : best))
  const labels: { bar: Bar; text: string; x: number; y: number; on: boolean }[] = []
  const add = (b: Bar): void => {
    const words = text(b)
    const width = textWidth(words)
    const middle = (b.x0 + b.x1 - width) / 2
    // Chữ dài hơn cột: ngoài canh giữa còn thử canh theo hai mép, để số nằm sát cột của nó.
    const sides = width > b.x1 - b.x0 ? [b.x0 - 1, b.x1 + 1 - width] : []
    // Số tiền dài hơn cột thì canh theo mép trái cột trước, để không lấn sang cột đơn.
    const starts = b.series === 'revenue' && !isMoney && !split && sides.length ? sides : [middle, ...sides]
    labels.push({ bar: b, text: words, on: b.day === active, ...place(words, starts, b.y0 - 5) })
  }
  // Ngày không có gì mà cột hẹp: ghi một số 0 ở giữa, hai số 0 sát nhau đọc thành "00".
  const lone = (b: Bar): boolean => slot < 60 && counts.every((other) => other.day !== b.day || other.value === 0)
  counts.filter((b) => (every || b.day === active || b === peak) && !lone(b)).forEach(add)
  const zeros = every || active !== null ? counts.filter((b) => b.series === first && (every || b.day === active) && lone(b)) : []
  const peakLabel = peak.value > 0 ? place(words.peak, [(peak.x0 + peak.x1 - textWidth(words.peak)) / 2], peak.y0 - 20) : null
  if (!isMoney) bars.filter((b) => b.series === 'revenue' && (everyMoney || b.day === active) && !lone(b)).forEach(add)

  // Trung bình: mũi nhỏ trên đúng trục, không kẻ ngang qua cột của trục kia.
  const pointers = series.filter((s) => isMoney || s.key !== 'revenue').map((s) => ({ key: s.key, y: s.y(days.reduce((sum, d) => sum + s.of(d), 0) / n) }))
  // Hai trung bình sát nhau thì tách mũi ra vừa đủ để thấy cả hai; số chính xác nằm ở chú thích.
  const [a, b] = pointers
  if (a && b && Math.abs(a.y - b.y) < 10) {
    const middle = (a.y + b.y) / 2
    const sign = a.y <= b.y ? 1 : -1
    a.y = middle - 5 * sign
    b.y = middle + 5 * sign
  }
  const [tip, back] = isMoney ? [right, right + 7] : [L, L - 7]
  const tick = n <= 7 ? 1 : ([1, 2, 3, 5, 7, 10, 14, 21, 28].find((k) => k * slot >= 48) ?? Math.ceil(48 / slot))
  const axisMoney = (value: number): string => {
    const step = inBillions ? moneyStep / BILLION : moneyStep
    return num(inBillions ? value / BILLION : value, step < 1 ? 2 : 1)
  }

  return (
    <>
      {active !== null && active < n ? <rect className="ov-band" x={L + active * slot} y={6} width={slot} height={H - 6} rx={4} /> : null}
      {(split ? [[orderParts, orderStep, orderY], [moneyParts, moneyStep, moneyY]] as const : [[moneyParts, moneyStep, moneyY]] as const).flatMap(([parts, step, y], p) =>
        rows(parts, step).map((v) => <line key={`${p}-${v}`} className={v ? 'ov-rule' : 'ov-zero'} x1={L} x2={right} y1={y(v)} y2={y(v)} />),
      )}
      {isMoney ? null : (
        <>
          <text className="ov-unit" x={L - 9} y={T - 18} textAnchor="end">{words.orders}</text>
          {rows(orderParts, orderStep).map((v) => <text key={v} x={L - 9} y={orderY(v) + 4} textAnchor="end">{num(v)}</text>)}
        </>
      )}
      <g className="ov-axis-money">
        <text className="ov-unit" x={W} y={moneyTop - (split ? 14 : 18)} textAnchor="end">{words.money}</text>
        {rows(moneyParts, moneyStep).map((v) => <text key={v} x={right + 9} y={moneyY(v) + 4}>{axisMoney(v)}</text>)}
      </g>
      {bars.map((b) => {
        const height = b.y1 - b.y0
        if (height <= 0) return null
        // Cột viền: thu vào nửa nét để không to hơn cột đặc.
        const inset = b.series === 'revenue' || b.series === 'placed' ? 0.75 : 0
        const x = b.x0 + inset
        const width = b.x1 - b.x0 - inset * 2
        const tall = height - inset
        const r = Math.max(0, Math.min(3, width / 2, tall))
        return (
          <path key={`${b.day}-${b.series}`} className="ov-bar" data-series={b.series}
            d={`M${x} ${b.y1}V${b.y1 - tall + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${b.y1}z`} />
        )
      })}
      {n > 1 ? pointers.map((p) => <path key={p.key} className="ov-pointer" data-series={p.key} d={`M${tip} ${p.y}L${back} ${p.y - 5}V${p.y + 5}z`} />) : null}
      {zeros.map((b) => <text key={`${b.day}-zero`} className="ov-value" data-on={b.day === active || undefined} x={centre(b.day)} y={b.y1 - 5} textAnchor="middle">0</text>)}
      {/* Số vẫn phải nâng cao: kẻ nét mảnh xuống đầu cột để biết là số của cột nào. */}
      {labels.map((l) => (l.bar.y0 - 5 - l.y > 9 ? (
        <path key={`${l.bar.day}-${l.bar.series}-line`} className="ov-leader" data-series={l.bar.series} d={`M${(l.bar.x0 + l.bar.x1) / 2} ${l.y + 3}V${l.bar.y0 - 2}`} />
      ) : null))}
      {labels.map((l) => (
        <text key={`${l.bar.day}-${l.bar.series}`} className="ov-value" data-series={l.bar.series} data-on={l.on || undefined} x={l.x} y={l.y}>{l.text}</text>
      ))}
      {peakLabel ? <text className="ov-value ov-peak" data-on={peak.day === active || undefined} x={peakLabel.x} y={peakLabel.y}>{words.peak}</text> : null}
      {days.map((d, i) => {
        const x = centre(i)
        const isToday = (d.until ?? d.date) === today
        if (twoLines) return (
          <g key={d.date}>
            <text className="ov-day" data-today={isToday || undefined} x={x} y={base + 16} textAnchor="middle">
              {isToday ? (slot >= 52 ? words.today : words.short) : weekday(d.date, vi, slot < 70)}
            </text>
            <text data-today={isToday || undefined} x={x} y={base + 32} textAnchor="middle">
              {slot >= 40 || i === 0 || d.date.endsWith('-01') ? dayMonth(d.date) : Number(d.date.slice(8))}
            </text>
          </g>
        )
        if ((n - 1 - i) % tick !== 0) return null
        return (
          <text key={d.date} data-today={isToday || undefined} x={i === n - 1 ? Math.min(x, W - 26) : Math.max(x, 18)} y={base + 17} textAnchor="middle">
            {isToday && slot >= 40 ? words.today : step === 'month' ? `T${Number(d.date.slice(5, 7))}` : dayMonth(d.date)}
          </text>
        )
      })}
    </>
  )
}
