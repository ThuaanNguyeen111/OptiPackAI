import { ArrowDown, ArrowUp } from 'lucide-react'
import type { DashboardPlatform, OrdersByDay } from '../../api/dashboard.api'
import type { Loaded } from '../../hooks/useLoad'
import { salesTiles, type SalesTileKey } from '../../lib/dashboard-money'
import { HelpLabel } from '../ui/HelpTip'
import { LoadBlock } from './LoadBlock'
import { change, num, vnd } from './overview-format'
import { salesHelp } from './overview-help'

const NAMES: Record<SalesTileKey, { vi: string; en: string }> = {
  placed: { vi: 'Doanh thu đặt hàng', en: 'Revenue placed' },
  delivered: { vi: 'Doanh thu đã giao', en: 'Revenue delivered' },
  average: { vi: 'Giá trị trung bình mỗi đơn', en: 'Average value per order' },
  units: { vi: 'Số món đã bán', en: 'Units sold' },
}
const OWN = { vi: 'AURELLE và Chợ Phiên', en: 'AURELLE and Chợ Phiên' }
const REST = { vi: 'Lazada và Tiki', en: 'Lazada and Tiki' }

/** 4 số đầu trang, tính mọi sàn. Hai dòng theo sàn cộng lại bằng số lớn, riêng giá trị trung bình thì không cộng. */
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
      <section className="ov-card" aria-label={t('Doanh thu và số món trong kỳ', 'Sales in the period')}>
        <LoadBlock vi={vi} loading={orders.loading} retry={orders.retry} rows={4} detail={orders.error}
          title={t('Chưa tải được doanh thu và số món', 'Could not load the sales figures')} />
      </section>
    )
  }
  const { total } = orders.data
  const help = salesHelp(total, vi)
  const tiles = salesTiles(orders.data)
  const counted = num(total.ordersCounted)
  const notes: Record<SalesTileKey, string> = {
    placed: t(`${counted} đơn hợp lệ, có thể chưa giao`, `${counted} valid orders, may be undelivered`),
    delivered: t(`${num(total.ordersDelivered)} đơn đã giao, đã trừ tiền hoàn`, `${num(total.ordersDelivered)} orders delivered, after refunds`),
    average: t('Doanh thu đặt hàng chia số đơn hợp lệ', 'Revenue placed divided by valid orders'),
    units: t(`Trong ${counted} đơn hợp lệ`, `In ${counted} valid orders`),
  }
  return (
    <section
      className="ov-card ov-tiles"
      data-split={platform === '' || undefined}
      data-long={tiles.some((tile) => Math.abs(tile.value) >= 1e9) || undefined}
      aria-label={t('Doanh thu và số món trong kỳ', 'Sales in the period')}
      aria-busy={orders.loading}
    >
      {tiles.map((tile) => {
        const show = tile.key === 'units' ? num : vnd
        const c = change(tile.value, tile.before, vi)
        const up = tile.value > tile.before
        const sum = tile.ownStores + tile.marketplaces
        return (
          <div key={tile.key} className="ov-tile">
            <h2><HelpLabel help={help[tile.key]} label={t('Giải thích', 'About')}>{NAMES[tile.key][vi ? 'vi' : 'en']}</HelpLabel></h2>
            <strong>{show(tile.value)}</strong>
            <p className="ov-change" data-way={c.versusPrevious ? (up ? 'up' : 'down') : undefined}>
              {c.versusPrevious ? (up ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />) : null}
              <b>{c.text.charAt(0).toLocaleUpperCase('vi') + c.text.slice(1)}</b>
              {c.versusPrevious ? <span>{t('so với kỳ trước', 'vs previous')}</span> : null}
            </p>
            <p className="ov-tile-note">{notes[tile.key]}</p>
            {platform === '' ? (
              <>
                <span className="ov-share" data-average={tile.key === 'average' || undefined} aria-hidden>
                  {tile.key !== 'average' && sum > 0 ? (
                    <>
                      <i data-part="own" style={{ flex: tile.ownStores }} />
                      <i data-part="rest" style={{ flex: tile.marketplaces }} />
                    </>
                  ) : null}
                </span>
                <dl>
                  {([['own', OWN, tile.ownStores], ['rest', REST, tile.marketplaces]] as const).map(([part, name, value]) => (
                    <div key={part}>
                      <dt>
                        {tile.key === 'average' ? null : <i data-part={part} aria-hidden />}
                        {vi ? name.vi : name.en}
                      </dt>
                      <dd>{show(value)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : null}
          </div>
        )
      })}
    </section>
  )
}
