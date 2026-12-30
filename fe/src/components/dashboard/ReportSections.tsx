import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { DashboardSummary, OrdersByDay } from '../../api/dashboard.api'
import type { CarrierWork, CategoryCost, Operations, PackWait } from '../../api/operations.api'
import type { PackingReport } from '../../types/packing-plan'
import type { Loaded } from '../../hooks/useLoad'
import { perWorkDay, staffName } from '../../lib/operations'
import type { ReportModel } from '../../lib/report-model'
import { BACKLOG, comparableCarriers, isTrialCarrier, issueCount, packWaitSteps, parcelsByWeekday, pointDate, sumOf, topChanges, type BacklogPoint, type BacklogStage, type Contribution, type FlowBar } from '../../lib/report-operations'
import { categoryLabel } from '../packing/product-models'
import { Button } from '../ui/Button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import type { ReportHelp } from './report-help'
import { MoneyColumns } from './ReportCharts'
import { Block, CompareTable, Delta, FullTables, Name, Paged, SortTable, Split, type CompareRow } from './ReportParts'
import { BACKLOG_NAMES, moneyUnit, PACK_WAIT_NAMES, sectionId, STAGE_NAMES, type ReportView } from './report-views'
import { LoadBlock } from './LoadBlock'
import { Empty } from './OperationBlocks'
import { dayMonth, money, num, signed, vnd, weekday } from './overview-format'
import { StageArt } from './StageArt'

/* Trang có 3 khung theo đường đi của đơn: đơn đang ở đâu, gửi hàng tốn bao nhiêu, kho làm được bao nhiêu.
   Mặt trang chỉ giữ số trả lời ba câu đó, mọi số còn lại nằm trong Bảng số đầy đủ. */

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
}

/** Dưới một giờ thì đọc bằng phút, "0,1 giờ" khó hình dung. */
const hoursText = (vi: boolean) => (value: number): string => (value > 0 && value < 0.95 ? `${Math.max(1, Math.round(value * 60))} ${vi ? 'phút' : 'min'}` : `${num(value, 1)} ${vi ? 'giờ' : 'h'}`)
const rateText = (value: number): string => `${num(value * 100, 1)}%`
/** Tỷ lệ từ mức này trở lên mới coi là tốt. */
const ENOUGH = 0.8
const countText = (value: number): string => num(value)
const each = (value: number, days: number): number | null => (days ? value / days : null)
const feeOf = (row: CarrierWork): number | null => each(row.feeVnd, row.shipments)
const firstTry = (row: CarrierWork): number | null => each(row.firstAttempts, row.delivered)

/** Đầu khung là câu trả lời, viết bằng số của chính các ngày đang xem. */
function Section({ id, name, title, note, tables, children }: { id?: ReportView; name: string; title: ReactNode; note?: ReactNode; tables?: ReactNode; children: ReactNode }) {
  return (
    <section id={id && sectionId(id)} className="ov-card rp-section" aria-label={name}>
      <header>
        <div><h2>{title}</h2>{note ? <p>{note}</p> : null}</div>
        {tables}
      </header>
      {children}
    </section>
  )
}

/* ——— Đơn đang ở đâu ——— */

const STATIONS = [
  { stage: 'toPack', art: 'pick', time: 'placedToPacked', vi: 'Đã nhận đơn, chưa đóng gói', en: 'Received, not packed yet' },
  { stage: 'toShip', art: 'pack', time: 'packedToShipped', vi: 'Đã đóng gói, chưa có vận đơn', en: 'Packed, no shipment yet' },
  { stage: 'delivering', art: 'ship', time: 'shippedToDelivered', vi: 'Có vận đơn, khách chưa nhận', en: 'Shipped, not received yet' },
] as const satisfies readonly { stage: BacklogStage; art: string; time: keyof typeof STAGE_NAMES; vi: string; en: string }[]

/** Đơn chờ đóng đang vướng ở bước nào. Máy chủ chỉ trả khi ngày cuối đang xem là hôm nay. */
function PackWaitSplit({ vi, wait }: { vi: boolean; wait: PackWait }) {
  const steps = packWaitSteps(wait)
  return (
    <div className="rp-wait-steps">
      <div aria-hidden>{steps.map((row) => <i key={row.step} data-step={row.step} style={{ flex: row.orders }} />)}</div>
      <ul>{steps.map((row) => <li key={row.step}><i data-step={row.step} aria-hidden /><b>{num(row.orders)}</b> {PACK_WAIT_NAMES[row.step][vi ? 0 : 1]}</li>)}</ul>
    </div>
  )
}

export function HandlingSection(props: ReportProps) {
  const { vi, model, help, summary, ops, bars, backlog, today, barName, step, dates } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const w = vi ? 0 : 1
  const { express } = summary
  const hours = hoursText(vi)
  const rows: CompareRow[] = [
    { name: t('Đơn nhận', 'Orders received'), figure: model.flow.received, show: countText, good: 0 },
    { name: t('Đơn đóng xong', 'Orders packed'), figure: model.flow.packed, show: countText, good: 0 },
    { name: model.inOrders ? t('Đơn gửi đi', 'Orders shipped') : t('Vận đơn gửi đi', 'Shipments sent'), figure: model.flow.shipped, show: countText, good: 0 },
    { name: t('Đơn giao xong', 'Orders delivered'), figure: model.flow.delivered, show: countText, good: 0 },
    { name: t('Đơn bị hủy', 'Orders canceled'), figure: model.canceled, show: countText, good: -1 },
    { name: t('Đơn nhận đã giao xong', 'Received orders delivered'), help: help.finished, figure: model.finished, show: rateText, points: true, enough: ENOUGH },
    { name: t('Thời gian hoàn tất đơn', 'Time to complete an order'), help: help.lead, figure: model.lead, show: hours, good: -1 },
    ...model.stages.map((stage): CompareRow => ({ name: STAGE_NAMES[stage.key][vi ? 0 : 1], help: help[stage.key], figure: stage.hours, show: hours, good: -1 })),
    { name: t('Hỏa tốc đúng hẹn', 'Express on time'), help: help.express, figure: model.express, show: rateText, points: true, enough: ENOUGH },
  ]
  const stepName = step.charAt(0).toUpperCase() + step.slice(1)
  const left = new Map((backlog ?? []).map((point) => [point.date, point]))
  const waiting = (['toPack', 'toShip', 'delivering'] as const).map((stage) => ({
    name: BACKLOG_NAMES[stage][vi ? 0 : 1], numeric: true, by: (bar: FlowBar) => left.get(bar.date)?.[stage] ?? null, cell: (bar: FlowBar) => num(left.get(bar.date)?.[stage] ?? 0), total: '',
  }))
  const days = ops.backlog?.days ?? []
  const now = days.at(-1)
  const wait = ops.backlog?.toPack
  const stuck = wait?.stuck ?? 0
  const all = now ? sumOf(BACKLOG, (stage) => now[stage]) : 0
  const busiest = now && all ? BACKLOG.reduce((top, stage) => (now[stage] > now[top] ? stage : top)) : null
  const title = !now ? t('Đơn đi từ kho tới tay khách', 'Orders from the warehouse to the customer')
    : all === 0 ? t('Không còn đơn nào đang chờ', 'No orders are waiting')
      : pointDate(now) === today ? t(`Còn ${num(all)} đơn chưa tới tay khách`, `${num(all)} orders have not reached the customer`)
        : t(`Hết ngày ${dayMonth(now.date)} còn ${num(all)} đơn chưa tới tay khách`, `${num(all)} orders had not reached the customer at the end of ${dayMonth(now.date)}`)
  const note = !now ? t('Số đơn ở từng khâu chờ máy chủ cập nhật. Các số khác vẫn đúng.', 'Orders at each stage need a server update. Every other figure still works.')
    : stuck && wait ? <strong className="rp-bad">{t(`${num(stuck)} đơn chờ đóng đã hơn ${num(wait.stuckAfterDays)} ngày, lâu nhất ${num(wait.oldestDays ?? 0)} ngày`, `${num(stuck)} have waited over ${num(wait.stuckAfterDays)} days to be packed, the oldest ${num(wait.oldestDays ?? 0)} days`)}</strong>
      : busiest ? t(`Nhiều nhất ở khâu ${BACKLOG_NAMES[busiest][0]}`, `Most of them ${BACKLOG_NAMES[busiest][2]}`) : null
  // Chỉ tính đơn đã giao: còn đơn kẹt thì thời gian giảm chưa phải tin tốt, tăng thì vẫn là tin xấu.
  const leadGood = stuck && (model.lead.now ?? 0) < (model.lead.before ?? 0) ? 0 : -1
  /** Ngày nhiều đơn nhất của một khâu, để biết hôm nay đang cao hay thấp. */
  const peak = (stage: BacklogStage): string | null => {
    const high = Math.max(0, ...days.map((day) => day[stage]))
    const top = days.findLast((day) => day[stage] === high)
    if (days.length < 2 || !high || !top) return null
    return top === now ? t('Đang cao nhất trong các ngày đang xem', 'At its highest on the days in view') : t(`Ngày nhiều nhất: ${dayMonth(top.date)}, ${num(high)} đơn`, `Busiest day: ${dayMonth(top.date)}, ${num(high)} orders`)
  }
  return (
    <Section id="handling" name={t('Xử lý đơn', 'Order handling')} title={<Name vi={vi} help={help.backlog}>{title}</Name>} note={note} tables={
      <FullTables vi={vi} section={t('Xử lý đơn', 'Order handling')} dates={dates} compare={<CompareTable vi={vi} rows={rows} {...dates} />} details={[[t('Chi tiết', 'Details'),
        <SortTable key="detail" vi={vi} caption={t(`Theo ${step}`, `By ${step}`)} rows={bars} id={(bar) => bar.date}
          note={backlog ? t(`Chờ đóng, Chờ gửi, Đang giao là số đơn còn lại lúc hết ${step}, nên không cộng thành tổng.`, `To pack, to ship and delivering are the orders left at the end of each ${step}, so they have no total.`) : undefined} columns={[
          { name: stepName, by: (bar) => bar.date, cell: barName, total: t('Tổng', 'Total') },
          { name: t('Nhận đơn', 'Received'), numeric: true, by: (bar) => bar.received, cell: (bar) => num(bar.received), total: num(sumOf(bars, (bar) => bar.received)) },
          { name: t('Đóng xong', 'Packed'), numeric: true, by: (bar) => bar.packed, cell: (bar) => num(bar.packed), total: num(sumOf(bars, (bar) => bar.packed)) },
          ...(ops.shipping ? [{ name: model.inOrders ? t('Gửi đi', 'Shipped') : t('Vận đơn gửi đi', 'Shipments sent'), numeric: true, by: (bar: FlowBar) => bar.shipped, cell: (bar: FlowBar) => num(bar.shipped), total: num(sumOf(bars, (bar) => bar.shipped)) }] : []),
          { name: t('Giao xong', 'Delivered'), numeric: true, by: (bar) => bar.delivered, cell: (bar) => num(bar.delivered), total: num(sumOf(bars, (bar) => bar.delivered)) },
          ...(backlog ? waiting : []),
        ]} />,
      ]]} />
    }>
      <ol className="rp-line">
        {STATIONS.map(({ stage, art, time, ...means }) => {
          const took = model.stages.find((item) => item.key === time)?.hours
          const top = peak(stage)
          return (
            <li key={stage} data-stage={stage}>
              <div className="rp-belt" aria-hidden><StageArt stage={art} />{now ? <strong>{num(now[stage])}</strong> : null}</div>
              <h3>{BACKLOG_NAMES[stage][w]}{now ? <span className="sr-only">: {num(now[stage])} {t('đơn', 'orders')}</span> : null}</h3>
              <p className="ov-muted">{vi ? means.vi : means.en}</p>
              <p className="rp-took">
                <span><Name vi={vi} help={help[time]}>{STAGE_NAMES[time][w]}</Name></span>
                {took ? <><b>{hours(took.now ?? 0)}</b><Delta vi={vi} figure={took} show={hours} good={-1} /></> : <b className="ov-muted">{t('Chưa có', 'None yet')}</b>}
              </p>
              {stage === 'toPack' && packWaitSteps(wait).length ? <PackWaitSplit vi={vi} wait={wait!} /> : top ? <p className="ov-muted">{top}</p> : null}
            </li>
          )
        })}
      </ol>
      <footer className="rp-foot">
        <p>
          <span><Name vi={vi} help={help.lead}>{t('Từ lúc đặt đến lúc khách nhận', 'From order to the customer')}</Name></span>
          {model.lead.now === null ? <b className="ov-muted">{t('Chưa có', 'None yet')}</b> : <b>{hours(model.lead.now)}</b>}
          <Delta vi={vi} figure={model.lead} show={hours} good={leadGood} />
          <small>{t('chỉ tính đơn đã giao', 'delivered orders only')}{stuck ? t(`, chưa gồm ${num(stuck)} đơn kẹt`, `, without the ${num(stuck)} stuck ones`) : ''}</small>
        </p>
        <p>
          <span><Name vi={vi} help={help.express}>{t('Hỏa tốc đúng hẹn', 'Express on time')}</Name></span>
          {express.total === 0 ? <small>{t('không có đơn tới hạn', 'none were due')}</small> : (
            <>
              <b>{model.express.now === null ? t('Chưa có kết quả', 'Not settled yet') : rateText(model.express.now)}</b>
              <Delta vi={vi} figure={model.express} show={rateText} points enough={ENOUGH} />
              {express.late > 0 ? <strong className="rp-bad">{t(`${num(express.late)} đơn trễ`, `${num(express.late)} late`)}</strong> : null}
            </>
          )}
        </p>
      </footer>
    </Section>
  )
}

/* ——— Gửi hàng tốn bao nhiêu ——— */

type Material = Operations['materials'][number]

/** Bỏ phần quy cách khỏi tên thùng để danh sách dễ đọc; tên đủ nằm trong Bảng số đầy đủ. */
const shortName = (name: string): string => name.replace(/ · \d lớp| lọt lòng/g, '')

/** Hãng hoặc vật liệu kéo số chung đi cùng chiều nhiều nhất. Phải xem từ hai bên trở lên mới có nghĩa. */
function mainCause(vi: boolean, figure: { now: number | null; before: number | null }, rows: readonly Contribution[]): string | null {
  if (figure.now === null || figure.before === null) return null
  const moved = Math.round(figure.now) - Math.round(figure.before)
  const row = moved ? topChanges(rows, rows.length).find((item) => item.amount > 0 === moved > 0 && !isTrialCarrier(item.key)) : undefined
  if (!row) return null
  return vi ? `${shortName(row.name)} làm ${moved > 0 ? 'tăng' : 'giảm'} nhiều nhất` : `${shortName(row.name)} ${moved > 0 ? 'raised' : 'cut'} it most`
}

/** Tên phần, tổng tiền, rồi số trung bình cho một lần gửi hoặc một đơn. */
function CostHead({ vi, id, tone, name, total, figure, unit, help, cause }: { vi: boolean; id: string; tone: string; name: string; total: number; figure: { now: number | null; before: number | null }; unit: string; help: ReportHelp[keyof ReportHelp]; cause: string | null }) {
  return (
    <div className="rp-cost-head">
      <h3 id={id}><i data-tone={tone} aria-hidden />{name} <small>{vnd(total)}</small></h3>
      <p>
        <strong data-none={figure.now === null || undefined}>{figure.now === null ? (vi ? 'Chưa có' : 'None yet') : vnd(figure.now)}</strong>
        <span><Name vi={vi} help={help}>{unit}</Name></span>
        <Delta vi={vi} figure={figure} show={vnd} good={-1} />
      </p>
      {cause ? <small>{cause}</small> : null}
    </div>
  )
}

function Shipping({ vi, model, help, bars, barName, step, summary }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { delivery } = summary
  const hours = hoursText(vi)
  const none = t('Chưa có', 'None yet')
  const carriers = model.carriers ?? []
  const { shown, aside } = comparableCarriers(carriers)
  const most = Math.max(1, ...shown.map((row) => row.shipments))
  const show = (value: number | null, text: (value: number) => string): ReactNode => (value === null ? <span className="ov-muted">{none}</span> : text(value))
  /** Phí của chính hãng đó so với khoảng trước. */
  const feeMove = (row: CarrierWork): ReactNode => {
    if (!model.compareFee) return null
    const old = model.oldCarriers?.find((item) => item.code === row.code)
    const before = old ? feeOf(old) : null
    return before === null ? <small className="ov-muted">{t('trước chưa gửi', 'not used before')}</small> : <small><Delta vi={vi} figure={{ now: feeOf(row), before }} show={vnd} good={-1} /></small>
  }
  // Hãng không còn gửi hàng vẫn có thể là hãng được nhắc ở đầu phần này, nên phải nói ra.
  const quiet = [
    ...aside.map((row) => ({ key: row.code, name: row.name })),
    ...(model.compareFee ? topChanges(model.feeRows) : []).filter((row) => !carriers.some((carrier) => (carrier.code || 'unnamed') === row.key)),
  ].filter((row) => row.key !== '' && row.key !== 'unnamed' && !isTrialCarrier(row.key))
  const chart = t(`Phí vận chuyển theo ${step}`, `Shipping fees by ${step}`)
  return (
    <section id={sectionId('shipping')} aria-labelledby="rp-shipping">
      <CostHead {...{ vi }} id="rp-shipping" tone="fee" name={t('Phí vận chuyển', 'Shipping fees')} total={model.fee.now ?? 0} figure={model.feeEach} unit={t('mỗi vận đơn', 'per shipment')} help={help.feeEach}
        cause={shown.length > 1 && model.compareFee ? mainCause(vi, model.feeEach, model.feeRows) : null} />
      {model.carriers === null ? <Empty text={t('Phần so các hãng chờ máy chủ cập nhật.', 'The comparison by carrier needs a server update.')} />
        : delivery.shipmentsCreated + delivery.shipmentsDelivered + delivery.returnedToWarehouse === 0 ? <Empty text={t('Chưa có vận đơn nào trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'No shipments on these days. Pick a longer range.')} /> : (
          <>
            <div className="rp-table rp-carriers">
              <p className="rp-phone-help">
                <span><Name vi={vi} help={help.carrierFirstTry}>{t('Giao lần đầu', 'First attempt')}</Name></span>
                <span><Name vi={vi} help={help.carrierHours}>{t('Thời gian giao', 'Delivery time')}</Name></span>
              </p>
              <Table stack={false} containerClassName="overflow-visible">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Hãng', 'Carrier')}</TableHead>
                    <TableHead numeric>{t('Vận đơn', 'Shipments')}</TableHead>
                    <TableHead numeric>{t('Phí mỗi vận đơn', 'Fee per shipment')}</TableHead>
                    <TableHead numeric><Name vi={vi} help={help.carrierFirstTry}>{t('Giao lần đầu', 'First attempt')}</Name></TableHead>
                    <TableHead numeric><Name vi={vi} help={help.carrierHours}>{t('Thời gian giao', 'Delivery time')}</Name></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((row) => (
                    <TableRow key={row.code}>
                      <TableCell>{row.code ? row.name : t('Không ghi hãng', 'No carrier')}<i className="rp-share" aria-hidden><b style={{ width: `${(row.shipments / most) * 100}%` }} /></i></TableCell>
                      <TableCell numeric data-label={t('Vận đơn', 'Shipments')}>{num(row.shipments)}</TableCell>
                      <TableCell numeric data-label={t('Phí mỗi vận đơn', 'Fee per shipment')}>{show(feeOf(row), vnd)}{feeMove(row)}</TableCell>
                      <TableCell numeric data-label={t('Giao lần đầu', 'First attempt')}>{show(firstTry(row), rateText)}</TableCell>
                      <TableCell numeric data-label={t('Thời gian giao', 'Delivery time')}>{show(row.avgDeliveryHours, hours)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {quiet.length ? <ul className="rp-quiet">{quiet.map((row) => <li key={row.key}>{row.name}: {t('không gửi vận đơn mới', 'no new shipments')}</li>)}</ul> : null}
            </div>
            {bars.length > 1 && bars.some((bar) => bar.feeVnd) ? (
              <Block grow title={<Name vi={vi} help={help.feeByDay}>{chart}</Name>} aside={<span className="ov-muted">{moneyUnit(bars, (bar) => bar.feeVnd, vi)}</span>}>
                <MoneyColumns vi={vi} bars={bars} read={(bar) => bar.feeVnd} lines={(bar) => [vnd(bar.feeVnd), t(`${num(bar.shipments)} vận đơn`, `${num(bar.shipments)} shipments`)]} name={barName} label={chart} />
              </Block>
            ) : null}
          </>
        )}
    </section>
  )
}

/** Số vật liệu nêu tên; phần còn lại gom một dòng để cộng lại vẫn bằng tổng. */
const MATERIAL_ROWS = 7

function Packaging({ vi, model, help, ops, canOpen }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const priced = [...ops.materials].sort((a, b) => (b.costVnd ?? 0) - (a.costVnd ?? 0))
  const top = priced.length > MATERIAL_ROWS + 1 ? priced.slice(0, MATERIAL_ROWS) : priced
  const rest = priced.slice(top.length)
  const most = Math.max(1, priced[0]?.costVnd ?? 0)
  const links = ([['/app/packaging-materials', 'Vật liệu đóng gói', 'Packaging materials'], ['/app/packaging-costs', 'Bao bì theo từng SKU', 'Packaging by SKU']] as const).filter(([path]) => canOpen(path))
  return (
    <section id={sectionId('packaging')} aria-labelledby="rp-packaging">
      <CostHead {...{ vi }} id="rp-packaging" tone="packaging" name={t('Bao bì', 'Packaging')} total={model.packaging.now ?? 0} figure={model.packagingEach} unit={t('mỗi đơn', 'per order')} help={help.packagingEach}
        cause={model.comparePackaging ? mainCause(vi, model.packagingEach, model.packagingRows) : null} />
      {priced.length === 0 ? <Empty text={t('Chưa đóng kiện nào trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'No parcels packed on these days. Pick a longer range.')} /> : (
        <>
          <Block grow title={<Name vi={vi} help={help.materials}>{t('Vật liệu tốn tiền nhất', 'Costliest materials')}</Name>}>
          <ul className="rp-materials">
            {top.map((row) => (
              <li key={row.code || row.name}>
                <span>{shortName(row.name)}</span>
                <i aria-hidden><b style={{ width: `${((row.costVnd ?? 0) / most) * 100}%` }} /></i>
                <b>{row.costVnd === null ? <span className="ov-muted">{t('Chưa tính', 'Not priced')}</span> : vnd(row.costVnd)}</b>
              </li>
            ))}
            {rest.length ? <li data-rest><span>{t(`${num(rest.length)} loại khác`, `${num(rest.length)} others`)}</span><b>{vnd(sumOf(rest, (row) => row.costVnd ?? 0))}</b></li> : null}
          </ul>
          </Block>
          {priced.some((row) => row.costVnd === null) ? <p className="ov-note">{t('Chưa tính: túi zip của các kiện đóng trước khi hệ thống ghi giá túi, nên tiền bao bì thật cao hơn một chút.', 'Not priced: zip bags of parcels packed before bag prices were recorded, so the real cost is slightly higher.')}</p> : null}
        </>
      )}
      {links.length ? <p className="rp-links">{links.map(([path, viName, enName]) => <Link key={path} to={path} className="ov-link">{vi ? viName : enName}</Link>)}</p> : null}
    </section>
  )
}

function ShippingDetail({ vi, model, help, bars, barName, step, summary }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { delivery } = summary
  const hours = hoursText(vi)
  const none = t('Chưa có', 'None yet')
  const { carriers } = model
  if (carriers === null) return <Empty text={t('Phần so các hãng chờ máy chủ cập nhật.', 'The comparison by carrier needs a server update.')} />
  const [fee, first] = [feeOf, firstTry]
  const nameOf = (row: CarrierWork): string => (row.code ? row.name : t('Không ghi hãng', 'No carrier'))
  const show = (value: number | null, text: (value: number) => string): ReactNode => (value === null ? <span className="ov-muted">{none}</span> : text(value))
  const dayFee = (bar: FlowBar): number | null => (bar.shipments ? bar.feeVnd / bar.shipments : null)
  return (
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
            <SortTable vi={vi} caption={t(`Theo ${step}`, `By ${step}`)} rows={bars} id={(bar) => bar.date} columns={[
              { name: step.charAt(0).toUpperCase() + step.slice(1), by: (bar) => bar.date, cell: barName, total: t('Tổng', 'Total') },
              { name: t('Vận đơn đã gửi', 'Shipments sent'), numeric: true, by: (bar) => bar.shipments, cell: (bar) => num(bar.shipments), total: num(sumOf(bars, (bar) => bar.shipments)) },
              { name: t('Phí hãng thu (₫)', 'Carrier fees (₫)'), help: help.feeByDay, numeric: true, by: (bar) => bar.feeVnd, cell: (bar) => money(bar.feeVnd), total: money(sumOf(bars, (bar) => bar.feeVnd)) },
              { name: t('Phí mỗi vận đơn (₫)', 'Fee per shipment (₫)'), numeric: true, by: dayFee, cell: (bar) => show(dayFee(bar), money), total: model.feeEach.now === null ? none : money(model.feeEach.now) },
            ]} />
    </>
  )
}

function PackagingDetail({ vi, model, help, ops, bars, barName, step, category }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const sum = model.materials
  const none = t('Chưa có', 'None yet')
  const { load, oneStore } = category
  const kinds: Record<Material['kind'], string> = { box: t('Thùng', 'Box'), mailer: t('Túi niêm phong', 'Mailer'), cushioning: t('Vật tư chèn', 'Filler'), bag: t('Túi zip', 'Zip bag') }
  const count = (key: 'used' | 'fresh' | 'reused', name: string) => ({ name, numeric: true, by: (row: Material) => (row.used === 0 ? null : row[key]), cell: (row: Material) => (row.used === 0 ? none : num(row[key])), total: num(sum[key]) })
  const dayCost = (bar: FlowBar): number | null => (bar.packed ? bar.packagingVnd / bar.packed : null)
  return (
    <>
          <SortTable vi={vi} caption={t('Theo vật liệu', 'By material')} rows={ops.materials} id={(row) => row.code || row.name} columns={[
            { name: t('Vật liệu', 'Material'), by: (row) => row.name, cell: (row) => <>{row.name}{row.code ? <small>{row.code}</small> : null}</>, total: t('Tổng', 'Total') },
            { name: t('Loại', 'Kind'), by: (row) => kinds[row.kind], cell: (row) => kinds[row.kind], total: '' },
            count('used', t('Đã dùng', 'Used')), count('fresh', t('Mới', 'New')), count('reused', t('Tái sử dụng', 'Reused')),
            { name: t('Thành tiền (₫)', 'Cost (₫)'), numeric: true, by: (row) => row.costVnd, cell: (row) => (row.costVnd === null ? t('Chưa tính', 'Not priced') : money(row.costVnd)), total: money(sum.costVnd) },
            { name: t('Tiết kiệm (₫)', 'Saved (₫)'), help: help.saved, numeric: true, by: (row) => row.savedVnd, cell: (row) => money(row.savedVnd), total: money(sum.savedVnd) },
          ]} />
      {oneStore ? <Empty text={t('Bao bì theo loại hàng chỉ có khi xem tất cả sàn.', 'Packaging by product type is only available for all platforms together.')} />
        : load && !load.data ? <LoadBlock vi={vi} loading={load.loading} retry={load.retry} rows={4} detail={load.error} title={t('Chưa tải được bao bì theo loại hàng', 'Could not load packaging by product type')} />
          : category.rows.length ? (
            <SortTable vi={vi} caption={t('Theo loại hàng', 'By product type')} rows={category.rows} id={(row) => row.category} columns={[
              { name: t('Loại hàng', 'Product type'), by: (row) => categoryLabel(row.category, vi), cell: (row) => categoryLabel(row.category, vi) },
              { name: t('Đơn', 'Orders'), numeric: true, by: (row) => row.orders, cell: (row) => num(row.orders) },
              { name: t('Bao bì mỗi đơn (₫)', 'Per order (₫)'), help: help.category, numeric: true, by: (row) => row.avgPerOrderVnd, cell: (row) => (row.avgPerOrderVnd === null ? none : money(row.avgPerOrderVnd)) },
            ]} />
          ) : null}
      <SortTable vi={vi} caption={t(`Theo ${step}`, `By ${step}`)} rows={bars} id={(bar) => bar.date} columns={[
        { name: step.charAt(0).toUpperCase() + step.slice(1), by: (bar) => bar.date, cell: barName, total: t('Tổng', 'Total') },
        { name: t('Đơn đã đóng', 'Orders packed'), numeric: true, by: (bar) => bar.packed, cell: (bar) => num(bar.packed), total: num(sumOf(bars, (bar) => bar.packed)) },
        { name: t('Tiền bao bì (₫)', 'Packaging cost (₫)'), help: help.packagingByDay, numeric: true, by: (bar) => bar.packagingVnd, cell: (bar) => money(bar.packagingVnd), total: money(sumOf(bars, (bar) => bar.packagingVnd)) },
        { name: t('Bao bì mỗi đơn (₫)', 'Per order (₫)'), numeric: true, by: dayCost, cell: (bar) => { const cost = dayCost(bar); return cost === null ? none : money(cost) }, total: model.packagingEach.now === null ? none : money(model.packagingEach.now) },
      ]} />
    </>
  )
}

/** Mức đổi thường chỉ vài đồng nên ghi số, không vẽ thanh kẻo trông nghiêm trọng hơn thật. */
function ChangeRows({ vi, help, rows }: { vi: boolean; help: ReportHelp; rows: readonly Contribution[] }) {
  return (
    <Block title={<Name vi={vi} help={help.packagingChange}>{vi ? 'Vì sao bao bì mỗi đơn thay đổi' : 'Why packaging per order changed'}</Name>}>
      <ul className="rp-changes">
        {rows.map((row) => <li key={row.key}><b data-way={row.amount > 0 ? 'more' : 'less'}>{signed(row.amount)} ₫</b><span>{row.name}</span></li>)}
      </ul>
    </Block>
  )
}

export function CostSection(props: ReportProps) {
  const { vi, model, help, dates } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const hours = hoursText(vi)
  const name = t('Chi phí gửi hàng', 'Cost of sending')
  const parts = [t('Vận chuyển', 'Shipping'), t('Bao bì', 'Packaging')] as const
  const [fee, packaging] = [model.fee.now ?? 0, model.packaging.now ?? 0]
  const sum = model.materials
  const shippingRows: CompareRow[] = [
    { name: t('Vận đơn đã gửi', 'Shipments sent'), help: help.shipments, figure: model.shipments, show: countText, good: 0 },
    { name: t('Đơn đi trong vận đơn', 'Orders in shipments'), figure: model.ordersShipped, show: countText, good: 0 },
    { name: t('Vận đơn giao xong', 'Shipments delivered'), figure: model.delivered, show: countText, good: 0 },
    { name: t('Giao lần đầu', 'First attempt'), help: help.carrierFirstTry, figure: model.firstTry, show: rateText, points: true, enough: ENOUGH },
    { name: t('Thời gian giao', 'Delivery time'), help: help.carrierHours, figure: model.deliveryHours, show: hours, good: -1 },
    { name: t('Kiện quay về kho', 'Parcels back at the warehouse'), help: help.cameBack, figure: model.cameBack, show: countText, good: -1 },
    { name: t('Phí hãng thu', 'Carrier fees'), help: help.feeByDay, figure: model.fee, show: vnd, good: 0 },
    { name: t('Phí mỗi vận đơn', 'Fee per shipment'), help: help.feeEach, figure: model.feeEach, show: vnd, good: -1 },
  ]
  const packagingRows: CompareRow[] = [
    { name: t('Tiền bao bì', 'Packaging cost'), help: help.packagingByDay, figure: model.packaging, show: vnd, good: 0 },
    { name: t('Đơn đã đóng', 'Orders packed'), figure: model.ordersPacked, show: countText, good: 0 },
    { name: t('Bao bì mỗi đơn', 'Packaging per order'), help: help.packagingEach, figure: model.packagingEach, show: vnd, good: -1 },
    { name: t('Tái sử dụng', 'Reused'), help: help.reuse, figure: model.reuse, show: rateText, points: true, enough: ENOUGH },
    { name: t('Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'), help: help.saved, figure: { now: sum.savedVnd, before: model.oldMaterials?.savedVnd ?? null }, show: vnd },
  ]
  const changes = model.comparePackaging ? topChanges(model.packagingRows) : []
  return (
    <Section name={name} title={fee + packaging ? t(`Gửi hàng tốn ${vnd(fee + packaging)}`, `Sending cost ${vnd(fee + packaging)}`) : t('Chưa tốn tiền gửi hàng', 'Nothing spent on sending yet')}
      note={t('Phí hãng thu và tiền bao bì của các ngày đang xem', 'Carrier fees and packaging on the days in view')}
      tables={
        <FullTables vi={vi} section={name} dates={dates} details={[[parts[0], <ShippingDetail key="shipping" {...props} />], [parts[1], <PackagingDetail key="packaging" {...props} />]]} compare={
          <>
            <CompareTable vi={vi} caption={parts[0]} rows={shippingRows} {...dates} />
            <CompareTable vi={vi} caption={parts[1]} rows={packagingRows} {...dates} />
            {changes.length ? <ChangeRows vi={vi} help={help} rows={changes} /> : null}
          </>
        } />
      }>
      {fee + packaging ? <div className="rp-parts" aria-hidden><i data-tone="fee" style={{ flex: fee }} /><i data-tone="packaging" style={{ flex: packaging }} /></div> : null}
      <div className="rp-costs"><Shipping {...props} /><Packaging {...props} /></div>
    </Section>
  )
}

/* ——— Kho làm được bao nhiêu ——— */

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
      head={<p className="rp-staff-head"><span>{t('Nhân viên', 'Staff')}</span>{columns.map((column) => <span key={column.key}><Name vi={vi} help={column.help}>{column.name}</Name></span>)}</p>}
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

/** Số người mỗi trang của danh sách nhân viên. */
const STAFF_ROWS = 6

export function WarehouseSection({ vi, model, help, ops, dates, scope }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { packing, staff, issues } = ops
  const none = t('Chưa có', 'None yet')
  const show = (value: number | null, text: (value: number) => string): string => (value === null ? none : text(value))
  const oneDecimal = (value: number): string => num(value, 1)
  const name = t('Kho', 'Warehouse')
  if (staff.length === 0 && packing.parcels === 0 && packing.plans === 0 && issueCount(issues) === 0) {
    return <Section id="warehouse" name={name} title={t('Kho chưa làm việc', 'No warehouse work yet')}><Empty text={t('Chưa ai lấy hàng hay đóng gói trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'Nobody picked or packed on these days. Pick a longer range.')} /></Section>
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
    { name: t('Làm theo gợi ý đóng gói', 'Packing suggestions followed'), help: help.followed, figure: model.followed, show: rateText, points: true, enough: ENOUGH },
    { name: t('Sự cố trên 100 kiện', 'Issues per 100 parcels'), help: help.issues, figure: model.issues, show: oneDecimal, good: -1 },
    { name: t('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'), help: help.scan, figure: model.scan, show: rateText, points: true, enough: ENOUGH },
    { name: t('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'), help: help.photo, figure: model.photo, show: rateText, points: true, enough: ENOUGH },
  ]
  const quality = [
    { name: t('Làm theo gợi ý đóng gói', 'Packing suggestions followed'), help: help.followed, value: show(model.followed.now, rateText), delta: <Delta vi={vi} figure={model.followed} show={rateText} points enough={ENOUGH} /> },
    { name: t('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'), help: help.scan, value: show(model.scan.now, rateText), delta: <Delta vi={vi} figure={model.scan} show={rateText} points enough={ENOUGH} /> },
    { name: t('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'), help: help.photo, value: show(model.photo.now, rateText), delta: <Delta vi={vi} figure={model.photo} show={rateText} points enough={ENOUGH} /> },
    { name: t('Sự cố trên 100 kiện', 'Issues per 100 parcels'), help: help.issues, value: show(model.issues.now, oneDecimal), delta: <Delta vi={vi} figure={model.issues} show={oneDecimal} good={-1} /> },
  ]
  const perDay = model.parcelsEach.now
  return (
    <Section id="warehouse" name={name}
      title={<Name vi={vi} help={help.parcelsEach}>{perDay === null ? t('Chưa ghi được ai đóng gói', 'No named packers yet') : t(`Mỗi người đóng ${num(perDay, 1)} kiện một ngày`, `Each person packs ${num(perDay, 1)} parcels a day`)}</Name>}
      note={<><Delta vi={vi} figure={model.parcelsEach} show={oneDecimal} /> <Name vi={vi} help={help.average}>{t('So từng nhân viên với mức chung của kho', 'Each person against the warehouse average')}</Name></>}
      tables={
        <FullTables vi={vi} section={name} dates={dates} compare={<CompareTable vi={vi} rows={rows} {...dates} />} details={[[t('Chi tiết', 'Details'), (
          <div key="detail" className="rp-detail">
            {staff.length ? (
        <SortTable vi={vi} caption={t('Theo nhân viên', 'By staff member')} rows={staff} id={(row) => row.id || 'unknown'} columns={[
          { name: t('Nhân viên', 'Staff'), by: (row) => staffName(row, vi), cell: (row) => staffName(row, vi), total: t('Tất cả nhân viên', 'All staff') },
          { name: t('Món đã lấy', 'Units picked'), numeric: true, by: (row) => row.units, cell: (row) => num(row.units), total: num(model.units.now ?? 0) },
          { name: t('Món mỗi ngày làm', 'Units per working day'), help: help.unitsEach, numeric: true, by: (row) => each(row.units, row.pickDays), cell: (row: Staff) => show(each(row.units, row.pickDays), oneDecimal), total: show(day.units, oneDecimal) },
          { name: t('Nhóm đã đóng', 'Groups packed'), numeric: true, by: (row) => row.packGroups, cell: (row) => num(row.packGroups), total: num(packing.groups) },
          { name: t('Kiện đã đóng', 'Parcels packed'), numeric: true, by: (row) => row.parcels, cell: (row) => num(row.parcels), total: num(packing.parcels) },
          { name: t('Kiện mỗi ngày làm', 'Parcels per working day'), help: help.parcelsEach, numeric: true, by: (row) => each(row.parcels, row.packDays), cell: (row: Staff) => show(each(row.parcels, row.packDays), oneDecimal), total: show(day.parcels, oneDecimal) },
        ]} />
            ) : <Empty text={t('Chưa ghi được ai làm trong các ngày này.', 'No named staff on these days.')} />}
            {packing.plans ? (
              <Block title={<Name vi={vi} help={help.followed}>{t('Kế hoạch đóng gói', 'Packing plans')}</Name>}>
                <Split parts={[['good', t('Làm theo', 'Followed'), packing.followed], ['soft', t('Đã chỉnh', 'Adjusted'), packing.adjusted], ['rest', t('Từ chối', 'Rejected'), packing.rejected]]} />
              </Block>
            ) : null}
            {week ? (
              <Block title={<Name vi={vi} help={help.weekday}>{t('Kho bận vào thứ mấy', 'Busiest weekdays')}</Name>} aside={<span className="ov-muted">{t('kiện mỗi ngày', 'parcels a day')}</span>}>
      <ol className="rp-week">
        {week.map((item) => (
          <li key={item.date} data-top={item.average === busiest || undefined}>
            <span><b>{num(item.average, 1)}</b><i style={{ height: `${busiest ? (item.average / busiest) * 100 : 0}%` }} aria-hidden /></span><small>{weekday(item.date, vi, true)}</small>
          </li>
        ))}
      </ol>
              </Block>
            ) : null}
          </div>
        )]]} />
      }>
      <div className="rp-work">
        {named.length ? <StaffList {...{ vi, model, help, named, scope }} size={STAFF_ROWS} /> : <Empty text={t('Chưa ghi được ai làm trong các ngày này.', 'No named staff on these days.')} />}
        <div>
          <h3>{t('Chất lượng đóng gói', 'Packing quality')}</h3>
          <dl className="rp-quality">
            {quality.map((row) => <div key={row.name}><dt><Name vi={vi} help={row.help}>{row.name}</Name></dt><dd><b>{row.value}</b>{row.delta}</dd></div>)}
          </dl>
          {packing.suggestions.map((text) => <p key={text} className="ov-note">{text}</p>)}
        </div>
      </div>
    </Section>
  )
}
