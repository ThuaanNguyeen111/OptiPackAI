import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Contribution, FlowBar } from '../../lib/report-operations'
import type { ReportModel } from '../../lib/report-model'
import type { ReportHelp } from './report-help'
import { Delta, Name } from './ReportParts'
import { inMillions, STAGE_NAMES } from './report-views'
import { dayMonth, num, signed, vnd } from './overview-format'

/** Rê chuột, chạm, hoặc phím mũi tên để xem số từng cột. Cả biểu đồ chỉ một điểm Tab. */
function useColumns(count: number, name: string, say: (at: number) => string) {
  const [picked, setAt] = useState<number | null>(null)
  const at = picked !== null && picked < count ? picked : null
  const under = (event: PointerEvent): number => {
    const box = event.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(count - 1, Math.floor(((event.clientX - box.left) / Math.max(1, box.width)) * count)))
  }
  const shown = at ?? count - 1
  return {
    at,
    area: {
      className: 'rp-hit',
      tabIndex: 0,
      role: 'slider',
      'aria-label': name,
      'aria-valuemin': 1,
      'aria-valuemax': count,
      'aria-valuenow': shown + 1,
      'aria-valuetext': say(shown),
      onPointerMove: (event: PointerEvent): void => { if (event.pointerType === 'mouse') setAt(under(event)) },
      onPointerDown: (event: PointerEvent): void => setAt(under(event)),
      onPointerLeave: (event: PointerEvent): void => { if (event.pointerType === 'mouse') setAt(null) },
      onFocus: (): void => setAt((now) => now ?? count - 1),
      onBlur: (): void => setAt(null),
      onKeyDown: (event: KeyboardEvent): void => {
        const next = { ArrowRight: shown + 1, ArrowUp: shown + 1, ArrowLeft: shown - 1, ArrowDown: shown - 1, Home: 0, End: count - 1 }[event.key]
        if (next === undefined) return
        event.preventDefault()
        setAt(Math.max(0, Math.min(count - 1, next)))
      },
    } as const,
  }
}

/** Ghi thưa nhãn ngày để không chồng nhau; luôn ghi cột cuối. Điện thoại ẩn thêm các nhãn `data-spare`. */
function Axis({ bars, at, name, many = 8 }: { bars: readonly FlowBar[]; at: number | null; name: (bar: FlowBar) => string; many?: number }) {
  if (at !== null && bars[at]) {
    return <p className="rp-axis" data-picked style={{ '--at': (at + 0.5) / bars.length } as CSSProperties} aria-hidden><b>{name(bars[at])}</b></p>
  }
  const every = Math.ceil(bars.length / many)
  return <p className="rp-axis" aria-hidden>{bars.map((bar, i) => <span key={bar.date} data-spare={((bars.length - 1 - i) / every) % 2 === 1 || undefined}>{(bars.length - 1 - i) % every ? '' : dayMonth(bar.date)}</span>)}</p>
}

const FLOW = ['received', 'packed', 'shipped', 'delivered'] as const
const FLOW_NAMES = {
  received: ['Nhận đơn', 'Received'], packed: ['Đóng xong', 'Packed'], shipped: ['Gửi đi', 'Shipped'], delivered: ['Giao xong', 'Delivered'],
} as const

/** Bốn khâu cùng một thang, và thời gian nằm giữa hai khâu. Một ngày thì chỉ ghi số, không vẽ cột. */
export function FlowChart({ vi, model, help, bars, days, byDay, name }: { vi: boolean; model: ReportModel; help: ReportHelp; bars: readonly FlowBar[]; days: number; /** Máy chủ đã trả số gửi đi theo ngày chưa. */ byDay: boolean; name: (bar: FlowBar) => string }) {
  const w = vi ? 0 : 1
  const unit = (key: (typeof FLOW)[number]): string => (key === 'shipped' && !model.inOrders ? (vi ? 'vận đơn' : 'shipments') : vi ? 'đơn' : 'orders')
  const most = Math.max(1, ...bars.flatMap((bar) => FLOW.map((key) => bar[key])))
  const { at, area } = useColumns(bars.length, vi ? 'Số đơn qua từng khâu' : 'Orders through each stage', (i) => {
    const bar = bars[i]
    return bar ? `${name(bar)}: ${FLOW.map((key) => `${FLOW_NAMES[key][w]} ${num(bar[key])} ${unit(key)}`).join(', ')}` : ''
  })
  const longest = Math.max(0.1, ...model.stages.map((stage) => stage.hours.now ?? 0))
  const drawn = bars.length > 1
  return (
    <div className="rp-flow" data-plain={drawn ? undefined : true}>
      <div className="rp-flow-rows">
        {FLOW.map((key) => {
          const total = model.flow[key].now ?? 0
          const top = bars.reduce((best, bar, i) => (bar[key] > (bars[best]?.[key] ?? 0) ? i : best), 0)
          return (
            <div key={key} className="rp-row" data-stage={key}>
              <p>
                <b><i aria-hidden />{FLOW_NAMES[key][w]}</b>
                <span><strong>{num(total)}</strong> {unit(key)}</span>
                {drawn ? <small>{num(total / Math.max(1, days), 1)} {vi ? 'mỗi ngày' : 'a day'}</small> : <Delta vi={vi} figure={model.flow[key]} show={(v) => num(v)} good={0} />}
              </p>
              {drawn && key === 'shipped' && !byDay ? <span className="ov-muted">{vi ? 'Số theo ngày chờ máy chủ cập nhật' : 'Daily figures need a server update'}</span> : drawn ? (
                <ol aria-hidden>
                  {bars.map((bar, i) => (
                    <li key={bar.date} data-on={at === i || undefined}>
                      <i style={{ height: `${(bar[key] / most) * 100}%` }} />
                      {at === i || (at === null && i === top && bar[key] > 0) ? <b style={{ bottom: `${(bar[key] / most) * 100}%` }}>{num(bar[key])}</b> : null}
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          )
        })}
        {drawn ? <><Axis {...{ bars, at, name }} /><div {...area} /></> : null}
      </div>
      {model.stages.length ? (
        <ol className="rp-stages">
          {model.stages.map((stage) => (
            <li key={stage.key}>
              <p><Name vi={vi} help={help[stage.key]}>{STAGE_NAMES[stage.key][w]}</Name></p>
              <strong>{num(stage.hours.now ?? 0, 1)} {vi ? 'giờ' : 'h'}</strong>
              <Delta vi={vi} figure={stage.hours} show={(v) => `${num(v, 1)} ${vi ? 'giờ' : 'h'}`} good={-1} />
              <span className="rp-bar" aria-hidden><i style={{ width: `${((stage.hours.now ?? 0) / longest) * 100}%` }} /></span>
            </li>
          ))}
        </ol>
      ) : <p className="ov-none">{vi ? 'Chưa có đơn nào giao xong trong các ngày này nên chưa tính được thời gian từng chặng.' : 'No orders were delivered on these days, so stage times are not available yet.'}</p>}
    </div>
  )
}

/** Cột theo ngày của một khoản tiền, có trục và ô số khi chọn một cột. */
export function MoneyColumns({ vi, bars, read, lines, name, label, tone, height = 290 }: {
  vi: boolean
  bars: readonly FlowBar[]
  read: (bar: FlowBar) => number
  /** Các dòng hiện trong ô số của một cột. */
  lines: (bar: FlowBar) => string[]
  name: (bar: FlowBar) => string
  label: string
  tone: 'shipping' | 'packaging'
  height?: number
}) {
  const values = bars.map(read)
  const most = Math.max(1, ...values)
  const unit = 10 ** Math.floor(Math.log10(most / 3))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * unit).find((k) => most / k <= 3.6) ?? most
  const top = Math.ceil(most / step) * step
  const large = inMillions(most)
  const short = (value: number): string => (large ? num(value / 1e6, 1) : num(value / 1000, most < 1e4 ? 1 : 0))
  const { at, area } = useColumns(bars.length, label, (i) => (bars[i] ? `${name(bars[i])}: ${lines(bars[i]).join(', ')}` : ''))
  const peak = values.indexOf(most)
  const picked = at === null ? null : bars[at]
  return (
    <div className="rp-money" data-cost-tone={tone} style={{ '--tall': `${height}px` } as CSSProperties}>
      <div className="rp-money-plot">
        {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => <span key={i} className="rp-grid" style={{ bottom: `${((i * step) / top) * 100}%` }} aria-hidden><em>{i ? short(i * step) : '0'}</em></span>)}
        <ol aria-hidden>
          {bars.map((bar, i) => (
            <li key={bar.date} data-on={at === i || undefined}>
              <i style={{ height: `${((values[i] ?? 0) / top) * 100}%` }} />
              {at === null && i === peak ? <b style={{ bottom: `${(most / top) * 100}%` }}>{short(most)}</b> : null}
            </li>
          ))}
        </ol>
        {picked && at !== null ? (
          <p className="rp-pop" data-flip={at > bars.length / 2 || undefined} style={{ left: `${((at + 0.5) / bars.length) * 100}%` }} aria-hidden>
            <b>{name(picked)}</b>{lines(picked).map((line) => <span key={line}>{line}</span>)}
          </p>
        ) : null}
        <div {...area} />
      </div>
      <Axis bars={bars} at={null} name={name} />
      <span className="sr-only">{vi ? 'Đơn vị trên trục' : 'Axis unit'}: {large ? (vi ? 'triệu đồng' : 'million đồng') : vi ? 'nghìn đồng' : 'thousand đồng'}</span>
    </div>
  )
}

/** Từng phần của chi phí mỗi đơn. So được thì thanh đi hai phía từ vạch giữa, không so thì thanh đi từ trái. */
export function PartBars({ vi, rows, compared, note }: { vi: boolean; rows: Contribution[]; compared: boolean; note?: (row: Contribution) => ReactNode }) {
  const most = Math.max(1, ...rows.map((row) => Math.abs(row.amount)))
  return (
    <div className="rp-parts" data-compared={compared || undefined}>
      {compared ? <p aria-hidden><span>{vi ? 'giảm' : 'less'}</span><span>{vi ? 'tăng' : 'more'}</span></p> : null}
      <ul>
        {rows.map((row) => (
          <li key={row.key}>
            <span>{row.key === 'rest' ? (vi ? `${row.name} loại còn lại` : `${row.name} others`) : row.name}{note ? <small>{note(row)}</small> : null}</span>
            <span className="rp-way" aria-hidden>
              <i data-way={row.amount > 0 ? 'more' : 'less'} style={{ width: `${(Math.abs(row.amount) / most) * (compared ? 50 : 100)}%` }} />
            </span>
            <b>{compared ? (row.amount === 0 ? (vi ? 'không đổi' : 'no change') : `${signed(row.amount)} ₫`) : vnd(row.amount)}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}
