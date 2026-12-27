import { ArrowDown, ArrowUp } from 'lucide-react'
import type { DashboardPlatform, OrdersBucket, OrdersByDay } from '../../api/dashboard.api'
import type { Loaded } from '../../hooks/useLoad'
import { salesTiles, type SalesTileKey } from '../../lib/dashboard-money'
import { MARKETPLACE_PLATFORMS, isStorefrontPlatform, platformName } from '../../lib/platforms'
import { HelpLabel } from '../ui/HelpTip'
import { LoadBlock } from './LoadBlock'
import { compare, comparedDays, comparisonText } from './compare-dates'
import { money, num, vnd } from './overview-format'
import { salesHelp } from './overview-help'

const NAMES: Record<SalesTileKey, { vi: string; en: string }> = {
  placed: { vi: 'Doanh thu đặt hàng', en: 'Revenue placed' },
  delivered: { vi: 'Doanh thu đã giao', en: 'Revenue delivered' },
  average: { vi: 'Giá trị trung bình mỗi đơn', en: 'Average value per order' },
  units: { vi: 'Số món đã bán', en: 'Units sold' },
}

/** Website của shop đứng trước, đúng thứ tự ở tab Đơn hàng. */
const ORDER = [...MARKETPLACE_PLATFORMS].sort((a, b) => Number(isStorefrontPlatform(b)) - Number(isStorefrontPlatform(a)))
type PlatformRow = OrdersBucket['byPlatform'][number]
const VALUE: Record<SalesTileKey, (row: PlatformRow) => number> = {
  placed: (row) => row.receivedVnd,
  delivered: (row) => row.revenueNetVnd,
  average: (row) => (row.ordersCounted ? row.receivedVnd / row.ordersCounted : 0),
  units: (row) => row.unitsSold,
}

/** 4 số đầu trang, mỗi cột một chỉ số, mỗi dòng một sàn. Bốn sàn cộng lại bằng số lớn, riêng giá trị trung bình thì không cộng. */
export function SalesTiles({
  vi, orders, platform,
}: {
  vi: boolean
  orders: Loaded<OrdersByDay>
  platform: DashboardPlatform | ''
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  if (!orders.data) {
    return (
      <section className="ov-card" aria-label={t('Doanh thu và số món', 'Sales')}>
        <LoadBlock vi={vi} loading={orders.loading} retry={orders.retry} rows={4} detail={orders.error}
          title={t('Chưa tải được doanh thu và số món', 'Could not load the sales figures')} />
      </section>
    )
  }
  const help = salesHelp(orders.data.total, vi)
  const tiles = salesTiles(orders.data)
  // Số đơn đứng sau tiền, để không phải bấm "?" mới biết.
  const counts: Partial<Record<SalesTileKey, number>> = {
    placed: orders.data.total.ordersCounted,
    delivered: orders.data.total.ordersDelivered,
  }
  const days = comparedDays(orders.data.range, vi)
  const split = platform === ''
  const compared = Boolean(orders.data.range.previousFrom)
  const byPlatform = orders.data.total.byPlatform
  const rows = split
    ? ORDER.map((code) => {
        const row = byPlatform.find((item) => item.platform === code)
        return { key: code, name: platformName(code), value: (key: SalesTileKey): number => (row ? VALUE[key](row) : 0) }
      })
    : []
  return (
    <section
      className="ov-card ov-sales"
      data-split={split || undefined}
      data-long={tiles.some((tile) => Math.abs(tile.value) >= 1e9) || undefined}
      aria-label={t('Doanh thu và số món', 'Sales')}
      aria-busy={orders.loading}
    >
      <div className="ov-sales-names">
        <p><b>{split ? t('Tất cả sàn', 'All platforms') : platformName(platform)}</b></p>
        <p className="ov-sales-versus">{compared ? t(`so với ${days}`, `compared to ${days}`) : null}</p>
        {rows.map((row) => <p key={row.key} className="ov-sales-platform" aria-hidden>{row.name}</p>)}
      </div>
      {tiles.map((tile) => {
        const unit = tile.key !== 'units'
        const c = compare(tile.value, tile.before, unit ? vnd(tile.before) : num(tile.before), days, vi)
        const count = counts[tile.key]
        return (
          <div key={tile.key} className="ov-sale">
            <h2><HelpLabel help={help[tile.key]} label={t('Giải thích', 'About')}>{NAMES[tile.key][vi ? 'vi' : 'en']}</HelpLabel></h2>
            <strong>{tile.key === 'average' && tile.value === 0 ? t('Chưa có', 'None yet') : unit ? <>{money(tile.value)}<small> ₫</small></> : num(tile.value)}</strong>
            <p className="ov-sale-change" data-way={c.way ?? undefined}>
              {count === undefined ? null : <span className="ov-sale-count">{num(count)} {t('đơn', count === 1 ? 'order' : 'orders')}</span>}
              {compared ? <>
              <span className="sr-only">{comparisonText(c)}</span>
              <span aria-hidden>
                {c.way === 'up' ? <ArrowUp /> : c.way === 'down' ? <ArrowDown /> : null}
                {c.way ? c.rate.replace(/^\S+ /, '')
                  : c.rate || (tile.before === 0 ? t('chưa có để so', 'nothing to compare') : `${t('từ', 'from')} ${unit ? money(tile.before) : num(tile.before)}`)}
              </span>
              </> : null}
            </p>
            {rows.map((row) => {
              const value = row.value(tile.key)
              return (
                <p key={row.key} className="ov-sale-platform" data-empty={value === 0 || undefined}>
                  <span>{row.name}</span> <b>{tile.key === 'average' && value === 0 ? t('Chưa có', 'None yet') : unit ? money(value) : num(value)}</b>
                </p>
              )
            })}
          </div>
        )
      })}
    </section>
  )
}
