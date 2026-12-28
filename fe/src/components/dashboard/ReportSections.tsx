import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { DashboardSummary, OrdersByDay } from '../../api/dashboard.api'
import type { CarrierWork, CategoryCost, Operations } from '../../api/operations.api'
import type { PackingReport } from '../../types/packing-plan'
import type { Loaded } from '../../hooks/useLoad'
import { perWorkDay, staffName } from '../../lib/operations'
import type { ReportModel } from '../../lib/report-model'
import { highlightsOf, issueCount, parcelsByWeekday, sumOf, type Contribution, type FlowBar, type Highlight } from '../../lib/report-operations'
import { categoryLabel } from '../packing/product-models'
import { Button } from '../ui/Button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import type { ReportHelp } from './report-help'
import { FlowChart, MoneyColumns, PartBars } from './ReportCharts'
import { Block, CompareTable, Delta, Facts, FullTables, Name, SortTable, Split, type CompareRow } from './ReportParts'
import { moneyUnit, REPORT_VIEWS, sectionId, STAGE_NAMES, type ReportView } from './report-views'
import { LoadBlock } from './LoadBlock'
import { Empty } from './OperationBlocks'
import { minutes, money, num, percent, vnd, weekday } from './overview-format'

export type ReportProps = {
  vi: boolean
  model: ReportModel
  help: ReportHelp
  orders: OrdersByDay
  summary: DashboardSummary
  ops: Operations
  bars: FlowBar[]
  /** Tên một cột của biểu đồ theo ngày, tuần hoặc tháng. */
  barName: (bar: FlowBar) => string
  /** "ngày", "tuần" hoặc "tháng". */
  step: string
  /** Khoảng ngày đang xem và khoảng trước, đã viết thành chữ; `before` null khi không so. */
  dates: { now: string; before: string | null }
  /** Có `load` là lấy theo cách cũ: phải tải riêng và chỉ có khi xem tất cả sàn. */
  category: { rows: CategoryCost[]; load?: Loaded<PackingReport>; oneStore?: boolean }
  canOpen: (path: string) => boolean
  go: (view: ReportView) => void
}

const hoursText = (vi: boolean) => (value: number): string => `${num(value, 1)} ${vi ? 'giờ' : 'h'}`
const rateText = (value: number): string => `${num(value * 100, 1)}%`
const countText = (value: number): string => num(value)

function Section({ id, vi, line, children }: { id: ReportView; vi: boolean; line: string; children: ReactNode }) {
  const { icon: Icon, ...view } = REPORT_VIEWS.find((item) => item.id === id)!
  return (
    <section id={sectionId(id)} className="ov-card rp-section" aria-labelledby={`${sectionId(id)}-ten`} data-view={id}>
      <header>
        <h2 id={`${sectionId(id)}-ten`}><Icon aria-hidden />{vi ? view.vi : view.en}</h2>
        <p>{line}</p>
      </header>
      {children}
    </section>
  )
}

/* ——— Đầu trang ——— */

/** Năm số tóm tắt cả 4 mục; bấm số để tới mục có số đó. */
export function KeyFigures({ vi, model, help, go }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const figures = [
    { view: 'handling', name: t('Từ lúc đặt đến lúc giao', 'From order to delivery'), help: help.lead, figure: model.lead, show: hoursText(vi), good: -1 },
    { view: 'shipping', name: t('Giao được ngay lần đầu', 'Delivered on first attempt'), help: help.firstTry, figure: model.firstTry, show: rateText, good: 1, points: true },
    { view: 'shipping', name: t('Phí mỗi vận đơn', 'Fee per shipment'), help: help.feeEach, figure: model.feeEach, show: vnd, good: -1 },
    { view: 'packaging', name: t('Bao bì mỗi đơn đã đóng', 'Packaging per order packed'), help: help.packagingEach, figure: model.packagingEach, show: vnd, good: -1 },
    { view: 'warehouse', name: t('Kiện mỗi người mỗi ngày', 'Parcels per person per day'), help: help.parcelsEach, figure: model.parcelsEach, show: (v: number) => num(v, 1), good: 1 },
  ] as const
  return (
    <section className="ov-card rp-key" aria-label={t('Tóm tắt 4 mục', 'Summary of the 4 sections')}>
      {figures.map((item) => (
        <div key={item.name}>
          <p><Name vi={vi} help={item.help}>{item.name}</Name></p>
          <Button variant="ghost" onClick={() => go(item.view)} aria-label={`${item.name}: ${item.figure.now === null ? t('chưa có', 'none yet') : item.show(item.figure.now)}. ${t('Tới mục', 'Go to')} ${REPORT_VIEWS.find((view) => view.id === item.view)![vi ? 'vi' : 'en']}`}>
            <strong>{item.figure.now === null ? t('Chưa có', 'None yet') : item.show(item.figure.now)}</strong>
          </Button>
          <Delta vi={vi} figure={item.figure} show={item.show} good={item.good} points={'points' in item} />
        </div>
      ))}
    </section>
  )
}

function highlightText(row: Highlight, vi: boolean, late: number | null): { view: ReportView; lead: string; rest: string; note: string; bad?: boolean } {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const hours = hoursText(vi)
  switch (row.kind) {
    case 'slowest':
      return {
        view: 'handling', lead: t(`${STAGE_NAMES[row.stage][0]} chiếm ${percent(row.hours, row.total)} thời gian`, `${STAGE_NAMES[row.stage][1]} takes ${percent(row.hours, row.total)} of the time`),
        rest: t(', lâu nhất trong 3 chặng', ', the longest of 3 stages'), note: t(`${hours(row.hours)} trong ${hours(row.total)}`, `${hours(row.hours)} of ${hours(row.total)}`),
      }
    case 'carrier': {
      const [dear, cheap] = [row.dear, row.cheap].map((x) => vnd(x.feeVnd / x.shipments))
      return {
        view: 'shipping', lead: t(`Phí ${row.dear.name} gấp ${num(row.times, 1)} lần ${row.cheap.name}`, `${row.dear.name} costs ${num(row.times, 1)} times ${row.cheap.name}`),
        rest: row.hoursFaster === null ? '' : t(`, giao nhanh hơn ${num(row.hoursFaster)} giờ`, `, delivers ${num(row.hoursFaster)} h sooner`),
        note: t(`${dear} và ${cheap} mỗi vận đơn`, `${dear} and ${cheap} per shipment`),
      }
    }
    case 'material':
      return {
        view: 'packaging', lead: row.name, rest: t(`làm bao bì mỗi đơn tăng ${vnd(row.amount)}`, `added ${vnd(row.amount)} to packaging per order`),
        note: t(`Tăng nhiều nhất trong ${num(row.of)} vật liệu`, `The largest rise of ${num(row.of)} materials`), bad: true,
      }
    case 'materialShare':
      return {
        view: 'packaging', lead: t(`${row.name} chiếm ${percent(row.costVnd, row.totalVnd)} tiền bao bì`, `${row.name} is ${percent(row.costVnd, row.totalVnd)} of packaging`),
        rest: t(', nhiều nhất trong các vật liệu', ', the most of all materials'), note: t(`${vnd(row.costVnd)} trong ${vnd(row.totalVnd)}`, `${vnd(row.costVnd)} of ${vnd(row.totalVnd)}`),
      }
    case 'late':
      return {
        view: 'handling', lead: t(`${num(row.late)} đơn hỏa tốc trễ hẹn`, `${num(row.late)} express ${row.late === 1 ? 'order was' : 'orders were'} late`), rest: t(`trên ${num(row.total)} đơn hỏa tốc`, `of ${num(row.total)} express orders`),
        note: `${t('Đúng hẹn', 'On time')} ${percent(row.settled - row.late, row.settled)}${late === null ? '' : t(`, khoảng trước ${rateText(late)}`, `, ${rateText(late)} before`)}`, bad: true,
      }
    case 'weekday': {
      const [busy, quiet] = [row.busy, row.quiet].map((x) => weekday(x.date, vi, false))
      return {
        view: 'warehouse', lead: t(`${busy} kho đóng nhiều nhất`, `${busy} is the busiest packing day`), rest: t(`, gấp ${num(row.busy.average / row.quiet.average, 1)} lần ${quiet}`, `, ${num(row.busy.average / row.quiet.average, 1)} times ${quiet}`),
        note: t(`Trung bình ${num(row.busy.average, 1)} và ${num(row.quiet.average, 1)} kiện`, `${num(row.busy.average, 1)} and ${num(row.quiet.average, 1)} parcels on average`),
      }
    }
  }
}

export function Highlights({ vi, model, help, ops, summary, go }: ReportProps) {
  const rows = highlightsOf({
    stages: model.stages.length ? model.stages.map((stage) => ({ key: stage.key, hours: stage.hours.now ?? 0 })) : null,
    ops, packaging: model.comparePackaging ? model.packagingRows : null, express: summary.express,
  })
  return (
    <section className="ov-card rp-notes">
      <h2><Name vi={vi} help={help.highlights}>{vi ? 'Điểm đáng chú ý' : 'Worth noting'}</Name></h2>
      {rows.length === 0 ? <Empty text={vi ? 'Chưa đủ số để rút ra điểm nào. Chọn khoảng ngày dài hơn.' : 'Not enough figures yet. Pick a longer range.'} /> : (
        <ul>
          {rows.map((row) => {
            const text = highlightText(row, vi, model.express.before)
            return (
              <li key={row.kind}>
                <Button variant="ghost" onClick={() => go(text.view)}>
                  <span><b>{text.lead}</b>{text.rest ? <em data-bad={text.bad}>{text.rest.startsWith(',') ? '' : ' '}{text.rest.replaceAll(' ₫', '\u00a0₫')}</em> : null}<small>{text.note}</small></span>
                  <ChevronRight aria-hidden />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Tỷ lệ vận đơn từng hãng, khoảng trước đặt trên để so bằng mắt. */
function CarrierShare({ vi, model, help, dates }: Pick<ReportProps, 'vi' | 'model' | 'help' | 'dates'>) {
  const carriers = model.carriers ?? []
  if (carriers.length < 2) return null
  const rows: [string, CarrierWork[]][] = [...(model.compareFee && dates.before ? [[dates.before, model.oldCarriers ?? []] as [string, CarrierWork[]]] : []), [dates.now, carriers]]
  return (
    <div className="rp-share">
      <h4><Name vi={vi} help={help.share}>{vi ? 'Tỷ lệ vận đơn từng hãng' : 'Share of shipments by carrier'}</Name></h4>
      {rows.map(([when, list]) => {
        const total = sumOf(list, (row) => row.shipments)
        const parts = carriers.map((carrier) => list.find((row) => row.code === carrier.code)?.shipments ?? 0)
        return (
          <div key={when}>
            <span>{when}</span>
            <div aria-hidden>{parts.map((value, i) => (value ? <i key={carriers[i]!.code} data-at={i % 4} style={{ flex: value }} /> : null))}</div>
            <p>{carriers.map((carrier, i) => <span key={carrier.code}><i data-at={i % 4} aria-hidden />{carrier.name || (vi ? 'Không ghi hãng' : 'No carrier')} <b>{percent(parts[i]!, total)}</b></span>)}</p>
          </div>
        )
      })}
    </div>
  )
}

export function CostParts(props: ReportProps) {
  const { vi, model, help } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const why = model.compareFee || model.comparePackaging
  const shipmentsOfRow = (row: Contribution): string | null => {
    const carrier = model.carriers?.find((item) => (item.code || 'unnamed') === row.key)
    return carrier ? t(`${num(carrier.shipments)} vận đơn`, `${num(carrier.shipments)} shipments`) : null
  }
  const none = t('Chưa có', 'None yet')
  return (
    <section className="ov-card rp-why">
      <h2><Name vi={vi} help={why ? help.why : help.what}>{why ? t('Chi phí mỗi đơn thay đổi vì đâu', 'What changed the cost per order') : t('Chi phí mỗi đơn gồm những gì', 'What the cost per order is made of')}</Name></h2>
      <div>
        <div>
          <h3><Name vi={vi} help={help.feeEach}>{t('Phí mỗi vận đơn', 'Fee per shipment')}</Name></h3>
          <p className="rp-large"><strong>{model.feeEach.now === null ? none : vnd(model.feeEach.now)}</strong><Delta vi={vi} figure={model.feeEach} show={vnd} good={-1} /></p>
          {model.carriers === null ? <Empty text={t('Phần tách theo hãng chờ máy chủ cập nhật.', 'The split by carrier needs a server update.')} />
            : model.feeRows.length ? <PartBars vi={vi} rows={model.feeRows} compared={model.compareFee} note={shipmentsOfRow} />
              : <Empty text={t('Chưa gửi vận đơn nào trong các ngày này.', 'No shipments on these days.')} />}
          <CarrierShare {...props} />
        </div>
        <div>
          <h3><Name vi={vi} help={help.packagingEach}>{t('Bao bì mỗi đơn đã đóng', 'Packaging per order packed')}</Name></h3>
          <p className="rp-large"><strong>{model.packagingEach.now === null ? none : vnd(model.packagingEach.now)}</strong><Delta vi={vi} figure={model.packagingEach} show={vnd} good={-1} /></p>
          {model.packagingRows.length ? <PartBars vi={vi} rows={model.packagingRows} compared={model.comparePackaging} /> : <Empty text={t('Chưa đóng đơn nào trong các ngày này.', 'No orders packed on these days.')} />}
        </div>
      </div>
    </section>
  )
}

/* ——— Bốn mục ——— */

export function HandlingSection(props: ReportProps) {
  const { vi, model, help, orders, summary, ops, bars, barName, step, dates } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { express } = summary
  const hours = hoursText(vi)
  const drawn = bars.length > 1
  const rows: CompareRow[] = [
    { name: t('Đơn nhận', 'Orders received'), figure: model.flow.received, show: countText, good: 0 },
    { name: t('Đơn đóng xong', 'Orders packed'), figure: model.flow.packed, show: countText, good: 0 },
    { name: model.inOrders ? t('Đơn gửi đi', 'Orders shipped') : t('Vận đơn gửi đi', 'Shipments sent'), figure: model.flow.shipped, show: countText, good: 0 },
    { name: t('Đơn giao xong', 'Orders delivered'), figure: model.flow.delivered, show: countText, good: 0 },
    { name: t('Đơn bị hủy', 'Orders canceled'), figure: model.canceled, show: countText, good: -1 },
    { name: t('Đơn nhận đã giao xong', 'Received orders delivered'), help: help.finished, figure: model.finished, show: rateText, points: true },
    { name: t('Từ lúc đặt đến lúc giao', 'From order to delivery'), help: help.lead, figure: model.lead, show: hours, good: -1 },
    ...model.stages.map((stage): CompareRow => ({ name: STAGE_NAMES[stage.key][vi ? 0 : 1], help: help[stage.key], figure: stage.hours, show: hours, good: -1 })),
    { name: t('Hỏa tốc đúng hẹn', 'Express on time'), help: help.express, figure: model.express, show: rateText, points: true },
  ]
  const stepName = step.charAt(0).toUpperCase() + step.slice(1)
  return (
    <Section id="handling" vi={vi} line={drawn ? t(`Đơn đi qua 4 khâu, mỗi cột là một ${step}.`, `Orders through 4 stages, one column per ${step}.`) : t('Đơn đi qua 4 khâu trong ngày.', 'Orders through 4 stages on this day.')}>
      <Block title={<Name vi={vi} help={help.flow}>{t('Đơn qua 4 khâu', 'Orders through 4 stages')}</Name>}
        aside={ops.completion ? <span className="ov-muted">{t(`Thời gian tính trên ${num(model.leadOrders)} đơn đã giao`, `Times from ${num(model.leadOrders)} delivered orders`)}</span> : null}>
        <FlowChart {...{ vi, model, help, bars }} byDay={Boolean(ops.shipping)} days={orders.days.length} name={barName} />
      </Block>
      <p className="rp-express">
        <span><Name vi={vi} help={help.express}>{t('Hỏa tốc đúng hẹn', 'Express on time')}</Name></span>
        {express.total === 0 ? <span className="ov-muted">{t('Không có đơn hỏa tốc nào tới hạn trong các ngày này', 'No express orders were due on these days')}</span> : (
          <>
            <b>{model.express.now === null ? t('Chưa có kết quả', 'Not settled yet') : rateText(model.express.now)}</b>
            <Delta vi={vi} figure={model.express} show={rateText} points />
            <span className="ov-muted">{t(`${num(express.onTime)} đúng hẹn, ${num(express.late)} trễ, ${num(express.pending)} chưa tới hạn`, `${num(express.onTime)} on time, ${num(express.late)} late, ${num(express.pending)} not due yet`)}</span>
          </>
        )}
      </p>
      <FullTables vi={vi}>
        <CompareTable vi={vi} rows={rows} {...dates} />
        {drawn ? (
          <SortTable vi={vi} caption={t(`Số đơn theo ${step}`, `Orders by ${step}`)} rows={bars} id={(bar) => bar.date} columns={[
            { name: stepName, by: (bar) => bar.date, cell: barName, total: t('Tổng', 'Total') },
            { name: t('Nhận đơn', 'Received'), numeric: true, by: (bar) => bar.received, cell: (bar) => num(bar.received), total: num(sumOf(bars, (bar) => bar.received)) },
            { name: t('Đóng xong', 'Packed'), numeric: true, by: (bar) => bar.packed, cell: (bar) => num(bar.packed), total: num(sumOf(bars, (bar) => bar.packed)) },
            ...(ops.shipping ? [{ name: model.inOrders ? t('Gửi đi', 'Shipped') : t('Vận đơn gửi đi', 'Shipments sent'), numeric: true, by: (bar: FlowBar) => bar.shipped, cell: (bar: FlowBar) => num(bar.shipped), total: num(sumOf(bars, (bar) => bar.shipped)) }] : []),
            { name: t('Giao xong', 'Delivered'), numeric: true, by: (bar) => bar.delivered, cell: (bar) => num(bar.delivered), total: num(sumOf(bars, (bar) => bar.delivered)) },
          ]} />
        ) : null}
      </FullTables>
    </Section>
  )
}

function CarrierTable({ vi, model, help }: Pick<ReportProps, 'vi' | 'model' | 'help'>) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const none = t('Chưa có', 'None yet')
  const carriers = model.carriers ?? []
  const lines: { name: string; help?: ReportHelp[keyof ReportHelp]; show: (row: CarrierWork) => string | null }[] = [
    { name: t('Vận đơn đã gửi', 'Shipments sent'), show: (row) => num(row.shipments) },
    { name: t('Phí mỗi vận đơn', 'Fee per shipment'), show: (row) => (row.shipments ? vnd(row.feeVnd / row.shipments) : null) },
    { name: t('Giao lần đầu', 'First attempt'), help: help.carrierFirstTry, show: (row) => (row.delivered ? rateText(row.firstAttempts / row.delivered) : null) },
    { name: t('Thời gian giao', 'Delivery time'), help: help.carrierHours, show: (row) => (row.avgDeliveryHours === null ? null : hoursText(vi)(row.avgDeliveryHours)) },
  ]
  return (
    <div className="rp-table rp-carriers">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead><span className="sr-only">{t('Chỉ số', 'Figure')}</span></TableHead>
            {carriers.map((row) => <TableHead key={row.code} numeric>{row.code ? row.name : t('Không ghi hãng', 'No carrier')}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <TableRow key={line.name}>
              <TableCell><Name vi={vi} help={line.help}>{line.name}</Name></TableCell>
              {carriers.map((row) => {
                const old = model.oldCarriers?.find((item) => item.code === row.code)
                const before = old ? line.show(old) : null
                return <TableCell key={row.code} numeric><b>{line.show(row) ?? none}</b>{before ? <small>{t('trước', 'was')} {before}</small> : null}</TableCell>
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function ShippingSection({ vi, model, help, bars, barName, step, dates, summary }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { delivery, costs } = summary
  const hours = hoursText(vi)
  if (delivery.shipmentsCreated + delivery.shipmentsDelivered + delivery.returnedToWarehouse === 0) {
    return <Section id="shipping" vi={vi} line={t('Chưa có vận đơn nào được tạo, giao xong hay quay về kho trong các ngày này.', 'No shipments were created, delivered or returned on these days.')}>{null}</Section>
  }
  const carriers = model.carriers ?? []
  // Không có đơn gộp thì phí mỗi đơn bằng đúng phí mỗi vận đơn, chỉ ghi một số.
  const merged = costs.ordersShipped > delivery.shipmentsCreated
  const feeEach = (bar: FlowBar): string[] => [
    vnd(bar.feeVnd), t(`${num(bar.shipments)} vận đơn`, `${num(bar.shipments)} shipments`),
    ...(bar.shipments ? [t(`${vnd(bar.feeVnd / bar.shipments)} mỗi vận đơn`, `${vnd(bar.feeVnd / bar.shipments)} per shipment`)] : []),
  ]
  const rows: CompareRow[] = [
    { name: t('Vận đơn đã gửi', 'Shipments sent'), help: help.shipments, figure: model.shipments, show: countText, good: 0 },
    { name: t('Đơn đi trong vận đơn', 'Orders in shipments'), figure: model.ordersShipped, show: countText, good: 0 },
    { name: t('Vận đơn giao xong', 'Shipments delivered'), figure: model.delivered, show: countText, good: 0 },
    { name: t('Giao được ngay lần đầu', 'Delivered on first attempt'), help: help.firstTry, figure: model.firstTry, show: rateText, points: true },
    { name: t('Thời gian giao', 'Delivery time'), help: help.carrierHours, figure: model.deliveryHours, show: hours, good: -1 },
    { name: t('Kiện quay về kho', 'Parcels back at the warehouse'), help: help.cameBack, figure: model.cameBack, show: countText, good: -1 },
    { name: t('Phí hãng thu', 'Carrier fees'), help: help.feeByDay, figure: model.fee, show: vnd, good: 0 },
    { name: t('Phí mỗi vận đơn', 'Fee per shipment'), help: help.feeEach, figure: model.feeEach, show: vnd, good: -1 },
  ]
  const each = (row: CarrierWork): number | null => (row.shipments ? row.feeVnd / row.shipments : null)
  const first = (row: CarrierWork): number | null => (row.delivered ? row.firstAttempts / row.delivered : null)
  const none = t('Chưa có', 'None yet')
  return (
    <Section id="shipping" vi={vi} line={t(`${num(delivery.shipmentsCreated)} vận đơn đã gửi, ${num(delivery.shipmentsDelivered)} đã giao, hãng thu ${vnd(costs.shippingCostVnd)}.`, `${num(delivery.shipmentsCreated)} shipments sent, ${num(delivery.shipmentsDelivered)} delivered, carriers charged ${vnd(costs.shippingCostVnd)}.`)}>
      <div className="rp-two">
        {model.carriers && bars.length > 1 ? (
          <Block title={<Name vi={vi} help={help.feeByDay}>{t(`Phí hãng thu theo ${step}`, `Carrier fees by ${step}`)}</Name>} aside={<span className="ov-muted">{moneyUnit(bars, (bar) => bar.feeVnd, vi)}</span>}>
            <MoneyColumns vi={vi} bars={bars} read={(bar) => bar.feeVnd} lines={feeEach} name={barName} tone="shipping" height={merged || model.compareFee ? 290 : 246} label={t(`Phí hãng thu theo ${step}`, `Carrier fees by ${step}`)} />
          </Block>
        ) : null}
        <div className="rp-side">
          {carriers.length ? <Block title={t('So các hãng', 'Carriers side by side')}><CarrierTable {...{ vi, model, help }} /></Block> : null}
          <Facts vi={vi} rows={[
            { name: t('Kiện quay về kho', 'Parcels back at the warehouse'), help: help.cameBack, value: num(delivery.returnedToWarehouse), delta: model.cameBack.before === null ? null : <span className="rp-delta">{t('trước', 'was')} {num(model.cameBack.before)}</span> },
            ...(merged && costs.shippingCostPerOrderVnd !== null ? [{ name: t('Phí mỗi đơn', 'Fee per order'), help: help.feePerOrder, value: vnd(costs.shippingCostPerOrderVnd) }] : []),
          ]} />
        </div>
      </div>
      <FullTables vi={vi}>
        <CompareTable vi={vi} rows={rows} {...dates} />
        {carriers.length ? (
          <SortTable vi={vi} caption={t('Từng hãng vận chuyển', 'By carrier')} rows={carriers} id={(row) => row.code} columns={[
            { name: t('Hãng', 'Carrier'), by: (row) => row.name, cell: (row) => (row.code ? row.name : t('Không ghi hãng', 'No carrier')), total: t('Tất cả', 'All') },
            { name: t('Vận đơn', 'Shipments'), numeric: true, by: (row) => row.shipments, cell: (row) => num(row.shipments), total: num(sumOf(carriers, (row) => row.shipments)) },
            { name: t('Đã giao', 'Delivered'), numeric: true, by: (row) => row.delivered, cell: (row) => num(row.delivered), total: num(sumOf(carriers, (row) => row.delivered)) },
            { name: t('Giao lần đầu', 'First attempt'), help: help.carrierFirstTry, numeric: true, by: first, cell: (row) => { const rate = first(row); return rate === null ? none : rateText(rate) }, total: model.firstTry.now === null ? none : rateText(model.firstTry.now) },
            { name: t('Tổng phí (₫)', 'Total fees (₫)'), numeric: true, by: (row) => row.feeVnd, cell: (row) => money(row.feeVnd), total: money(sumOf(carriers, (row) => row.feeVnd)) },
            { name: t('Phí mỗi vận đơn (₫)', 'Fee per shipment (₫)'), numeric: true, by: each, cell: (row) => { const fee = each(row); return fee === null ? none : money(fee) }, total: model.feeEach.now === null ? none : money(model.feeEach.now) },
            { name: t('Thời gian giao', 'Delivery time'), help: help.carrierHours, numeric: true, by: (row) => row.avgDeliveryHours, cell: (row) => (row.avgDeliveryHours === null ? none : hours(row.avgDeliveryHours)), total: delivery.avgDeliveryHours === null ? none : hours(delivery.avgDeliveryHours) },
          ]} />
        ) : null}
      </FullTables>
    </Section>
  )
}

function CategoryBlock({ vi, help, category, canOpen }: Pick<ReportProps, 'vi' | 'help' | 'category' | 'canOpen'>) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { rows, load, oneStore } = category
  const most = Math.max(1, ...rows.map((row) => row.avgPerOrderVnd ?? 0))
  return (
    <Block title={<Name vi={vi} help={help.category}>{t('Bao bì theo loại hàng', 'Packaging by product type')}</Name>}
      aside={canOpen('/app/packaging-costs') ? <Link to="/app/packaging-costs" className="ov-link">{t('Theo từng SKU', 'By SKU')}</Link> : null}>
      {oneStore ? <Empty text={t('Số này chỉ có khi xem tất cả sàn.', 'Only available for all platforms together.')} />
        : load && !load.data ? <LoadBlock vi={vi} loading={load.loading} retry={load.retry} rows={4} detail={load.error} title={t('Chưa tải được bao bì theo loại hàng', 'Could not load packaging by product type')} />
          : rows.length === 0 ? <Empty text={t('Chưa có kiện nào ghi được loại hàng.', 'No parcels with a product type yet.')} /> : (
            <div className="rp-table rp-category">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Loại hàng', 'Product type')}</TableHead>
                    <TableHead numeric>{t('Bao bì mỗi đơn', 'Per order')}</TableHead>
                    <TableHead numeric><Name vi={vi} help={help.mailer}>{t('Đi túi', 'In a mailer')}</Name></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.category}>
                      <TableCell>{categoryLabel(row.category, vi)}<small>{t(`${num(row.orders)} đơn`, `${num(row.orders)} orders`)}</small></TableCell>
                      <TableCell numeric><b>{row.avgPerOrderVnd === null ? t('Chưa có', 'None yet') : vnd(row.avgPerOrderVnd)}</b><span className="rp-bar" aria-hidden><i style={{ width: `${((row.avgPerOrderVnd ?? 0) / most) * 100}%` }} /></span></TableCell>
                      <TableCell numeric>{row.mailerRate === null ? t('Chưa có', 'None yet') : rateText(row.mailerRate)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
    </Block>
  )
}

export function PackagingSection(props: ReportProps) {
  const { vi, model, help, ops, summary, bars, barName, step, dates, canOpen } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { packagingCostVnd, ordersPacked } = summary.costs
  const sum = model.materials
  const none = t('Chưa có', 'None yet')
  if (ops.materials.length === 0) return <Section id="packaging" vi={vi} line={t('Chưa đóng kiện nào trong các ngày này.', 'No parcels packed on these days.')}>{null}</Section>
  const kinds: Record<Operations['materials'][number]['kind'], string> = { box: t('Thùng', 'Box'), mailer: t('Túi niêm phong', 'Mailer'), cushioning: t('Vật tư chèn', 'Filler'), bag: t('Túi zip', 'Zip bag') }
  const priced = [...ops.materials].sort((a, b) => (b.costVnd ?? 0) - (a.costVnd ?? 0))
  const most = Math.max(1, ...ops.materials.map((row) => row.costVnd ?? 0))
  const unpriced = ops.materials.some((row) => row.costVnd === null)
  const link = canOpen('/app/packaging-materials') ? '/app/packaging-materials' : null
  type Row = Operations['materials'][number]
  const count = (key: 'used' | 'fresh' | 'reused', name: string) => ({ name, numeric: true, by: (row: Row) => (row.used === 0 ? null : row[key]), cell: (row: Row) => (row.used === 0 ? none : num(row[key])), total: num(sum[key]) })
  const rows: CompareRow[] = [
    { name: t('Tiền bao bì', 'Packaging cost'), help: help.packagingByDay, figure: model.packaging, show: vnd, good: 0 },
    { name: t('Đơn đã đóng', 'Orders packed'), figure: model.ordersPacked, show: countText, good: 0 },
    { name: t('Bao bì mỗi đơn đã đóng', 'Packaging per order packed'), help: help.packagingEach, figure: model.packagingEach, show: vnd, good: -1 },
    { name: t('Tái sử dụng', 'Reused'), help: help.reuse, figure: model.reuse, show: rateText, points: true },
    { name: t('Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'), help: help.saved, figure: { now: sum.savedVnd, before: model.oldMaterials?.savedVnd ?? null }, show: vnd },
  ]
  // Nhiều vật liệu mà ít loại hàng thì cột phải ngắn hẳn: đưa biểu đồ sang lấp chỗ đó, còn lại biểu đồ nằm hết bề ngang.
  const beside = priced.length * 51 > props.category.rows.length * 54 + 150
  const chart = bars.length > 1 ? (
    <Block title={<Name vi={vi} help={help.packagingByDay}>{t(`Tiền bao bì theo ${step}`, `Packaging cost by ${step}`)}</Name>} aside={<span className="ov-muted">{moneyUnit(bars, (bar) => bar.packagingVnd, vi)}</span>}>
      <MoneyColumns vi={vi} bars={bars} read={(bar) => bar.packagingVnd} lines={(bar) => [vnd(bar.packagingVnd), t(`${num(bar.packed)} đơn đã đóng`, `${num(bar.packed)} orders packed`)]} name={barName} tone="packaging" height={150} label={t(`Tiền bao bì theo ${step}`, `Packaging cost by ${step}`)} />
    </Block>
  ) : null
  return (
    <Section id="packaging" vi={vi} line={t(`${vnd(packagingCostVnd)} cho ${num(ordersPacked)} đơn đã đóng.`, `${vnd(packagingCostVnd)} for ${num(ordersPacked)} orders packed.`)}>
      <div className="rp-two">
        <Block title={t('Tiền theo từng vật liệu', 'Cost by material')} aside={link ? <Link to={link} className="ov-link">{t('Vật liệu đóng gói', 'Packaging materials')}</Link> : null}>
          <ul className="ov-stack-legend"><li><i data-tone="fresh" aria-hidden />{t('Mới', 'New')}</li><li><i data-tone="reused" aria-hidden />{t('Tái sử dụng', 'Reused')}</li></ul>
          <ul className="rp-materials">
            {priced.map((row) => (
              <li key={row.code || row.name}>
                <span><b>{row.name}</b><small>{row.used === 0 ? none : t(`${num(row.fresh)} mới, ${num(row.reused)} tái sử dụng`, `${num(row.fresh)} new, ${num(row.reused)} reused`)}</small></span>
                <span className="rp-mix" aria-hidden><i data-tone="fresh" style={{ width: `${((row.costVnd ?? 0) / most) * (row.used ? row.fresh / row.used : 1) * 100}%` }} /><i data-tone="reused" style={{ width: `${((row.costVnd ?? 0) / most) * (row.used ? row.reused / row.used : 0) * 100}%` }} /></span>
                <b>{row.costVnd === null ? t('Chưa tính', 'Not priced') : vnd(row.costVnd)}</b>
              </li>
            ))}
          </ul>
          {unpriced ? <p className="ov-note">{t('Chưa tính: túi zip của các kiện đóng trước khi hệ thống ghi giá túi, nên tiền bao bì thật cao hơn một chút', 'Not priced: zip bags of parcels packed before bag prices were recorded, so the real cost is slightly higher')}</p> : null}
        </Block>
        <div className="rp-side">
          <CategoryBlock {...props} />
          {beside ? chart : null}
        </div>
        <div className="rp-facts-row">
          <Facts vi={vi} rows={[
            { name: t('Tái sử dụng', 'Reused'), help: help.reuse, note: t(`${num(sum.reused)} trên ${num(sum.used)} cái`, `${num(sum.reused)} of ${num(sum.used)} items`), value: model.reuse.now === null ? none : rateText(model.reuse.now), delta: <Delta vi={vi} figure={model.reuse} show={rateText} points /> },
            { name: t('Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'), help: help.saved, value: vnd(sum.savedVnd) },
          ]} />
        </div>
        {beside ? null : chart}
      </div>
      <FullTables vi={vi}>
        <CompareTable vi={vi} rows={rows} {...dates} />
        <SortTable vi={vi} caption={t('Từng vật liệu', 'By material')} rows={ops.materials} id={(row) => row.code || row.name} columns={[
          { name: t('Vật liệu', 'Material'), by: (row) => row.name, cell: (row) => <>{row.name}{row.code ? <small className="ov-sku">{row.code}</small> : null}</>, total: t('Tổng', 'Total') },
          { name: t('Loại', 'Kind'), by: (row) => kinds[row.kind], cell: (row) => kinds[row.kind], total: '' },
          count('used', t('Đã dùng', 'Used')), count('fresh', t('Mới', 'New')), count('reused', t('Tái sử dụng', 'Reused')),
          { name: t('Thành tiền (₫)', 'Cost (₫)'), numeric: true, by: (row) => row.costVnd, cell: (row) => (row.costVnd === null ? t('Chưa tính', 'Not priced') : money(row.costVnd)), total: money(sum.costVnd) },
          { name: t('Tiết kiệm (₫)', 'Saved (₫)'), numeric: true, by: (row) => row.savedVnd, cell: (row) => money(row.savedVnd), total: money(sum.savedVnd) },
        ]} />
      </FullTables>
    </Section>
  )
}

/** Mỗi người so với mức chung: vạch đứng là mức chung của kho. */
function StaffBars({ vi, model, help, ops }: Pick<ReportProps, 'vi' | 'model' | 'help' | 'ops'>) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  type Row = Operations['staff'][number]
  const columns: { name: string; help: ReportHelp[keyof ReportHelp]; unit: string; tone: string; average: number | null; of: (row: Row) => number | null; note: (row: Row) => string }[] = [
    { name: t('Món lấy mỗi ngày làm', 'Units per working day'), help: help.unitsEach, unit: t('món', 'units'), tone: 'pick', average: model.unitsEach.now, of: (row) => (row.pickDays ? row.units / row.pickDays : null), note: (row) => t(`${num(row.units)} món, ${num(row.pickDays)} ngày`, `${num(row.units)} units, ${num(row.pickDays)} days`) },
    { name: t('Kiện đóng mỗi ngày làm', 'Parcels per working day'), help: help.parcelsEach, unit: t('kiện', 'parcels'), tone: 'pack', average: model.parcelsEach.now, of: (row) => (row.packDays ? row.parcels / row.packDays : null), note: (row) => t(`${num(row.parcels)} kiện, ${num(row.packDays)} ngày`, `${num(row.parcels)} parcels, ${num(row.packDays)} days`) },
    { name: t('Phút đóng mỗi nhóm đơn', 'Packing minutes per group'), help: help.packMinutes, unit: t('phút', 'min'), tone: 'time', average: ops.packMinutes, of: (row) => row.packMinutes, note: (row) => t(`${num(row.packGroups)} nhóm đơn`, `${num(row.packGroups)} groups`) },
  ]
  const named = ops.staff.filter((row) => row.id)
  const most = columns.map((column) => Math.max(0.1, column.average ?? 0, ...named.map((row) => column.of(row) ?? 0)))
  return (
    <div className="rp-table rp-staff">
      <p className="rp-phone-help">{columns.map((column) => <span key={column.name}><Name vi={vi} help={column.help}>{column.name}</Name></span>)}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Nhân viên', 'Staff')}</TableHead>
            {columns.map((column) => <TableHead key={column.name}><Name vi={vi} help={column.help}>{column.name}</Name></TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="rp-staff-all">
            <TableCell>{t('Mức chung', 'Average')}</TableCell>
            {columns.map((column) => <TableCell key={column.name}>{column.average === null ? t('Chưa có', 'None yet') : <><b>{num(column.average, 1)}</b> {column.unit}</>}</TableCell>)}
          </TableRow>
          {named.map((row) => (
            <TableRow key={row.id}>
              <TableCell>{staffName(row, vi)}</TableCell>
              {columns.map((column, i) => {
                const value = column.of(row)
                return (
                  <TableCell key={column.name}>
                    {value === null ? <span className="ov-muted">{column.tone === 'pick' ? t('Không lấy hàng', 'Did not pick') : column.tone === 'pack' ? t('Không đóng gói', 'Did not pack') : t('Chưa có', 'None yet')}</span> : (
                      <>
                        <b>{num(value, 1)}</b> {column.unit}
                        <span className="rp-mark" data-tone={column.tone} aria-hidden><i style={{ width: `${(value / most[i]!) * 100}%` }} />{column.average === null ? null : <em style={{ left: `${(column.average / most[i]!) * 100}%` }} />}</span>
                        <small>{column.note(row)}</small>
                      </>
                    )}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function WarehouseSection({ vi, model, help, ops, dates }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { packing, staff, issues } = ops
  const none = t('Chưa có', 'None yet')
  const show = (value: number | null, text: (value: number) => string): string => (value === null ? none : text(value))
  const oneDecimal = (value: number): string => num(value, 1)
  const inMinutes = (value: number): string => minutes(value, vi)
  if (staff.length === 0 && packing.parcels === 0 && packing.plans === 0 && issueCount(issues) === 0) {
    return <Section id="warehouse" vi={vi} line={t('Chưa ai lấy hàng hay đóng gói trong các ngày này.', 'Nobody picked or packed on these days.')}>{null}</Section>
  }
  const week = parcelsByWeekday(ops.trend)
  const busiest = Math.max(0, ...(week ?? []).map((day) => day.average))
  const day = perWorkDay(staff)
  const named = staff.filter((row) => row.id).length
  type Row = Operations['staff'][number]
  const each = (value: number, days: number): number | null => (days ? value / days : null)
  const rows: CompareRow[] = [
    { name: t('Món đã lấy', 'Units picked'), figure: model.units, show: countText, good: 0 },
    { name: t('Món lấy mỗi ngày làm', 'Units per working day'), help: help.unitsEach, figure: model.unitsEach, show: oneDecimal },
    { name: t('Phút lấy mỗi nhóm đơn', 'Picking minutes per group'), help: help.pickMinutes, figure: model.pickMinutes, show: inMinutes, good: -1 },
    { name: t('Kiện đã đóng', 'Parcels packed'), figure: model.parcels, show: countText, good: 0 },
    { name: t('Kiện đóng mỗi ngày làm', 'Parcels per working day'), help: help.parcelsEach, figure: model.parcelsEach, show: oneDecimal },
    { name: t('Phút đóng mỗi nhóm đơn', 'Packing minutes per group'), help: help.packMinutes, figure: model.packMinutes, show: inMinutes, good: -1 },
    { name: t('Làm theo gợi ý đóng gói', 'Packing suggestions followed'), help: help.followed, figure: model.followed, show: rateText, points: true },
    { name: t('Sự cố trên 100 kiện', 'Issues per 100 parcels'), help: help.issues, figure: model.issues, show: oneDecimal, good: -1 },
    { name: t('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'), help: help.scan, figure: model.scan, show: rateText, points: true },
    { name: t('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'), help: help.photo, figure: model.photo, show: rateText, points: true },
  ]
  return (
    <Section id="warehouse" vi={vi} line={t(`${num(named)} nhân viên lấy ${num(model.units.now ?? 0)} món, đóng ${num(packing.parcels)} kiện của ${num(packing.orders)} đơn trong ${num(packing.groups)} nhóm.`, `${num(named)} people picked ${num(model.units.now ?? 0)} units and packed ${num(packing.parcels)} parcels for ${num(packing.orders)} orders in ${num(packing.groups)} groups.`)}>
      <div className="rp-two">
        <Block title={<Name vi={vi} help={help.average}>{t('Từng nhân viên so với mức chung', 'Each person against the average')}</Name>}>
          {named ? <StaffBars {...{ vi, model, help, ops }} /> : <Empty text={t('Chưa ghi được ai làm trong các ngày này.', 'No named staff on these days.')} />}
        </Block>
        <div className="rp-side">
          {week ? (
            <Block title={<Name vi={vi} help={help.weekday}>{t('Kho bận vào thứ mấy', 'Busiest weekdays')}</Name>} aside={<span className="ov-muted">{t('kiện mỗi ngày', 'parcels a day')}</span>}>
              <ol className="rp-week">
                {week.map((item) => (
                  <li key={item.date} data-top={item.average === busiest || undefined}>
                    <b>{num(item.average, 1)}</b><i style={{ height: `${busiest ? (item.average / busiest) * 88 : 0}px` }} aria-hidden /><small>{weekday(item.date, vi, true)}</small>
                  </li>
                ))}
              </ol>
            </Block>
          ) : null}
          <Block title={<Name vi={vi} help={help.followed}>{t('Làm theo gợi ý đóng gói', 'Packing suggestions followed')}</Name>}
            aside={<span className="rp-aside"><b>{show(model.followed.now, rateText)}</b> <Delta vi={vi} figure={model.followed} show={rateText} points /></span>}>
            {packing.plans ? <Split parts={[['good', t('Làm theo', 'Followed'), packing.followed], ['soft', t('Đã chỉnh', 'Adjusted'), packing.adjusted], ['rest', t('Từ chối', 'Rejected'), packing.rejected]]} /> : <Empty text={t('Chưa lập kế hoạch đóng gói nào trong các ngày này.', 'No packing plans were made on these days.')} />}
            {packing.suggestions.map((text) => <p key={text} className="ov-note">{text}</p>)}
          </Block>
          <Block title={t('Chất lượng đóng gói', 'Packing quality')}>
            <Facts vi={vi} rows={[
              { name: t('Sự cố trên 100 kiện', 'Issues per 100 parcels'), help: help.issues, note: t(`${num(issues.damaged)} hỏng, ${num(issues.missing)} thiếu, ${num(issues.wrongItem)} sai hàng`, `${num(issues.damaged)} damaged, ${num(issues.missing)} missing, ${num(issues.wrongItem)} wrong`), value: show(model.issues.now, oneDecimal), delta: <Delta vi={vi} figure={model.issues} show={oneDecimal} good={-1} /> },
              { name: t('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'), help: help.scan, value: show(model.scan.now, rateText), delta: <Delta vi={vi} figure={model.scan} show={rateText} points /> },
              { name: t('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'), help: help.photo, value: show(model.photo.now, rateText), delta: <Delta vi={vi} figure={model.photo} show={rateText} points /> },
            ]} />
          </Block>
        </div>
      </div>
      <FullTables vi={vi}>
        <CompareTable vi={vi} rows={rows} {...dates} />
        {staff.length ? (
          <SortTable vi={vi} caption={t('Theo nhân viên', 'By staff member')} rows={staff} id={(row) => row.id || 'unknown'} columns={[
            { name: t('Nhân viên', 'Staff'), by: (row) => staffName(row, vi), cell: (row) => staffName(row, vi), total: t('Tất cả nhân viên', 'All staff') },
            { name: t('Món đã lấy', 'Units picked'), numeric: true, by: (row) => row.units, cell: (row) => num(row.units), total: num(model.units.now ?? 0) },
            { name: t('Món mỗi ngày làm', 'Units per working day'), help: help.unitsEach, numeric: true, by: (row) => each(row.units, row.pickDays), cell: (row: Row) => show(each(row.units, row.pickDays), oneDecimal), total: show(day.units, oneDecimal) },
            { name: t('Phút lấy mỗi nhóm', 'Picking min per group'), help: help.pickMinutes, numeric: true, by: (row) => row.pickMinutes, cell: (row) => show(row.pickMinutes, oneDecimal), total: show(ops.pickMinutes, oneDecimal) },
            { name: t('Kiện đã đóng', 'Parcels packed'), numeric: true, by: (row) => row.parcels, cell: (row) => num(row.parcels), total: num(packing.parcels) },
            { name: t('Nhóm đã đóng', 'Groups packed'), numeric: true, by: (row) => row.packGroups, cell: (row) => num(row.packGroups), total: num(packing.groups) },
            { name: t('Kiện mỗi ngày làm', 'Parcels per working day'), help: help.parcelsEach, numeric: true, by: (row) => each(row.parcels, row.packDays), cell: (row: Row) => show(each(row.parcels, row.packDays), oneDecimal), total: show(day.parcels, oneDecimal) },
            { name: t('Phút đóng mỗi nhóm', 'Packing min per group'), help: help.packMinutes, numeric: true, by: (row) => row.packMinutes, cell: (row) => show(row.packMinutes, oneDecimal), total: show(ops.packMinutes, oneDecimal) },
          ]} />
        ) : null}
      </FullTables>
    </Section>
  )
}
