import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { DashboardMoneyReport, DashboardPlatform, DashboardSummary, OrdersByDay } from '../../api/dashboard.api'
import { orderSteps, type OrderStep } from '../../lib/dashboard-money'
import type { DateRange } from '../../lib/dashboard-range'
import { platformName } from '../../lib/platforms'
import type { PackingReport } from '../../types/packing-plan'
import type { Loaded } from '../../hooks/useLoad'
import { Button } from '../ui/Button'
import { HelpLabel } from '../ui/HelpTip'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { LoadBlock } from './LoadBlock'
import { OrderPlot, OrderPlotLegend, type PlotUnit } from './OrderPlot'
import { beforeText, compare, comparedDays, comparisonText, sentence } from './compare-dates'
import { dayMonth, dayRange, money, num, percent, vnd, weekday } from './overview-format'
import { operatingHelp, plotHelp } from './overview-help'

const RETURN_TYPES: Record<string, { vi: string; en: string }> = {
  return_refund: { vi: 'Trả hàng hoàn tiền', en: 'Return & refund' },
  refund_only: { vi: 'Chỉ hoàn tiền', en: 'Refund only' },
  exchange: { vi: 'Đổi hàng', en: 'Exchange' },
}

/** Báo cáo đóng gói: đang lọc theo sàn thì không tách được, tải lỗi thì phải nói là lỗi. */
export type PackingState = { report: PackingReport | null; reason: 'filtered' | 'loading' | 'error' | null }

const STEPS: Record<OrderStep['key'], { vi: string; en: string }> = {
  received: { vi: 'Nhận', en: 'Received' },
  packed: { vi: 'Đã đóng gói', en: 'Packed' },
  shipped: { vi: 'Đã gửi đi', en: 'Shipped' },
  delivered: { vi: 'Đã giao', en: 'Delivered' },
}

/** Hàng hóa trong kỳ: biểu đồ theo ngày, các đơn nhận đã đi tới đâu, và khối lượng việc đã làm. */
export function GoodsSection({
  vi, summary, orders, chart, packing, range, today, onOpenDay, onOpenOrders,
}: {
  vi: boolean
  summary: DashboardSummary
  orders: Loaded<OrdersByDay>
  chart: Loaded<OrdersByDay>
  packing: PackingState
  range: DateRange
  today: string
  onOpenDay: (day: string) => void
  onOpenOrders: () => void
}) {
  const [selected, setSelected] = useState<number | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const [unit, setUnit] = useState<PlotUnit>('orders')
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { sales, costs, delivery } = summary
  // Ưu tiên cùng nguồn với biểu đồ bên cạnh để hai chỗ luôn khớp.
  const received = orders.data?.total.ordersReceived ?? sales.current.ordersReceived
  const delivered = orders.data?.total.ordersDelivered ?? sales.current.ordersDelivered
  const before = orders.data?.previous ?? sales.previous
  const canceled = orders.data?.total.whereNow.canceled ?? sales.current.ordersCanceled
  const compared = comparedDays(orders.data?.range ?? summary.range, vi)
  const versus = (now: number, then: number): string => comparisonText(compare(now, then, num(then), compared, vi))
  const viewed = dayRange(range.firstDay, range.lastDay)
  const days = chart.data?.days ?? []
  const active = hovered ?? selected
  const day = active === null ? null : (days[active] ?? null)
  const shown = day ?? chart.data?.total ?? null
  const parcels = packing.report
    ? t(`${packing.report.parcels} kiện, ${packing.report.groups} nhóm đơn`, `${packing.report.parcels} parcels, ${packing.report.groups} groups`)
    : packing.reason === 'filtered'
      ? t('Số kiện chỉ có khi xem tất cả sàn', 'Parcel count needs all platforms')
      : packing.reason === 'error'
        ? t('Chưa tải được số kiện', 'Could not load the parcel count')
        : t('Đang tải số kiện', 'Loading the parcel count')
  const work: [string, number, string][] = [
    [t('Đơn tiếp nhận', 'Orders received'), received, `${versus(received, before.ordersReceived)}, ${t('hủy', 'canceled')}\u00a0${canceled}\u00a0(${percent(canceled, received)})`],
    [t('Đơn đã đóng gói', 'Orders packed'), costs.ordersPacked, parcels],
    [t('Đơn đã gửi đi', 'Orders shipped'), costs.ordersShipped, `${num(delivery.shipmentsCreated)} ${t('vận đơn', 'shipments')}`],
    [t('Đơn đã giao', 'Orders delivered'), delivered, `${versus(delivered, before.ordersDelivered)}, ${num(delivery.shipmentsDelivered)} ${t('vận đơn giao xong', 'shipments delivered')}`],
  ]

  return (
    <section className="ov-card" aria-busy={orders.loading || chart.loading}>
      <div className="ov-head">
        <h2>{t('Hàng hóa', 'Goods')}</h2>
        <span className="ov-muted whitespace-nowrap">{viewed}</span>
      </div>
      <div className="ov-goods">
        <div className="min-w-0">
          <div className="ov-plot-head">
            <h3><HelpLabel help={plotHelp(unit, vi)} label={t('Giải thích', 'About')}>{t('Đơn và doanh thu theo ngày', 'Orders and revenue by day')}</HelpLabel></h3>
            <div className="ov-segment" role="group" aria-label={t('Đơn vị', 'Unit')}>
              {([['orders', t('Số đơn', 'Orders')], ['money', t('Số tiền', 'Money')]] as const).map(([id, text]) => (
                <Button key={id} variant="ghost" size="sm" aria-pressed={unit === id} onClick={() => setUnit(id)}>{text}</Button>
              ))}
            </div>
            <Button variant="ghost" className="ov-link" onClick={onOpenOrders}>{t('Xem đủ ở tab Đơn hàng', 'Full view in Orders')}</Button>
          </div>
          <OrderPlotLegend {...{ days, unit, vi }} />
          {chart.data ? (
            <>
              <OrderPlot
                {...{ days, unit, today, selected, hovered, vi }}
                label={t('Đơn và doanh thu theo ngày, chọn ngày rồi nhấn Enter để xem chi tiết', 'Orders and revenue by day, pick a day and press Enter for details')}
                onHover={setHovered}
                onSelect={setSelected}
                onOpen={(index) => {
                  const target = days[index]
                  if (target) onOpenDay(target.date)
                }}
              />
              {shown && days.length > 0 ? (
                <div className="ov-dayline">
                  <p>
                    <strong>
                      {day
                        ? `${day.date === today ? t('Hôm nay', 'Today') : weekday(day.date, vi)}, ${dayMonth(day.date)}`
                        : dayRange(days[0]?.date ?? '', days[days.length - 1]?.date ?? '')}
                    </strong>
                    <span>{day ? t('Bấm để xem đủ ngày này', 'Click for the full day') : t('Chọn một ngày để xem chi tiết ngày đó', 'Pick a day to see its details')}</span>
                  </p>
                  <dl>
                    {([
                      ['received', t('Đơn nhận', 'Received'), num(shown.ordersReceived)],
                      ['delivered', t('Đơn đã giao', 'Delivered'), num(shown.ordersDelivered)],
                      ['placed', t('Doanh thu đặt hàng', 'Revenue placed'), vnd(shown.receivedVnd)],
                      ['revenue', t('Doanh thu đã giao', 'Revenue delivered'), vnd(shown.revenueNetVnd)],
                      [undefined, t('Đơn hủy', 'Canceled'), num(shown.whereNow.canceled)],
                    ] as const).map(([series, name, value]) => (
                      <div key={name} data-series={series}><dt>{name}</dt><dd>{value}</dd></div>
                    ))}
                  </dl>
                </div>
              ) : null}
            </>
          ) : (
            <LoadBlock vi={vi} loading={chart.loading} retry={chart.retry} detail={chart.error}
              title={t('Chưa tải được đơn theo ngày', 'Could not load orders by day')} />
          )}
        </div>

        <div className="ov-journey">
          <h3>{t('Đơn nhận', 'How far the orders received')} <span className="whitespace-nowrap">{viewed}</span> {t('đã đi tới đâu', 'have got')}</h3>
          <p className="ov-note">{t('Chỉ theo dõi các đơn nhận trong khoảng ngày đang chọn, tính tới lúc xem', 'Follows only the orders received on the selected days, as of now')}</p>
          {orders.data ? (
            <ol>
              {orderSteps(orders.data.total).map((step) => (
                <li key={step.key}>
                  <p>
                    <span>{STEPS[step.key][vi ? 'vi' : 'en']}</span>
                    <b>{num(step.count)} <small>{t('đơn', 'orders')}</small></b>
                  </p>
                  <span className="ov-meter" aria-hidden><i style={{ width: `${received ? (step.count / received) * 100 : 0}%` }} /></span>
                  <p className="ov-muted">
                    {step.key === 'received' ? null : step.ofPrevious === null ? t('Chưa có đơn ở bước trước', 'No orders at the previous step') : `${percent(step.ofPrevious, 1)} ${t('của bước trước', 'of the previous step')}`}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <LoadBlock vi={vi} loading={orders.loading} retry={orders.retry} rows={6} detail={orders.error}
              title={t('Chưa tải được phần này', 'Could not load this part')} />
          )}
        </div>
      </div>

      <div className="ov-done">
        <div>
          <div className="ov-head">
            <h3>{t('Việc đã làm', 'Work done')}</h3>
            <span className="ov-muted whitespace-nowrap">{viewed}</span>
          </div>
          <p className="ov-note">{t('Gồm cả đơn nhận từ trước, nên khác số ở trên', 'Includes orders received earlier, so it differs from above')}</p>
        </div>
        <dl>
          {work.map(([name, value, note]) => (
            <div key={name}><dt>{name}</dt><dd>{num(value)}</dd><dd>{note}</dd></div>
          ))}
        </dl>
      </div>
    </section>
  )
}

/** Chi phí vận hành mỗi đơn đã giao, cùng phạm vi với khung tiền: AURELLE và Chợ Phiên. */
export function CostsSection({ vi, money: loaded }: { vi: boolean; money: Loaded<DashboardMoneyReport> }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const data = loaded.data
  const days = comparedDays(data?.range, vi)
  const missing = t('Chưa có', 'None yet')
  const share = (value: number): string => `${num(value * 100, 1)}%`
  const row = (name: string, key: 'shippingPerOrderVnd' | 'packagingPerOrderVnd' | 'perOrderVnd' | 'rate', format: (value: number) => string) => {
    const now = data?.current.operating[key] ?? null
    const before = data?.previous.operating[key] ?? null
    return { name, now: now === null ? missing : format(now), before: beforeText(before === null ? null : format(before), days, vi) }
  }
  const delivered = data?.current.operating.deliveredOrders ?? 0
  return (
    <section className="ov-card ov-costs" aria-busy={loaded.loading}>
      <h2><HelpLabel help={operatingHelp(data?.current ?? null, vi)} label={t('Giải thích', 'About')}>{t('Chi phí vận hành mỗi đơn', 'Operating cost per order')}</HelpLabel></h2>
      {data ? (
        data.platforms.length === 0 ? (
          <div className="ov-state">
            <strong>{t('Không tính cho sàn đang chọn', 'Not available for this platform')}</strong>
            <p>{t('Khối này chỉ tính đơn AURELLE và Chợ Phiên', 'This card covers AURELLE and Chợ Phiên orders only')}</p>
          </div>
        ) : (
          <>
            <p className="ov-note">
              {t(`${num(delivered)} đơn AURELLE và Chợ Phiên đã giao, cùng phạm vi với khung tiền`, `${num(delivered)} AURELLE and Chợ Phiên orders delivered, the same scope as the money card`)}
              {data.current.shippingEstimated ? <> <span className="ov-estimate">{t('phí vận chuyển ước tính', 'shipping estimated')}</span></> : null}
            </p>
            <dl>
              {[
                row(t('Phí vận chuyển hãng thu mỗi đơn', 'Carrier fee per order'), 'shippingPerOrderVnd', vnd),
                row(t('Bao bì mỗi đơn', 'Packaging per order'), 'packagingPerOrderVnd', vnd),
                row(t('Cộng hai khoản mỗi đơn', 'Both per order'), 'perOrderVnd', vnd),
                row(t('Tỷ lệ chi phí trên doanh thu', 'Costs as a share of revenue'), 'rate', share),
              ].map(({ name, now, before }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{now}</dd>
                  <dd>{sentence(before)}</dd>
                </div>
              ))}
            </dl>
            <p className="ov-note">{t('Gồm cả phần phí vận chuyển khách đã trả, nên khác Chi phí ở khung trên', 'Includes shipping the customers paid, so it differs from Costs above')}</p>
          </>
        )
      ) : (
        <LoadBlock vi={vi} loading={loaded.loading} retry={loaded.retry} rows={5} detail={loaded.error}
          title={t('Chưa tải được chi phí', 'Could not load the costs')} />
      )}
    </section>
  )
}

/** 10 SKU bán nhiều món nhất, không trừ món khách trả. */
export function TopProductsSection({ vi, orders, range }: { vi: boolean; orders: Loaded<OrdersByDay>; range: DateRange }) {
  const viewed = dayRange(range.firstDay, range.lastDay)
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const rows = orders.data?.topProducts ?? []
  const most = Math.max(1, ...rows.map((row) => row.quantity))
  return (
    <section className="ov-card ov-top" data-few={(orders.data && rows.length <= 7) || undefined} aria-busy={orders.loading}>
      <div className="ov-head">
        <h2>{t('10 sản phẩm bán chạy', '10 best sellers')}</h2>
        <span className="ov-muted">{t(`Đơn đặt ${viewed}, không tính đơn hủy và chờ thanh toán`, `Orders placed ${viewed}, without canceled and unpaid`)}</span>
      </div>
      {!orders.data ? (
        <LoadBlock vi={vi} loading={orders.loading} retry={orders.retry} rows={10} detail={orders.error}
          title={t('Chưa tải được sản phẩm bán chạy', 'Could not load the best sellers')} />
      ) : rows.length === 0 ? (
        <div className="ov-state">
          <strong>{t(`Chưa bán được món nào ${viewed}`, `Nothing sold ${viewed}`)}</strong>
          <p>{t('Thử chọn khoảng ngày dài hơn hoặc xem tất cả sàn.', 'Try more days or all platforms.')}</p>
        </div>
      ) : (
        <Table containerClassName="contents">
          {/* Điện thoại: dòng tự xếp bằng CSS .ov-top, không dùng kiểu thẻ chung của Table. */}
          <TableHeader className="max-sm:hidden">
            <TableRow>
              <TableHead scope="col"><span className="sr-only">{t('Hạng', 'Rank')}</span></TableHead>
              <TableHead scope="col">{t('Sản phẩm', 'Product')}</TableHead>
              <TableHead scope="col">{t('Số món', 'Units')}</TableHead>
              <TableHead scope="col">{t('Tiền hàng (₫)', 'Goods value (₫)')}</TableHead>
              <TableHead scope="col">{t('Số đơn', 'Orders')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, i) => (
              <TableRow key={row.sku}>
                <TableCell>{i + 1}</TableCell>
                <TableCell>
                  <span className="ov-top-name">{row.name || row.sku}{row.variation ? <small>, {row.variation}</small> : null}</span>
                  <small className="ov-sku">{row.sku}</small>
                </TableCell>
                <TableCell>
                  <b>{num(row.quantity)}</b>
                  <span className="ov-meter" aria-hidden><i style={{ width: `${(row.quantity / most) * 100}%` }} /></span>
                </TableCell>
                <TableCell>{money(row.revenueVnd)}</TableCell>
                <TableCell>{num(row.orders)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {rows.length > 0 && rows.length < 10 ? (
        <p className="ov-top-count">{t(`${viewed} chỉ có ${rows.length} mã sản phẩm bán được`, `Only ${rows.length} product codes sold ${viewed}`)}</p>
      ) : null}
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
  vi, orders, money: loadedMoney, range,
}: {
  vi: boolean
  orders: Loaded<OrdersByDay>
  money: Loaded<DashboardMoneyReport>
  range: DateRange
}) {
  const viewed = dayRange(range.firstDay, range.lastDay)
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const closed = orders.data?.returns ?? null
  const report = loadedMoney.data && loadedMoney.data.platforms.length > 0 ? loadedMoney.data : null
  const loss = report?.current.returnLoss
  const lossBefore = report?.previous.returnLoss.totalVnd ?? 0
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
              ? t(`Chưa có đơn giao ${viewed}`, `No orders delivered ${viewed}`)
              : `${num(closed.rate * 100, 1)}% ${t(`số đơn đã giao ${viewed}`, `of orders delivered ${viewed}`)}`}
          </p>
          <dl className="ov-facts">
            {Object.entries(RETURN_TYPES).map(([type, name]) => (
              <div key={type}>
                <dt>{vi ? name.vi : name.en}</dt>
                <dd>{num(closed?.byType.find((row) => row.type === type)?.count ?? 0)}</dd>
              </div>
            ))}
          </dl>
        </div>
        {loss ? (
          <div className="ov-loss">
            <p className="ov-strong">{t('Lỗ do trả hàng', 'Loss from returns')}</p>
            <p className="ov-figure">{vnd(loss.totalVnd)}</p>
            <p className="ov-muted">
              {num(loss.count)} {t('phiếu', 'slips')}
              {loss.estimatedCount ? `, ${loss.estimatedCount} ${t('phiếu ước tính', 'estimated')}` : ''}
              {`, ${beforeText(lossBefore ? vnd(lossBefore) : null, comparedDays(report?.range, vi), vi)}`}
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
                'Chỉ để xem. Đã nằm trong Chi tiết các khoản ở trên, không trừ thêm.',
                'For reference. Already included in Item details above, not deducted again.',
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
      {shortageSkuCount > Math.min(5, shortageSkus.length) ? (
        <p className="ov-muted">{t(`và ${shortageSkuCount - Math.min(5, shortageSkus.length)} SKU thiếu khác`, `and ${shortageSkuCount - Math.min(5, shortageSkus.length)} more SKUs short`)}</p>
      ) : null}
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
