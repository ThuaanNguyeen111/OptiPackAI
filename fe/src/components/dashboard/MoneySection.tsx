import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  type DashboardMoney,
  type DashboardPlatform,
  type MoneyLine,
  type NotCountedKey,
} from '../../api/dashboard.api'
import type { DateRange } from '../../lib/dashboard-range'
import { platformName } from '../../lib/platforms'
import type { Loaded } from '../../hooks/useLoad'
import { Button } from '../ui/Button'
import { HelpLabel } from '../ui/HelpTip'
import { MoneyDrawer } from './MoneyDrawer'
import { LoadBlock } from './LoadBlock'
import { change, dayRange, money, num, signed, vnd } from './overview-format'
import { moneyHelp } from './overview-help'

const LINES: Record<MoneyLine, { vi: string; en: string; noteVi: string; noteEn: string }> = {
  revenue: { vi: 'Doanh thu sau hoàn trả', en: 'Revenue after refunds', noteVi: '', noteEn: '' },
  packaging: { vi: 'Bao bì và vật tư đóng gói', en: 'Packaging and materials', noteVi: 'Thùng, bịch và vật tư của các kiện đã gửi', noteEn: 'Boxes, bags and materials of parcels sent' },
  return_shipping: { vi: 'Phí vận chuyển hàng trả và hàng đổi', en: 'Shipping of returns and exchanges', noteVi: 'Shop chịu phí chiều về và phí gửi hàng đổi', noteEn: 'The shop pays the return trip and the exchange trip' },
  compensation: { vi: 'Bồi thường từ hãng vận chuyển', en: 'Carrier compensation', noteVi: 'Cho kiện bị mất hoặc hư hỏng', noteEn: 'For lost or damaged parcels' },
  box_recovered: { vi: 'Bao bì thu hồi dùng lại được', en: 'Reusable packaging recovered', noteVi: 'Thùng, bịch từ hàng hoàn về, nhập lại tồn vật tư', noteEn: 'Boxes and bags from returns, back in stock' },
  shipping_difference: { vi: 'Chênh lệch phí vận chuyển', en: 'Shipping difference', noteVi: 'Phí khách trả trừ phí hãng thu', noteEn: 'Paid by customers minus the carrier fee' },
}

const NOT_COUNTED: { key: NotCountedKey; vi: string; en: string; to?: string }[] = [
  { key: 'ordersInTransit', vi: 'đơn đang vận chuyển', en: 'orders in transit' },
  { key: 'returnsNotInspected', vi: 'phiếu trả chờ kiểm', en: 'returns to inspect', to: '/app/returns?status=received' },
  { key: 'damagedUnits', vi: 'sản phẩm không đạt, chưa có giá nhập', en: 'rejected units without a purchase price' },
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
  loaded: Loaded<DashboardMoney>
  refundedVnd: number
  range: DateRange
  platform: DashboardPlatform | ''
  canOpen: (path: string) => boolean
}) {
  const [openLine, setOpenLine] = useState<MoneyLine | null>(null)
  const data = loaded.data
  const names = (data && data.platforms.length > 0 ? data.platforms : ['aurelle', 'chophien']).map(platformName)

  const heading = (
    <div className="ov-head">
      <h2>{vi ? 'Doanh thu và chi phí trong kỳ' : 'Revenue and costs in the period'}</h2>
      <span className="ov-muted">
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
  const scale = Math.max(1, costTotal, offsetTotal)
  const help = moneyHelp({ revenue: current.totals.revenue, costs: costTotal, offsets: offsetTotal, remaining: current.totals.remaining }, vi)
  const helpLabel = vi ? 'Giải thích' : 'About'
  const name = (line: MoneyLine): string => LINES[line][vi ? 'vi' : 'en']

  const versus = (r: Row): ReactNode => {
    // Khoản đổi dấu thì "tăng, giảm" dễ hiểu nhầm nên ghi thẳng số kỳ trước.
    if (r.line === 'shipping_difference') return `${vi ? 'kỳ trước' : 'previous'} ${signed(r.before)}`
    const c = change(Math.abs(r.amount), Math.abs(r.before), vi)
    return c.versusPrevious ? <><span>{c.text}</span> <span>{vi ? 'so với kỳ trước' : 'vs previous'}</span></> : c.text
  }
  const versusText = (r: Row): string => {
    if (r.line === 'shipping_difference') return `${vi ? 'kỳ trước' : 'previous'} ${signed(r.before)}`
    const c = change(Math.abs(r.amount), Math.abs(r.before), vi)
    return c.versusPrevious ? `${c.text} ${vi ? 'so với kỳ trước' : 'vs previous'}` : c.text
  }
  const shown = (r: Row): string => (r.line === 'revenue' ? money(r.amount) : signed(r.amount))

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

  const note = (r: Row): ReactNode => {
    const estimated = r.line === 'return_shipping' ? current.returnLoss.estimatedCount : 0
    return (
      <>
        {r === costs[0] && r.amount < 0 ? (
          <strong>{vi ? `Chiếm ${num((-r.amount / costTotal) * 100)}% chi phí.` : `${num((-r.amount / costTotal) * 100)}% of costs.`} </strong>
        ) : null}
        {LINES[r.line][vi ? 'noteVi' : 'noteEn']}
        {estimated ? (vi ? `. ${estimated} phiếu ước tính` : `. ${estimated} estimated`) : null}
      </>
    )
  }

  const side = (kind: 'costs' | 'offsets', title: string, rows: Row[]): ReactNode => (
    <section className="ov-side" data-side={kind}>
      <h3>
        <span><HelpLabel help={help[kind]} label={helpLabel}>{title}</HelpLabel></span>
        <b>{signed(total(rows))}</b>
      </h3>
      <span className="ov-side-bar" aria-hidden>
        {rows.filter((r) => r.amount !== 0).map((r, i) => (
          <i key={r.line} data-rank={Math.min(i, 2)} style={{ width: `${(Math.abs(r.amount) / scale) * 100}%` }} />
        ))}
      </span>
      {rows.map((r, i) => (
        <div key={r.line} className="ov-line">
          {opener(r)}
          <span className="ov-line-name">
            <i data-rank={r.amount ? Math.min(i, 2) : 'none'} aria-hidden />
            <HelpLabel help={help[r.line]} label={helpLabel}>{name(r.line)}</HelpLabel>
            <small>{note(r)}</small>
          </span>
          <b>{signed(r.amount)}</b>
          <em>{versus(r)}</em>
          <ChevronDown className="ov-chevron" aria-hidden />
        </div>
      ))}
    </section>
  )

  const revenue = row('revenue')
  const left = current.totals.remaining
  const leftBefore = previous.totals.remaining
  const compare = left > 0 && leftBefore > 0
  const widest = Math.max(left, leftBefore)
  const leftChange = change(left, leftBefore, vi)
  const pending = NOT_COUNTED.filter((item) => notCounted[item.key] > 0)
  const opened = openLine ? row(openLine) : null

  return (
    <section className="ov-card" aria-busy={loaded.loading}>
      {heading}
      <div className="ov-money">
        <div className="ov-carton carton">
          <div>
            <h3><HelpLabel help={help.remaining} label={helpLabel}>{vi ? 'Còn lại sau phí vận chuyển và bao bì' : 'Left after shipping and packaging'}</HelpLabel></h3>
            <strong>{vnd(left)}</strong>
            <p className="ov-carton-note">{vi ? 'Chưa trừ giá nhập hàng và chi phí khác' : 'Purchase price and other costs not deducted'}</p>
          </div>
          <div className="ov-periods">
            {compare ? (
              <>
                <p>{vi ? 'Kỳ này' : 'This period'}</p>
                <span className="ov-period-bar" aria-hidden><i style={{ width: `${(left / widest) * 100}%` }} /></span>
              </>
            ) : null}
            <p>
              {vi ? 'Kỳ trước' : 'Previous'} {vnd(leftBefore)}
              {leftBefore ? <>, <span className="whitespace-nowrap">{leftChange.text}{leftChange.versusPrevious ? (vi ? ' so với kỳ trước' : ' vs previous') : ''}</span></> : null}
            </p>
            {compare ? <span className="ov-period-bar" data-previous aria-hidden><i style={{ width: `${(leftBefore / widest) * 100}%` }} /></span> : null}
          </div>
        </div>

        <div className="ov-ledger">
          <div className="ov-revenue">
            {opener(revenue)}
            <span className="ov-line-name">
              <HelpLabel help={help.revenue} label={helpLabel}>{name('revenue')}</HelpLabel>
              <small>
                {num(current.deliveredOrders)} {vi ? 'đơn đã giao' : 'orders delivered'}
                {refundedVnd ? (vi ? `, đã trừ ${money(refundedVnd)} hoàn cho khách` : `, ${money(refundedVnd)} refunded`) : null}
              </small>
            </span>
            <b>{money(revenue.amount)}</b>
            <em>{versus(revenue)}</em>
            <ChevronDown className="ov-chevron" aria-hidden />
          </div>
          <div className="ov-sides">
            {side('costs', vi ? 'Chi phí' : 'Costs', costs)}
            {side('offsets', vi ? 'Khoản bù đắp' : 'Offsets', offsets)}
          </div>
          <div className="ov-net">
            <span className="ov-line-name">
              <HelpLabel help={help.adjustment} label={helpLabel}>{vi ? 'Tổng điều chỉnh' : 'Total adjustment'}</HelpLabel>
              <small>{vi ? 'Khoản bù đắp trừ chi phí' : 'Offsets minus costs'}</small>
            </span>
            <b>{signed(left - revenue.amount)}</b>
          </div>
        </div>
      </div>

      <div className="ov-pending">
        <b><HelpLabel help={help.notCounted} label={helpLabel}>{vi ? 'Chưa ghi nhận' : 'Not recorded yet'}</HelpLabel></b>
        {pending.length === 0 ? (
          <span>{vi ? 'Không còn việc nào' : 'Nothing left'}</span>
        ) : (
          <ul>
            {pending.map((item) => (
              <li key={item.key}>
                <b>{notCounted[item.key]}</b>{' '}
                {item.to && canOpen(item.to) ? <Link to={item.to}>{vi ? item.vi : item.en}</Link> : vi ? item.vi : item.en}
              </li>
            ))}
          </ul>
        )}
      </div>

      {opened ? (
        <MoneyDrawer
          key={opened.line}
          line={opened.line}
          title={`${name(opened.line)}: ${shown(opened)} ₫`}
          description={`${dayRange(range.firstDay, range.lastDay)}, ${versusText(opened)}`}
          from={range.from}
          to={range.to}
          platform={platform}
          vi={vi}
          canOpenReturns={canOpen('/app/returns')}
          onClose={() => setOpenLine(null)}
        />
      ) : null}
    </section>
  )
}
