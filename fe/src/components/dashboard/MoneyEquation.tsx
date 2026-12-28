import { useRef, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, TriangleAlert } from 'lucide-react'
import type { MoneyLine, MoneyPeriod, ProfitLine } from '../../lib/dashboard-money'
import { useElementWidth } from '../../hooks/useElementWidth'
import { Button } from '../ui/Button'
import { HelpLabel, type HelpContent } from '../ui/HelpTip'
import { compare } from './compare-dates'
import { MONEY_NAMES, profitWarnings } from './money-names'
import { money, num, signed } from './overview-format'
import type { EquationHelp } from './overview-help'

export type MoneyRow = { line: MoneyLine | ProfitLine; amount: number; before: number; note?: ReactNode; /** Phần của `amount` là số ước tính. */ estimated?: number }

/** Dưới mức này bốn khối không đứng vừa một hàng. */
const WIDE = 980

const sum = (rows: readonly MoneyRow[], key: 'amount' | 'before'): number => rows.reduce((total, row) => total + row[key], 0)

/** 53%, 2,2%, "dưới 0,1%". */
function shareText(part: number, whole: number, vi: boolean): string {
  const percent = (Math.abs(part) / whole) * 100
  if (percent > 0 && percent < 0.1) return vi ? 'dưới 0,1%' : 'under 0.1%'
  return `${num(percent, percent < 1 ? 1 : 0)}%`
}

/**
 * Khung tiền đọc như một phép tính: doanh thu − phí − tiền hàng = tiền lời. Khoản con nằm ngay dưới con số của nó.
 * Màn hẹp thì Tiền lời lên đầu.
 */
export function MoneyEquation({
  vi, revenue, fees, goods, current, previous, hasBefore, help, open, onOpen, pending,
}: {
  vi: boolean
  revenue: MoneyRow
  /** Phí vận chuyển và bao bì, gồm cả khoản bù đắp. */
  fees: { costs: MoneyRow[]; offsets: MoneyRow[] }
  goods: MoneyRow[]
  current: MoneyPeriod
  previous: MoneyPeriod
  hasBefore: boolean
  help: EquationHelp
  open: MoneyLine | ProfitLine | null
  onOpen: (line: MoneyLine | ProfitLine) => void
  /** Việc chưa vào được số ở đây. */
  pending: ReactNode
}) {
  const frame = useRef<HTMLDivElement>(null)
  const width = useElementWidth(frame)
  const stacked = width !== null && width < WIDE
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const about = t('Giải thích', 'About')
  const label = (text: string, content: HelpContent): ReactNode => <HelpLabel help={content} label={about}>{text}</HelpLabel>

  const feeRows = [...fees.costs, ...fees.offsets]
  const feeTotal = sum(feeRows, 'amount')
  const goodsTotal = sum(goods, 'amount')
  const profit = current.profit.totalVnd
  const profitBefore = previous.profit.totalVnd
  const profitRate = compare(profit, profitBefore, '', '', vi).rate
  const long = Math.max(...[revenue.amount, profit, goodsTotal].map(Math.abs)) >= 1e9
  const warnings = profitWarnings(current.profit, vi)
  const hasEstimate = [...feeRows, ...goods].some((row) => row.estimated)

  const before = (now: number, then: number): ReactNode => {
    if (!hasBefore) return null
    const c = compare(Math.abs(now), Math.abs(then), '', '', vi)
    const sameSide = now * then > 0
    return (
      <p className="ov-eq-before">
        {t('Trước đó', 'Before')} {money(then)}
        {sameSide && c.way ? <span aria-label={c.rate}>{c.way === 'up' ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}{c.rate.replace(/^\S+ /, '')}</span> : null}
      </p>
    )
  }
  // Nút mở chi tiết phủ cả dòng, "?" và liên kết nằm trên nó: không lồng nút trong nút.
  const opener = (row: MoneyRow): ReactNode => {
    const name = MONEY_NAMES[row.line][vi ? 'vi' : 'en']
    const shown = row.line === 'revenue' ? money(row.amount) : signed(row.amount)
    return (
      <Button variant="ghost" className="ov-cover" aria-haspopup="dialog" aria-expanded={open === row.line}
        aria-label={`${name}, ${shown} ₫, ${t('xem chi tiết', 'open details')}`} onClick={() => onOpen(row.line)} />
    )
  }
  const items = (rows: MoneyRow[]): ReactNode => {
    const scale = Math.max(1, ...rows.map((row) => Math.abs(row.amount)))
    return (
      <ul className="ov-eq-items">
        {rows.map((row) => (
          <li key={row.line} data-side={row.amount > 0 ? 'plus' : row.amount < 0 ? 'minus' : 'none'}>
            {opener(row)}
            <span className="ov-eq-name">{label(MONEY_NAMES[row.line][vi ? 'vi' : 'en'], help[row.line])}</span>
            <b>{signed(row.amount)}</b>
            <ChevronRight aria-hidden />
            {row.note ? <span className="ov-eq-note">{row.note}</span> : null}
            <span className="ov-eq-bar" aria-hidden>
              {row.amount ? <i style={{ width: `${(Math.abs(row.amount) / scale) * 100}%` }}>{row.estimated ? <u style={{ width: `${Math.min(1, Math.abs(row.estimated / row.amount)) * 100}%` }} /> : null}</i> : null}
            </span>
          </li>
        ))}
      </ul>
    )
  }
  const group = (part: 'fees' | 'goods', title: string, content: HelpContent, total: number, then: number, rows: MoneyRow[], foot: ReactNode): ReactNode => (
    <section className="ov-eq-part" data-part={part} data-sign={total > 0 ? '+' : '−'} aria-label={title}>
      <h3>{label(title, content)}</h3>
      <p className="ov-eq-sum"><span aria-hidden>{total > 0 ? '+' : '−'}</span><b aria-label={signed(total)}>{money(Math.abs(total))}</b></p>
      {before(total, then)}
      {items(rows)}
      <p className="ov-eq-foot">{foot}</p>
    </section>
  )

  const result = (
    <section className="ov-eq-result" data-loss={profit < 0 || undefined} aria-label={t('Tiền lời', 'Profit')}>
      <div className="ov-eq-card">
        <h3>{label(t('Tiền lời', 'Profit'), help.total)}</h3>
        <strong style={{ '--digits': money(profit).length } as React.CSSProperties}>{money(profit)}<small> ₫</small></strong>
        <p>
          {revenue.amount <= 0
            ? profit < 0 ? t('Chưa có doanh thu, chỉ có chi', 'No revenue yet, only costs') : t('Chưa có đơn nào giao xong', 'No order delivered yet')
            : profit < 0
              ? t(`Đang lỗ, bằng ${shareText(profit, revenue.amount, vi)} doanh thu`, `A loss of ${shareText(profit, revenue.amount, vi)} of revenue`)
              : t(`Bằng ${shareText(profit, revenue.amount, vi)} doanh thu`, `${shareText(profit, revenue.amount, vi)} of revenue`)}
        </p>
        {hasBefore ? <p>{t('Trước đó', 'Before')} {profitBefore < 0 ? t(`lỗ ${money(-profitBefore)}`, `a loss of ${money(-profitBefore)}`) : money(profitBefore)}{profit > 0 && profitBefore > 0 && profitRate ? `, ${profitRate}` : ''}</p> : null}
        {hasEstimate ? <p>{t('Có giá nhập hoặc phí ước tính', 'Includes estimated prices or fees')}</p> : null}
      </div>
      <dl>
        <div>
          <dt>{label(t('Còn lại sau phí', 'Left after fees'), help.remaining)}</dt>
          <dd>{money(current.totals.remaining)}</dd>
          <dd className="ov-eq-more">
            <span>{t('Trước khi trừ tiền hàng', 'Before the cost of goods')}</span>
            {hasBefore ? <span>{t('Trước đó', 'Before')} {money(previous.totals.remaining)}</span> : null}
          </dd>
        </div>
        <div>
          <dt>{label(t('Chưa ghi nhận', 'Not recorded yet'), help.notCounted)}</dt>
          <dd className="ov-eq-more">{pending}</dd>
        </div>
        <div>
          <dt>{t('Chưa trừ', 'Not deducted')}</dt>
          <dd className="ov-eq-more">{t('Lương, mặt bằng, quảng cáo', 'Wages, rent, advertising')}</dd>
        </div>
      </dl>
    </section>
  )

  return (
    <>
      {warnings.length ? <ul className="ov-eq-warnings">{warnings.map((text) => <li key={text}><TriangleAlert aria-hidden />{text}</li>)}</ul> : null}
      <div ref={frame} className="ov-eq" data-stacked={stacked || undefined} data-long={long || undefined}>
        {stacked ? result : null}
        <section className="ov-eq-part" data-part="revenue" aria-label={MONEY_NAMES.revenue[vi ? 'vi' : 'en']}>
          <div className="ov-eq-lead">
            {opener(revenue)}
            <h3>{label(MONEY_NAMES.revenue[vi ? 'vi' : 'en'], help.revenue)}</h3>
            <p className="ov-eq-sum"><b>{money(revenue.amount)}</b><ChevronRight aria-hidden /></p>
            {before(revenue.amount, revenue.before)}
          </div>
          <Split {...{ vi, profit }} revenue={revenue.amount} fees={feeTotal} goods={goodsTotal} />
        </section>
        {group('fees', t('Phí vận chuyển và bao bì', 'Shipping and packaging'), help.fees, feeTotal, sum(feeRows, 'before'), feeRows, (
          <>
            {label(t('Chi phí', 'Costs'), help.costs)} <b>{signed(sum(fees.costs, 'amount'))}</b>, {label(t('bù đắp', 'offsets'), help.offsets)} <b>{signed(sum(fees.offsets, 'amount'))}</b>
          </>
        ))}
        {group('goods', t('Tiền hàng', 'Cost of goods'), help.goods, goodsTotal, sum(goods, 'before'), goods, (
          <>
            <span>{t('Bấm một khoản để xem danh sách.', 'Pick an item for its list.')}</span> <span>{t('Thanh so trong từng nhóm.', 'Bars compare within a group.')}</span>
            {hasEstimate ? <> <span><i className="ov-eq-hatch" aria-hidden /> {t('là số ước tính.', 'marks estimates.')}</span></> : null}
          </>
        ))}
        {stacked ? null : result}
      </div>
    </>
  )
}

/** 100% doanh thu đi đâu. Lỗ thì một vạch chỉ chỗ hết doanh thu. */
function Split({ vi, revenue, fees, goods, profit }: { vi: boolean; revenue: number; fees: number; goods: number; profit: number }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  if (revenue <= 0) return <p className="ov-eq-empty">{t('Chưa có doanh thu nên chưa chia phần trăm', 'No revenue yet, so there is no split')}</p>
  const parts = [
    { key: 'profit', size: Math.max(0, profit), name: t('tiền lời', 'profit') },
    { key: 'fees', size: Math.max(0, -fees), name: t('phí', 'fees') },
    { key: 'goods', size: Math.max(0, -goods), name: t('tiền hàng', 'goods') },
  ].filter((part) => part.size > 0)
  const whole = parts.reduce((total, part) => total + part.size, 0)
  const spoken = parts.map((part) => `${part.name} ${shareText(part.size, revenue, vi)}`).join(', ')
  return (
    <>
      <figure className="ov-eq-split" role="img" aria-label={`${t('Doanh thu đi đâu', 'Where revenue goes')}: ${spoken}`}>
        {parts.map((part) => (
          <p key={part.key} data-part={part.key} data-thin={part.size / whole < 0.12 || undefined} style={{ flexGrow: part.size }}>
            <i /><span><b>{shareText(part.size, revenue, vi)}</b> {part.name}</span>
          </p>
        ))}
        {profit < 0 ? <u style={{ '--at': `${(revenue / whole) * 100}%` } as React.CSSProperties} /> : null}
      </figure>
      {profit < 0 ? <p className="ov-eq-mark"><i aria-hidden /> {t('hết doanh thu', 'revenue used up')}</p> : null}
    </>
  )
}
