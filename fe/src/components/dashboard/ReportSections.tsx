import { useState, type ReactNode } from 'react'
import { ArrowRight, Coins, Layers, TimerOff, Undo2, Zap } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { DashboardSummary, OrdersByDay } from '../../api/dashboard.api'
import type { CarrierWork, CategoryCost, Operations } from '../../api/operations.api'
import type { PackingReport } from '../../types/packing-plan'
import type { Loaded } from '../../hooks/useLoad'
import { perWorkDay, staffName } from '../../lib/operations'
import type { ReportModel } from '../../lib/report-model'
import { balance, comparableCarriers, highlightsOf, isTrialCarrier, issueCount, parcelsByWeekday, sumOf, topChanges, type BacklogPoint, type Contribution, type FlowBar, type Highlight } from '../../lib/report-operations'
import { categoryLabel } from '../packing/product-models'
import { Button } from '../ui/Button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import type { ReportHelp } from './report-help'
import { BacklogSimple } from './BacklogSimple'
import { MoneyColumns } from './ReportCharts'
import { Block, CompareTable, Delta, Facts, FullTables, Name, Paged, SortTable, Split, type CompareRow } from './ReportParts'
import { BACKLOG_NAMES, moneyUnit, REPORT_VIEWS, sectionId, STAGE_NAMES, type ReportView } from './report-views'
import { LoadBlock } from './LoadBlock'
import { Empty } from './OperationBlocks'
import { money, num, signed, vnd, weekday } from './overview-format'

export type ReportProps = {
  vi: boolean
  model: ReportModel
  help: ReportHelp
  orders: OrdersByDay
  summary: DashboardSummary
  ops: Operations
  bars: FlowBar[]
  /** Số đơn còn nằm ở từng khâu, đã gộp tuần hoặc tháng; null khi máy chủ chưa trả. */
  backlog: BacklogPoint[] | null
  today: string
  /** Tên một cột của biểu đồ theo ngày, tuần hoặc tháng. */
  barName: (bar: Pick<FlowBar, 'date' | 'until'>) => string
  /** "ngày", "tuần" hoặc "tháng". */
  step: string
  /** Khoảng ngày đang xem và khoảng trước, đã viết thành chữ; `before` null khi không so. */
  dates: { now: string; before: string | null }
  /** Đổi khoảng ngày hoặc sàn thì các danh sách về trang đầu. */
  scope: string
  /** Có `load` là lấy theo cách cũ: phải tải riêng và chỉ có khi xem tất cả sàn. */
  category: { rows: CategoryCost[]; load?: Loaded<PackingReport>; oneStore?: boolean }
  canOpen: (path: string) => boolean
  go: (view: ReportView) => void
}

/** Dưới một giờ thì đọc bằng phút, "0,1 giờ" khó hình dung. */
const hoursText = (vi: boolean) => (value: number): string => (value > 0 && value < 0.95 ? `${Math.max(1, Math.round(value * 60))} ${vi ? 'phút' : 'min'}` : `${num(value, 1)} ${vi ? 'giờ' : 'h'}`)
const rateText = (value: number): string => `${num(value * 100, 1)}%`
const countText = (value: number): string => num(value)
const each = (value: number, days: number): number | null => (days ? value / days : null)
const viewName = (id: ReportView, vi: boolean): string => REPORT_VIEWS.find((view) => view.id === id)![vi ? 'vi' : 'en']

function Section({ id, vi, tables, children }: { id: ReportView; vi: boolean; tables?: ReactNode; children: ReactNode }) {
  const Icon = REPORT_VIEWS.find((item) => item.id === id)!.icon
  return (
    <section id={sectionId(id)} className="ov-card rp-section" aria-labelledby={`${sectionId(id)}-ten`} data-view={id}>
      <header>
        <h2 id={`${sectionId(id)}-ten`}><Icon aria-hidden />{viewName(id, vi)}</h2>
        {tables}
      </header>
      {children}
    </section>
  )
}

/* ——— Đầu trang ——— */

/** Mỗi mục một số; bấm số để tới mục đó. */
export function KeyFigures({ vi, model, help, go }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const figures = [
    { view: 'handling', name: t('Thời gian hoàn tất đơn', 'Time to complete an order'), help: help.lead, figure: model.lead, show: hoursText(vi), good: -1 },
    { view: 'shipping', name: t('Phí mỗi vận đơn', 'Fee per shipment'), help: help.feeEach, figure: model.feeEach, show: vnd, good: -1 },
    { view: 'packaging', name: t('Bao bì mỗi đơn', 'Packaging per order'), help: help.packagingEach, figure: model.packagingEach, show: vnd, good: -1 },
    { view: 'warehouse', name: t('Kiện mỗi người mỗi ngày', 'Parcels per person per day'), help: help.parcelsEach, figure: model.parcelsEach, show: (v: number) => num(v, 1), good: 1 },
  ] as const
  const none = t('Chưa có', 'None yet')
  return (
    <div className="rp-key">
      {figures.map((item) => {
        const value = item.figure.now === null ? none : item.show(item.figure.now)
        return (
          <div key={item.view}>
            <p><Name vi={vi} help={item.help}>{item.name}</Name></p>
            <Button variant="ghost" onClick={() => go(item.view)} aria-label={`${item.name}: ${value}. ${t('Tới mục', 'Go to')} ${viewName(item.view, vi)}`}>
              <strong data-none={item.figure.now === null || undefined}>{value}</strong>
            </Button>
            <Delta vi={vi} figure={item.figure} show={item.show} good={item.good} />
          </div>
        )
      })}
    </div>
  )
}

function highlightText(row: Highlight, vi: boolean): { view: ReportView; lead: string; note: string; icon: typeof Zap; tone: 'danger' | 'warning' } {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  switch (row.kind) {
    case 'late':
      return {
        view: 'handling', icon: TimerOff, tone: 'danger', lead: t(`${num(row.late)} đơn hỏa tốc trễ hẹn`, `${num(row.late)} express ${row.late === 1 ? 'order was' : 'orders were'} late`),
        note: t('Khách đã chọn giao nhanh, nên tìm lý do trễ trước.', 'The customer chose fast delivery, so find the reason first.'),
      }
    case 'piled':
      return {
        view: 'handling', icon: Layers, tone: 'warning', lead: t(`${num(row.orders)} đơn đang dồn ở khâu ${BACKLOG_NAMES[row.stage][0]}`, `${num(row.orders)} orders are piling up: ${BACKLOG_NAMES[row.stage][3]}`),
        note: row.stage === 'toPack'
          ? t('Nhiều hơn hai khâu còn lại cộng lại. Nên ưu tiên đóng các đơn này.', 'More than the other two stages together. Pack these first.')
          : t('Nhiều hơn hai khâu còn lại cộng lại. Nên tạo vận đơn cho các đơn này.', 'More than the other two stages together. Create their shipments.'),
      }
    case 'carrier':
      return {
        view: 'shipping', icon: Coins, tone: 'warning', lead: t(`${row.name} làm phí mỗi vận đơn tăng nhiều nhất`, `${row.name} raised the fee per shipment most`),
        note: t('Xem thêm khối lượng hàng và nơi giao để biết nguyên nhân.', 'Look at weight and destination to find the cause.'),
      }
    case 'material':
      return {
        view: 'packaging', icon: Coins, tone: 'warning', lead: t(`${row.name} làm bao bì mỗi đơn tăng nhiều nhất`, `${row.name} raised packaging per order most`),
        note: t('Xem thêm loại hàng bán ra để biết nguyên nhân.', 'Look at the products sold to find the cause.'),
      }
  }
}

export function Highlights({ vi, model, help, ops, bars, summary, go }: ReportProps) {
  const rows = highlightsOf({
    late: summary.express.late, days: ops.backlog?.days ?? [],
    fee: model.compareFee ? model.feeRows : null, packaging: model.comparePackaging ? model.packagingRows : null,
  })
  const now = ops.backlog?.days.at(-1)
  const quiet = sumOf(bars, (bar) => bar.received) === 0 && !(now && now.toPack + now.toShip + now.delivering)
  return (
    <div className="rp-notes">
      <h2><Name vi={vi} help={help.highlights}>{vi ? 'Điểm đáng chú ý' : 'Worth noting'}</Name></h2>
      {rows.length === 0 ? <p>{quiet ? (vi ? 'Chưa có đơn nào trong các ngày này.' : 'No orders on these days yet.') : vi ? 'Không có đơn hỏa tốc trễ, không khâu nào trong kho đang dồn đơn.' : 'No late express orders, nothing piling up in the warehouse.'}</p> : (
        <ul data-count={rows.length}>
          {rows.map((row) => {
            const { view, lead, note, icon: Icon, tone } = highlightText(row, vi)
            return (
              <li key={row.kind}>
                <Button variant="ghost" onClick={() => go(view)}>
                  <Icon aria-hidden data-tone={tone} />
                  <span><b>{lead}</b><small>{note}</small><em>{vi ? 'Xem mục' : 'Open'} {viewName(view, vi)}<ArrowRight aria-hidden /></em></span>
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/* ——— Xử lý đơn ——— */

const STAGE_ENDS = [['Đặt hàng', 'Ordered'], ['Đóng xong', 'Packed'], ['Tạo vận đơn', 'Shipment created'], ['Khách nhận', 'Received']] as const

/** Ba chặng trên một trục đứng, đoạn dài theo thời gian thật. Màu trùng với thanh của khâu bên cạnh. */
function StageTimes({ vi, model, help }: Pick<ReportProps, 'vi' | 'model' | 'help'>) {
  const w = vi ? 0 : 1
  if (!model.stages.length) return <Empty text={vi ? 'Chưa có đơn nào giao xong trong các ngày này nên chưa tính được thời gian từng chặng.' : 'No orders were delivered on these days, so stage times are not available yet.'} />
  return (
    <ol className="rp-stages">
      {model.stages.map((stage, i) => (
        <li key={stage.key} data-stage={stage.key} style={{ flexGrow: Math.max(0.1, stage.hours.now ?? 0) }}>
          <em>{STAGE_ENDS[i]![w]}</em>
          <div>
            <p><Name vi={vi} help={help[stage.key]}>{STAGE_NAMES[stage.key][w]}</Name></p>
            <strong>{hoursText(vi)(stage.hours.now ?? 0)}</strong>
            <Delta vi={vi} figure={stage.hours} show={hoursText(vi)} good={-1} />
          </div>
        </li>
      ))}
      <li data-end aria-hidden><em>{STAGE_ENDS[3][w]}</em></li>
    </ol>
  )
}

export function HandlingSection(props: ReportProps) {
  const { vi, model, help, summary, ops, bars, backlog, today, barName, step, dates } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { express } = summary
  const hours = hoursText(vi)
  const rows: CompareRow[] = [
    { name: t('Đơn nhận', 'Orders received'), figure: model.flow.received, show: countText, good: 0 },
    { name: t('Đơn đóng xong', 'Orders packed'), figure: model.flow.packed, show: countText, good: 0 },
    { name: model.inOrders ? t('Đơn gửi đi', 'Orders shipped') : t('Vận đơn gửi đi', 'Shipments sent'), figure: model.flow.shipped, show: countText, good: 0 },
    { name: t('Đơn giao xong', 'Orders delivered'), figure: model.flow.delivered, show: countText, good: 0 },
    { name: t('Đơn bị hủy', 'Orders canceled'), figure: model.canceled, show: countText, good: -1 },
    { name: t('Đơn nhận đã giao xong', 'Received orders delivered'), help: help.finished, figure: model.finished, show: rateText, points: true },
    { name: t('Thời gian hoàn tất đơn', 'Time to complete an order'), help: help.lead, figure: model.lead, show: hours, good: -1 },
    ...model.stages.map((stage): CompareRow => ({ name: STAGE_NAMES[stage.key][vi ? 0 : 1], help: help[stage.key], figure: stage.hours, show: hours, good: -1 })),
    { name: t('Hỏa tốc đúng hẹn', 'Express on time'), help: help.express, figure: model.express, show: rateText, points: true },
  ]
  const stepName = step.charAt(0).toUpperCase() + step.slice(1)
  const left = new Map((backlog ?? []).map((point) => [point.date, point]))
  const waiting = (['toPack', 'toShip', 'delivering'] as const).map((stage) => ({
    name: BACKLOG_NAMES[stage][vi ? 0 : 1], numeric: true, by: (bar: FlowBar) => left.get(bar.date)?.[stage] ?? null, cell: (bar: FlowBar) => num(left.get(bar.date)?.[stage] ?? 0), total: '',
  }))
  const days = ops.backlog?.days ?? []
  return (
    <Section id="handling" vi={vi} tables={
      <FullTables vi={vi} section={viewName('handling', vi)} dates={dates} compare={<CompareTable vi={vi} rows={rows} {...dates} />} detail={
        <SortTable vi={vi} caption={t(`Theo ${step}`, `By ${step}`)} rows={bars} id={(bar) => bar.date}
          note={backlog ? t(`Chờ đóng, Chờ gửi, Đang giao là số đơn còn lại lúc hết ${step}, nên không cộng thành tổng.`, `To pack, to ship and delivering are the orders left at the end of each ${step}, so they have no total.`) : undefined} columns={[
          { name: stepName, by: (bar) => bar.date, cell: barName, total: t('Tổng', 'Total') },
          { name: t('Nhận đơn', 'Received'), numeric: true, by: (bar) => bar.received, cell: (bar) => num(bar.received), total: num(sumOf(bars, (bar) => bar.received)) },
          { name: t('Đóng xong', 'Packed'), numeric: true, by: (bar) => bar.packed, cell: (bar) => num(bar.packed), total: num(sumOf(bars, (bar) => bar.packed)) },
          ...(ops.shipping ? [{ name: model.inOrders ? t('Gửi đi', 'Shipped') : t('Vận đơn gửi đi', 'Shipments sent'), numeric: true, by: (bar: FlowBar) => bar.shipped, cell: (bar: FlowBar) => num(bar.shipped), total: num(sumOf(bars, (bar) => bar.shipped)) }] : []),
          { name: t('Giao xong', 'Delivered'), numeric: true, by: (bar) => bar.delivered, cell: (bar) => num(bar.delivered), total: num(sumOf(bars, (bar) => bar.delivered)) },
          ...(backlog ? waiting : []),
        ]} />
      } />
    }>
      <div className="rp-flow">
        <div>
          <h3><Name vi={vi} help={help.backlog}>{t('Đơn đang nằm ở khâu nào', 'Where orders are waiting')}</Name></h3>
          {backlog === null ? (
            <p className="rp-wait"><strong>{t('Biểu đồ chờ máy chủ cập nhật', 'The chart needs a server update')}</strong>{t('Các số khác trên trang vẫn đúng và dùng được bình thường.', 'Every other figure on this page still works.')}</p>
          ) : backlog.every((point) => point.toPack + point.toShip + point.delivering === 0) ? (
            <Empty text={t('Không còn đơn nào nằm chờ ở khâu nào trong các ngày này.', 'No orders were waiting at any stage on these days.')} />
          ) : <BacklogSimple vi={vi} days={days} today={today} />}
        </div>
        <div>
          <h3>{t('Thời gian từng chặng', 'Time per stage')}</h3>
          <StageTimes {...{ vi, model, help }} />
        </div>
      </div>
      <p className="rp-line" data-bad={express.late > 0 || undefined}>
        <Zap aria-hidden />
        <span><Name vi={vi} help={help.express}>{t('Hỏa tốc đúng hẹn', 'Express on time')}</Name></span>
        {express.total === 0 ? <span className="ov-muted">{t('Không có đơn hỏa tốc nào tới hạn trong các ngày này', 'No express orders were due on these days')}</span> : (
          <>
            <b>{model.express.now === null ? t('Chưa có kết quả', 'Not settled yet') : rateText(model.express.now)}</b>
            <Delta vi={vi} figure={model.express} show={rateText} points />
            {express.late > 0 ? <strong>{t(`${num(express.late)} đơn trễ`, `${num(express.late)} late`)}</strong> : null}
          </>
        )}
      </p>
    </Section>
  )
}

/* ——— Vận chuyển ——— */

export function ShippingSection({ vi, model, help, bars, barName, step, dates, summary }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { delivery } = summary
  const hours = hoursText(vi)
  if (delivery.shipmentsCreated + delivery.shipmentsDelivered + delivery.returnedToWarehouse === 0) {
    return <Section id="shipping" vi={vi}><Empty text={t('Chưa có vận đơn nào được tạo, giao xong hay quay về kho trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'No shipments were created, delivered or returned on these days. Pick a longer range.')} /></Section>
  }
  const none = t('Chưa có', 'None yet')
  const carriers = model.carriers ?? []
  const changes = model.compareFee ? topChanges(model.feeRows) : []
  const { shown, aside } = comparableCarriers(carriers)
  const sent = Math.max(1, sumOf(carriers, (row) => row.shipments))
  const fee = (row: CarrierWork): number | null => (row.shipments ? row.feeVnd / row.shipments : null)
  const first = (row: CarrierWork): number | null => (row.delivered ? row.firstAttempts / row.delivered : null)
  const nameOf = (row: CarrierWork): string => (row.code ? row.name : t('Không ghi hãng', 'No carrier'))
  const show = (value: number | null, text: (value: number) => string): ReactNode => (value === null ? <span className="ov-muted">{none}</span> : text(value))
  /** Phí của chính hãng đó so với khoảng trước. */
  const feeMove = (row: CarrierWork): ReactNode => {
    if (!model.compareFee) return null
    const old = model.oldCarriers?.find((item) => item.code === row.code)
    const before = old ? fee(old) : null
    return before === null ? <small className="ov-muted">{t('trước chưa gửi', 'not used before')}</small> : <small><Delta vi={vi} figure={{ now: fee(row), before }} show={vnd} good={-1} /></small>
  }
  /** Mức thay đổi của phí trung bình mọi hãng. */
  const moved = model.compareFee && model.feeEach.now !== null && model.feeEach.before !== null ? Math.round(model.feeEach.now) - Math.round(model.feeEach.before) : null
  const main = moved ? changes.find((row) => row.amount > 0 === moved > 0 && !isTrialCarrier(row.key)) : undefined
  const way = (up: boolean): string => (up ? t('tăng', 'raised') : t('giảm', 'cut'))
  const say = moved === null ? null : moved === 0 ? t('Phí mỗi vận đơn không đổi so với trước', 'The fee per shipment has not changed')
    : t(`Phí mỗi vận đơn ${way(moved > 0)} ${vnd(Math.abs(moved))}`, `The fee per shipment ${moved > 0 ? 'rose' : 'fell'} by ${vnd(Math.abs(moved))}`)
      + (main && shown.length > 1 ? t(`, ${main.name} làm ${way(moved > 0)} nhiều nhất`, `, ${main.name} ${way(moved > 0)} it most`) : '')
  // Hãng không còn gửi hàng vẫn có thể là hãng được nhắc ở câu đầu, nên phải nói ra.
  const quiet = [
    ...aside.map((row) => ({ key: row.code, name: row.name })),
    ...changes.filter((row) => !carriers.some((carrier) => (carrier.code || 'unnamed') === row.key)),
  ].filter((row) => row.key !== '' && row.key !== 'unnamed' && !isTrialCarrier(row.key))
  const rows: CompareRow[] = [
    { name: t('Vận đơn đã gửi', 'Shipments sent'), help: help.shipments, figure: model.shipments, show: countText, good: 0 },
    { name: t('Đơn đi trong vận đơn', 'Orders in shipments'), figure: model.ordersShipped, show: countText, good: 0 },
    { name: t('Vận đơn giao xong', 'Shipments delivered'), figure: model.delivered, show: countText, good: 0 },
    { name: t('Giao lần đầu', 'First attempt'), help: help.carrierFirstTry, figure: model.firstTry, show: rateText, points: true },
    { name: t('Thời gian giao', 'Delivery time'), help: help.carrierHours, figure: model.deliveryHours, show: hours, good: -1 },
    { name: t('Kiện quay về kho', 'Parcels back at the warehouse'), help: help.cameBack, figure: model.cameBack, show: countText, good: -1 },
    { name: t('Phí hãng thu', 'Carrier fees'), help: help.feeByDay, figure: model.fee, show: vnd, good: 0 },
    { name: t('Phí mỗi vận đơn', 'Fee per shipment'), help: help.feeEach, figure: model.feeEach, show: vnd, good: -1 },
  ]
  const dayFee = (bar: FlowBar): number | null => (bar.shipments ? bar.feeVnd / bar.shipments : null)
  return (
    <Section id="shipping" vi={vi} tables={
      <FullTables vi={vi} section={viewName('shipping', vi)} dates={dates} compare={<CompareTable vi={vi} rows={rows} {...dates} />} detail={
        <>
          {carriers.length ? (
            <SortTable vi={vi} caption={t('Theo hãng', 'By carrier')} rows={carriers} id={(row) => row.code} columns={[
              { name: t('Hãng', 'Carrier'), by: nameOf, cell: nameOf, total: t('Tất cả', 'All') },
              { name: t('Vận đơn', 'Shipments'), numeric: true, by: (row) => row.shipments, cell: (row) => num(row.shipments), total: num(sumOf(carriers, (row) => row.shipments)) },
              { name: t('Đã giao', 'Delivered'), numeric: true, by: (row) => row.delivered, cell: (row) => num(row.delivered), total: num(sumOf(carriers, (row) => row.delivered)) },
              { name: t('Giao lần đầu', 'First attempt'), help: help.carrierFirstTry, numeric: true, by: first, cell: (row) => show(first(row), rateText), total: model.firstTry.now === null ? none : rateText(model.firstTry.now) },
              { name: t('Tổng phí (₫)', 'Total fees (₫)'), numeric: true, by: (row) => row.feeVnd, cell: (row) => money(row.feeVnd), total: money(sumOf(carriers, (row) => row.feeVnd)) },
              { name: t('Phí mỗi vận đơn (₫)', 'Fee per shipment (₫)'), numeric: true, by: fee, cell: (row) => show(fee(row), money), total: model.feeEach.now === null ? none : money(model.feeEach.now) },
              { name: t('Thời gian giao', 'Delivery time'), help: help.carrierHours, numeric: true, by: (row) => row.avgDeliveryHours, cell: (row) => show(row.avgDeliveryHours, hours), total: delivery.avgDeliveryHours === null ? none : hours(delivery.avgDeliveryHours) },
            ]} />
          ) : null}
          {model.carriers ? (
            <SortTable vi={vi} caption={t(`Theo ${step}`, `By ${step}`)} rows={bars} id={(bar) => bar.date} columns={[
              { name: step.charAt(0).toUpperCase() + step.slice(1), by: (bar) => bar.date, cell: barName, total: t('Tổng', 'Total') },
              { name: t('Vận đơn đã gửi', 'Shipments sent'), numeric: true, by: (bar) => bar.shipments, cell: (bar) => num(bar.shipments), total: num(sumOf(bars, (bar) => bar.shipments)) },
              { name: t('Phí hãng thu (₫)', 'Carrier fees (₫)'), help: help.feeByDay, numeric: true, by: (bar) => bar.feeVnd, cell: (bar) => money(bar.feeVnd), total: money(sumOf(bars, (bar) => bar.feeVnd)) },
              { name: t('Phí mỗi vận đơn (₫)', 'Fee per shipment (₫)'), numeric: true, by: dayFee, cell: (bar) => show(dayFee(bar), money), total: model.feeEach.now === null ? none : money(model.feeEach.now) },
            ]} />
          ) : null}
        </>
      } />
    }>
      {model.carriers === null ? <Empty text={t('Phần so các hãng chờ máy chủ cập nhật.', 'The comparison by carrier needs a server update.')} /> : (
        <div className="rp-table rp-carriers">
          {say ? <p className="rp-say">{say}</p> : null}
          <p className="rp-phone-help">
            <span><Name vi={vi} help={help.carrierFirstTry}>{t('Giao lần đầu', 'First attempt')}</Name></span>
            <span><Name vi={vi} help={help.carrierHours}>{t('Thời gian giao', 'Delivery time')}</Name></span>
          </p>
          <Table stack={false} containerClassName="overflow-visible">
            <TableHeader>
              <TableRow>
                <TableHead>{t('Hãng', 'Carrier')}</TableHead>
                <TableHead numeric>{t('Vận đơn đã gửi', 'Shipments sent')}</TableHead>
                <TableHead numeric>{t('Phí mỗi vận đơn', 'Fee per shipment')}</TableHead>
                <TableHead numeric><Name vi={vi} help={help.carrierFirstTry}>{t('Giao lần đầu', 'First attempt')}</Name></TableHead>
                <TableHead numeric><Name vi={vi} help={help.carrierHours}>{t('Thời gian giao', 'Delivery time')}</Name></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row) => (
                <TableRow key={row.code}>
                  <TableCell>{nameOf(row)}</TableCell>
                  <TableCell numeric data-label={t('Vận đơn đã gửi', 'Shipments sent')}><span className="rp-sent"><i aria-hidden><b style={{ width: `${(row.shipments / sent) * 100}%` }} /></i>{num(row.shipments)}</span></TableCell>
                  <TableCell numeric data-label={t('Phí mỗi vận đơn', 'Fee per shipment')}>{show(fee(row), vnd)}{feeMove(row)}</TableCell>
                  <TableCell numeric data-label={t('Giao lần đầu', 'First attempt')}>{show(first(row), rateText)}</TableCell>
                  <TableCell numeric data-label={t('Thời gian giao', 'Delivery time')}>{show(row.avgDeliveryHours, hours)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {quiet.length ? <ul className="rp-quiet">{quiet.map((row) => <li key={row.key}>{row.name}: {t('không gửi vận đơn mới', 'no new shipments')}</li>)}</ul> : null}
        </div>
      )}
      <p className="rp-line">
        <Undo2 aria-hidden />
        <span><Name vi={vi} help={help.cameBack}>{t('Kiện quay về kho', 'Parcels back at the warehouse')}</Name></span>
        <b>{num(delivery.returnedToWarehouse)}</b>
        <Delta vi={vi} figure={model.cameBack} show={num} good={-1} />
      </p>
    </Section>
  )
}

/* ——— Bao bì ——— */

type Material = Operations['materials'][number]

function CategoryBlock({ vi, help, category, canOpen, grow }: Pick<ReportProps, 'vi' | 'help' | 'category' | 'canOpen'> & { grow: boolean }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { rows, load, oneStore } = category
  const most = Math.max(1, ...rows.map((row) => row.avgPerOrderVnd ?? 0))
  const sorted = [...rows].sort((a, b) => (b.avgPerOrderVnd ?? 0) - (a.avgPerOrderVnd ?? 0))
  return (
    <Block grow={grow} title={<Name vi={vi} help={help.category}>{t('Bao bì theo loại hàng', 'Packaging by product type')}</Name>}
      aside={canOpen('/app/packaging-costs') ? <Link to="/app/packaging-costs" className="ov-link">{t('Theo từng SKU', 'By SKU')}</Link> : null}>
      {oneStore ? <Empty text={t('Số này chỉ có khi xem tất cả sàn.', 'Only available for all platforms together.')} />
        : load && !load.data ? <LoadBlock vi={vi} loading={load.loading} retry={load.retry} rows={4} detail={load.error} title={t('Chưa tải được bao bì theo loại hàng', 'Could not load packaging by product type')} />
          : rows.length === 0 ? <Empty text={t('Chưa có kiện nào ghi được loại hàng.', 'No parcels with a product type yet.')} /> : (
            <ul className="rp-types">
              {sorted.map((row) => (
                <li key={row.category}>
                  <span>{categoryLabel(row.category, vi)}</span>
                  <i aria-hidden><b style={{ width: `${((row.avgPerOrderVnd ?? 0) / most) * 100}%` }} /></i>
                  <b>{row.avgPerOrderVnd === null ? <span className="ov-muted">{t('Chưa có', 'None yet')}</span> : vnd(row.avgPerOrderVnd)}</b>
                </li>
              ))}
            </ul>
          )}
    </Block>
  )
}

/** Các vật liệu làm bao bì mỗi đơn thay đổi nhiều nhất. Mức đổi thường chỉ vài đồng nên ghi số, không vẽ thanh kẻo trông nghiêm trọng hơn thật. */
function ChangeRows({ rows }: { rows: readonly Contribution[] }) {
  return (
    <ul className="rp-changes" data-count={rows.length}>
      {rows.map((row) => <li key={row.key}><b data-way={row.amount > 0 ? 'more' : 'less'}>{signed(row.amount)} ₫</b><span>{row.name}</span></li>)}
    </ul>
  )
}

/** Số dòng mỗi trang: chọn số làm hai cột cao gần bằng nhau nhất. */
const MATERIAL_ROWS = [6, 7, 8, 9, 5]

export function PackagingSection(props: ReportProps) {
  const { vi, model, help, ops, bars, barName, step, dates, canOpen, scope, category } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const sum = model.materials
  const none = t('Chưa có', 'None yet')
  if (ops.materials.length === 0) return <Section id="packaging" vi={vi}><Empty text={t('Chưa đóng kiện nào trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'No parcels packed on these days. Pick a longer range.')} /></Section>
  const kinds: Record<Material['kind'], string> = { box: t('Thùng', 'Box'), mailer: t('Túi niêm phong', 'Mailer'), cushioning: t('Vật tư chèn', 'Filler'), bag: t('Túi zip', 'Zip bag') }
  const priced = [...ops.materials].sort((a, b) => (b.costVnd ?? 0) - (a.costVnd ?? 0))
  const most = Math.max(1, ...ops.materials.map((row) => row.costVnd ?? 0))
  const unpriced = ops.materials.some((row) => row.costVnd === null)
  const link = canOpen('/app/packaging-materials') ? '/app/packaging-materials' : null
  const count = (key: 'used' | 'fresh' | 'reused', name: string) => ({ name, numeric: true, by: (row: Material) => (row.used === 0 ? null : row[key]), cell: (row: Material) => (row.used === 0 ? none : num(row[key])), total: num(sum[key]) })
  const rows: CompareRow[] = [
    { name: t('Tiền bao bì', 'Packaging cost'), help: help.packagingByDay, figure: model.packaging, show: vnd, good: 0 },
    { name: t('Đơn đã đóng', 'Orders packed'), figure: model.ordersPacked, show: countText, good: 0 },
    { name: t('Bao bì mỗi đơn', 'Packaging per order'), help: help.packagingEach, figure: model.packagingEach, show: vnd, good: -1 },
    { name: t('Tái sử dụng', 'Reused'), help: help.reuse, figure: model.reuse, show: rateText, points: true },
    { name: t('Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'), help: help.saved, figure: { now: sum.savedVnd, before: model.oldMaterials?.savedVnd ?? null }, show: vnd },
  ]
  const changes = model.comparePackaging ? topChanges(model.packagingRows) : []
  const share = (row: Material, part: number): string => `${((row.costVnd ?? 0) / most) * part * 100}%`
  const types = category.rows.length ? category.rows.length * 2.4 + 2.2 : 5
  const { size, sides } = MATERIAL_ROWS.map((rows) => {
    const list = Math.min(rows, priced.length) * 3.3 + 4.6 + (priced.length > rows ? 2.6 : 0) + (unpriced ? 2.5 : 0)
    return { size: rows, sides: balance(list, types, changes.length ? [{ key: 'changes', height: 6.8 }] : [], bars.length > 1 ? { key: 'chart', height: 11.5, most: 17 } : null) }
  }).reduce((best, item) => (item.sides.cost < best.sides.cost - 0.5 ? item : best))
  const loose = (key: string): ReactNode => key === 'changes' ? (
    <Block key={key} title={<Name vi={vi} help={help.packagingChange}>{t('Vì sao bao bì thay đổi', 'Why packaging changed')}</Name>} aside={<span className="ov-muted">{t(changes.length > 1 ? `${changes.length} mức lớn nhất, mỗi đơn` : 'mỗi đơn', changes.length > 1 ? `${changes.length} largest, per order` : 'per order')}</span>}><ChangeRows rows={changes} /></Block>
  ) : (
    <Block key={key} grow title={<Name vi={vi} help={help.packagingByDay}>{t(`Tiền bao bì theo ${step}`, `Packaging cost by ${step}`)}</Name>} aside={<span className="ov-muted">{moneyUnit(bars, (bar) => bar.packagingVnd, vi)}</span>}>
      <MoneyColumns vi={vi} bars={bars} read={(bar) => bar.packagingVnd} lines={(bar) => [vnd(bar.packagingVnd), t(`${num(bar.packed)} đơn đã đóng`, `${num(bar.packed)} orders packed`)]} name={barName} label={t(`Tiền bao bì theo ${step}`, `Packaging cost by ${step}`)} />
    </Block>
  )
  return (
    <Section id="packaging" vi={vi} tables={
      <FullTables vi={vi} section={viewName('packaging', vi)} dates={dates} compare={<CompareTable vi={vi} rows={rows} {...dates} />} detail={
        <>
          <SortTable vi={vi} caption={t('Theo vật liệu', 'By material')} rows={ops.materials} id={(row) => row.code || row.name} columns={[
            { name: t('Vật liệu', 'Material'), by: (row) => row.name, cell: (row) => <>{row.name}{row.code ? <small>{row.code}</small> : null}</>, total: t('Tổng', 'Total') },
            { name: t('Loại', 'Kind'), by: (row) => kinds[row.kind], cell: (row) => kinds[row.kind], total: '' },
            count('used', t('Đã dùng', 'Used')), count('fresh', t('Mới', 'New')), count('reused', t('Tái sử dụng', 'Reused')),
            { name: t('Thành tiền (₫)', 'Cost (₫)'), numeric: true, by: (row) => row.costVnd, cell: (row) => (row.costVnd === null ? t('Chưa tính', 'Not priced') : money(row.costVnd)), total: money(sum.costVnd) },
            { name: t('Tiết kiệm (₫)', 'Saved (₫)'), help: help.saved, numeric: true, by: (row) => row.savedVnd, cell: (row) => money(row.savedVnd), total: money(sum.savedVnd) },
          ]} />
          {category.rows.length ? (
            <SortTable vi={vi} caption={t('Theo loại hàng', 'By product type')} rows={category.rows} id={(row) => row.category} columns={[
              { name: t('Loại hàng', 'Product type'), by: (row) => categoryLabel(row.category, vi), cell: (row) => categoryLabel(row.category, vi) },
              { name: t('Đơn', 'Orders'), numeric: true, by: (row) => row.orders, cell: (row) => num(row.orders) },
              { name: t('Bao bì mỗi đơn (₫)', 'Per order (₫)'), help: help.category, numeric: true, by: (row) => row.avgPerOrderVnd, cell: (row) => (row.avgPerOrderVnd === null ? none : money(row.avgPerOrderVnd)) },
            ]} />
          ) : null}
        </>
      } />
    }>
      <div className="rp-two">
        <div>
          <Block grow={!sides.left.includes('chart')} title={<Name vi={vi} help={help.materials}>{t('Vật liệu tốn tiền nhất', 'Costliest materials')}</Name>} aside={link ? <Link to={link} className="ov-link">{t('Vật liệu đóng gói', 'Packaging materials')}</Link> : null}>
            <Paged key={scope} vi={vi} rows={priced} size={size} name={t('Vật liệu tốn tiền nhất', 'Costliest materials')} className="rp-materials"
              head={
                <p className="rp-legend">
                  <span><i data-tone="fresh" aria-hidden />{t('Mới', 'New')}</span>
                  <span><i data-tone="reused" aria-hidden />{t('Tái sử dụng', 'Reused')}</span>
                  <span className="rp-aside"><span><Name vi={vi} help={help.reuse}>{t('Tỷ lệ tái sử dụng', 'Reuse rate')}</Name></span> <b>{model.reuse.now === null ? none : rateText(model.reuse.now)}</b> <Delta vi={vi} figure={model.reuse} show={rateText} points /></span>
                </p>
              }
              item={(row) => (
                <li key={row.code || row.name}>
                  <span>{row.name}</span>
                  <i aria-hidden><b data-tone="fresh" style={{ width: share(row, row.used ? row.fresh / row.used : 1) }} /><b data-tone="reused" style={{ width: share(row, row.used ? row.reused / row.used : 0) }} /></i>
                  <b>{row.costVnd === null ? <span className="ov-muted">{t('Chưa tính', 'Not priced')}</span> : vnd(row.costVnd)}</b>
                </li>
              )} />
            {unpriced ? <p className="ov-note">{t('Chưa tính: túi zip của các kiện đóng trước khi hệ thống ghi giá túi, nên tiền bao bì thật cao hơn một chút.', 'Not priced: zip bags of parcels packed before bag prices were recorded, so the real cost is slightly higher.')}</p> : null}
          </Block>
          {sides.left.map(loose)}
        </div>
        <div>
          <CategoryBlock {...props} grow={!sides.right.includes('chart')} />
          {sides.right.map(loose)}
        </div>
      </div>
    </Section>
  )
}

/* ——— Kho ——— */

type Staff = Operations['staff'][number]

/** Mỗi người so với mức chung: vạch đứng là mức trung bình của kho. Số món, số ngày chỉ hiện khi rê hoặc chạm vào một người. */
function StaffList({ vi, model, help, named, scope, size }: Pick<ReportProps, 'vi' | 'model' | 'help' | 'scope'> & { named: Staff[]; size: number }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const [seen, setSeen] = useState<string | null>(null)
  const columns = [
    { key: 'pick', name: t('Món lấy mỗi ngày làm', 'Units per working day'), help: help.unitsEach, average: model.unitsEach.now, of: (row: Staff) => each(row.units, row.pickDays), none: t('Không lấy hàng', 'Did not pick') },
    { key: 'pack', name: t('Kiện đóng mỗi ngày làm', 'Parcels per working day'), help: help.parcelsEach, average: model.parcelsEach.now, of: (row: Staff) => each(row.parcels, row.packDays), none: t('Không đóng gói', 'Did not pack') },
  ]
  const most = columns.map((column) => Math.max(0.1, (column.average ?? 0) * 1.25, ...named.map((row) => column.of(row) ?? 0)))
  const person = named.find((row) => row.id === seen)
  const told = person ? [
    person.pickDays ? t(`${num(person.units)} món trong ${num(person.pickDays)} ngày`, `${num(person.units)} units in ${num(person.pickDays)} days`) : '',
    person.packDays ? t(`${num(person.parcels)} kiện trong ${num(person.packDays)} ngày`, `${num(person.parcels)} parcels in ${num(person.packDays)} days`) : '',
  ].filter(Boolean).join(', ') : ''
  return (
    <Paged key={scope} vi={vi} rows={named} size={size} name={t('Từng nhân viên', 'Staff')} className="rp-staff"
      head={<p className="rp-staff-head"><span aria-hidden />{columns.map((column) => <span key={column.key}><Name vi={vi} help={column.help}>{column.name}</Name></span>)}</p>}
      foot={<p className="rp-told" aria-live="polite">{person ? <><b>{staffName(person, vi)}</b>: {told || t('chưa làm ngày nào', 'no working days')}</> : t('Vạch đứng là mức chung của kho. Bấm vào một người để xem số món, số ngày.', 'The upright mark is the warehouse average. Point at or touch a person for units and days.')}</p>}
      item={(row) => (
        <li key={row.id}>
          <Button variant="ghost" data-on={seen === row.id || undefined} onMouseEnter={() => setSeen(row.id)} onFocus={() => setSeen(row.id)} onClick={() => setSeen(row.id)}>
            <span>{staffName(row, vi)}</span>
            {columns.map((column, i) => {
              const value = column.of(row)
              return value === null ? <span key={column.key} className="ov-muted">{column.none}</span> : (
                <span key={column.key} className="rp-meter">
                  <b>{num(value, 1)}</b>
                  <i data-tone={column.key} aria-hidden><b style={{ width: `${(value / most[i]!) * 100}%` }} />{column.average === null ? null : <em style={{ left: `${(column.average / most[i]!) * 100}%` }} />}</i>
                </span>
              )
            })}
          </Button>
        </li>
      )} />
  )
}

export function WarehouseSection({ vi, model, help, ops, dates, scope }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { packing, staff, issues } = ops
  const none = t('Chưa có', 'None yet')
  const show = (value: number | null, text: (value: number) => string): string => (value === null ? none : text(value))
  const oneDecimal = (value: number): string => num(value, 1)
  if (staff.length === 0 && packing.parcels === 0 && packing.plans === 0 && issueCount(issues) === 0) {
    return <Section id="warehouse" vi={vi}><Empty text={t('Chưa ai lấy hàng hay đóng gói trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'Nobody picked or packed on these days. Pick a longer range.')} /></Section>
  }
  const week = parcelsByWeekday(ops.trend)
  const busiest = Math.max(0, ...(week ?? []).map((day) => day.average))
  const day = perWorkDay(staff)
  const named = staff.filter((row) => row.id)
  const rows: CompareRow[] = [
    { name: t('Món đã lấy', 'Units picked'), figure: model.units, show: countText, good: 0 },
    { name: t('Món lấy mỗi ngày làm', 'Units per working day'), help: help.unitsEach, figure: model.unitsEach, show: oneDecimal },
    { name: t('Kiện đã đóng', 'Parcels packed'), figure: model.parcels, show: countText, good: 0 },
    { name: t('Kiện đóng mỗi ngày làm', 'Parcels per working day'), help: help.parcelsEach, figure: model.parcelsEach, show: oneDecimal },
    { name: t('Làm theo gợi ý đóng gói', 'Packing suggestions followed'), help: help.followed, figure: model.followed, show: rateText, points: true },
    { name: t('Sự cố trên 100 kiện', 'Issues per 100 parcels'), help: help.issues, figure: model.issues, show: oneDecimal, good: -1 },
    { name: t('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'), help: help.scan, figure: model.scan, show: rateText, points: true },
    { name: t('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'), help: help.photo, figure: model.photo, show: rateText, points: true },
  ]
  const size = week ? 8 : 5
  const list = named.length ? Math.min(size, named.length) * 2.7 + 6.6 : 5
  const sides = balance(list, 14.5, [{ key: 'followed', height: 7.6 }], week ? { key: 'week', height: 10.5, most: 17 } : null)
  const loose = (key: string): ReactNode => key === 'week' ? (
    <Block key={key} grow title={<Name vi={vi} help={help.weekday}>{t('Kho bận vào thứ mấy', 'Busiest weekdays')}</Name>} aside={<span className="ov-muted">{t('kiện mỗi ngày', 'parcels a day')}</span>}>
      <ol className="rp-week">
        {week!.map((item) => (
          <li key={item.date} data-top={item.average === busiest || undefined}>
            <span><b>{num(item.average, 1)}</b><i style={{ height: `${busiest ? (item.average / busiest) * 100 : 0}%` }} aria-hidden /></span><small>{weekday(item.date, vi, true)}</small>
          </li>
        ))}
      </ol>
    </Block>
  ) : (
    <Block key={key} title={<Name vi={vi} help={help.followed}>{t('Làm theo gợi ý đóng gói', 'Packing suggestions followed')}</Name>}
      aside={<span className="rp-aside"><b>{show(model.followed.now, rateText)}</b> <Delta vi={vi} figure={model.followed} show={rateText} points /></span>}>
      {packing.plans ? <Split parts={[['good', t('Làm theo', 'Followed'), packing.followed], ['soft', t('Đã chỉnh', 'Adjusted'), packing.adjusted], ['rest', t('Từ chối', 'Rejected'), packing.rejected]]} /> : <Empty text={t('Chưa lập kế hoạch đóng gói nào trong các ngày này.', 'No packing plans were made on these days.')} />}
      {packing.suggestions.map((text) => <p key={text} className="ov-note">{text}</p>)}
    </Block>
  )
  return (
    <Section id="warehouse" vi={vi} tables={
      <FullTables vi={vi} section={viewName('warehouse', vi)} dates={dates} compare={<CompareTable vi={vi} rows={rows} {...dates} />} detail={staff.length ? (
        <SortTable vi={vi} caption={t('Theo nhân viên', 'By staff member')} rows={staff} id={(row) => row.id || 'unknown'} columns={[
          { name: t('Nhân viên', 'Staff'), by: (row) => staffName(row, vi), cell: (row) => staffName(row, vi), total: t('Tất cả nhân viên', 'All staff') },
          { name: t('Món đã lấy', 'Units picked'), numeric: true, by: (row) => row.units, cell: (row) => num(row.units), total: num(model.units.now ?? 0) },
          { name: t('Món mỗi ngày làm', 'Units per working day'), help: help.unitsEach, numeric: true, by: (row) => each(row.units, row.pickDays), cell: (row: Staff) => show(each(row.units, row.pickDays), oneDecimal), total: show(day.units, oneDecimal) },
          { name: t('Nhóm đã đóng', 'Groups packed'), numeric: true, by: (row) => row.packGroups, cell: (row) => num(row.packGroups), total: num(packing.groups) },
          { name: t('Kiện đã đóng', 'Parcels packed'), numeric: true, by: (row) => row.parcels, cell: (row) => num(row.parcels), total: num(packing.parcels) },
          { name: t('Kiện mỗi ngày làm', 'Parcels per working day'), help: help.parcelsEach, numeric: true, by: (row) => each(row.parcels, row.packDays), cell: (row: Staff) => show(each(row.parcels, row.packDays), oneDecimal), total: show(day.parcels, oneDecimal) },
        ]} />
      ) : <Empty text={t('Chưa ghi được ai làm trong các ngày này.', 'No named staff on these days.')} />} />
    }>
      <div className="rp-two">
        <div>
          <Block grow={!sides.left.includes('week')} title={<Name vi={vi} help={help.average}>{t('Từng nhân viên so với mức chung', 'Each person against the average')}</Name>}>
            {named.length ? <StaffList {...{ vi, model, help, named, scope, size }} /> : <Empty text={t('Chưa ghi được ai làm trong các ngày này.', 'No named staff on these days.')} />}
          </Block>
          {sides.left.map(loose)}
        </div>
        <div>
          {sides.right.map(loose)}
          <Block grow={!sides.right.includes('week')} title={t('Chất lượng đóng gói', 'Packing quality')}>
            <Facts vi={vi} rows={[
              { name: t('Sự cố trên 100 kiện', 'Issues per 100 parcels'), help: help.issues, value: show(model.issues.now, oneDecimal), delta: <Delta vi={vi} figure={model.issues} show={oneDecimal} good={-1} /> },
              { name: t('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'), help: help.scan, value: show(model.scan.now, rateText), delta: <Delta vi={vi} figure={model.scan} show={rateText} points /> },
              { name: t('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'), help: help.photo, value: show(model.photo.now, rateText), delta: <Delta vi={vi} figure={model.photo} show={rateText} points /> },
            ]} />
          </Block>
        </div>
      </div>
    </Section>
  )
}
