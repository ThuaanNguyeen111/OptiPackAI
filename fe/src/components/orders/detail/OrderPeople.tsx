import type { ReactNode } from 'react'
import { ChevronRight, MapPin, Phone } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { addressOf, deliveryState, orderMoney, peopleOf, unitCount } from '../../../lib/order-view'
import { platformName } from '../../../lib/platforms'
import { displayOrderNumber, type MarketplaceOrderListItem, type OrderDetail } from '../../../types/marketplace-orders'
import { Button } from '../../ui/Button'
import { HelpLabel } from '../../ui/HelpTip'
import type { OrderDetails } from './OrderSheet'
import { amount, orderHelp, sayIn } from './order-text'
import { CopyIcon, PersonMark } from './parts'

function Contact({ order, vi }: { order: OrderDetail; vi: boolean }) {
  const t = sayIn(vi)
  const phone = order.recipientPhone.trim()
  const address = addressOf(order)
  const usable = phone && !phone.includes('*')
  return (
    <div className="od-contact">
      <p>
        <Phone aria-hidden />
        <span>{usable ? <a href={`tel:${phone.replace(/\s/g, '')}`}>{phone}</a> : phone || t('Không có số điện thoại', 'No phone number')}</span>
        {usable ? <CopyIcon value={phone} name={t('số điện thoại', 'phone number')} vi={vi} /> : null}
      </p>
      <p>
        <MapPin aria-hidden />
        <span>{address || t('Không có địa chỉ', 'No address')}</span>
        {address ? <CopyIcon value={address} name={t('địa chỉ', 'address')} vi={vi} /> : null}
      </p>
    </div>
  )
}

/** Người nhận và cây đơn trong nhóm: một địa chỉ, mỗi nhánh một đơn. */
export function OrderPeople({ orders, details, order, selectedId, sharedParcel, groupError, vi, onSelect, onRetry, children }: {
  orders: MarketplaceOrderListItem[]
  details: OrderDetails
  /** Đơn đang mở, dùng số điện thoại và địa chỉ của đơn này. */
  order: OrderDetail
  selectedId: string | null
  /** true: đã đóng chung kiện; false: đã đóng riêng; null: chưa có vận đơn. */
  sharedParcel: boolean | null
  groupError: string | null
  vi: boolean
  /** null: xem cả nhóm. */
  onSelect: (orderId: string | null) => void
  onRetry: () => void
  /** Phần thêm dưới người nhận của đơn lẻ. */
  children?: ReactNode
}) {
  const t = sayIn(vi)
  const grouped = orders.length > 1
  const people = peopleOf(orders)
  const samePerson = people.length === 1
  const failed = groupError ? (
    <div role="alert" className="od-failed">
      <span>{t('Không tải được các đơn khác trong nhóm', 'Could not load the other orders in this group')}</span>
      <Button size="sm" variant="secondary" onClick={onRetry}>{t('Thử lại', 'Try again')}</Button>
    </div>
  ) : null

  if (!grouped) {
    return (
      <section className="od-card od-customer">
        <div className="od-recipient">
          <PersonMark name={order.recipientName} large />
          <div className="min-w-0">
            <h2>{order.recipientName || t('Không có tên người nhận', 'No recipient name')}</h2>
            <p>{t('Người nhận', 'Recipient')}</p>
          </div>
        </div>
        <Contact order={order} vi={vi} />
        {children}
        {failed}
      </section>
    )
  }

  const canShare = orders.every((o) => o.platform === 'aurelle' || o.platform === 'chophien')
  const packing = !samePerson
    ? t('Đóng kiện và thanh toán riêng theo người nhận', 'Packed and paid separately per recipient')
    : sharedParcel === true
      ? t('Đã đóng chung kiện', 'Packed in one parcel')
      : sharedParcel === false || !canShare
        ? t('Đóng kiện riêng theo đơn', 'Packed separately per order')
        : t('Có thể đóng chung kiện', 'Can be packed together')
  const live = orders.filter((o) => deliveryState(o) !== 'canceled')
  const counted = live.length ? live : orders
  const dueOf = (o: MarketplaceOrderListItem): number => {
    const detail = details[o.id]
    return detail ? orderMoney(detail).due : o.totalAmount
  }
  const units = counted.reduce((sum, o) => sum + unitCount(o, details[o.id]), 0)
  const total = counted.reduce((sum, o) => sum + dueOf(o), 0)

  return (
    <section className="od-card od-customer">
      <div className="od-customer-head">
        <h2>
          <HelpLabel help={orderHelp(vi).people} label={t('Giải thích', 'About')}>
            {samePerson ? t(`1 người nhận, ${orders.length} đơn`, `1 recipient, ${orders.length} orders`) : t(`${people.length} người nhận, cùng địa chỉ`, `${people.length} recipients, same address`)}
          </HelpLabel>
        </h2>
        <p>{packing}</p>
        {samePerson ? <p className="od-customer-name">{order.recipientName}</p> : null}
      </div>
      <Contact order={order} vi={vi} />
      <ul className="od-tree">
        {orders.map((o) => {
          const canceled = deliveryState(o) === 'canceled'
          const count = unitCount(o, details[o.id])
          return (
            <li key={o.id}>
              <Button variant="ghost" className="od-branch" aria-pressed={selectedId === o.id} onClick={() => onSelect(o.id)}>
                {samePerson ? null : <PersonMark name={o.recipientName} />}
                <span className="od-branch-main">
                  <b>{samePerson ? t(`Đơn ${platformName(o.platform)}`, `${platformName(o.platform)} order`) : o.recipientName}</b>
                  <span>{samePerson ? <span className="font-mono">{displayOrderNumber(o)}</span> : platformName(o.platform)}, {t(`${count} món`, `${count} items`)}</span>
                </span>
                <span className="od-branch-side">
                  <b className={cn(canceled && 'line-through')}>{amount(dueOf(o), o.currency)}</b>
                  {canceled ? <span>{t('Đã hủy', 'Canceled')}</span> : null}
                </span>
              </Button>
            </li>
          )
        })}
      </ul>
      <div className="od-all">
        <Button variant="ghost" className="od-branch" aria-pressed={selectedId === null} onClick={() => onSelect(null)}>
          <span className="od-branch-main">
            <b>{t('Xem cả nhóm', 'View whole group')}</b>
            <span>{live.length && live.length < orders.length ? t(`${orders.length} đơn, ${orders.length - live.length} đã hủy, `, `${orders.length} orders, ${orders.length - live.length} canceled, `) : t(`${orders.length} đơn, `, `${orders.length} orders, `)}{t(`${units} món, `, `${units} items, `)}{amount(total, order.currency)}</span>
          </span>
          <ChevronRight aria-hidden />
        </Button>
      </div>
      {failed}
    </section>
  )
}
