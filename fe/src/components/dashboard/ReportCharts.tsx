import type { FlowBar } from '../../lib/report-operations'
import { inMillions } from './report-views'
import { dayMonth, num } from './overview-format'
import { roundStep, useColumns } from './use-report-chart'

/* ——— Tiền bao bì theo ngày ——— */

/** Ghi thưa nhãn ngày để không chồng nhau; luôn ghi cột cuối. Màn hẹp ẩn thêm các nhãn `data-spare`. */
function Axis({ bars, many = 7 }: { bars: readonly FlowBar[]; many?: number }) {
  const every = Math.ceil(bars.length / many)
  return <p className="rp-axis" aria-hidden>{bars.map((bar, i) => <span key={bar.date} data-spare={((bars.length - 1 - i) / every) % 2 === 1 || undefined}>{(bars.length - 1 - i) % every ? '' : dayMonth(bar.date)}</span>)}</p>
}

/** Cột tiền theo ngày, có trục và ô số khi chọn một cột. Chiều cao theo chỗ còn trống của cột trang. */
export function MoneyColumns({ vi, bars, read, lines, name, label }: {
  vi: boolean
  bars: readonly FlowBar[]
  read: (bar: FlowBar) => number
  /** Các dòng hiện trong ô số của một cột. */
  lines: (bar: FlowBar) => string[]
  name: (bar: FlowBar) => string
  label: string
}) {
  const values = bars.map(read)
  const most = Math.max(1, ...values)
  const step = roundStep(most, 3)
  const top = Math.ceil(most / step) * step
  const large = inMillions(most)
  const short = (value: number): string => (large ? num(value / 1e6, 1) : num(value / 1000, most < 1e4 ? 1 : 0))
  const { at, area } = useColumns(bars.length, label, (i) => (bars[i] ? `${name(bars[i])}: ${lines(bars[i]).join(', ')}` : ''))
  const peak = values.indexOf(most)
  const picked = at === null ? null : bars[at]
  return (
    <div className="rp-money">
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
          <div className="rp-pop" data-flip={at > bars.length / 2 || undefined} style={{ left: `${((at + 0.5) / bars.length) * 100}%` }} aria-hidden>
            <b>{name(picked)}</b>{lines(picked).map((line) => <span key={line}>{line}</span>)}
          </div>
        ) : null}
        <div {...area} />
      </div>
      <Axis bars={bars} />
      <span className="sr-only">{vi ? 'Đơn vị trên trục' : 'Axis unit'}: {large ? (vi ? 'triệu đồng' : 'million đồng') : vi ? 'nghìn đồng' : 'thousand đồng'}</span>
    </div>
  )
}
