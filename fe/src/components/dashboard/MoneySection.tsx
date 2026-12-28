import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  type DashboardMoneyReport,
  type DashboardPlatform,
  type MoneyLine,
  type NotCountedKey,
  type ProfitLine,
} from '../../api/dashboard.api'
import { PROFIT_LINES } from '../../lib/dashboard-money'
import type { DateRange } from '../../lib/dashboard-range'
import { platformName } from '../../lib/platforms'
import type { Loaded } from '../../hooks/useLoad'
import { MoneyDrawer, ProfitDrawer } from './MoneyDrawer'
import { MoneyEquation, type MoneyRow } from './MoneyEquation'
import { MONEY_NAMES, profitAmount } from './money-names'
import { LoadBlock } from './LoadBlock'
import { beforeText, compare, comparedDays, comparisonText, type Comparison } from './compare-dates'
import { money, num, signed } from './overview-format'
import { estimateText, groupHelp, moneyHelp, profitHelp } from './overview-help'
import { fullRange } from '../../lib/dashboard-dates'

const NOT_COUNTED: { key: NotCountedKey; vi: string; en: string; to?: string }[] = [
  { key: 'ordersInTransit', vi: 'đơn đang vận chuyển', en: 'orders in transit' },
  { key: 'returnsNotInspected', vi: 'phiếu trả chờ kiểm', en: 'returns to inspect', to: '/app/returns?status=received' },
  { key: 'lostParcelsWithoutCompensation', vi: 'kiện mất hoặc hỏng chờ bồi thường', en: 'lost or damaged parcels awaiting compensation', to: '/app/shipping' },
  { key: 'groupsMissingCarrierFee', vi: 'nhóm đơn hãng chưa báo phí', en: 'groups without a carrier fee' },
]

type Row = { line: MoneyLine; amount: number; before: number }

/** Chênh lệch phí vận chuyển đổi bên theo dấu, các khoản khác cố định một bên. */
const isCost = (row: Row): boolean =>
  row.line === 'packaging' || row.line === 'return_shipping' || (row.line === 'shipping_difference' && row.amount < 0)

const isProfitLine = (line: MoneyLine | ProfitLine): line is ProfitLine => PROFIT_LINES.some((item) => item === line)

const total = (rows: Row[]): number => rows.reduce((sum, row) => sum + row.amount, 0)

/** Khung "Doanh thu và chi phí trong kỳ": chỉ đơn AURELLE và Chợ Phiên. */
export function MoneySection({
  vi,
  loaded,
  refundedVnd,
  range,
  platform,
  canOpen,
}: {
  vi: boolean
  loaded: Loaded<DashboardMoneyReport>
  refundedVnd: number
  range: DateRange
  platform: DashboardPlatform | ''
  canOpen: (path: string) => boolean
}) {
  const [openLine, setOpenLine] = useState<MoneyLine | null>(null)
  const [openProfit, setOpenProfit] = useState<ProfitLine | null>(null)
  const data = loaded.data
  const names = (data && data.platforms.length > 0 ? data.platforms : ['aurelle', 'chophien']).map(platformName)

  const heading = (
    <div className="ov-head">
      <h2>{vi ? 'Doanh thu và chi phí' : 'Revenue and costs'}</h2>
      <span className="ov-muted">
        <strong>{fullRange(range.firstDay, range.lastDay, vi)}</strong>
        {data?.range.previousFrom ? (vi ? `, trước đó là ${comparedDays(data.range, vi)}` : `, before means ${comparedDays(data.range, vi)}`) : ''}.{' '}
        {vi ? `Chỉ gồm đơn ${names.join(' và ')}, đơn vị ₫` : `${names.join(' and ')} orders only, in ₫`}
      </span>
    </div>
  )

  if (!data) {
    return (
      <section className="ov-card">
        {heading}
        <LoadBlock
          vi={vi}
          loading={loaded.loading}
          retry={loaded.retry}
          title={vi ? 'Chưa tải được số tiền' : 'Could not load the amounts'}
          rows={13}
          detail={loaded.error}
        />
      </section>
    )
  }
  if (data.platforms.length === 0) {
    const name = platform ? platformName(platform) : ''
    return (
      <section className="ov-card" aria-busy={loaded.loading}>
        {heading}
        <div className="ov-state">
          <strong>{vi ? `Không tính cho ${name}` : `Not available for ${name}`}</strong>
          <p>{vi ? 'Khung này chỉ tính đơn AURELLE và Chợ Phiên' : 'This card covers AURELLE and Chợ Phiên orders only'}</p>
        </div>
      </section>
    )
  }

  const { current, previous, notCounted } = data
  const row = (line: MoneyLine): Row => ({ line, amount: current.totals[line], before: previous.totals[line] })
  const others = (['packaging', 'return_shipping', 'shipping_difference', 'compensation', 'box_recovered'] as const).map(row)
  const costs = others.filter(isCost).sort((a, b) => a.amount - b.amount)
  const offsets = others.filter((r) => !isCost(r)).sort((a, b) => b.amount - a.amount)
  const costTotal = -total(costs)
  const offsetTotal = total(offsets)
  const largest = costs[0]
  const estimated = current.returnLoss.estimatedCount
  const help = moneyHelp(
    {
      revenue: current.totals.revenue,
      costs: costTotal,
      offsets: offsetTotal,
      remaining: current.totals.remaining,
      deliveredOrders: current.deliveredOrders,
      refunded: refundedVnd,
      estimated,
      largest: largest && largest.amount < 0 ? { line: largest.line, share: -largest.amount / costTotal } : null,
    },
    vi,
  )
  const name = (line: MoneyLine | ProfitLine): string => MONEY_NAMES[line][vi ? 'vi' : 'en']

  const hasBefore = Boolean(data.range.previousFrom)
  const days = comparedDays(data.range, vi)
  const written = (line: MoneyLine, value: number): string => (line === 'revenue' ? money(value) : signed(value))
  const shown = (r: Row): string => written(r.line, r.amount)
  const compared = (r: Row): Comparison => {
    // Khoản đổi dấu thì "tăng, giảm" dễ hiểu nhầm nên ghi thẳng số kỳ trước.
    if (r.line === 'shipping_difference') return { way: null, rate: '', days: beforeText(r.before ? signed(r.before) : null, days, vi) }
    // Chi phí là số âm: so theo độ lớn, "tăng" là chi nhiều hơn.
    const size = (value: number): number => (r.line === 'revenue' ? value : Math.abs(value))
    return compare(size(r.amount), size(r.before), written(r.line, r.before), days, vi)
  }
  const note = (r: Row): ReactNode => {
    if (r.line === 'return_shipping' && estimated > 0) return canOpen('/app/returns') ? <Link to="/app/returns">{estimateText(estimated, vi)}</Link> : estimateText(estimated, vi)
    if (r.line === 'shipping_difference' && current.shippingEstimated && r.amount !== 0) return vi ? 'Ước tính' : 'Estimated'
    return undefined
  }
  const fee = (r: Row): MoneyRow => ({ ...r, note: note(r), estimated: r.line === 'shipping_difference' && current.shippingEstimated ? r.amount : 0 })
  const goods = PROFIT_LINES.map((line): MoneyRow => ({
    line,
    amount: profitAmount(current.profit, line),
    before: profitAmount(previous.profit, line),
    ...(line === 'goods_cost' && current.profit.estimatedCostVnd
      ? { estimated: current.profit.estimatedCostVnd, note: vi ? `Gồm ${money(Math.abs(current.profit.estimatedCostVnd))} ước tính` : `Includes ${money(Math.abs(current.profit.estimatedCostVnd))} estimated` }
      : {}),
  }))

  const revenue = row('revenue')
  const pending = NOT_COUNTED.filter((item) => notCounted[item.key] > 0)
  const opened = openLine ? row(openLine) : null

  return (
    <section className="ov-card ov-money" aria-busy={loaded.loading} aria-label={vi ? 'Doanh thu và chi phí' : 'Revenue and costs'}>
      {heading}
      <MoneyEquation
        {...{ vi, current, previous, hasBefore, goods }}
        revenue={revenue}
        fees={{ costs: costs.map(fee), offsets: offsets.map(fee) }}
        help={{ ...help, ...profitHelp(current, vi), ...groupHelp({ costs: costTotal, offsets: offsetTotal, profit: current.profit }, vi) }}
        open={openLine ?? openProfit}
        onOpen={(line) => (isProfitLine(line) ? setOpenProfit(line) : setOpenLine(line))}
        pending={pending.length === 0 ? (vi ? 'Không còn việc nào' : 'Nothing left') : pending.map((item) => (
          <span key={item.key}>
            <b>{num(notCounted[item.key])}</b> {item.to && canOpen(item.to) ? <Link to={item.to}>{vi ? item.vi : item.en}</Link> : vi ? item.vi : item.en}
          </span>
        ))}
      />

      {opened ? (
        <MoneyDrawer
          key={opened.line}
          line={opened.line}
          title={`${name(opened.line)}: ${shown(opened)} ₫`}
          description={`${fullRange(range.firstDay, range.lastDay, vi)}${hasBefore ? `, ${comparisonText(compared(opened))}` : ''}`}
          from={range.from}
          to={range.to}
          platform={platform}
          vi={vi}
          canOpenReturns={canOpen('/app/returns')}
          onClose={() => setOpenLine(null)}
        />
      ) : null}
      {openProfit ? (
        <ProfitDrawer
          key={openProfit}
          line={openProfit}
          title={`${name(openProfit)}: ${signed(profitAmount(current.profit, openProfit))} ₫`}
          description={`${fullRange(range.firstDay, range.lastDay, vi)}${hasBefore ? `, ${beforeText(signed(profitAmount(previous.profit, openProfit)), days, vi)}` : ''}`}
          from={range.from}
          to={range.to}
          platform={platform}
          vi={vi}
          canOpenReturns={canOpen('/app/returns')}
          onClose={() => setOpenProfit(null)}
        />
      ) : null}
    </section>
  )
}
