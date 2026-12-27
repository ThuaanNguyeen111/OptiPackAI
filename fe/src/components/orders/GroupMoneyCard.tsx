import { useMemo, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { getGroupMoney, type GroupMoney, type MoneyLine, type ProfitLine } from '../../api/dashboard.api'
import { useAuth } from '../../context/use-auth'
import { useLoad } from '../../hooks/useLoad'
import { UserRole } from '../../types/auth'
import { MONEY_NAMES, profitAmount, profitWarnings, reasonName } from '../dashboard/money-names'
import { moneyLineHelp, profitHelp } from '../dashboard/overview-help'
import { money, num, signed, vnd } from '../dashboard/overview-format'
import { Button } from '../ui/Button'
import { HelpLabel } from '../ui/HelpTip'
import { LoadingSkeleton } from '../ui/Spinner'

const LINES: MoneyLine[] = ['revenue', 'packaging', 'return_shipping', 'shipping_difference', 'compensation', 'box_recovered']
const PROFIT: ProfitLine[] = ['goods_cost', 'goods_restocked', 'warehouse_loss']

function Row({ name, line, amount, estimated, vi, children }: { name: string; line: MoneyLine | ProfitLine; amount: number; estimated?: boolean; vi: boolean; children?: ReactNode }) {
  const help = isProfitLine(line) ? profitHelp({ totals: NO_TOTALS, profit: NO_PROFIT }, vi)[line] : moneyLineHelp(line, vi)
  return (
    <li data-empty={amount === 0 || undefined}>
      <span><HelpLabel help={help} label={vi ? 'Giải thích' : 'About'}>{name}</HelpLabel>{estimated ? <> <span className="ov-estimate">{vi ? 'ước tính' : 'estimate'}</span></> : null}</span>
      <b>{line === 'revenue' ? money(amount) : signed(amount)}</b>
      {children}
    </li>
  )
}

const NO_PROFIT = { goodsCostVnd: 0, goodsRestockedVnd: 0, warehouseLossVnd: 0, totalVnd: 0, estimatedCostVnd: 0, unitsWithoutCost: 0, groupsWithoutGoodsCost: 0 }
const NO_TOTALS = { revenue: 0, packaging: 0, return_shipping: 0, shipping_difference: 0, compensation: 0, box_recovered: 0, remaining: 0 }
const isProfitLine = (line: MoneyLine | ProfitLine): line is ProfitLine => PROFIT.some((key) => key === line)

function Statement({ data, vi }: { data: GroupMoney; vi: boolean }) {
  const { totals, profit } = data
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const name = (line: MoneyLine | ProfitLine): string => MONEY_NAMES[line][vi ? 'vi' : 'en']
  const estimated = new Set(data.entries.filter((e) => e.estimated).map((e) => e.line))
  return (
    <>
      <ul className="group-money-lines">
        {LINES.map((line) => (
          <Row key={line} {...{ line, vi }} name={name(line)} amount={totals[line]} estimated={estimated.has(line)} />
        ))}
      </ul>
      <p className="group-money-sum">
        <span>{t('Còn lại sau phí vận chuyển và bao bì', 'Left after shipping and packaging')}</span>
        <b>{vnd(totals.remaining)}</b>
      </p>
      <ul className="group-money-lines">
        {PROFIT.map((line) => (
          <Row key={line} {...{ line, vi }} name={name(line)} amount={profitAmount(profit, line)}>
            {data.profitEntries.filter((e) => e.line === line).map((e, i) => (
              <small key={`${e.sku}-${i}`}>
                <span className="font-mono">{e.sku}</span>:{' '}
                {num(e.quantity)} × {e.unitCostVnd === null ? t('chưa có giá', 'no price') : vnd(e.unitCostVnd)}
                {e.reason === 'delivered' ? '' : `, ${reasonName(e.reason, vi).toLocaleLowerCase('vi')}`}
                {e.lotCodes.length ? `, ${t('lô', 'lot')} ${e.lotCodes.join(', ')}` : ''}
                {e.estimatedVnd !== 0 ? <> <span className="ov-estimate">{t('ước tính', 'estimate')}</span></> : null}
              </small>
            ))}
          </Row>
        ))}
      </ul>
      <p className="group-money-sum" data-total>
        <span><HelpLabel help={profitHelp({ totals, profit }, vi).total} label={t('Giải thích', 'About')}>{t('Tiền lời', 'Profit')}</HelpLabel></span>
        <b>{vnd(profit.totalVnd)}</b>
      </p>
      {profitWarnings(profit, vi).map((text) => (
        <p key={text} className="ov-warning"><TriangleAlert aria-hidden />{text}</p>
      ))}
    </>
  )
}

/** Tiền của nhóm đơn: chỉ Admin, Chủ cửa hàng; Lazada và Tiki không tính nên không hiện khối. */
export function GroupMoneyCard({ groupId, orderCount, vi }: { groupId: string | null; orderCount: number; vi: boolean }) {
  const { session } = useAuth()
  const allowed = session?.role === UserRole.ADMIN || session?.role === UserRole.STORE_OWNER
  const query = useMemo(() => (allowed && groupId ? { groupId } : null), [allowed, groupId])
  const { data, error, loading, retry } = useLoad(getGroupMoney, query)
  if (!query || (data && !data.applicable)) return null
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  return (
    <section className="group-money rounded-lg border border-line bg-surface p-5" aria-busy={loading}>
      <h2 className="text-sm font-medium text-ink">{t('Doanh thu, chi phí và tiền lời', 'Revenue, costs and profit')}</h2>
      <p className="mt-1 text-xs text-ink-subtle">
        {orderCount > 1 ? t(`Tính chung cho ${num(orderCount)} đơn trong nhóm`, `For the ${num(orderCount)} orders in this group together`) : t('Cùng cách tính với Tổng quan', 'Same method as the overview')}
      </p>
      {data ? (
        data.entries.length === 0 && data.profitEntries.length === 0 ? (
          <p className="mt-3 text-sm text-ink-muted">{t('Chưa có khoản nào. Tiền được ghi khi đơn giao xong.', 'Nothing yet. Amounts are recorded once the order is delivered.')}</p>
        ) : (
          <Statement data={data} vi={vi} />
        )
      ) : loading ? (
        <LoadingSkeleton className="mt-3" label={t('Đang tải số tiền', 'Loading amounts')} rows={6} />
      ) : (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-muted">
          <span>{error ?? t('Chưa tải được số tiền', 'Could not load the amounts')}</span>
          <Button size="sm" variant="secondary" onClick={retry}>{t('Thử lại', 'Try again')}</Button>
        </div>
      )}
    </section>
  )
}
