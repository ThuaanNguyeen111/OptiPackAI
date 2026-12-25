import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { DashboardActionQueue } from '../../api/dashboard.api'
import type { FulfillmentStage } from '../../lib/stage-colors'
import { Button } from '../ui/Button'
import { HelpLabel } from '../ui/HelpTip'
import { StageArt } from './StageArt'

type QueueItem = { key: keyof DashboardActionQueue; vi: string; en: string; to: string }

const ALERT_ITEMS: (QueueItem & { urgent: boolean })[] = [
  { key: 'expressOverdue', vi: 'Hỏa tốc quá hạn', en: 'Express overdue', to: '/app/order-groups?express=1&overdue=1', urgent: true },
  { key: 'deliveryFailed', vi: 'Giao thất bại', en: 'Delivery failed', to: '/app/shipping?tab=delivery_failed', urgent: true },
  { key: 'carrierBookingErrors', vi: 'Lỗi đặt vận đơn', en: 'Booking errors', to: '/app/shipping?tab=awaiting_pickup&issue=booking', urgent: true },
  // Ô "Ghi ngược sàn lỗi" (key marketplaceWritebackFailed) tạm ẩn cùng khung "Báo website lỗi" ở trang Kết nối sàn.
  { key: 'expressDueSoon', vi: 'Hỏa tốc sắp hạn', en: 'Express due soon', to: '/app/order-groups?express=1&due_soon=1', urgent: false },
  { key: 'partialNeedsReview', vi: 'Thiếu hàng cần duyệt', en: 'Partial review', to: '/app/order-groups?status=partial_needs_review', urgent: false },
  { key: 'plansWithHeldParcels', vi: 'Kiện lệch cân', en: 'Held parcels', to: '/app/packing?tab=approved_for_packing', urgent: false },
  { key: 'stockShortageGroups', vi: 'Nhóm thiếu tồn', en: 'Stock shortage', to: '/app/order-groups?shortage=1', urgent: false },
]

const STAGE_GROUPS: { stage: FulfillmentStage; vi: string; en: string; items: QueueItem[] }[] = [
  {
    stage: 'pick',
    vi: 'Lấy hàng',
    en: 'Picking',
    items: [
      { key: 'awaitingPick', vi: 'Chờ lấy hàng', en: 'Awaiting pick', to: '/app/order-groups?status=awaiting_packaging' },
      { key: 'picking', vi: 'Đang lấy hàng', en: 'In progress', to: '/app/order-groups?status=picking' },
    ],
  },
  {
    stage: 'pack',
    vi: 'Đóng gói',
    en: 'Packing',
    items: [
      { key: 'plansAwaitingApproval', vi: 'Kế hoạch chờ duyệt', en: 'Plans to approve', to: '/app/packing?tab=pending_approval' },
      { key: 'plansAwaitingPacking', vi: 'Chờ đóng gói', en: 'Awaiting pack', to: '/app/packing?tab=approved_for_packing' },
    ],
  },
  {
    stage: 'ship',
    vi: 'Giao hàng',
    en: 'Shipping',
    items: [
      { key: 'readyToShip', vi: 'Chờ giao', en: 'Ready to ship', to: '/app/shipping?tab=packed' },
      { key: 'shipmentsInFlight', vi: 'Đang giao', en: 'In transit', to: '/app/shipping?tab=out_for_delivery' },
    ],
  },
  {
    stage: 'return',
    vi: 'Hoàn và hủy',
    en: 'Returns and cancels',
    items: [
      { key: 'returningToWarehouse', vi: 'Đang hoàn kho', en: 'Returning', to: '/app/shipping?tab=returning_to_warehouse' },
      { key: 'ordersAwaitingCancelConfirm', vi: 'Chờ xác nhận hủy', en: 'Cancel confirm', to: '/app/orders?need_cancel_confirm=true' },
      { key: 'returnsToReview', vi: 'Phiếu trả chờ duyệt', en: 'Returns to review', to: '/app/returns?status=requested' },
      { key: 'returnsToReceive', vi: 'Phiếu chờ nhận', en: 'Returns to receive', to: '/app/returns?status=awaiting_receipt' },
      { key: 'returnsToInspect', vi: 'Phiếu chờ kiểm', en: 'Returns to inspect', to: '/app/returns?status=received' },
    ],
  },
]

type Queue = { vi: boolean; queue: DashboardActionQueue; platform: string }

/** Tổng quan đang lọc sàn thì trang Nhóm đơn mở ra cũng lọc sàn đó, để số khớp nhau. */
const withPlatform = (to: string, platform: string): string =>
  platform && to.startsWith('/app/order-groups?') ? `${to}&platform=${platform}` : to

/** Việc gấp: một dải mảnh, chỉ hiện khi có việc. Số hiện tại, không theo khoảng ngày. */
export function AlertStrip({
  vi, queue, platform, alertTarget,
}: Queue & {
  /** Trang việc gấp mà tài khoản không vào được thì đổi sang trang khác. */
  alertTarget: (to: string) => string
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const name = (item: { vi: string; en: string }): string => (vi ? item.vi : item.en)
  const open = ALERT_ITEMS.filter((item) => queue[item.key] > 0)
  if (open.length === 0) return null
  const clear = ALERT_ITEMS.filter((item) => queue[item.key] === 0)
  const count = open.reduce((sum, item) => sum + queue[item.key], 0)
  const title = t('Cần xử lý ngay', 'Needs attention')
  return (
    <section className="ov-strip" aria-label={title}>
      <h2>
        <HelpLabel
          label={t('Giải thích', 'About')}
          help={{
            title,
            text: `${count} ${t('việc, số hiện tại, không theo khoảng ngày', 'items, live count, ignores the date range')}.${clear.length > 0 ? ` ${t('Không có', 'None')}: ${clear.map(name).join(', ')}.` : ''}`,
          }}
        >
          {title}
        </HelpLabel>
      </h2>
      <ul>
        {open.map((item) => (
          <li key={item.key}>
            <Link to={alertTarget(withPlatform(item.to, platform))} data-urgent={item.urgent || undefined}>
              <b>{queue[item.key]}</b>
              <span>{name(item)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Bốn bước trên một băng chuyền, thu gọn được; thu gọn vẫn thấy số từng bước. Điện thoại mở trang thì đang thu gọn. */
export function StageSection({ vi, queue, platform }: Queue) {
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 640px)').matches)
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const name = (item: { vi: string; en: string }): string => (vi ? item.vi : item.en)
  const totals = STAGE_GROUPS.map((group) => group.items.reduce((sum, item) => sum + queue[item.key], 0))
  const most = Math.max(...totals)
  const single = most > 0 && totals.filter((value) => value === most).length === 1

  return (
    <section className="ov-work" data-open={open || undefined}>
      <div className="ov-work-head">
        <h2>
          <Button variant="ghost" className="ov-toggle" aria-expanded={open} aria-controls="ov-stages" onClick={() => setOpen(!open)}>
            <ChevronDown aria-hidden />
            {t('Việc theo bước', 'Work by stage')}
          </Button>
        </h2>
        {open ? null : (
          <ul className="ov-work-sum">
            {STAGE_GROUPS.map((group, i) => <li key={group.stage}>{name(group)} <b>{totals[i]}</b></li>)}
          </ul>
        )}
        <span className="ov-muted">{t('số hiện tại, không theo khoảng ngày', 'live count, ignores the date range')}</span>
      </div>
      <div id="ov-stages" hidden={!open}>
      <div className="ov-stages">
        {STAGE_GROUPS.map((group, i) => {
          const total = totals[i] ?? 0
          const busiest = single && total === most
          return (
            <div key={group.stage} className="ov-stage" data-busiest={busiest || undefined}>
              <div className="ov-belt">
                <StageArt stage={group.stage} />
                <b>{total}</b>
              </div>
              <h3>
                {name(group)}
                {busiest ? <span className="ov-tag">{t('Nhiều việc nhất', 'Busiest')}</span> : null}
              </h3>
              <span className="ov-meter" aria-hidden><i style={{ width: `${most ? (total / most) * 100 : 0}%` }} /></span>
              <ul>
                {group.items.map((item) => (
                  <li key={item.key}>
                    <Link to={withPlatform(item.to, platform)} data-zero={queue[item.key] === 0 || undefined}>
                      <span>{name(item)}</span>
                      <b>{queue[item.key]}</b>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
      </div>
    </section>
  )
}
