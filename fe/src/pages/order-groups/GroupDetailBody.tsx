import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import type { OrderGroup } from '../../types/order-groups'
import { formatDateTime } from '../../utils/format'
import { groupPlatformsLabel } from './group-platforms'
import { GroupPackingEstimate } from './GroupPackingEstimate'
import { usePickupShift } from './use-pickup-shift'

/** Trạng thái của nhóm khi hãng đã lấy hàng. */
const SHIPPED = ['shipped', 'delivered', 'returning', 'returned']
const PACKING = ['picked', 'pending_approval', 'approved_for_packing']

function orderCount(group: OrderGroup, vi: boolean): ReactNode {
  const { activeOrderCount: active, orderCount: total, canceledOrderCount: canceled } = group
  if (canceled <= 0) return vi ? `${String(total)} đơn` : `${String(total)} orders`
  if (active === 0) {
    return (
      <span className="text-danger">
        {vi ? (total === 1 ? 'Đã hủy cả đơn' : `Đã hủy cả ${String(total)} đơn`) : `All ${String(total)} orders canceled`}
      </span>
    )
  }
  return (
    <>
      {vi ? `${String(active)}/${String(total)} đơn còn xử lý` : `${String(active)}/${String(total)} orders active`}
      <span className="text-danger">{vi ? `, ${String(canceled)} đơn đã hủy` : `, ${String(canceled)} canceled`}</span>
    </>
  )
}

/** Khung chi tiết theo chặng: lấy hàng, đóng gói, hãng tới lấy. Mỗi chặng ghi người làm và hạn của chặng đó. */
export function GroupDetailBody({
  detail,
  vi,
  canAssign,
  onAssign,
  next,
  alerts,
  reason,
  orders,
  history,
}: {
  detail: OrderGroup
  vi: boolean
  canAssign: boolean
  onAssign: () => void
  next: ReactNode
  alerts: ReactNode
  reason: ReactNode
  orders: ReactNode
  history: ReactNode
}) {
  const shift = usePickupShift(detail.id, detail.fulfillmentStatus)
  const status = detail.fulfillmentStatus
  const deadlineIso = detail.packagingDeadline ? new Date(detail.packagingDeadline).toISOString() : null
  const deadline = deadlineIso ? formatDateTime(deadlineIso) : vi ? 'Không có hạn' : 'No deadline'
  const priority = detail.orderPriority === 'express' ? (vi ? 'Hỏa tốc' : 'Express') : vi ? 'Thường' : 'Normal'
  const person = (name: string | null) =>
    name ? <span className="nt-value">{name}</span> : <span className="text-ink-subtle">{vi ? 'Chưa phân công' : 'Unassigned'}</span>
  const picker = (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {person(detail.assignedStaffName)}
      {canAssign ? (
        <Button variant="secondary" size="sm" onClick={onAssign}>
          {detail.assignedStaffName ? (vi ? 'Đổi người' : 'Change') : vi ? 'Giao người' : 'Assign'}
        </Button>
      ) : null}
    </span>
  )
  const due = <span className={cn(detail.isOverdue && 'font-semibold text-danger')}>{deadline}</span>

  // Chặng đang làm: 0 lấy hàng, 1 đóng gói, 2 hãng tới lấy, 3 xong cả. Nhóm hủy thì không đánh dấu chặng nào.
  const at = SHIPPED.includes(status) ? 3 : status === 'packed' ? 2 : PACKING.includes(status) ? 1 : status === 'canceled' ? -1 : 0
  const steps: Array<[string, ReactNode]> = [
    [vi ? 'Lấy hàng' : 'Picking', picker],
    [
      vi ? 'Đóng gói' : 'Packing',
      <>
        {person(detail.assignedPackerName)}
        <p className="text-ink-muted">
          {vi ? 'Hạn đóng gói: ' : 'Deadline: '}
          {due}
        </p>
        {status === 'canceled' ? null : <GroupPackingEstimate groupId={detail.id} hasPlan={at > 0 && status !== 'picked'} vi={vi} />}
      </>,
    ],
    [vi ? 'Hãng lấy hàng' : 'Carrier pickup', shift ? <span className="nt-value">{shift}</span> : null],
  ]
  return (
    <div className="nt-detail">
      <p className="nt-sub">
        {groupPlatformsLabel(detail)}, {orderCount(detail, vi)}.{' '}
        {vi ? `Ưu tiên ${priority.toLowerCase()}.` : `${priority} priority.`}
      </p>
      {next}
      {alerts}
      <ol className="nt-steps">
        {steps.map(([label, body], index) => {
          const done = index < at
          return (
            <li key={label} data-state={done ? 'done' : index === at ? 'now' : undefined} aria-current={index === at ? 'step' : undefined}>
              <span className="nt-mark" aria-hidden>{done ? <Check /> : null}</span>
              <div>
                <h3>
                  {label}
                  {done ? <span className="sr-only">{vi ? ', đã xong' : ', done'}</span> : null}
                  {index === at ? <span className="nt-now">{vi ? 'Đang ở bước này' : 'Current step'}</span> : null}
                </h3>
                {body}
              </div>
            </li>
          )
        })}
      </ol>
      {orders}
      {reason}
      {history}
    </div>
  )
}
