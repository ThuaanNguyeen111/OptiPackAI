import { Package, PackageCheck, Truck } from 'lucide-react'
import { BACKLOG, pointDate, sumOf, type BacklogPoint, type BacklogStage } from '../../lib/report-operations'
import { BACKLOG_NAMES } from './report-views'
import { dayMonth, num } from './overview-format'

const ICONS = { toPack: Package, toShip: PackageCheck, delivering: Truck }
const MEANS: Record<BacklogStage, [string, string]> = {
  toPack: ['Đã nhận đơn, chưa đóng gói', 'Received, not packed yet'],
  toShip: ['Đã đóng gói, chưa tạo vận đơn', 'Packed, no shipment yet'],
  delivering: ['Đã có vận đơn, khách chưa nhận', 'Shipped, not received yet'],
}

/** Đơn chưa xong của ngày cuối, mỗi khâu một thanh ngang kèm lời giải thích. Người mới xem đọc được ngay, không cần rê chuột. */
export function BacklogSimple({ vi, days, today }: { vi: boolean; days: readonly BacklogPoint[]; today: string }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const w = vi ? 0 : 1
  const now = days[days.length - 1]!
  const all = sumOf(BACKLOG, (stage) => now[stage])
  const most = Math.max(1, ...BACKLOG.map((stage) => now[stage]))
  const busiest = BACKLOG.find((stage) => now[stage] === most)
  const isToday = pointDate(now) === today
  const when = isToday ? t('Hôm nay còn', 'Today:') : t(`Hết ngày ${dayMonth(now.date)} còn`, `End of ${dayMonth(now.date)}:`)
  return (
    <>
      <p className="rp-say">
        {all ? `${when} ${num(all)} ${t('đơn chưa xong', 'unfinished orders')}${busiest ? t(`, nhiều nhất ở khâu ${BACKLOG_NAMES[busiest][0]}`, `, most of them ${BACKLOG_NAMES[busiest][3]}`) : ''}` : t('Mọi đơn đều đã xong', 'Every order is finished')}
      </p>
      <ul className="rp-simple">
        {BACKLOG.map((stage) => {
          const Icon = ICONS[stage]
          const high = Math.max(...days.map((day) => day[stage]))
          const top = days.findLast((day) => day[stage] === high)
          return (
            <li key={stage} data-stage={stage}>
              <Icon aria-hidden />
              <p><b>{BACKLOG_NAMES[stage][w]}</b><span>{MEANS[stage][w]}</span></p>
              <p><strong>{num(now[stage])}</strong> {t('đơn', 'orders')}</p>
              <i aria-hidden><b style={{ width: `${(now[stage] / Math.max(1, all)) * 100}%` }} /></i>
              {days.length > 1 && high > 0 ? <small>{top === now ? t('Đang ở mức cao nhất của các ngày đang xem', 'At its highest on the days in view') : t(`Ngày nhiều nhất: ${dayMonth(top!.date)}, ${num(high)} đơn`, `Busiest day: ${dayMonth(top!.date)}, ${num(high)} orders`)}</small> : null}
            </li>
          )
        })}
      </ul>
    </>
  )
}
