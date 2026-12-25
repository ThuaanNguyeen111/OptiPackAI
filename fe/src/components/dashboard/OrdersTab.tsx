import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { DashboardPlatform, DashboardSummary, OrdersBucket, OrdersByDay } from '../../api/dashboard.api'
import type { DateRange } from '../../lib/dashboard-range'
import { ORDER_PLACES, RECEIVED_AGO, type OrderPlace, type ReceivedAgo } from '../../lib/dashboard-money'
import { isStorefrontPlatform, platformName, PLATFORM_OPTIONS } from '../../lib/platforms'
import type { Loaded } from '../../hooks/useLoad'
import { Button } from '../ui/Button'
import { HelpLabel } from '../ui/HelpTip'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../ui/Table'
import { LoadBlock } from './LoadBlock'
import { OrderPlot, type PlotUnit } from './OrderPlot'
import { dayMonth, dayRange, money, num, percent, signedPercent, versusAverage, vnd, weekday } from './overview-format'
import { orderHelp, type OrderHelpKey } from './overview-help'
import type { PackingState } from './OverviewSections'

const PLACES: Record<OrderPlace, { vi: string; en: string }> = {
  delivered: { vi: 'Đã giao', en: 'Delivered' },
  inTransit: { vi: 'Đang giao', en: 'In transit' },
  preparing: { vi: 'Đang chuẩn bị tại kho', en: 'Being prepared' },
  returned: { vi: 'Đã hoặc đang hoàn về kho', en: 'Returned or returning' },
  incident: { vi: 'Gặp sự cố', en: 'Incident' },
  canceled: { vi: 'Đã hủy', en: 'Canceled' },
  unpaid: { vi: 'Chờ thanh toán', en: 'Awaiting payment' },
}
const AGO: Record<ReceivedAgo, { vi: string; en: string }> = {
  sameDay: { vi: 'Trong ngày', en: 'Same day' },
  oneDay: { vi: '1 ngày', en: '1 day' },
  twoDays: { vi: '2 ngày', en: '2 days' },
  threePlusDays: { vi: 'Từ 3 ngày', en: '3 days or more' },
}

function Split({ rows, total }: { rows: [string, number][]; total: number }) {
  return (
    <ul className="ov-split">
      {rows.map(([name, value]) => (
        <li key={name}>
          <span>{name}</span>
          <span className="ov-track" aria-hidden><i style={{ width: `${total ? (value / total) * 100 : 0}%` }} /></span>
          <b>{value}</b>
          <em>{percent(value, total)}</em>
        </li>
      ))}
    </ul>
  )
}

type PlatformRow = OrdersBucket['byPlatform'][number]

/** Sàn không có đơn thì API không trả dòng: vẫn hiện, ghi 0. */
function platformRows(bucket: OrdersBucket, only: DashboardPlatform | ''): PlatformRow[] {
  // Website của shop đứng trước, vì dòng tổng riêng ở cuối bảng là của hai sàn này.
  const known = PLATFORM_OPTIONS.map((option) => option.value as string)
    .filter((value) => !only || value === only)
    .sort((a, b) => Number(isStorefrontPlatform(b)) - Number(isStorefrontPlatform(a)))
  const extra = bucket.byPlatform.map((row) => row.platform).filter((value) => value && !known.includes(value))
  return [...known, ...extra].map(
    (platform) =>
      bucket.byPlatform.find((row) => row.platform === platform) ?? {
        platform, ordersReceived: 0, ordersCanceled: 0, ordersCounted: 0, receivedVnd: 0, unitsSold: 0, ordersDelivered: 0, revenueNetVnd: 0,
      },
  )
}

export function OrdersTab({
  vi,
  orders,
  summary,
  packing,
  range,
  today,
  platform,
  onPlatform,
  day,
  onDay,
}: {
  vi: boolean
  /** Đơn theo ngày trên biểu đồ; chỉ xem một ngày thì đây là 7 ngày kết thúc ở ngày đó. */
  orders: Loaded<OrdersByDay>
  summary: Loaded<DashboardSummary>
  packing: PackingState
  range: DateRange
  today: string
  platform: DashboardPlatform | ''
  onPlatform: (platform: DashboardPlatform | '') => void
  day: string | null
  onDay: (day: string | null) => void
}) {
  const [unit, setUnit] = useState<PlotUnit>('orders')
  const [hovered, setHovered] = useState<number | null>(null)
  const legend = unit === 'orders'
    ? (vi ? ['Đơn tiếp nhận', 'Đơn đã giao'] : ['Orders received', 'Orders delivered'])
    : (vi ? ['Doanh thu đặt hàng', 'Doanh thu đã giao'] : ['Revenue placed', 'Revenue delivered'])

  return (
    <>
      <section className="ov-card" aria-busy={orders.loading}>
        <div className="ov-plot-head">
          <h2>{vi ? 'Đơn theo ngày' : 'Orders by day'}</h2>
          <p className="ov-legend">
            <span data-series="received"><i aria-hidden />{legend[0]}</span>
            <span data-series="delivered"><i aria-hidden />{legend[1]}</span>
          </p>
          <div className="ov-segment" role="group" aria-label={vi ? 'Đơn vị' : 'Unit'}>
            {([['orders', vi ? 'Số đơn' : 'Orders'], ['money', vi ? 'Số tiền' : 'Money']] as const).map(([id, text]) => (
              <Button key={id} variant="ghost" size="sm" aria-pressed={unit === id} onClick={() => setUnit(id)}>{text}</Button>
            ))}
          </div>
        </div>
        {orders.data ? (
          <OrdersDetail
            {...{ vi, range, today, platform, onPlatform, day, onDay, unit, hovered }}
            onHover={setHovered}
            data={orders.data}
          />
        ) : (
          <LoadBlock vi={vi} loading={orders.loading} retry={orders.retry} rows={10} detail={orders.error}
            title={vi ? 'Chưa tải được đơn theo ngày' : 'Could not load orders by day'} />
        )}
      </section>
      <Quality {...{ vi, summary, packing, range }} />
    </>
  )
}

function OrdersDetail({
  vi, data, range, today, platform, onPlatform, day, onDay, unit, hovered, onHover,
}: {
  vi: boolean
  data: OrdersByDay
  range: DateRange
  today: string
  platform: DashboardPlatform | ''
  onPlatform: (platform: DashboardPlatform | '') => void
  day: string | null
  onDay: (day: string | null) => void
  unit: PlotUnit
  hovered: number | null
  onHover: (index: number | null) => void
}) {
  const head = useRef<HTMLDivElement>(null)
  // Mở từ tab Tổng quan với một ngày đã chọn: điện thoại phải thấy ngay chi tiết ngày đó, không phải tự cuộn tìm.
  const openedOnDay = useRef(day !== null)
  useEffect(() => {
    const top = head.current?.getBoundingClientRect().top
    if (openedOnDay.current && top !== undefined && (top < 0 || top > window.innerHeight - 160)) head.current?.scrollIntoView({ block: 'center' })
  }, [])
  const { days, total } = data
  const count = days.length
  const singleDay = range.firstDay === range.lastDay
  const found = day === null ? -1 : days.findIndex((d) => d.date === day)
  const selected = found >= 0 ? found : singleDay && count > 0 ? count - 1 : null
  const active = hovered !== null && hovered < count ? hovered : selected
  const picked = active === null ? null : (days[active] ?? null)
  const bucket: OrdersBucket = picked ?? total
  const average = { received: total.ordersReceived / Math.max(1, count), delivered: total.ordersDelivered / Math.max(1, count) }
  const showUnpaid = total.whereNow.unpaid > 0
  const { canceled, unpaid } = bucket.whereNow
  const help = orderHelp({ bucket, days: count, singleDay, average }, vi)
  const t = (viText: string, enText: string): string => (vi ? viText : enText)

  const label = (key: OrderHelpKey, text: string): ReactNode => (
    <HelpLabel help={help[key]} label={t('Giải thích', 'About')}>{text}</HelpLabel>
  )
  const line = (key: OrderHelpKey, text: string, value: string): ReactNode => (
    <div key={key}><dt>{label(key, text)}</dt><dd>{value}</dd></div>
  )
  const versus = (kind: 'received' | 'delivered'): ReactNode => {
    const value = kind === 'received' ? bucket.ordersReceived : bucket.ordersDelivered
    return picked === null
      ? line(`${kind}PerDay`, t('Số đơn trung bình mỗi ngày', 'Average orders per day'), `${num(average[kind], 1)} ${t('đơn', 'orders')}`)
      : line(`${kind}Versus`, t('Số đơn so với trung bình ngày', 'Orders versus daily average'), signedPercent(versusAverage(value, average[kind])))
  }
  const perOrder = (sum: number, by: number): string => vnd(by ? sum / by : 0)
  const orderCount = (value: number): string => `${num(value)} ${t('đơn', 'orders')}`

  const move = (by: number): void => {
    const next = selected === null ? (by < 0 ? count - 1 : 0) : Math.min(count - 1, Math.max(0, selected + by))
    onDay(days[next]?.date ?? null)
  }

  const rows = platformRows(bucket, platform)
  const longest = Math.max(1, ...rows.flatMap((r) => [r.ordersReceived, r.ordersDelivered]))
  const own = rows.filter((r) => isStorefrontPlatform(r.platform))
  const sumOwn = (key: 'ordersReceived' | 'ordersCanceled' | 'ordersDelivered' | 'unitsSold' | 'revenueNetVnd'): number =>
    own.reduce((sum, r) => sum + r[key], 0)
  const canceledCell = (count: number, of: number): ReactNode => (
    <TableCell numeric>{num(count)}<small>{of ? percent(count, of) : null}</small></TableCell>
  )
  const title = picked
    ? `${picked.date === today ? t('Hôm nay', 'Today') : weekday(picked.date, vi)}, ${dayMonth(picked.date)}`
    : t(`Cả ${count} ngày`, `All ${count} days`)

  return (
    <>
      <OrderPlot
        {...{ days, unit, today, selected, hovered, onHover, vi }}
        large
        label={t('Chọn ngày', 'Pick a day')}
        onSelect={(index) => onDay(index === null ? null : (days[index]?.date ?? null))}
      />
      <div
        className="ov-detail"
        data-picked={active !== null || undefined}
        style={{ '--at': active === null ? 0 : (active + 0.5) / count } as CSSProperties}
      >
        <div className="ov-detail-head" ref={head}>
          <strong>{title}</strong>
          <span>
            {picked
              ? t(`tiếp nhận ${picked.ordersReceived} đơn, giao ${picked.ordersDelivered} đơn`, `${picked.ordersReceived} received, ${picked.ordersDelivered} delivered`)
              : dayRange(range.firstDay, range.lastDay)}
          </span>
          <div className="ov-detail-nav">
            {selected !== null && !singleDay ? (
              <Button size="sm" variant="secondary" onClick={() => onDay(null)}>{t('Xem cả kỳ', 'Whole period')}</Button>
            ) : null}
            <Button size="sm" variant="secondary" disabled={selected === 0 || count === 0} onClick={() => move(-1)}>{t('Ngày trước', 'Previous day')}</Button>
            <Button size="sm" variant="secondary" disabled={selected === count - 1 || count === 0} onClick={() => move(1)}>{t('Ngày sau', 'Next day')}</Button>
          </div>
        </div>

        <div className="ov-columns">
          <div className="ov-platforms">
            <h3>{t('Kết quả theo sàn', 'Results by platform')}</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead><span className="sr-only">{t('Sàn', 'Platform')}</span></TableHead>
                  <TableHead numeric>{t('Đơn nhận', 'Received')}</TableHead>
                  <TableHead numeric>{t('Đơn hủy, tỷ lệ', 'Canceled, rate')}</TableHead>
                  <TableHead numeric>{t('Đơn giao', 'Delivered')}</TableHead>
                  <TableHead numeric>{t('Số món', 'Units')}</TableHead>
                  <TableHead numeric>{t('Doanh thu (₫)', 'Revenue (₫)')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.platform}>
                    <TableCell>
                      <Button
                        variant="ghost"
                        className="ov-platform"
                        aria-pressed={platform === r.platform}
                        onClick={() => onPlatform(platform === r.platform ? '' : (r.platform as DashboardPlatform))}
                      >
                        {platformName(r.platform)}
                      </Button>
                      <span className="ov-pair" aria-hidden>
                        <i data-series="received" style={{ width: `${(r.ordersReceived / longest) * 100}%` }} />
                        <i data-series="delivered" style={{ width: `${(r.ordersDelivered / longest) * 100}%` }} />
                      </span>
                    </TableCell>
                    <TableCell numeric>{num(r.ordersReceived)}</TableCell>
                    {canceledCell(r.ordersCanceled, r.ordersReceived)}
                    <TableCell numeric>{num(r.ordersDelivered)}</TableCell>
                    <TableCell numeric>{num(r.unitsSold)}</TableCell>
                    <TableCell numeric>{money(r.revenueNetVnd)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>{t('Tổng', 'Total')}</TableCell>
                  <TableCell numeric>{num(bucket.ordersReceived)}</TableCell>
                  {canceledCell(canceled, bucket.ordersReceived)}
                  <TableCell numeric>{num(bucket.ordersDelivered)}</TableCell>
                  <TableCell numeric>{num(bucket.unitsSold)}</TableCell>
                  <TableCell numeric>{money(bucket.revenueNetVnd)}</TableCell>
                </TableRow>
                {platform ? null : (
                  <TableRow className="ov-subtotal">
                    <TableCell>{t('Trong đó AURELLE và Chợ Phiên', 'Of which AURELLE and Chợ Phiên')}</TableCell>
                    <TableCell numeric>{num(sumOwn('ordersReceived'))}</TableCell>
                    {canceledCell(sumOwn('ordersCanceled'), sumOwn('ordersReceived'))}
                    <TableCell numeric>{num(sumOwn('ordersDelivered'))}</TableCell>
                    <TableCell numeric>{num(sumOwn('unitsSold'))}</TableCell>
                    <TableCell numeric>{money(sumOwn('revenueNetVnd'))}</TableCell>
                  </TableRow>
                )}
              </TableFooter>
            </Table>
            <p className="ov-note">
              {t(
                'Doanh thu sau hoàn trả. AURELLE và Chợ Phiên tính tiền hàng, không gồm phí vận chuyển. Lazada và Tiki tính tổng tiền đơn.',
                'Revenue after refunds. AURELLE and Chợ Phiên count goods only, without shipping. Lazada and Tiki count the full order total.',
              )}
            </p>
            {platform ? (
              <Button variant="ghost" className="ov-link" onClick={() => onPlatform('')}>{t('Xem lại tất cả sàn', 'Show all platforms')}</Button>
            ) : (
              <p className="ov-note">{t('Chọn tên sàn để xem riêng sàn đó', 'Pick a platform name to see it alone')}</p>
            )}
          </div>

          <div className="ov-column" data-series="received">
            <h3><i aria-hidden /><span>{label('received', t('Đơn tiếp nhận', 'Orders received'))}</span></h3>
            <dl className="ov-facts">
              {line('counted', t('Đơn hợp lệ', 'Valid orders'), orderCount(bucket.ordersCounted))}
              {showUnpaid
                ? line('canceledUnpaid', t('Đơn hủy / chờ thanh toán', 'Canceled / awaiting payment'), `${canceled} / ${unpaid}`)
                : line('canceled', t('Đơn hủy', 'Canceled orders'), orderCount(canceled))}
              {line('receivedValue', t('Giá trị đơn hợp lệ', 'Value of valid orders'), vnd(bucket.receivedVnd))}
              {line('receivedAverage', t('Giá trị trung bình mỗi đơn', 'Average value per order'), perOrder(bucket.receivedVnd, bucket.ordersCounted))}
              {versus('received')}
            </dl>
            <h3>{label('whereNow', t('Tình trạng hiện tại của đơn tiếp nhận', 'Current status of orders received'))}</h3>
            <Split
              total={bucket.ordersReceived}
              rows={ORDER_PLACES.filter((place) => place !== 'unpaid' || showUnpaid).map((place) => [PLACES[place][vi ? 'vi' : 'en'], bucket.whereNow[place]])}
            />
          </div>

          <div className="ov-column" data-series="delivered">
            <h3><i aria-hidden /><span>{label('delivered', t('Đơn đã giao', 'Orders delivered'))}</span></h3>
            <dl className="ov-facts">
              {line('deliveredValue', t('Giá trị đơn đã giao', 'Value of delivered orders'), vnd(bucket.deliveredVnd))}
              {line('refunded', t('Hoàn tiền cho khách', 'Refunded to customers'), vnd(-bucket.refundedVnd))}
              {line('netRevenue', t('Doanh thu sau hoàn trả', 'Revenue after refunds'), vnd(bucket.revenueNetVnd))}
              {line('deliveredAverage', t('Doanh thu trung bình mỗi đơn', 'Average revenue per order'), perOrder(bucket.revenueNetVnd, bucket.ordersDelivered))}
              {versus('delivered')}
            </dl>
            <h3>{label('leadTime', t('Thời gian từ khi nhận đơn đến khi giao', 'Time from order to delivery'))}</h3>
            <Split total={bucket.ordersDelivered} rows={RECEIVED_AGO.map((key) => [AGO[key][vi ? 'vi' : 'en'], bucket.receivedAgo[key]])} />
          </div>
        </div>
      </div>
    </>
  )
}

function Quality({
  vi, summary, packing, range,
}: {
  vi: boolean
  summary: Loaded<DashboardSummary>
  packing: PackingState
  range: DateRange
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const none = t('Không phát sinh', 'None')
  const data = summary.data
  const express = data?.express
  const delivery = data?.delivery
  const issues = packing.report?.issues ?? null
  const issueTotal = issues ? issues.damaged + issues.missing + issues.wrongItem : null
  const missing = t('Chưa có', 'None yet')
  const rate = (value: number | null | undefined): string => (value === null || value === undefined ? missing : percent(value, 1))

  return (
    <section className="ov-card" aria-busy={summary.loading}>
      <div className="ov-head">
        <h2>{t('Chất lượng đóng gói và giao hàng', 'Packing and delivery quality')}</h2>
        <span className="ov-muted">{t('Cả kỳ', 'Whole period')} {dayRange(range.firstDay, range.lastDay)}</span>
      </div>
      {express && delivery ? (
        <dl className="ov-quality">
          <div>
            <dt>{t('Hỏa tốc đúng hẹn', 'Express on time')}</dt>
            <dd>{rate(express.onTimeRate)}</dd>
            {express.total ? (
              <dd className="ov-stack" aria-hidden>
                <i data-tone="good" style={{ flex: express.onTime }} />
                <i data-tone="bad" style={{ flex: express.late }} />
                <i data-tone="rest" style={{ flex: express.pending }} />
              </dd>
            ) : null}
            <dd>
              {express.total
                ? t(`${express.onTime} đúng hẹn, ${express.late} trễ, ${express.pending} chưa đến hạn`, `${express.onTime} on time, ${express.late} late, ${express.pending} pending`)
                : none}
            </dd>
          </div>
          <div>
            <dt>{t('Giao lần đầu thành công', 'Delivered on first attempt')}</dt>
            <dd>{rate(delivery.firstAttemptSuccessRate)}</dd>
            {delivery.firstAttemptSuccessRate !== null ? (
              <dd className="ov-stack" aria-hidden>
                <i data-tone="good" style={{ flex: delivery.firstAttemptSuccessRate }} />
                <i data-tone="rest" style={{ flex: 1 - delivery.firstAttemptSuccessRate }} />
              </dd>
            ) : null}
            <dd>
              {delivery.avgDeliveryHours === null
                ? none
                : t(`Thời gian giao trung bình ${num(delivery.avgDeliveryHours, 1)} giờ`, `${num(delivery.avgDeliveryHours, 1)} hours on average`)}
            </dd>
          </div>
          <div>
            <dt>{t('Vận đơn hoàn về kho', 'Shipments returned to warehouse')}</dt>
            <dd>{num(delivery.returnedToWarehouse)}</dd>
            <dd>{delivery.returnedToWarehouse ? t('Do giao thất bại', 'After failed deliveries') : none}</dd>
          </div>
          <div>
            <dt>{t('Sự cố hàng hóa khi đóng gói', 'Goods issues while packing')}</dt>
            <dd>{issueTotal === null ? missing : num(issueTotal)}</dd>
            <dd>
              {!issues
                ? packing.reason === 'filtered'
                  ? t('Chỉ có khi xem tất cả sàn', 'Needs all platforms')
                  : packing.reason === 'error'
                    ? t('Chưa tải được', 'Could not load')
                    : t('Đang tải', 'Loading')
                : issueTotal
                  ? t(`${issues.damaged} hỏng, ${issues.missing} thiếu, ${issues.wrongItem} sai hàng`, `${issues.damaged} damaged, ${issues.missing} missing, ${issues.wrongItem} wrong`)
                  : none}
            </dd>
          </div>
        </dl>
      ) : (
        <LoadBlock vi={vi} loading={summary.loading} retry={summary.retry} rows={3} detail={summary.error}
          title={t('Chưa tải được phần này', 'Could not load this part')} />
      )}
    </section>
  )
}
