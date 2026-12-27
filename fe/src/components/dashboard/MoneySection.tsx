import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  type DashboardMoneyReport,
  type DashboardPlatform,
  type MoneyLine,
  type NotCountedKey,
  type ProfitLine,
} from '../../api/dashboard.api'
import type { DateRange } from '../../lib/dashboard-range'
import { platformName } from '../../lib/platforms'
import type { Loaded } from '../../hooks/useLoad'
import { Button } from '../ui/Button'
import { HelpLabel, HelpTip } from '../ui/HelpTip'
import { MoneyDrawer, ProfitDrawer } from './MoneyDrawer'
import { ProfitBand } from './ProfitBand'
import { MONEY_NAMES, profitAmount } from './money-names'
import { LoadBlock } from './LoadBlock'
import { beforeText, compare, comparedDays, comparisonText, sentence, type Comparison } from './compare-dates'
import { money, num, signed, vnd } from './overview-format'
import { estimateText, moneyHelp } from './overview-help'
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
        <strong>{fullRange(range.firstDay, range.lastDay, vi)}</strong>.{' '}
        {vi ? `Chỉ gồm đơn ${names.join(' và ')}. Đơn vị: ₫` : `${names.join(' and ')} orders only. In ₫`}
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
  // Mọi thanh chung một thước: khoản lớn nhất dài hết chỗ.
  const scale = Math.max(1, ...others.map((r) => Math.abs(r.amount)))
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
  const helpLabel = vi ? 'Giải thích' : 'About'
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
  // Nút mở chi tiết phủ cả dòng, "?" là nút riêng nằm trên: không lồng nút trong nút.
  const opener = (r: Row): ReactNode => (
    <Button
      variant="ghost"
      className="ov-cover"
      aria-haspopup="dialog"
      aria-expanded={openLine === r.line}
      aria-label={vi ? `${name(r.line)}, ${shown(r)} ₫, xem chi tiết` : `${name(r.line)}, ${shown(r)} ₫, open details`}
      onClick={() => setOpenLine(r.line)}
    />
  )

  const line = (r: Row): ReactNode => (
    <li key={r.line} data-empty={r.amount === 0 || undefined}>
      {opener(r)}
      <span className="ov-item-name">
        <HelpLabel help={help[r.line]} label={helpLabel}>{name(r.line)}</HelpLabel>
        {r.line === 'return_shipping' && estimated > 0 ? (
          <> {canOpen('/app/returns')
            ? <Link to="/app/returns" className="ov-estimate">{estimateText(estimated, vi)}</Link>
            : <span className="ov-estimate">{estimateText(estimated, vi)}</span>}</>
        ) : null}
        {r.line === 'shipping_difference' && current.shippingEstimated && r.amount !== 0 ? (
          <> <span className="ov-estimate">{vi ? 'ước tính' : 'estimated'}</span></>
        ) : null}
      </span>
      <span className="ov-item-bar" aria-hidden>{r.amount ? <i style={{ width: `${(Math.abs(r.amount) / scale) * 100}%` }} /> : null}</span>
      <b>{signed(r.amount)}</b>
      {hasBefore ? <span className="ov-item-before">{signed(r.before)}</span> : null}
      <ChevronRight aria-hidden />
    </li>
  )
  const group = (kind: 'costs' | 'offsets', title: string, rows: Row[]): ReactNode => (
    <section className="ov-items" data-side={kind}>
      <div className="ov-items-head" data-empty={total(rows) === 0 || undefined}>
        <h4>{title}</h4>
        <b>{signed(total(rows))}</b>
        {hasBefore ? <span className="ov-item-before">{signed(rows.reduce((sum, r) => sum + r.before, 0))}</span> : null}
      </div>
      <ul>{rows.map(line)}</ul>
    </section>
  )

  const revenue = row('revenue')
  const left = current.totals.remaining
  const leftBefore = previous.totals.remaining
  const leftChange = compare(left, leftBefore, vnd(leftBefore), days, vi)
  const pending = NOT_COUNTED.filter((item) => notCounted[item.key] > 0)
  const opened = openLine ? row(openLine) : null

  return (
    <section className="ov-card ov-money" aria-busy={loaded.loading} aria-label={vi ? 'Doanh thu và chi phí' : 'Revenue and costs'}>
      <div className="ov-deep ov-left" data-long={Math.abs(left) >= 1e9 || undefined}>
        <div>
          <h2><HelpLabel help={help.remaining} label={helpLabel}>{vi ? 'Còn lại sau phí vận chuyển và bao bì' : 'Left after shipping and packaging'}</HelpLabel></h2>
          <strong>{money(left)}<small> ₫</small></strong>
          <p>{vi ? 'Chưa trừ giá nhập hàng, xem Tiền lời bên dưới' : 'Purchase price not deducted, see Profit below'}</p>
          {hasBefore ? <p className="ov-left-before">
            {beforeText(leftBefore ? vnd(leftBefore) : null, days, vi)}
            {leftChange.way ? (
              <span aria-label={leftChange.rate}>
                {leftChange.way === 'up' ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}{leftChange.rate.replace(/^\S+ /, '')}
              </span>
            ) : null}
          </p> : null}
        </div>
        <ul>
          <li>
            {opener(revenue)}
            <span><HelpLabel help={help.revenue} label={helpLabel}>{name('revenue')}</HelpLabel></span>
            <b>{money(revenue.amount)}</b>
            <ChevronRight aria-hidden />
          </li>
          <li><span><HelpLabel help={help.costs} label={helpLabel}>{vi ? 'Chi phí' : 'Costs'}</HelpLabel></span><b>{signed(-costTotal)}</b></li>
          <li><span><HelpLabel help={help.offsets} label={helpLabel}>{vi ? 'Khoản bù đắp' : 'Offsets'}</HelpLabel></span><b>{signed(offsetTotal)}</b></li>
        </ul>
      </div>

      <div className="ov-right">
        <div className="ov-head">
          <h3>{vi ? 'Chi tiết các khoản' : 'Item details'}</h3>
          <span className="ov-muted">{vi ? `${names.join(' và ')}, đơn vị ₫` : `${names.join(' and ')}, in ₫`}</span>
        </div>
        <div className="ov-table" data-solo={!hasBefore || undefined}>
          <p className="ov-dates-row"><span>{fullRange(range.firstDay, range.lastDay, vi)}</span>{hasBefore ? <span>{sentence(days)}</span> : null}</p>
          {group('costs', vi ? 'Chi phí' : 'Costs', costs)}
          {group('offsets', vi ? 'Khoản bù đắp' : 'Offsets', offsets)}
        </div>
        <p className="ov-uncounted">
          {vi ? 'Chưa ghi nhận: ' : 'Not recorded yet: '}
          {pending.length === 0 ? (vi ? 'không còn việc nào' : 'nothing left') : pending.map((item, i) => (
            <span key={item.key}>
              {i ? ', ' : ''}<b>{num(notCounted[item.key])}</b>{' '}
              {item.to && canOpen(item.to) ? <Link to={item.to}>{vi ? item.vi : item.en}</Link> : vi ? item.vi : item.en}
            </span>
          ))}
          <HelpTip help={help.notCounted} label={helpLabel} />
        </p>
      </div>

      <ProfitBand {...{ vi, current, previous }} days={hasBefore ? days : null} openLine={openProfit} onOpen={setOpenProfit} />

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
