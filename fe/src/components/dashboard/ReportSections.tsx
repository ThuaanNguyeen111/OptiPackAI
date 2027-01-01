import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { DashboardSummary, OrdersByDay } from '../../api/dashboard.api'
import type { CarrierWork, CategoryCost, Operations } from '../../api/operations.api'
import type { PackingReport } from '../../types/packing-plan'
import type { Loaded } from '../../hooks/useLoad'
import { perWorkDay, staffName } from '../../lib/operations'
import { hoursText, rateText, type ChangeStyle } from '../../lib/report-change'
import type { Figure, ReportModel } from '../../lib/report-model'
import { BACKLOG, comparableCarriers, isTrialCarrier, issueCount, packWaitSteps, parcelsByWeekday, pointDate, sumOf, topChanges, type BacklogPoint, type BacklogStage, type Contribution, type FlowBar } from '../../lib/report-operations'
import { rankStaff, reviewItems, type Ranked, type Review } from '../../lib/report-staff'
import { categoryLabel } from '../packing/product-models'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { REVIEW_KINDS, type ReportHelp } from './report-help'
import { MoneyColumns } from './ReportCharts'
import { Block, CompareTable, Delta, FullTables, Name, Paged, SortTable, Split, type CompareRow } from './ReportParts'
import { BACKLOG_NAMES, moneyUnit, PACK_WAIT_NAMES, sectionId, STAGE_NAMES, type ReportView } from './report-views'
import { LoadBlock } from './LoadBlock'
import { Empty } from './OperationBlocks'
import { dayMonth, money, num, signed, vnd, weekday } from './overview-format'

/* Đọc từ trên xuống: 4 chỉ số chính, đơn đang ở khâu nào, chi phí giao hàng, năng suất kho.
   Mỗi số chỉ nằm một chỗ; số ít xem nằm trong Bảng số đầy đủ. */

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

/** Tỷ lệ từ mức này trở lên mới coi là tốt. */
const ENOUGH = 0.8
const countText = (value: number): string => num(value)
const each = (value: number, days: number): number | null => (days ? value / days : null)
const feeOf = (row: CarrierWork): number | null => each(row.feeVnd, row.shipments)
const firstTry = (row: CarrierWork): number | null => each(row.firstAttempts, row.delivered)

/** Đầu khối: tên mục, rồi số tổng đứng riêng, rồi ghi chú. */
function Section({ id, name, title, total, note, tables, children }: { id?: ReportView; name: string; title: ReactNode; total?: string; note?: ReactNode; tables?: ReactNode; children: ReactNode }) {
  return (
    <section id={id && sectionId(id)} className="ov-card rp-section" aria-label={name}>
      <header>
        <div><h2>{title}</h2>{total ? <strong className="rp-total">{total}</strong> : null}{note ? <p>{note}</p> : null}</div>
        {tables}
      </header>
      {children}
    </section>
  )
}

/* ——— Bốn chỉ số chính ——— */

/** Chỉ tính đơn đã giao: còn đơn quá hạn thì thời gian giảm chưa phải tin tốt, tăng thì vẫn là tin xấu. */
const leadMood = (stuck: number, { now, before }: Figure): 0 | -1 => (stuck && (now ?? 0) < (before ?? 0) ? 0 : -1)

export function KeyFigures({ vi, model, help, ops }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const hours = hoursText(vi)
  const stuck = ops.backlog?.toPack?.stuck ?? 0
  const items: ({ name: string; help: ReportHelp[keyof ReportHelp]; figure: Figure; good?: 1 | -1 | 0; note?: string } & ChangeStyle)[] = [
    { name: t('Thời gian hoàn tất đơn', 'Time to complete an order'), help: help.lead, figure: model.lead, show: hours, kind: 'time', good: leadMood(stuck, model.lead),
      note: t('Chỉ tính đơn đã giao', 'Delivered orders only') + (stuck ? t(`, chưa gồm ${num(stuck)} đơn quá hạn`, `, without the ${num(stuck)} overdue ones`) : '') },
    { name: t('Phí mỗi vận đơn', 'Fee per shipment'), help: help.feeEach, figure: model.feeEach, show: vnd, kind: 'price', good: -1 },
    { name: t('Bao bì mỗi đơn', 'Packaging per order'), help: help.packagingEach, figure: model.packagingEach, show: vnd, kind: 'price', good: -1 },
    { name: t('Kiện mỗi người mỗi ngày', 'Parcels per person per day'), help: help.parcelsEach, figure: model.parcelsEach, show: (value) => num(value, 1), unit: t('kiện', 'parcels') },
  ]
  return (
    <dl className="rp-keys" aria-label={t('Chỉ số chính', 'Key figures')}>
      {items.map(({ name, help: about, note, ...item }) => (
        <div key={name}>
          <dt><Name vi={vi} help={about}>{name}</Name></dt>
          <dd>
            <strong data-none={item.figure.now === null || undefined}>{item.figure.now === null ? t('Chưa có', 'None yet') : item.show(item.figure.now)}</strong>
            <span><Delta vi={vi} {...item} />{note ? <small>{note}</small> : null}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

/* ——— Đơn đang xử lý ——— */

const TIMES = ['placedToPacked', 'packedToShipped', 'shippedToDelivered'] as const satisfies readonly (keyof typeof STAGE_NAMES)[]

export function HandlingSection(props: ReportProps) {
  const { vi, model, help, summary, ops, bars, backlog, today, barName, step, dates } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const w = vi ? 0 : 1
  const { express } = summary
  const hours = hoursText(vi)
  const rows: CompareRow[] = [
    { name: t('Đơn nhận', 'Orders received'), figure: model.flow.received, show: countText, unit: t('đơn', 'orders'), good: 0 },
    { name: t('Đơn đóng xong', 'Orders packed'), figure: model.flow.packed, show: countText, unit: t('đơn', 'orders'), good: 0 },
    { name: model.inOrders ? t('Đơn gửi đi', 'Orders shipped') : t('Vận đơn gửi đi', 'Shipments sent'), figure: model.flow.shipped, show: countText, unit: model.inOrders ? t('đơn', 'orders') : t('vận đơn', 'shipments'), good: 0 },
    { name: t('Đơn giao xong', 'Orders delivered'), figure: model.flow.delivered, show: countText, unit: t('đơn', 'orders'), good: 0 },
    { name: t('Đơn bị hủy', 'Orders canceled'), figure: model.canceled, show: countText, unit: t('đơn', 'orders'), good: -1 },
    { name: t('Đơn nhận đã giao xong', 'Received orders delivered'), help: help.finished, figure: model.finished, show: rateText, points: true, enough: ENOUGH },
    { name: t('Thời gian hoàn tất đơn', 'Time to complete an order'), help: help.lead, figure: model.lead, show: hours, kind: 'time', good: -1 },
    ...model.stages.map((stage): CompareRow => ({ name: STAGE_NAMES[stage.key][vi ? 0 : 1], help: help[stage.key], figure: stage.hours, show: hours, kind: 'time', good: -1 })),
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
  const title = !now || pointDate(now) === today ? t('Đơn đang xử lý', 'Orders in progress') : t(`Đơn đang xử lý cuối ngày ${dayMonth(now.date)}`, `Orders in progress at the end of ${dayMonth(now.date)}`)
  const note = !now ? t('Số đơn ở từng khâu chờ máy chủ cập nhật. Các số khác vẫn đúng.', 'Orders at each stage need a server update. Every other figure still works.')
    : all === 0 ? t('Không còn đơn nào đang chờ.', 'No orders are waiting.')
      : stuck && wait ? <strong className="rp-bad">{t(`${num(stuck)} đơn chờ đóng quá ${num(wait.stuckAfterDays)} ngày, lâu nhất ${num(wait.oldestDays ?? 0)} ngày`, `${num(stuck)} waiting to be packed over ${num(wait.stuckAfterDays)} days, the oldest ${num(wait.oldestDays ?? 0)} days`)}</strong> : null
  /** Ngày nhiều đơn nhất của một khâu, để biết hôm nay đang cao hay thấp. */
  const peak = (stage: BacklogStage): string | null => {
    const high = Math.max(0, ...days.map((day) => day[stage]))
    const top = days.findLast((day) => day[stage] === high)
    if (days.length < 2 || !high || !top) return null
    return top === now ? t('đang cao nhất', 'at its highest') : t(`nhiều nhất ${dayMonth(top.date)}: ${num(high)}`, `most on ${dayMonth(top.date)}: ${num(high)}`)
  }
  const steps = packWaitSteps(wait)
  const most = now ? Math.max(1, ...BACKLOG.map((stage) => now[stage])) : 1
  const timed = ops.completion?.orders ?? 0
  return (
    <Section id="handling" name={t('Xử lý đơn', 'Order handling')} title={<Name vi={vi} help={help.backlog}>{title}</Name>} total={now ? num(all) : undefined} note={note} tables={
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
      <div className="rp-stages">
        {now ? (
          <ul className="rp-waiting" aria-label={t('Số đơn ở từng khâu', 'Orders at each stage')}>
            {BACKLOG.map((stage) => (
              <li key={stage}>
                <span>{BACKLOG_NAMES[stage][w]}</span>
                <span className="rp-bar">
                  {now[stage] ? (
                    <i aria-hidden data-stage={stage} style={{ '--part': now[stage] / most } as CSSProperties}>
                      {stage === 'toPack' ? steps.map((row) => <i key={row.step} data-step={row.step} style={{ flex: row.orders }} />) : null}
                    </i>
                  ) : null}
                  <b>{num(now[stage])}<span className="sr-only"> {t('đơn', 'orders')}</span></b>
                  {peak(stage) ? <small>{peak(stage)}</small> : null}
                </span>
                {stage === 'toPack' && now.toPack && steps.length ? (
                  <ul>{steps.map((row) => <li key={row.step}><i data-step={row.step} aria-hidden /><b>{num(row.orders)}</b> {PACK_WAIT_NAMES[row.step][w]}</li>)}</ul>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="rp-block rp-times">
          <div className="rp-block-head"><h3>{t('Thời gian xử lý trung bình', 'Average handling time')}</h3>{timed ? <span className="ov-muted">{t(`${num(timed)} đơn đã giao`, `${num(timed)} delivered orders`)}</span> : null}</div>
          <dl>
            {TIMES.map((time) => {
              const took = model.stages.find((item) => item.key === time)?.hours
              return (
                <div key={time}>
                  <dt><Name vi={vi} help={help[time]}>{STAGE_NAMES[time][w]}</Name></dt>
                  <dd>{took ? <><b>{hours(took.now ?? 0)}</b><Delta vi={vi} figure={took} show={hours} kind="time" good={-1} /></> : <span className="ov-muted">{t('Chưa có', 'None yet')}</span>}</dd>
                </div>
              )
            })}
            <div>
              <dt><Name vi={vi} help={help.express}>{t('Hỏa tốc đúng hẹn', 'Express on time')}</Name></dt>
              <dd>
                {express.total === 0 ? <span className="ov-muted">{t('Không có đơn tới hạn', 'None were due')}</span> : (
                  <>
                    <b>{model.express.now === null ? t('Chưa có', 'None yet') : rateText(model.express.now)}</b>
                    <span className="rp-late">
                      <Delta vi={vi} figure={model.express} show={rateText} points enough={ENOUGH} />
                      {express.late > 0 ? <strong className="rp-bad">{t(`${num(express.late)} đơn trễ`, `${num(express.late)} late`)}</strong> : null}
                    </span>
                  </>
                )}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </Section>
  )
}

/* ——— Chi phí giao hàng ——— */

type Material = Operations['materials'][number]

/** Bỏ phần quy cách khỏi tên thùng để danh sách dễ đọc; tên đủ nằm trong Bảng số đầy đủ. */
const shortName = (name: string): string => name.replace(/ · \d lớp| lọt lòng/g, '')

/** Hãng hoặc vật liệu kéo số chung đi cùng chiều nhiều nhất. Phải xem từ hai bên trở lên mới có nghĩa. */
function mainCause(vi: boolean, figure: { now: number | null; before: number | null }, rows: readonly Contribution[]): string | null {
  if (figure.now === null || figure.before === null) return null
  const moved = Math.round(figure.now) - Math.round(figure.before)
  const row = moved ? topChanges(rows, rows.length).find((item) => item.amount > 0 === moved > 0 && !isTrialCarrier(item.key)) : undefined
  if (!row) return null
  return vi ? `${moved > 0 ? 'Tăng' : 'Giảm'} chủ yếu do ${shortName(row.name)}` : `${moved > 0 ? 'Up' : 'Down'} mainly because of ${shortName(row.name)}`
}

function Carriers({ vi, model, help, summary }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { delivery } = summary
  const hours = hoursText(vi)
  const none = t('Chưa có', 'None yet')
  const carriers = model.carriers ?? []
  const { shown, aside } = comparableCarriers(carriers)
  const show = (value: number | null, text: (value: number) => string): ReactNode => (value === null ? <span className="ov-muted">{none}</span> : text(value))
  /** Phí của chính hãng đó so với khoảng trước. */
  const feeMove = (row: CarrierWork): ReactNode => {
    if (!model.compareFee) return null
    const old = model.oldCarriers?.find((item) => item.code === row.code)
    const before = old ? feeOf(old) : null
    return before === null ? <small className="ov-muted">{t('trước chưa gửi', 'not used before')}</small> : <small><Delta vi={vi} figure={{ now: feeOf(row), before }} show={vnd} kind="price" good={-1} /></small>
  }
  // Hãng không còn gửi hàng vẫn có thể là hãng được nhắc ở đầu phần này, nên phải nói ra.
  const quiet = [
    ...aside.map((row) => ({ key: row.code, name: row.name })),
    ...(model.compareFee ? topChanges(model.feeRows) : []).filter((row) => !carriers.some((carrier) => (carrier.code || 'unnamed') === row.key)),
  ].filter((row) => row.key !== '' && row.key !== 'unnamed' && !isTrialCarrier(row.key))
  const sent = delivery.shipmentsCreated + delivery.shipmentsDelivered + delivery.returnedToWarehouse
  const cause = shown.length > 1 && model.compareFee ? mainCause(vi, model.feeEach, model.feeRows) : null
  return (
    <div id={sectionId('shipping')} className="rp-block" data-area="carriers">
      <div className="rp-block-head"><h3>{t('So sánh hãng vận chuyển', 'Carriers compared')}</h3>{cause ? <span className="ov-muted">{cause}</span> : null}</div>
      {model.carriers === null ? <Empty text={t('Phần so các hãng chờ máy chủ cập nhật.', 'The comparison by carrier needs a server update.')} />
        : sent === 0 ? <Empty text={t('Chưa có vận đơn nào trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'No shipments on these days. Pick a longer range.')} /> : (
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
                      <TableCell>{row.code ? row.name : t('Không ghi hãng', 'No carrier')}</TableCell>
                      <TableCell numeric data-label={t('Vận đơn', 'Shipments')}>{num(row.shipments)}</TableCell>
                      <TableCell numeric data-label={t('Phí mỗi vận đơn', 'Fee per shipment')}>{show(feeOf(row), vnd)}{feeMove(row)}</TableCell>
                      <TableCell numeric data-label={t('Giao lần đầu', 'First attempt')}>{show(firstTry(row), rateText)}</TableCell>
                      <TableCell numeric data-label={t('Thời gian giao', 'Delivery time')}>{show(row.avgDeliveryHours, hours)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {quiet.length ? <ul className="rp-quiet">{quiet.map((row) => <li key={row.key}>{row.name}: {t('không phát sinh vận đơn', 'no new shipments')}</li>)}</ul> : null}
            </div>
        )}
    </div>
  )
}

function DailyFees({ vi, help, bars, barName, step }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  if (bars.length < 2 || !bars.some((bar) => bar.feeVnd)) return null
  const chart = t(`Phí vận chuyển theo ${step}`, `Shipping fees by ${step}`)
  return (
    <div data-area="days" className="rp-days">
      <Block grow title={<Name vi={vi} help={help.feeByDay}>{chart}</Name>} aside={<span className="ov-muted">{moneyUnit(bars, (bar) => bar.feeVnd, vi)}</span>}>
        <MoneyColumns vi={vi} bars={bars} read={(bar) => bar.feeVnd} lines={(bar) => [vnd(bar.feeVnd), t(`${num(bar.shipments)} vận đơn`, `${num(bar.shipments)} shipments`)]} name={barName} label={chart} />
      </Block>
    </div>
  )
}

/** Số vật liệu nêu tên; phần còn lại gom một dòng để cộng lại vẫn bằng tổng. */
const MATERIAL_ROWS = 7

function Materials({ vi, model, help, ops, canOpen }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const priced = [...ops.materials].sort((a, b) => (b.costVnd ?? 0) - (a.costVnd ?? 0))
  const top = priced.length > MATERIAL_ROWS + 1 ? priced.slice(0, MATERIAL_ROWS) : priced
  const rest = priced.slice(top.length)
  const most = Math.max(1, priced[0]?.costVnd ?? 0)
  const links = ([['/app/packaging-materials', 'Vật liệu đóng gói', 'Packaging materials'], ['/app/packaging-costs', 'Bao bì theo từng SKU', 'Packaging by SKU']] as const).filter(([path]) => canOpen(path))
  const cause = model.comparePackaging ? mainCause(vi, model.packagingEach, model.packagingRows) : null
  return (
    <div id={sectionId('packaging')} className="rp-block" data-area="materials">
      <div className="rp-block-head"><h3><Name vi={vi} help={help.materials}>{t('Chi phí theo vật liệu', 'Cost by material')}</Name></h3>{cause ? <span className="ov-muted">{cause}</span> : null}</div>
      {priced.length === 0 ? <Empty text={t('Chưa đóng kiện nào trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'No parcels packed on these days. Pick a longer range.')} /> : (
        <>
          <ul className="rp-materials">
            {top.map((row) => (
              <li key={row.code || row.name}>
                <span>{shortName(row.name)}</span>
                <b>{row.costVnd === null ? <span className="ov-muted">{t('Chưa tính', 'Not priced')}</span> : vnd(row.costVnd)}</b>
                {row.costVnd ? <i aria-hidden style={{ '--part': row.costVnd / most } as CSSProperties} /> : null}
              </li>
            ))}
            {rest.length ? <li data-rest><span>{t(`${num(rest.length)} loại khác`, `${num(rest.length)} others`)}</span><b>{vnd(sumOf(rest, (row) => row.costVnd ?? 0))}</b></li> : null}
          </ul>
          {priced.some((row) => row.costVnd === null) ? <p className="ov-note">{t('Chưa tính: túi zip của các kiện đóng trước khi hệ thống ghi giá túi, nên tiền bao bì thật cao hơn một chút.', 'Not priced: zip bags of parcels packed before bag prices were recorded, so the real cost is slightly higher.')}</p> : null}
        </>
      )}
      {links.length ? <p className="rp-links">{links.map(([path, viName, enName]) => <Link key={path} to={path} className="ov-link">{vi ? viName : enName}</Link>)}</p> : null}
    </div>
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
  const { vi, model, help, dates, ops, summary } = props
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const hours = hoursText(vi)
  const name = t('Chi phí giao hàng', 'Delivery costs')
  const parts = [t('Vận chuyển', 'Shipping'), t('Bao bì', 'Packaging')] as const
  const [fee, packaging] = [model.fee.now ?? 0, model.packaging.now ?? 0]
  const sum = model.materials
  const { shipmentsCreated, shipmentsDelivered, returnedToWarehouse } = summary.delivery
  if (shipmentsCreated + shipmentsDelivered + returnedToWarehouse + ops.materials.length + fee + packaging === 0) {
    return <Section id="shipping" name={name} title={t('Chưa có chi phí giao hàng', 'No delivery costs yet')}><Empty text={t('Chưa tạo vận đơn hay đóng kiện nào trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'No shipments created or parcels packed on these days. Pick a longer range.')} /></Section>
  }
  const shippingRows: CompareRow[] = [
    { name: t('Vận đơn đã gửi', 'Shipments sent'), help: help.shipments, figure: model.shipments, show: countText, unit: t('vận đơn', 'shipments'), good: 0 },
    { name: t('Đơn đi trong vận đơn', 'Orders in shipments'), figure: model.ordersShipped, show: countText, unit: t('đơn', 'orders'), good: 0 },
    { name: t('Vận đơn giao xong', 'Shipments delivered'), figure: model.delivered, show: countText, unit: t('vận đơn', 'shipments'), good: 0 },
    { name: t('Giao lần đầu', 'First attempt'), help: help.carrierFirstTry, figure: model.firstTry, show: rateText, points: true, enough: ENOUGH },
    { name: t('Thời gian giao', 'Delivery time'), help: help.carrierHours, figure: model.deliveryHours, show: hours, kind: 'time', good: -1 },
    { name: t('Kiện quay về kho', 'Parcels back at the warehouse'), help: help.cameBack, figure: model.cameBack, show: countText, unit: t('kiện', 'parcels'), good: -1 },
    { name: t('Phí hãng thu', 'Carrier fees'), help: help.feeByDay, figure: model.fee, show: vnd, good: 0 },
    { name: t('Phí mỗi vận đơn', 'Fee per shipment'), help: help.feeEach, figure: model.feeEach, show: vnd, kind: 'price', good: -1 },
  ]
  const packagingRows: CompareRow[] = [
    { name: t('Tiền bao bì', 'Packaging cost'), help: help.packagingByDay, figure: model.packaging, show: vnd, good: 0 },
    { name: t('Đơn đã đóng', 'Orders packed'), figure: model.ordersPacked, show: countText, unit: t('đơn', 'orders'), good: 0 },
    { name: t('Bao bì mỗi đơn', 'Packaging per order'), help: help.packagingEach, figure: model.packagingEach, show: vnd, kind: 'price', good: -1 },
    { name: t('Tái sử dụng', 'Reused'), help: help.reuse, figure: model.reuse, show: rateText, points: true, enough: ENOUGH },
    { name: t('Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'), help: help.saved, figure: { now: sum.savedVnd, before: model.oldMaterials?.savedVnd ?? null }, show: vnd },
  ]
  const changes = model.comparePackaging ? topChanges(model.packagingRows) : []
  return (
    <Section name={name} title={name} total={vnd(fee + packaging)} tables={
        <FullTables vi={vi} section={name} dates={dates} details={[[parts[0], <ShippingDetail key="shipping" {...props} />], [parts[1], <PackagingDetail key="packaging" {...props} />]]} compare={
          <>
            <CompareTable vi={vi} caption={parts[0]} rows={shippingRows} {...dates} />
            <CompareTable vi={vi} caption={parts[1]} rows={packagingRows} {...dates} />
            {changes.length ? <ChangeRows vi={vi} help={help} rows={changes} /> : null}
          </>
        } />
      }>
      <div className="rp-costs">
        <div data-area="split" className="rp-parts">
          <p><i data-tone="fee" aria-hidden />{t('Phí vận chuyển', 'Shipping fees')} <b>{vnd(fee)}</b></p>
          <p><i data-tone="packaging" aria-hidden />{t('Bao bì', 'Packaging')} <b>{vnd(packaging)}</b></p>
          <div aria-hidden>{fee + packaging ? <><i data-tone="fee" style={{ flex: fee }} /><i data-tone="packaging" style={{ flex: packaging }} /></> : null}</div>
        </div>
        <Carriers {...props} /><DailyFees {...props} /><Materials {...props} />
      </div>
    </Section>
  )
}

/* ——— Kho ——— */

type Staff = Operations['staff'][number]
/** Số người mỗi trang của bảng xếp hạng. */
const STAFF_ROWS = 6

/** Xếp hạng một việc. Số mỗi ngày là số chính, thanh cùng tỷ lệ đứng ngay cạnh; mức hơn kém trung bình kho ghi thành cột. */
function Ranking({ vi, job, rows, average, help, scope }: { vi: boolean; job: 'pick' | 'pack'; rows: readonly Ranked[]; average: number | null; help: ReportHelp[keyof ReportHelp]; scope: string }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const pick = job === 'pick'
  const name = pick ? t('Năng suất lấy hàng', 'Picking output') : t('Năng suất đóng gói', 'Packing output')
  const most = Math.max(...rows.map((row) => row.average), 0) || 1
  const units = pick ? t('món', 'units') : t('kiện', 'parcels')
  const versus = (mine: number): ReactNode => {
    const gap = (Math.round(mine * 10) - Math.round((average ?? mine) * 10)) / 10
    if (!gap) return t('bằng', 'equal')
    return gap > 0 ? <><ArrowUp aria-hidden />{t('hơn', 'above')} {num(gap, 1)}</> : <><ArrowDown aria-hidden />{t('kém', 'below')} {num(-gap, 1)}</>
  }
  return (
    <div className="rp-block rp-rank" data-area={job} data-job={job}>
      <div className="rp-block-head"><h3><Name vi={vi} help={help}>{name}</Name></h3>{rows.length && average !== null ? <span className="ov-muted">{t('Trung bình kho', 'Warehouse average')} <b>{num(average, 1)}</b> {pick ? t('món/ngày', 'units/day') : t('kiện/ngày', 'parcels/day')}</span> : null}</div>
      {rows.length === 0 ? <Empty text={pick ? t('Chưa ghi nhận ai lấy hàng trong các ngày này.', 'Nobody picked on these days.') : t('Chưa ghi nhận ai đóng gói trong các ngày này.', 'Nobody packed on these days.')} /> : (
        <Paged key={scope} vi={vi} rows={rows} size={STAFF_ROWS} name={name}
          head={<p className="rp-rank-row rp-rank-head" aria-hidden><span /><span>{t('Nhân viên', 'Staff')}</span><span>{t('Mỗi ngày', 'Per day')}</span><span /><span>{t('So với trung bình', 'Against average')}</span></p>}
          item={({ row, rank, admin, average: mine, total, days }) => (
            <li key={row.id} className="rp-rank-row">
              <span>{rank === null ? '' : num(rank)}</span>
              <span>{staffName(row, vi)}<small>{admin ? `${t('Quản trị', 'Admin')} · ` : ''}{num(total)} {units} · {num(days)} {t('ngày', days === 1 ? 'day' : 'days')}</small></span>
              <b>{num(mine, 1)}<span className="sr-only"> {units} {t('mỗi ngày', 'a day')}</span></b>
              <i aria-hidden style={{ '--part': mine / most } as CSSProperties} />
              <span>{versus(mine)}<span className="sr-only"> {t('so với trung bình kho', 'against the warehouse average')}</span></span>
            </li>
          )} />
      )}
    </div>
  )
}

type Rate = { name: string; help: ReportHelp[keyof ReportHelp]; figure: Figure }

/** Ba tỷ lệ cùng thang 0 đến 100, thấp nhất đứng đầu; sự cố không phải tỷ lệ nên là một dòng riêng. */
function Quality({ vi, rates, issues }: { vi: boolean; rates: readonly Rate[]; issues: ReactNode }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const sorted = [...rates].sort((a, b) => (a.figure.now ?? 2) - (b.figure.now ?? 2))
  return (
    <div className="rp-block" data-area="quality">
      <div className="rp-block-head"><h3>{t('Chất lượng đóng gói', 'Packing quality')}</h3></div>
      <dl className="rp-quality">
        {sorted.map(({ name, help, figure }) => (
          <div key={name} data-low={(figure.now !== null && figure.now < ENOUGH) || undefined}>
            <dt><Name vi={vi} help={help}>{name}</Name></dt>
            <dd><b>{figure.now === null ? t('Chưa có', 'None yet') : rateText(figure.now)}</b><Delta vi={vi} figure={figure} show={rateText} points enough={ENOUGH} /></dd>
            {figure.now === null ? null : <dd className="rp-scale" aria-hidden style={{ '--now': figure.now } as CSSProperties}><i /></dd>}
          </div>
        ))}
      </dl>
      {issues}
    </div>
  )
}

/** Các mã nhân viên báo lặp lại, gom theo việc cần làm. */
function ReviewList({ vi, help, review }: { vi: boolean; help: ReportHelp[keyof ReportHelp]; review: Review }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  return (
    <div className="rp-block" data-area="review">
      <div className="rp-block-head"><h3><Name vi={vi} help={help}>{t('Mục cần xem lại', 'Items to review')}</Name></h3></div>
      {review.groups.map(({ kind, codes }) => (
        <div key={kind} className="rp-review">
          <h4>{REVIEW_KINDS[kind][vi ? 0 : 1]}</h4>
          <ul>{codes.map(({ code, count }) => <li key={code}><span>{code}</span><b>{num(count)} {t('lần', count === 1 ? 'time' : 'times')}</b></li>)}</ul>
        </div>
      ))}
      {review.lines.map((line) => <p key={line} className="rp-review">{line}</p>)}
    </div>
  )
}

export function WarehouseSection({ vi, model, help, ops, dates, scope }: ReportProps) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { packing, staff, issues } = ops
  const none = t('Chưa có', 'None yet')
  const show = (value: number | null, text: (value: number) => string): string => (value === null ? none : text(value))
  const oneDecimal = (value: number): string => num(value, 1)
  const name = t('Kho', 'Warehouse')
  const title = t('Năng suất kho', 'Warehouse output')
  const ranks = useMemo(() => ({ pick: rankStaff(staff, 'pick'), pack: rankStaff(staff, 'pack') }), [staff])
  const review = useMemo(() => reviewItems(packing), [packing])
  if (staff.length === 0 && packing.parcels === 0 && packing.plans === 0 && issueCount(issues) === 0) {
    return <Section id="warehouse" name={name} title={t('Chưa có hoạt động kho', 'No warehouse activity yet')}><Empty text={t('Chưa ai lấy hàng hay đóng gói trong các ngày này. Chọn khoảng ngày dài hơn để xem.', 'Nobody picked or packed on these days. Pick a longer range.')} /></Section>
  }
  const week = parcelsByWeekday(ops.trend)
  const busiest = Math.max(0, ...(week ?? []).map((day) => day.average))
  const day = perWorkDay(staff)
  const rows: CompareRow[] = [
    { name: t('Món đã lấy', 'Units picked'), figure: model.units, show: countText, unit: t('món', 'units'), good: 0 },
    { name: t('Món lấy mỗi ngày làm', 'Units per working day'), help: help.unitsEach, figure: model.unitsEach, show: oneDecimal, unit: t('món', 'units') },
    { name: t('Kiện đã đóng', 'Parcels packed'), figure: model.parcels, show: countText, unit: t('kiện', 'parcels'), good: 0 },
    { name: t('Kiện đóng mỗi ngày làm', 'Parcels per working day'), help: help.parcelsEach, figure: model.parcelsEach, show: oneDecimal, unit: t('kiện', 'parcels') },
    { name: t('Làm theo gợi ý đóng gói', 'Packing suggestions followed'), help: help.followed, figure: model.followed, show: rateText, points: true, enough: ENOUGH },
    { name: t('Sự cố trên 100 kiện', 'Issues per 100 parcels'), help: help.issues, figure: model.issues, show: oneDecimal, unit: t('sự cố', 'issues'), good: -1 },
    { name: t('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'), help: help.scan, figure: model.scan, show: rateText, points: true, enough: ENOUGH },
    { name: t('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'), help: help.photo, figure: model.photo, show: rateText, points: true, enough: ENOUGH },
  ]
  const rates: Rate[] = [
    { name: t('Làm theo gợi ý đóng gói', 'Packing suggestions followed'), help: help.followed, figure: model.followed },
    { name: t('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'), help: help.scan, figure: model.scan },
    { name: t('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'), help: help.photo, figure: model.photo },
  ]
  // Hai bảng lệch nhau nhiều thì khối nhỏ nhất lên lấp chỗ dưới bảng ngắn, không để nửa khung trống.
  const seen = (rows: readonly Ranked[]): number => Math.min(STAFF_ROWS, rows.length)
  const gap = seen(ranks.pick) - seen(ranks.pack)
  const hasReview = review.groups.length + review.lines.length > 0
  return (
    <Section id="warehouse" name={name} title={title} tables={
        <FullTables vi={vi} section={name} dates={dates} compare={<CompareTable vi={vi} rows={rows} {...dates} />} details={[[t('Chi tiết', 'Details'), (
          <div key="detail" className="rp-detail">
            {staff.length ? (
        <SortTable vi={vi} caption={t('Theo nhân viên', 'By staff member')} rows={staff} id={(row) => row.id || 'unknown'} columns={[
          { name: t('Nhân viên', 'Staff'), by: (row) => staffName(row, vi), cell: (row) => staffName(row, vi), total: t('Cả kho', 'Whole warehouse') },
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
      <div className="rp-work" data-short={Math.abs(gap) > 2 ? (gap > 0 ? 'pack' : 'pick') : undefined} data-review={hasReview || undefined}>
        <Ranking {...{ vi, scope }} job="pick" rows={ranks.pick} average={model.unitsEach.now} help={help.rankPick} />
        <Ranking {...{ vi, scope }} job="pack" rows={ranks.pack} average={model.parcelsEach.now} help={help.rankPack} />
        <Quality vi={vi} rates={rates} issues={
          <p className="rp-issues"><span><Name vi={vi} help={help.issues}>{t('Sự cố trên 100 kiện', 'Issues per 100 parcels')}</Name></span> <b>{show(model.issues.now, oneDecimal)}</b> <Delta vi={vi} figure={model.issues} show={oneDecimal} unit={t('sự cố', 'issues')} good={-1} /></p>
        } />
        {hasReview ? <ReviewList vi={vi} help={help.review} review={review} /> : null}
      </div>
    </Section>
  )
}
