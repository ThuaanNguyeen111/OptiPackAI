import { useMemo, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { getGroupMoney, type GroupMoney, type MoneyLine, type ProfitLine } from '../../api/dashboard.api'
import { useAuth } from '../../context/use-auth'
import { useLoad } from '../../hooks/useLoad'
import { UserRole } from '../../types/auth'
import { MONEY_NAMES, profitAmount, profitWarnings, reasonName } from '../dashboard/money-names'
import { moneyLineHelp } from '../dashboard/overview-help'
import { money, num, signed, vnd } from '../dashboard/overview-format'
import { Button } from '../ui/Button'
import { HelpLabel, type HelpContent } from '../ui/HelpTip'
import { LoadingSkeleton } from '../ui/Spinner'

const LINES: MoneyLine[] = ['revenue', 'packaging', 'return_shipping', 'shipping_difference', 'compensation', 'box_recovered']
const PROFIT: ProfitLine[] = ['goods_cost', 'goods_restocked', 'warehouse_loss']

function Row({ name, line, amount, estimated, vi, children }: { name: string; line: MoneyLine | ProfitLine; amount: number; estimated?: boolean; vi: boolean; children?: ReactNode }) {
  return (
    <li data-empty={amount === 0 || undefined}>
      <span>{line === 'shipping_difference' ? <HelpLabel help={moneyLineHelp(line, vi)} label={vi ? 'Giải thích' : 'About'}>{name}</HelpLabel> : name}{estimated ? <> <span className="ov-estimate">{vi ? 'ước tính' : 'estimate'}</span></> : null}</span>
      <b>{line === 'revenue' ? money(amount) : signed(amount)}</b>
      {children}
    </li>
  )
}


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
        <span>{t('Tiền lời', 'Profit')}</span>
        <b>{vnd(profit.totalVnd)}</b>
      </p>
      {profitWarnings(profit, vi).map((text) => (
        <p key={text} className="ov-warning"><TriangleAlert aria-hidden />{text}</p>
      ))}
    </>
  )
}

const PROFIT_HELP: Record<'vi' | 'en', HelpContent> = {
  vi: { title: 'Tiền lời', text: 'Doanh thu trừ phí vận chuyển, bao bì và giá vốn. Khác với số tiền khách phải trả.' },
  en: { title: 'Profit', text: 'Revenue minus shipping, packaging and goods cost. Not the same as what the customer pays.' },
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
    <section className="group-money rounded-lg border border-line bg-surface px-5 py-4" aria-busy={loading}>
      <h2 className="text-base font-semibold text-ink">
        <HelpLabel help={PROFIT_HELP[vi ? 'vi' : 'en']} label={t('Giải thích', 'About')}>{orderCount > 1 ? t('Tiền lời của nhóm', 'Group profit') : t('Tiền lời', 'Profit')}</HelpLabel>
      </h2>
      {data ? (
        data.entries.length === 0 && data.profitEntries.length === 0 ? (
          <p className="mt-1 text-sm text-ink-muted">
            {orderCount > 1 ? t('Ghi nhận khi cả nhóm giao thành công', 'Recorded when the whole group is delivered') : t('Ghi nhận khi đơn giao thành công', 'Recorded when the order is delivered')}
          </p>
        ) : (
          <Statement data={data} vi={vi} />
        )
      ) : loading ? (
        <LoadingSkeleton className="mt-3" label={t('Đang tải số tiền', 'Loading amounts')} rows={6} />
      ) : (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-muted">
          <span>{error ?? t('Không tải được tiền lời', 'Could not load the amounts')}</span>
          <Button size="sm" variant="secondary" onClick={retry}>{t('Thử lại', 'Try again')}</Button>
        </div>
      )}
    </section>
  )
}
