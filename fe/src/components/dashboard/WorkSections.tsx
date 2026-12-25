import { Link } from 'react-router-dom'
import type { DashboardActionQueue } from '../../api/dashboard.api'
import type { FulfillmentStage } from '../../lib/stage-colors'
import { StageArt } from './StageArt'

type QueueItem = { key: keyof DashboardActionQueue; vi: string; en: string; to: string }

const ALERT_ITEMS: (QueueItem & { urgent: boolean })[] = [
  { key: 'expressOverdue', vi: 'Hỏa tốc quá hạn', en: 'Express overdue', to: '/app/order-groups?express=1', urgent: true },
  { key: 'deliveryFailed', vi: 'Giao thất bại', en: 'Delivery failed', to: '/app/shipping', urgent: true },
  { key: 'carrierBookingErrors', vi: 'Lỗi đặt vận đơn', en: 'Booking errors', to: '/app/shipping', urgent: true },
  // Ô "Ghi ngược sàn lỗi" (key marketplaceWritebackFailed) tạm ẩn cùng khung "Báo website lỗi" ở trang Kết nối sàn.
  { key: 'expressDueSoon', vi: 'Hỏa tốc sắp hạn', en: 'Express due soon', to: '/app/order-groups?express=1', urgent: false },
  { key: 'partialNeedsReview', vi: 'Thiếu hàng cần duyệt', en: 'Partial review', to: '/app/order-groups?status=partial_needs_review', urgent: false },
  { key: 'plansWithHeldParcels', vi: 'Kiện lệch cân', en: 'Held parcels', to: '/app/packing', urgent: false },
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
      { key: 'plansAwaitingApproval', vi: 'Kế hoạch chờ duyệt', en: 'Plans to approve', to: '/app/packing' },
      { key: 'plansAwaitingPacking', vi: 'Chờ đóng gói', en: 'Awaiting pack', to: '/app/packing' },
    ],
  },
  {
    stage: 'ship',
    vi: 'Giao hàng',
    en: 'Shipping',
    items: [
      { key: 'readyToShip', vi: 'Chờ giao', en: 'Ready to ship', to: '/app/shipping' },
      { key: 'shipmentsInFlight', vi: 'Đang giao', en: 'In transit', to: '/app/shipping' },
    ],
  },
  {
    stage: 'return',
    vi: 'Hoàn và hủy',
    en: 'Returns and cancels',
    items: [
      { key: 'returningToWarehouse', vi: 'Đang hoàn kho', en: 'Returning', to: '/app/shipping' },
      { key: 'ordersAwaitingCancelConfirm', vi: 'Chờ xác nhận hủy', en: 'Cancel confirm', to: '/app/orders' },
      { key: 'returnsToReview', vi: 'Phiếu trả chờ duyệt', en: 'Returns to review', to: '/app/returns' },
      { key: 'returnsToReceive', vi: 'Phiếu chờ nhận', en: 'Returns to receive', to: '/app/returns' },
      { key: 'returnsToInspect', vi: 'Phiếu chờ kiểm', en: 'Returns to inspect', to: '/app/returns' },
    ],
  },
]

/** Bốn bước trên một băng chuyền và danh sách việc gấp. Số hiện tại, không theo khoảng ngày. */
export function WorkSections({
  vi,
  queue,
  alertTarget,
}: {
  vi: boolean
  queue: DashboardActionQueue
  /** Trang việc gấp mà tài khoản không vào được thì đổi sang trang khác. */
  alertTarget: (to: string) => string
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const name = (item: { vi: string; en: string }): string => (vi ? item.vi : item.en)
  const open = ALERT_ITEMS.filter((item) => queue[item.key] > 0)
  const clear = ALERT_ITEMS.filter((item) => queue[item.key] === 0)
  const count = open.reduce((sum, item) => sum + queue[item.key], 0)
  const totals = STAGE_GROUPS.map((group) => group.items.reduce((sum, item) => sum + queue[item.key], 0))
  const most = Math.max(...totals)
  const single = most > 0 && totals.filter((value) => value === most).length === 1

  return (
    <div className="ov-work">
      <section>
        <div className="ov-head">
          <h2>{t('Cần xử lý ngay', 'Needs attention')}</h2>
          <span className="ov-muted">
            {count ? <><b>{count}</b> {t('việc, số hiện tại', 'items, live count')}</> : t('số hiện tại', 'live count')}
          </span>
        </div>
        {open.length === 0 ? (
          <p className="ov-muted mt-2">{t('Không có việc gấp', 'Nothing urgent')}</p>
        ) : (
          <>
            <ul className="ov-alerts">
              {open.map((item) => (
                <li key={item.key}>
                  <Link to={alertTarget(item.to)} data-urgent={item.urgent || undefined}>
                    <b>{queue[item.key]}</b>
                    <span>{name(item)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {clear.length > 0 ? <p className="ov-note">{t('Không có', 'None')}: {clear.map(name).join(', ')}</p> : null}
          </>
        )}
      </section>

      <section>
        <div className="ov-head">
          <h2>{t('Việc theo bước', 'Work by stage')}</h2>
          <span className="ov-muted">{t('số hiện tại, không theo khoảng ngày', 'live count, ignores the date range')}</span>
        </div>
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
                      <Link to={item.to} data-zero={queue[item.key] === 0 || undefined}>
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
      </section>
    </div>
  )
}
