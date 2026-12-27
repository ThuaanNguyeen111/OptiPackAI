import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { OrdersBucket } from '../../api/dashboard.api'
import type { Operations } from '../../api/operations.api'
import { orderSteps, type OrderStep } from '../../lib/dashboard-money'
import { materialTotals, perWorkDay, staffName, timeStages, type TimeStage } from '../../lib/operations'
import { HelpLabel, type HelpContent } from '../ui/HelpTip'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { num, percent, vnd } from './overview-format'
import type { OperationsHelpKey } from './operations-help'

export type Help = Record<OperationsHelpKey, HelpContent>
const missing = (vi: boolean): string => (vi ? 'Chưa có' : 'None yet')

const STEPS: Record<OrderStep['key'], { vi: string; en: string }> = {
  received: { vi: 'Nhận', en: 'Received' },
  packed: { vi: 'Đã đóng gói', en: 'Packed' },
  shipped: { vi: 'Đã gửi đi', en: 'Shipped' },
  delivered: { vi: 'Đã giao', en: 'Delivered' },
}

/** Đơn nhận đã đi tới đâu, kèm tỷ lệ hoàn tất vì cùng một mẫu số. */
export function OrderJourney({ vi, bucket, help, title }: { vi: boolean; bucket: OrdersBucket; help: Help; title: ReactNode }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const received = bucket.ordersReceived
  return (
    <>
      {title}
      <div className="ov-rate">
        <p><HelpLabel help={help.completionRate} label={t('Giải thích', 'About')}>{t('Tỷ lệ hoàn tất đơn', 'Order completion rate')}</HelpLabel></p>
        <strong>{received ? percent(bucket.progress.delivered, received) : missing(vi)}</strong>
        {received ? <span>{t(`${num(bucket.progress.delivered)} trên ${num(received)} đơn nhận`, `${num(bucket.progress.delivered)} of ${num(received)} received`)}</span> : null}
      </div>
      <ol>
        {orderSteps(bucket).map((step) => (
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
    </>
  )
}

const STAGES: Record<TimeStage['key'], { vi: string; en: string }> = {
  placedToPacked: { vi: 'Đặt đến đóng xong', en: 'Order to packed' },
  packedToShipped: { vi: 'Đóng xong đến gửi', en: 'Packed to shipped' },
  shippedToDelivered: { vi: 'Gửi đến giao', en: 'Shipped to delivered' },
}

/** Tổng thời gian và ba chặng trên cùng một thanh, dài theo số giờ. */
export function CompletionTime({ vi, completion, help, level = 'h3' }: { vi: boolean; completion: Operations['completion']; help: Help; level?: 'h2' | 'h3' }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const time = timeStages(completion)
  const Heading = level
  return (
    <div className="ov-time">
      <div>
        <Heading><HelpLabel help={help.completionTime} label={t('Giải thích', 'About')}>{t('Thời gian hoàn thành đơn', 'Order completion time')}</HelpLabel></Heading>
        <strong>{time ? <>{num(time.total, 1)}<small> {t('giờ', 'h')}</small></> : missing(vi)}</strong>
        <p className="ov-muted">{completion ? t(`Trung bình của ${num(completion.orders)} đơn đã giao`, `Average of ${num(completion.orders)} orders delivered`) : t('Khi có đơn giao xong thì hiện ở đây', 'Shows once an order is delivered')}</p>
      </div>
      {time ? (
        <ol>
          {time.stages.map((stage) => (
            <li key={stage.key} data-stage={stage.key} style={{ flexGrow: Math.max(stage.hours, 0.1), '--part': `${(stage.hours / Math.max(0.1, time.total)) * 100}%` } as CSSProperties}>
              <i aria-hidden />
              <span>{STAGES[stage.key][vi ? 'vi' : 'en']}</span>
              <b>{num(stage.hours, 1)} {t('giờ', 'h')}</b>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

/** Vật liệu đã dùng, bản gọn: tổng, mới và tái sử dụng, vài loại dùng nhiều nhất. */
export function MaterialsCard({ vi, materials, help, link }: { vi: boolean; materials: Operations['materials']; help: Help; link: boolean }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const about = t('Giải thích', 'About')
  const sum = materialTotals(materials)
  const most = Math.max(1, ...materials.map((row) => row.used))
  return (
    <section className="ov-card ov-materials">
      <div className="ov-head">
        <h2><HelpLabel help={help.materials} label={about}>{t('Vật liệu đóng gói đã dùng', 'Packaging materials used')}</HelpLabel></h2>
        {link ? <Link to="/app/packaging-materials" className="ov-link">{t('Vật liệu đóng gói', 'Packaging materials')}</Link> : null}
      </div>
      {sum.used === 0 ? <Empty text={t('Chưa đóng kiện nào trong các ngày này', 'No parcels packed on these days')} /> : (
        <>
          <div className="ov-trio">
            <div><p>{t('Tổng', 'Total')}</p><strong>{num(sum.used)}</strong></div>
            <div><p><HelpLabel help={help.reused} label={about}>{t('Tái sử dụng', 'Reused')}</HelpLabel></p><strong>{percent(sum.reused, sum.used)}</strong></div>
            <div><p><HelpLabel help={help.saved} label={about}>{t('Tiết kiệm được', 'Saved')}</HelpLabel></p><strong>{vnd(sum.savedVnd)}</strong></div>
          </div>
          <ReuseBar vi={vi} fresh={sum.fresh} reused={sum.reused} />
          <ul className="ov-uses">
            {materials.slice(0, 4).map((row) => (
              <li key={row.code}>
                <span>{row.name}</span>
                <span className="ov-use-bar" aria-hidden>
                  <i data-use="fresh" style={{ width: `${(row.fresh / most) * 100}%` }} />
                  <i data-use="reused" style={{ width: `${(row.reused / most) * 100}%` }} />
                </span>
                <b>{num(row.used)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

export function ReuseBar({ vi, fresh, reused }: { vi: boolean; fresh: number; reused: number }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  return (
    <div className="ov-reuse">
      <div className="ov-stack ov-stack-tall" aria-hidden>
        <i data-use="fresh" style={{ flex: fresh }} />
        {reused ? <i data-use="reused" style={{ flex: reused }} /> : null}
      </div>
      <ul className="ov-stack-legend">
        <li><i data-use="fresh" aria-hidden />{t('Mới', 'New')} <b>{num(fresh)}</b></li>
        <li><i data-use="reused" aria-hidden />{t('Tái sử dụng', 'Reused')} <b>{num(reused)}</b></li>
      </ul>
    </div>
  )
}

const minutes = (value: number | null, vi: boolean): string => (value === null ? missing(vi) : `${num(value, 1)} ${vi ? 'phút' : 'min'}`)

/** Ai lấy bao nhiêu món, đóng bao nhiêu kiện. Bản đủ nằm ở trang Báo cáo. */
export function StaffCard({ vi, ops, help, reportLink }: { vi: boolean; ops: Operations; help: Help; reportLink: string | null }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const about = t('Giải thích', 'About')
  const day = perWorkDay(ops.staff)
  const most = { units: Math.max(1, ...ops.staff.map((row) => row.units)), parcels: Math.max(1, ...ops.staff.map((row) => row.parcels)) }
  const cell = (value: number, top: number): ReactNode => (
    <TableCell numeric data-empty={value === 0 || undefined}>
      {num(value)}<span className="ov-meter" aria-hidden><i style={{ width: `${(value / top) * 100}%` }} /></span>
    </TableCell>
  )
  return (
    <section className="ov-card ov-staff">
      <div className="ov-head">
        <h2><HelpLabel help={help.staffWork} label={about}>{t('Năng suất kho', 'Warehouse output')}</HelpLabel></h2>
        {reportLink ? <Link to={reportLink} className="ov-link">{t('Xem đủ ở Báo cáo', 'Full view in Reports')}</Link> : null}
      </div>
      {ops.staff.length === 0 ? <Empty text={t('Chưa ai lấy hàng hay đóng gói trong các ngày này', 'Nobody picked or packed on these days')} /> : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Nhân viên', 'Staff')}</TableHead>
                <TableHead numeric>{t('Món đã lấy', 'Units picked')}</TableHead>
                <TableHead numeric>{t('Kiện đã đóng', 'Parcels packed')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ops.staff.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{staffName(row, vi)}</TableCell>
                  {cell(row.units, most.units)}
                  {cell(row.parcels, most.parcels)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <dl className="ov-averages">
            <div>
              <dt><HelpLabel help={help.workDay} label={about}>{t('Trung bình mỗi ngày có làm việc', 'Average per working day')}</HelpLabel></dt>
              <dd>{day.units === null ? missing(vi) : `${num(day.units, 1)} ${t('món', 'units')}`}</dd>
              <dd>{day.parcels === null ? missing(vi) : `${num(day.parcels, 1)} ${t('kiện', 'parcels')}`}</dd>
            </div>
            <div>
              <dt><HelpLabel help={{ ...help.pickTime, title: t('Thời gian trung bình', 'Average time'), text: `${help.pickTime.text} ${help.packTime.text}` }} label={about}>{t('Thời gian trung bình', 'Average time')}</HelpLabel></dt>
              <dd>{minutes(ops.pickMinutes, vi)}</dd>
              <dd>{minutes(ops.packMinutes, vi)}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  )
}

export function Empty({ text }: { text: string }) {
  return <p className="ov-none">{text}</p>
}
