import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { DashboardMoney, DashboardPlatform, DashboardSummary, OrdersByDay } from '../../api/dashboard.api'
import type { DateRange } from '../../lib/dashboard-range'
import { platformName } from '../../lib/platforms'
import type { PackingReport } from '../../types/packing-plan'
import type { Loaded } from '../../hooks/useLoad'
import { Button } from '../ui/Button'
import { LoadBlock } from './LoadBlock'
import { OrderPlot } from './OrderPlot'
import { change, dayMonth, dayRange, money, num, percent, vnd, weekday } from './overview-format'

const RETURN_TYPES: Record<string, { vi: string; en: string }> = {
  return_refund: { vi: 'Trả hàng hoàn tiền', en: 'Return & refund' },
  refund_only: { vi: 'Chỉ hoàn tiền', en: 'Refund only' },
  exchange: { vi: 'Đổi hàng', en: 'Exchange' },
}

function Count({ label, value, note, series }: { label: string; value: number; note: ReactNode; series?: 'received' | 'delivered' }) {
  return (
    <div className="ov-count" data-series={series}>
      <p>{series ? <i aria-hidden /> : null}{label}</p>
      <strong>{num(value)}</strong>
      <p>{note}</p>
    </div>
  )
}

/** Hàng hóa trong kỳ: đơn đi qua bốn mốc, cạnh biểu đồ đơn theo ngày. */
export function GoodsSection({
  vi, summary, orders, chart, packing, range, today, onOpenDay, onOpenOrders,
}: {
  vi: boolean
  summary: DashboardSummary
  orders: Loaded<OrdersByDay>
  chart: Loaded<OrdersByDay>
  packing: PackingReport | null
  range: DateRange
  today: string
  onOpenDay: (day: string) => void
  onOpenOrders: () => void
}) {
  const [selected, setSelected] = useState<number | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { sales, costs, delivery } = summary
  // Ưu tiên cùng nguồn với biểu đồ bên cạnh để hai chỗ luôn khớp.
  const received = orders.data?.total.ordersReceived ?? sales.current.ordersReceived
  const delivered = orders.data?.total.ordersDelivered ?? sales.current.ordersDelivered
  const canceled = orders.data?.total.whereNow.canceled ?? sales.current.ordersCanceled
  const versus = (now: number, before: number): string => {
    const c = change(now, before, vi)
    return c.versusPrevious ? `${c.text} ${t('so với kỳ trước', 'vs previous')}` : c.text
  }
  const days = chart.data?.days ?? []
  const active = hovered ?? selected
  const day = active === null ? null : days[active]

  return (
    <section className="ov-card" aria-busy={orders.loading || chart.loading}>
      <div className="ov-head">
        <h2>{t('Hàng hóa trong kỳ', 'Goods in the period')}</h2>
        <span className="ov-muted">{t('Đếm theo đơn', 'Counted in orders')}, {dayRange(range.firstDay, range.lastDay)}</span>
      </div>
      <div className="ov-goods">
        <div className="ov-counts">
          <Count series="received" label={t('Đơn tiếp nhận', 'Orders received')} value={received}
            note={`${versus(received, sales.previous.ordersReceived)}, ${t('hủy', 'canceled')} ${canceled} (${percent(canceled, received)})`} />
          <Count label={t('Đơn đã đóng gói', 'Orders packed')} value={costs.ordersPacked}
            note={packing
              ? t(`${packing.parcels} kiện, ${packing.groups} nhóm đơn`, `${packing.parcels} parcels, ${packing.groups} groups`)
              : t('Số kiện chỉ có khi xem tất cả sàn', 'Parcel count needs all platforms')} />
          <Count label={t('Đơn đã gửi đi', 'Orders shipped')} value={costs.ordersShipped}
            note={`${delivery.shipmentsCreated} ${t('vận đơn', 'shipments')}`} />
          <Count series="delivered" label={t('Đơn đã giao', 'Orders delivered')} value={delivered}
            note={`${versus(delivered, sales.previous.ordersDelivered)}, ${delivery.shipmentsDelivered} ${t('vận đơn giao xong', 'shipments delivered')}`} />
        </div>
        <div className="min-w-0">
          <div className="ov-plot-head">
            <h3>{t('Đơn theo ngày', 'Orders by day')}</h3>
            <Button variant="ghost" className="ov-link" onClick={onOpenOrders}>{t('Xem đủ ở tab Đơn hàng', 'Full view in Orders')}</Button>
          </div>
          {chart.data ? (
            <>
              <OrderPlot
                {...{ days, today, selected, hovered, vi }}
                label={t('Đơn theo ngày, chọn ngày rồi nhấn Enter để xem chi tiết', 'Orders by day, pick a day and press Enter for details')}
                onHover={setHovered}
                onSelect={setSelected}
                onOpen={(index) => {
                  const target = days[index]
                  if (target) onOpenDay(target.date)
                }}
              />
              <p className="ov-plot-caption">
                {day ? (
                  <>
                    <strong>{day.date === today ? t('Hôm nay', 'Today') : weekday(day.date, vi)}, {dayMonth(day.date)}</strong>
                    <span>{t(`tiếp nhận ${day.ordersReceived} đơn, giao ${day.ordersDelivered} đơn`, `${day.ordersReceived} received, ${day.ordersDelivered} delivered`)}</span>
                  </>
                ) : days.length > 0 ? (
                  <>
                    <strong>{dayRange(days[0]?.date ?? '', days[days.length - 1]?.date ?? '')}</strong>
                    <span>{t('Chọn một ngày để xem chi tiết ngày đó', 'Pick a day to see its details')}</span>
                  </>
                ) : null}
              </p>
            </>
          ) : (
            <LoadBlock vi={vi} loading={chart.loading} retry={chart.retry} detail={chart.error}
              title={t('Chưa tải được đơn theo ngày', 'Could not load orders by day')} />
          )}
        </div>
      </div>
    </section>
  )
}

/** Lazada, Tiki: chỉ cộng tiền đơn đã giao, không tính lời lỗ. */
export function MarketplaceSection({ vi, orders, platform }: { vi: boolean; orders: Loaded<OrdersByDay>; platform: DashboardPlatform | '' }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const shown = ['lazada', 'tiki'].filter((code) => !platform || code === platform)
  if (shown.length === 0) return null
  const rows = shown.map((code) => {
    const row = orders.data?.total.byPlatform.find((item) => item.platform === code)
    return { code, name: platformName(code), amount: row?.revenueNetVnd ?? 0, count: row?.ordersDelivered ?? 0 }
  })
  const most = Math.max(1, ...rows.map((row) => row.amount))
  const line = (key: string, name: string, amount: number, count: number, bar: boolean): ReactNode => (
    <div key={key} data-total={!bar || undefined}>
      <p><span>{name}</span><strong>{vnd(amount)}</strong></p>
      <p className="ov-muted">{num(count)} {t('đơn đã giao', 'orders delivered')}</p>
      {bar && rows.length > 1 ? <span className="ov-meter" aria-hidden><i style={{ width: `${(amount / most) * 100}%` }} /></span> : null}
    </div>
  )
  return (
    <section className="ov-card ov-marketplaces" aria-busy={orders.loading}>
      <h2>{rows.map((row) => row.name).join(t(' và ', ' and '))}</h2>
      <p className="ov-note">{t('Chỉ cộng tiền đơn đã giao, chưa trừ chi phí', 'Delivered orders only, before costs')}</p>
      {orders.data ? (
        <div className="ov-marketplace-rows">
          {rows.map((row) => line(row.code, row.name, row.amount, row.count, true))}
          {rows.length > 1
            ? line('total', t('Tổng', 'Total'), rows.reduce((sum, row) => sum + row.amount, 0), rows.reduce((sum, row) => sum + row.count, 0), false)
            : null}
        </div>
      ) : (
        <LoadBlock vi={vi} loading={orders.loading} retry={orders.retry} rows={4} detail={orders.error}
          title={t('Chưa tải được số tiền', 'Could not load the amounts')} />
      )}
    </section>
  )
}

/** Trả hàng và lỗ do trả hàng. Số phiếu là của các đơn giao trong kỳ. */
export function ReturnsSection({
  vi, summary, orders, money: loadedMoney,
}: {
  vi: boolean
  summary: DashboardSummary
  orders: Loaded<OrdersByDay>
  money: Loaded<DashboardMoney>
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const closed = orders.data?.returns ?? null
  const report = loadedMoney.data && loadedMoney.data.platforms.length > 0 ? loadedMoney.data : null
  const loss = report?.current.returnLoss
  const most = Math.max(1, ...(loss?.byReason.map((row) => row.totalVnd) ?? []))
  return (
    <section className="ov-card ov-returns" aria-busy={orders.loading || loadedMoney.loading}>
      <div className="ov-head">
        <h2>{t('Trả hàng', 'Returns')}</h2>
        <Link to="/app/returns" className="ov-link">{t('Mở phiếu', 'Open slips')}</Link>
      </div>
      <div className="ov-returns-grid" data-single={!loss || undefined}>
        <div>
          <p className="ov-strong">{t('Phiếu khách trả đã đóng', 'Closed customer returns')}</p>
          <p className="ov-figure">{closed ? num(closed.closed) : '—'}</p>
          <p className="ov-muted">
            {closed?.rate === null || closed === null
              ? t('Chưa có đơn giao trong kỳ', 'No orders delivered in the period')
              : `${num(closed.rate * 100, 1)}% ${t('số đơn đã giao trong kỳ', 'of orders delivered in the period')}`}
          </p>
          <dl className="ov-facts">
            {Object.entries(RETURN_TYPES).map(([type, name]) => (
              <div key={type}>
                <dt>{vi ? name.vi : name.en}</dt>
                <dd>{num(summary.returns.byType.find((row) => row.type === type)?.count ?? 0)}</dd>
              </div>
            ))}
          </dl>
          <p className="ov-note">{t('Ba dòng trên đếm mọi phiếu đã đóng từ trước đến nay', 'The three lines above count every slip closed so far')}</p>
        </div>
        {loss ? (
          <div className="ov-loss">
            <p className="ov-strong">{t('Lỗ do trả hàng', 'Loss from returns')}</p>
            <p className="ov-figure">{vnd(loss.totalVnd)}</p>
            <p className="ov-muted">
              {num(loss.count)} {t('phiếu', 'slips')}
              {loss.estimatedCount ? `, ${loss.estimatedCount} ${t('phiếu ước tính', 'estimated')}` : ''}
              {`, ${t('kỳ trước', 'previous')} ${vnd(report?.previous.returnLoss.totalVnd ?? 0)}`}
            </p>
            {loss.byReason.length > 0 ? (
              <ul>
                {loss.byReason.map((row) => (
                  <li key={row.reasonCode}>
                    <span>{row.label}, {row.count} {t('phiếu', 'slips')}</span>
                    <b>{money(row.totalVnd)}</b>
                    <span className="ov-meter" aria-hidden><i style={{ width: `${(row.totalVnd / most) * 100}%` }} /></span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="ov-note">
              {t(
                'Chỉ để xem. Đã nằm trong các dòng của Doanh thu và chi phí trong kỳ, không trừ thêm.',
                'For reference. Already included in Revenue and costs in the period, not deducted again.',
              )}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  )
}

export function StockSection({ vi, warehouse }: { vi: boolean; warehouse: DashboardSummary['warehouse'] }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { shortageSkus, shortageSkuCount, outOfStockSkuCount, materialsBelowReorder } = warehouse
  return (
    <section className="ov-card ov-stock">
      <div className="ov-head">
        <h2>{t('Kho và vật tư', 'Stock and materials')}</h2>
        <Link to="/app/inventory" className="ov-link">{t('Tồn kho', 'Inventory')}</Link>
      </div>
      <p className="ov-strong">
        {t(`${shortageSkuCount} SKU thiếu, ${outOfStockSkuCount} SKU hết hàng`, `${shortageSkuCount} SKUs short, ${outOfStockSkuCount} out of stock`)}
      </p>
      <dl className="ov-facts">
        {shortageSkus.slice(0, 5).map((row) => (
          <div key={row.sku}>
            <dt className="font-mono">{row.sku}</dt>
            <dd>{t(`thiếu ${row.shortage}, ${row.groups} nhóm`, `short ${row.shortage}, ${row.groups} groups`)}</dd>
          </div>
        ))}
      </dl>
      {materialsBelowReorder.length > 0 ? (
        <>
          <p className="ov-strong">{t('Vật tư dưới mức đặt lại', 'Materials below reorder level')}</p>
          <p><Link to="/app/packaging-materials" className="ov-link font-mono">{materialsBelowReorder.map((item) => item.code).join(', ')}</Link></p>
        </>
      ) : (
        <p className="ov-muted mt-3">{t('Không có vật tư dưới mức đặt lại', 'No materials below reorder level')}</p>
      )}
    </section>
  )
}
