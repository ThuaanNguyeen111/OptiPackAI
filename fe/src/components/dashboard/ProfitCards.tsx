import { useState } from 'react'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import type { DashboardMoneyReport, DashboardPlatform } from '../../api/dashboard.api'
import type { Loaded } from '../../hooks/useLoad'
import type { ExpectedMoney, LossKind } from '../../lib/dashboard-money'
import { fullRange } from '../../lib/dashboard-dates'
import type { DateRange } from '../../lib/dashboard-range'
import { platformName } from '../../lib/platforms'
import { Button } from '../ui/Button'
import { HelpLabel } from '../ui/HelpTip'
import { LoadingSkeleton } from '../ui/Spinner'
import { beforeText, compare, comparedDays, comparisonText, sentence } from './compare-dates'
import { LossDrawer } from './MoneyDrawer'
import { LOSS_NAMES } from './money-names'
import { money, num, vnd } from './overview-format'
import { expectedHelp, lossHelp } from './overview-help'

const OWN_STORES = { vi: 'AURELLE và Chợ Phiên', en: 'AURELLE and Chợ Phiên' }

/** "đã được" trên "nếu giao hết"; số âm hoặc đã vượt thì không vẽ thanh vì phần trăm vô nghĩa. */
function doneShare({ doneVnd, ifAllDeliveredVnd }: ExpectedMoney['revenue']): number | null {
  return ifAllDeliveredVnd > 0 && doneVnd >= 0 && doneVnd <= ifAllDeliveredVnd ? doneVnd / ifAllDeliveredVnd : null
}

/** Các đơn đặt trong khoảng ngày đang chọn mà giao hết thì được bao nhiêu. Tính theo ngày đặt. */
export function ExpectedSection({ vi, money: loaded, range }: { vi: boolean; money: Loaded<DashboardMoneyReport>; range: DateRange }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const data = loaded.data
  // Lỗi thì khung tiền ngay trên đã báo và có nút Thử lại, cùng một nguồn số.
  if (loaded.error || data?.platforms.length === 0) return null
  const x = data?.expected
  const help = x ? expectedHelp(x, vi) : null
  const estimated = x ? x.estimate.ordersWithoutPacking > 0 || x.estimate.ordersWithEstimatedCost > 0 : false
  const viewed = fullRange(range.firstDay, range.lastDay, vi)
  return (
    <section className="ov-card ov-expected" aria-busy={loaded.loading}>
      <h2>{help ? <HelpLabel help={help} label={t('Giải thích', 'About')}>{t('Nếu giao hết', 'If all orders arrive')}</HelpLabel> : t('Nếu giao hết', 'If all orders arrive')}</h2>
      <p className="ov-note">
        {t(`Đơn ${OWN_STORES.vi} đặt ${viewed}, tính theo ngày đặt. Khung trên tính theo ngày giao nên khác số.`,
          `${OWN_STORES.en} orders placed ${viewed}, by order date. The card above goes by delivery date, so the figures differ.`)}
      </p>
      {!x ? (
        <LoadingSkeleton className="mt-4" label={t('Đang tải số dự kiến', 'Loading expected figures')} rows={5} />
      ) : x.ordersPlaced === 0 ? (
        <div className="ov-state">
          <strong>{t(`Chưa có đơn nào đặt ${viewed}`, `No orders placed ${viewed}`)}</strong>
          <p>{t('Có đơn mới thì số dự kiến hiện ở đây', 'Expected figures appear here with the first order')}</p>
        </div>
      ) : (
        <>
          <dl data-long={Math.max(Math.abs(x.revenue.ifAllDeliveredVnd), Math.abs(x.profit.ifAllDeliveredVnd)) >= 1e9 || undefined}>
            {([[t('Doanh thu', 'Revenue'), x.revenue], [t('Tiền lời', 'Profit'), x.profit]] as const).map(([name, pair]) => {
              const share = doneShare(pair)
              return (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd data-part="done"><span>{t('Đã được', 'So far')}</span><b>{vnd(pair.doneVnd)}</b></dd>
                  <dd data-part="all"><span>{t('Nếu giao hết', 'If all arrive')}</span><b>{vnd(pair.ifAllDeliveredVnd)}</b></dd>
                  {share === null ? null : <dd className="ov-meter" aria-hidden><i style={{ width: `${share * 100}%` }} /></dd>}
                </div>
              )
            })}
          </dl>
          <p className="ov-expected-count">
            {t(`${num(x.ordersPlaced)} đơn đặt, ${num(x.ordersDelivered)} đã giao, ${num(x.ordersPending)} chưa giao`,
              `${num(x.ordersPlaced)} orders placed, ${num(x.ordersDelivered)} delivered, ${num(x.ordersPending)} on the way`)}
            {estimated ? <> <span className="ov-estimate">{t('có số ước tính', 'partly estimated')}</span></> : null}
          </p>
          {x.estimate.unitsWithoutCost > 0 ? (
            <p className="ov-warning"><TriangleAlert aria-hidden />{t(`Có ${num(x.estimate.unitsWithoutCost)} món chưa có giá nhập, tiền lời dự kiến đang cao hơn thật`,
              `${num(x.estimate.unitsWithoutCost)} units have no purchase price, so expected profit reads high`)}</p>
          ) : null}
        </>
      )}
    </section>
  )
}

/** Gom các khoản lỗ để xem riêng. Đã nằm sẵn trong Tiền lời, không trừ thêm. */
export function LossSection({
  vi,
  money: loaded,
  range,
  platform,
  canOpenReturns,
}: {
  vi: boolean
  money: Loaded<DashboardMoneyReport>
  range: DateRange
  platform: DashboardPlatform | ''
  canOpenReturns: boolean
}) {
  const [openKind, setOpenKind] = useState<LossKind | null>(null)
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const data = loaded.data
  if (loaded.error || data?.platforms.length === 0) return null
  const viewed = fullRange(range.firstDay, range.lastDay, vi)
  const loss = data?.current.loss
  const before = data?.previous.loss
  const hasBefore = Boolean(data?.range.previousFrom)
  const days = comparedDays(data?.range, vi)
  const beforeOf = (kind: LossKind): number => before?.byKind.find((row) => row.kind === kind)?.lossVnd ?? 0
  const rows = loss ? [...loss.byKind].sort((a, b) => b.lossVnd - a.lossVnd) : []
  const scale = Math.max(1, ...rows.map((row) => row.lossVnd))
  const name = (kind: LossKind): string => LOSS_NAMES[kind][vi ? 'vi' : 'en']
  const help = lossHelp(vi)
  const about = t('Giải thích', 'About')
  const opened = rows.find((row) => row.kind === openKind)
  const versus = (now: number, then: number): string => comparisonText(compare(now, then, vnd(then), days, vi))

  return (
    <section className="ov-card ov-losses" aria-busy={loaded.loading}>
      <div className="ov-head">
        <h2><HelpLabel help={help.total} label={about}>{t('Các khoản lỗ', 'Losses')}</HelpLabel></h2>
        <span className="ov-muted">{t(`${data ? data.platforms.map(platformName).join(' và ') : OWN_STORES.vi}, đơn vị ₫`, `${data ? data.platforms.map(platformName).join(' and ') : OWN_STORES.en}, in ₫`)}</span>
      </div>
      {!loss || !before ? (
        <LoadingSkeleton className="mt-4" label={t('Đang tải các khoản lỗ', 'Loading losses')} rows={8} />
      ) : (
        <>
          <p className="ov-loss-total">
            <strong>{vnd(loss.totalVnd)}</strong>
            <span>
              {loss.totalVnd === 0 && (before.totalVnd === 0 || !hasBefore) ? t(`Không có khoản lỗ nào ${viewed}`, `No losses ${viewed}`)
                : !hasBefore ? null : sentence(before.totalVnd === 0 ? beforeText(null, days, vi) : versus(loss.totalVnd, before.totalVnd))}
              {loss.estimated && loss.totalVnd ? <> <span className="ov-estimate">{t('có số ước tính', 'partly estimated')}</span></> : null}
            </span>
          </p>
          <p className="ov-note">{t('Đã trừ sẵn trong Tiền lời, không trừ thêm', 'Already taken out of Profit, not deducted again')}</p>
          <div className="ov-table" data-solo={!hasBefore || undefined}>
            <p className="ov-dates-row"><span>{viewed}</span>{hasBefore ? <span>{sentence(days)}</span> : null}</p>
            <div className="ov-items" data-side="costs">
              <ul>
                {rows.map((row) => (
                  <li key={row.kind} data-empty={row.lossVnd === 0 || undefined}>
                    <Button
                      variant="ghost"
                      className="ov-cover"
                      aria-haspopup="dialog"
                      aria-expanded={openKind === row.kind}
                      aria-label={t(`${name(row.kind)}, ${vnd(row.lossVnd)}, xem chi tiết`, `${name(row.kind)}, ${vnd(row.lossVnd)}, open details`)}
                      onClick={() => setOpenKind(row.kind)}
                    />
                    <span className="ov-item-name">
                      <HelpLabel help={help[row.kind]} label={about}>{name(row.kind)}</HelpLabel>
                      {row.count ? <> <span className="ov-item-count">{t(`${num(row.count)} khoản`, `${num(row.count)} entries`)}</span></> : null}
                    </span>
                    <span className="ov-item-bar" aria-hidden>{row.lossVnd ? <i style={{ width: `${(row.lossVnd / scale) * 100}%` }} /> : null}</span>
                    <b>{money(row.lossVnd)}</b>
                    {hasBefore ? <span className="ov-item-before">{money(beforeOf(row.kind))}</span> : null}
                    <ChevronRight aria-hidden />
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {loss.unitsWithoutCost > 0 ? (
            <p className="ov-warning"><TriangleAlert aria-hidden />{t(`Có ${num(loss.unitsWithoutCost)} món chưa có giá nhập, số lỗ đang thấp hơn thật`,
              `${num(loss.unitsWithoutCost)} units have no purchase price, so losses read low`)}</p>
          ) : null}
        </>
      )}
      {opened ? (
        <LossDrawer
          key={opened.kind}
          kind={opened.kind}
          title={`${name(opened.kind)}: ${vnd(opened.lossVnd)}`}
          description={hasBefore ? `${viewed}, ${versus(opened.lossVnd, beforeOf(opened.kind))}` : viewed}
          note={t('Đã trừ sẵn trong Tiền lời, không trừ thêm.', 'Already taken out of Profit.')}
          {...{ from: range.from, to: range.to, platform, vi, canOpenReturns }}
          onClose={() => setOpenKind(null)}
        />
      ) : null}
    </section>
  )
}
