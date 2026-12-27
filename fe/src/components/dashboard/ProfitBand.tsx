import { ArrowDown, ArrowUp, ChevronRight, TriangleAlert } from 'lucide-react'
import { PROFIT_LINES, type MoneyPeriod, type ProfitLine } from '../../lib/dashboard-money'
import { Button } from '../ui/Button'
import { HelpLabel } from '../ui/HelpTip'
import { beforeText, compare } from './compare-dates'
import { MONEY_NAMES, profitAmount, profitWarnings } from './money-names'
import { profitHelp } from './overview-help'
import { money, signed, vnd } from './overview-format'

/** Nối tiếp mảng xanh đậm: Còn lại, ba khoản của hàng hóa, rồi Tiền lời. Đọc từ trái sang phải như một phép tính. */
export function ProfitBand({
  vi,
  current,
  previous,
  days,
  openLine,
  onOpen,
}: {
  vi: boolean
  current: MoneyPeriod
  previous: MoneyPeriod
  /** Khoảng ngày so sánh; null khi xem Tất cả, không có gì để so. */
  days: string | null
  openLine: ProfitLine | null
  onOpen: (line: ProfitLine) => void
}) {
  const { profit } = current
  const before = previous.profit
  const help = profitHelp(current, vi)
  const about = vi ? 'Giải thích' : 'About'
  const warnings = profitWarnings(profit, vi)
  const change = compare(profit.totalVnd, before.totalVnd, vnd(before.totalVnd), days ?? '', vi)
  const huge = Math.max(...[current.totals.remaining, profit.totalVnd, profit.goodsCostVnd].map(Math.abs)) >= 1e9
  return (
    <section className="ov-deep ov-profit" data-long={huge || undefined} aria-label={vi ? 'Từ số còn lại đến tiền lời' : 'From the amount left to profit'}>
      <ol>
        <li data-part="start">
          <span>{vi ? 'Còn lại' : 'Left'}</span>
          <b>{money(current.totals.remaining)}</b>
          {days ? <small>{days}: {money(previous.totals.remaining)}</small> : null}
        </li>
        {PROFIT_LINES.map((line) => {
          const amount = profitAmount(profit, line)
          const name = MONEY_NAMES[line][vi ? 'vi' : 'en']
          return (
            <li key={line} data-empty={amount === 0 || undefined}>
              <Button
                variant="ghost"
                className="ov-cover"
                aria-haspopup="dialog"
                aria-expanded={openLine === line}
                aria-label={vi ? `${name}, ${signed(amount)} ₫, xem chi tiết` : `${name}, ${signed(amount)} ₫, open details`}
                onClick={() => onOpen(line)}
              />
              <span>
                <HelpLabel help={help[line]} label={about}>{name}</HelpLabel>
                {line === 'goods_cost' && profit.estimatedCostVnd !== 0 ? <> <span className="ov-estimate">{vi ? 'ước tính' : 'estimate'}</span></> : null}
              </span>
              <b>{signed(amount)}<ChevronRight aria-hidden /></b>
              {days ? <small>{days}: {signed(profitAmount(before, line))}</small> : null}
            </li>
          )
        })}
        <li data-part="total">
          <h3><HelpLabel help={help.total} label={about}>{vi ? 'Tiền lời' : 'Profit'}</HelpLabel></h3>
          <strong>{money(profit.totalVnd)}<small> ₫</small></strong>
          {days ? <small>
            {beforeText(before.totalVnd ? vnd(before.totalVnd) : null, days, vi)}
            {change.way ? (
              <span aria-label={change.rate}>
                {change.way === 'up' ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}{change.rate.replace(/^\S+ /, '')}
              </span>
            ) : null}
          </small> : null}
        </li>
      </ol>
      {warnings.length ? (
        <ul className="ov-profit-warnings">
          {warnings.map((text) => <li key={text}><TriangleAlert aria-hidden />{text}</li>)}
        </ul>
      ) : null}
    </section>
  )
}
