import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { listOrders } from '../../../api/orders.api'
import { useLoad } from '../../../hooks/useLoad'
import { nameKey } from '../../../lib/consolidation-display'
import { groupCurrentStatusLabel, marketplaceStatusOverridesProgress } from '../../../lib/fulfillment-progress'
import { platformName } from '../../../lib/platforms'
import { ORDER_STATUS_LABELS, displayOrderNumber, type MarketplaceOrderListItem, type OrderDetail } from '../../../types/marketplace-orders'
import { Button } from '../../ui/Button'
import { HelpLabel } from '../../ui/HelpTip'
import { amount, orderHelp, sayIn } from './order-text'

const SHOWN = 3
const LOADED = 50

/** 9 số cuối, để số ghi `0377…` hay `84377…` đều ra. Số bị sàn che hoặc quá ngắn thì không tìm. */
function phoneTail(phone: string): string | null {
  const digits = phone.replace(/\D/g, '')
  return phone.includes('*') || digits.length < 9 ? null : digits.slice(-9)
}

const search = ({ q }: { q: string }) => listOrders({ q, limit: LOADED })

function statusText(order: MarketplaceOrderListItem, vi: boolean): string {
  const locale = vi ? 'vi' : 'en'
  return marketplaceStatusOverridesProgress(order.status)
    ? (ORDER_STATUS_LABELS[order.status]?.[locale] ?? order.status)
    : groupCurrentStatusLabel(order.fulfillmentStatus, locale)
}

function shortDate(iso: string): string {
  const at = new Date(iso)
  const day = [at.getDate(), at.getMonth() + 1].map((part) => String(part).padStart(2, '0')).join('/')
  return at.getFullYear() === new Date().getFullYear() ? day : `${day}/${at.getFullYear()}`
}

/** Các đơn khác cùng số điện thoại, mới trước. Không có đơn nào thì không hiện gì. */
export function OrderSamePhone({ order, listPath, detailPath, vi }: { order: OrderDetail; listPath: string; detailPath: (orderId: string) => string; vi: boolean }) {
  const t = sayIn(vi)
  const tail = phoneTail(order.recipientPhone)
  const query = useMemo(() => (tail ? { q: tail } : null), [tail])
  const { data, error, retry } = useLoad(search, query)
  if (error) {
    return (
      <div role="alert" className="od-failed">
        <span>{t('Không tải được đơn cùng số điện thoại', 'Could not load orders with the same phone')}</span>
        <Button size="sm" variant="secondary" onClick={retry}>{t('Thử lại', 'Try again')}</Button>
      </div>
    )
  }
  const found = data?.orders ?? []
  const others = found.filter((row) => row.id !== order.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  if (!tail || others.length === 0) return null
  // Danh sách mở ra có cả đơn đang xem nên số ghi ở nút cũng tính cả đơn này.
  const all = data?.nextCursor ? t('Xem tất cả', 'View all') : t(`Xem cả ${found.length} đơn`, `View all ${found.length}`)
  return (
    <section className="od-same" aria-label={t('Đơn cùng số điện thoại', 'Orders with the same phone')}>
      <header>
        <h3><HelpLabel help={orderHelp(vi).samePhone} label={t('Giải thích', 'About')}>{t('Đơn cùng số điện thoại', 'Same phone number')}</HelpLabel></h3>
        {others.length > SHOWN ? <Link to={`${listPath}?q=${tail}`}>{all}</Link> : null}
      </header>
      <ul>
        {others.slice(0, SHOWN).map((row) => (
          <li key={row.id}>
            <Link to={detailPath(row.id)}>
              <span className="font-mono">{displayOrderNumber(row)}</span>
              <b>{amount(row.totalAmount, row.currency)}</b>
              <small>
                {platformName(row.platform)}, {shortDate(row.createdAt)}
                {nameKey(row.recipientName) === nameKey(order.recipientName) ? null : <>, <em>{row.recipientName}</em></>}
              </small>
              <small>{statusText(row, vi)}</small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
