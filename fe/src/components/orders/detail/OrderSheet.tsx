import type { ReactNode } from 'react'
import { addMoney, deliveryState, orderMoney, peopleOf, unitCount, type OrderMoney, type Person } from '../../../lib/order-view'
import { platformName } from '../../../lib/platforms'
import { ORDER_STATUS_LABELS, displayOrderNumber, type MarketplaceOrderListItem, type OrderDetail } from '../../../types/marketplace-orders'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { HelpLabel, type HelpContent } from '../../ui/HelpTip'
import { StatusBadge } from '../../ui/StatusBadge'
import { DeliveryBadge, PersonMark } from './parts'
import { amount, orderHelp, sayIn } from './order-text'

/** `null`: tải chi tiết đơn không được. */
export type OrderDetails = Record<string, OrderDetail | null>

type SheetProps = {
  orders: MarketplaceOrderListItem[]
  details: OrderDetails
  /** null: xem cả nhóm. */
  selectedId: string | null
  vi: boolean
  onRetry: () => void
}

const isCanceled = (order: MarketplaceOrderListItem): boolean => deliveryState(order) === 'canceled'

function Items({ order, vi }: { order: OrderDetail; vi: boolean }) {
  const t = sayIn(vi)
  return (
    <div className="od-items">
      <p className="od-items-head" aria-hidden>
        <span>{t('Sản phẩm', 'Product')}</span>
        <span>{t('Đơn giá', 'Unit price')}</span>
        <span>{t('Số lượng', 'Quantity')}</span>
        <span>{t('Thành tiền', 'Line total')}</span>
      </p>
      <ul>
        {order.items.map((item) => (
          <li key={`${item.sku}::${item.status}::${item.platformOrderItemIds.join(',')}`} data-canceled={item.status === 'canceled' || undefined}>
            <div className="od-item-name">
              <p>{item.name}</p>
              <p className="od-item-sub">
                {item.variation ? <span>{item.variation}</span> : null}
                <span className="font-mono">{item.sku}</span>
                {item.status !== order.status ? <Badge tone="warning">{ORDER_STATUS_LABELS[item.status]?.[vi ? 'vi' : 'en'] ?? item.status}</Badge> : null}
              </p>
            </div>
            <p className="od-item-price"><span className="od-lab">{t('Đơn giá', 'Unit price')} </span>{amount(item.unitPrice, order.currency)}</p>
            <p className="od-item-qty"><span className="od-lab">{t('Số lượng', 'Quantity')} </span><b>{item.quantity}</b></p>
            <p className="od-item-total">{amount(item.lineTotal, order.currency)}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}

function payState(orders: MarketplaceOrderListItem[], money: OrderMoney, vi: boolean): ReactNode {
  const t = sayIn(vi)
  const first = orders[0]
  if (!first || orders.some((order) => deliveryState(order) !== deliveryState(first))) return null
  const state = deliveryState(first)
  if (state === 'other') return <StatusBadge domain="order" status={first.status} locale={vi ? 'vi' : 'en'} />
  if (state === 'canceled') return <Badge tone="danger">{t('Đã hủy', 'Canceled')}</Badge>
  if (money.payment !== 'cod') return null
  return state === 'delivered'
    ? <Badge tone="success">{t('Hãng thu hộ khi giao', 'Collected by carrier')}</Badge>
    : <Badge tone="warning">{t('Chưa thu tiền', 'Not collected yet')}</Badge>
}

function payText(money: OrderMoney, vi: boolean): string {
  const t = sayIn(vi)
  if (money.payment === 'cod') return t('Thanh toán khi nhận hàng (COD)', 'Cash on delivery (COD)')
  if (money.payment === 'other' && money.method) return t(`Cách trả trên sàn: ${money.method}`, `Platform payment method: ${money.method}`)
  return t('Sàn không cho biết cách trả', 'The platform does not share the payment method')
}

/** Nền xanh đậm chỉ có một nghĩa: số tiền một người phải trả. Đơn đã hủy thì không tô. */
function PayBox({ orders, money, currency, vi, help }: { orders: MarketplaceOrderListItem[]; money: OrderMoney; currency: string; vi: boolean; help?: HelpContent }) {
  const label = sayIn(vi)('Khách phải trả', 'Customer pays')
  return (
    <div className="od-pay" data-canceled={orders.every(isCanceled) || undefined}>
      <p className="od-pay-head">
        <span>{help && money.payment === 'cod' ? <HelpLabel help={help} label={sayIn(vi)('Giải thích', 'About')}>{label}</HelpLabel> : label}</span>
        {payState(orders, money, vi)}
      </p>
      <strong>{amount(money.due, currency)}</strong>
      <p className="od-pay-text">{payText(money, vi)}</p>
    </div>
  )
}

type Term = { key: string; label: string; value: number; sign: '+' | '−'; help?: HelpContent }

function termsOf(money: OrderMoney, vi: boolean): Term[] {
  const t = sayIn(vi)
  const help = orderHelp(vi)
  const terms: Term[] = [{ key: 'goods', label: t('Tiền hàng', 'Goods'), value: money.goods, sign: '+' }]
  if (money.discount > 0) terms.push({ key: 'discount', label: t('Giảm giá', 'Discount'), value: money.discount, sign: '−' })
  if (money.extra) {
    const { kind, value } = money.extra
    terms.push(kind === 'shipping'
      ? { key: 'shipping', label: t('Phí vận chuyển khách trả', 'Shipping paid by customer'), value, sign: '+', help: help.shipping }
      : { key: 'difference', label: t('Chênh lệch so với tiền hàng', 'Difference from goods'), value: Math.abs(value), sign: value < 0 ? '−' : '+' })
  }
  if (money.shortage > 0) terms.push({ key: 'shortage', label: t('Trừ phần giao thiếu', 'Short shipment'), value: money.shortage, sign: '−', help: help.shortage })
  return terms
}

function TermLabel({ term, vi, help }: { term: Term; vi: boolean; help: boolean }) {
  return help && term.help ? <HelpLabel help={term.help} label={sayIn(vi)('Giải thích', 'About')}>{term.label}</HelpLabel> : <>{term.label}</>
}

/** Tiền hàng + phí = Khách phải trả, đọc như một phép tính. */
function Equation({ orders, money, currency, vi }: { orders: MarketplaceOrderListItem[]; money: OrderMoney; currency: string; vi: boolean }) {
  const terms = termsOf(money, vi)
  return (
    <div className="od-eq" data-terms={terms.length}>
      <dl>
        {terms.map((term, index) => (
          <div key={term.key}>
            {index > 0 ? <span className="od-eq-sign" aria-hidden>{term.sign}</span> : null}
            <dt><TermLabel term={term} vi={vi} help /></dt>
            <dd><span className="od-eq-inline">{term.sign === '−' ? '−' : ''}</span>{amount(term.value, currency)}</dd>
          </div>
        ))}
      </dl>
      <span className="od-eq-sign od-eq-result" aria-hidden>=</span>
      <PayBox orders={orders} money={money} currency={currency} vi={vi} help={orderHelp(vi).due} />
    </div>
  )
}

function LoadFailed({ order, vi, onRetry }: { order: MarketplaceOrderListItem; vi: boolean; onRetry: () => void }) {
  const t = sayIn(vi)
  return (
    <div role="alert" className="od-failed">
      <span>{t('Không tải được sản phẩm của đơn', 'Could not load the items of')} {displayOrderNumber(order)}</span>
      <Button size="sm" variant="secondary" onClick={onRetry}>{t('Thử lại', 'Try again')}</Button>
    </div>
  )
}

function OrderBlock({ order, details, vi, onRetry }: { order: MarketplaceOrderListItem; details: OrderDetails; vi: boolean; onRetry: () => void }) {
  const detail = details[order.id]
  const t = sayIn(vi)
  const units = unitCount(order, detail)
  return (
    <section className="od-order" data-canceled={isCanceled(order) || undefined}>
      <header>
        <h3>{platformName(order.platform)} <span className="font-mono">{displayOrderNumber(order)}</span></h3>
        <p>{t(`${units} món`, `${units} items`)}, {amount(detail ? orderMoney(detail).due : order.totalAmount, order.currency)}</p>
        {isCanceled(order) || deliveryState(order) === 'other' ? <DeliveryBadge order={order} vi={vi} /> : null}
      </header>
      {detail ? <Items order={detail} vi={vi} /> : <LoadFailed {...{ order, vi, onRetry }} />}
    </section>
  )
}

/** Tiền của các đơn còn hiệu lực; mọi đơn đã hủy thì lấy tất cả để vẫn thấy số. */
function moneyOf(orders: MarketplaceOrderListItem[], details: OrderDetails): { live: MarketplaceOrderListItem[]; money: OrderMoney | null } {
  const open = orders.filter((order) => !isCanceled(order))
  const live = open.length ? open : orders
  const loaded = live.map((order) => details[order.id])
  return { live, money: loaded.every((d): d is OrderDetail => Boolean(d)) ? addMoney(loaded.map(orderMoney)) : null }
}

function PersonColumn({ person, details, vi, help, onRetry }: { person: Person; details: OrderDetails; vi: boolean; help: boolean; onRetry: () => void }) {
  const t = sayIn(vi)
  const { live, money } = moneyOf(person.orders, details)
  const only = person.orders.length === 1 ? person.orders[0] : undefined
  const detail = only ? details[only.id] : undefined
  const currency = person.orders[0]?.currency ?? 'VND'
  const units = live.reduce((sum, order) => sum + unitCount(order, details[order.id]), 0)
  return (
    <section className="od-person">
      <header>
        <PersonMark name={person.name} large />
        <div className="min-w-0">
          <h2>{person.name || t('Không có tên', 'No name')}</h2>
          <p>{only ? <>{platformName(only.platform)}, <span className="font-mono">{displayOrderNumber(only)}</span></> : t(`${person.orders.length} đơn`, `${person.orders.length} orders`)}</p>
        </div>
      </header>
      <div className="od-person-body">
        {only
          ? detail ? <Items order={detail} vi={vi} /> : <LoadFailed order={only} vi={vi} onRetry={onRetry} />
          : person.orders.map((order) => <OrderBlock key={order.id} {...{ order, details, vi, onRetry }} />)}
      </div>
      {money ? (
        <footer>
          <dl>
            {termsOf(money, vi).map((term) => (
              <div key={term.key}>
                <dt><TermLabel term={term} vi={vi} help={help} />{term.key === 'goods' ? t(`, ${units} món`, `, ${units} items`) : ''}</dt>
                <dd>{term.sign === '−' ? '−' : ''}{amount(term.value, currency)}</dd>
              </div>
            ))}
          </dl>
          <PayBox orders={live} money={money} currency={currency} vi={vi} help={help ? orderHelp(vi).due : undefined} />
        </footer>
      ) : null}
    </section>
  )
}

/** Các đơn từ số loại này trở lên thì sản phẩm chia hai cột, tiền lên cạnh khung Giao hàng. */
const MANY_ITEMS = 5

/** Đơn lẻ: sản phẩm bên trái, tiền cộng dọc bên phải như một cột của trang đơn gộp. */
export function SingleOrderSheet({ order, delivery, vi }: { order: OrderDetail; /** Khung Giao hàng, đặt vào đây khi đơn nhiều loại hàng. */ delivery: (inside: boolean) => ReactNode; vi: boolean }) {
  const t = sayIn(vi)
  const money = orderMoney(order)
  const units = unitCount(order, order)
  const kinds = order.items.length
  const many = kinds >= MANY_ITEMS
  const items = (
    <div className="od-single-items">
      <h2>{t('Sản phẩm', 'Items')}{kinds > 1 ? t(`, ${kinds} loại`, `, ${kinds} kinds`) : ''}</h2>
      <Items order={order} vi={vi} />
    </div>
  )
  return (
    <>
      <section className="od-card od-single od-swap" data-many={many || undefined} aria-label={t('Sản phẩm và tiền', 'Items and amounts')}>
        {many ? delivery(true) : items}
        <div className="od-bill" data-canceled={isCanceled(order) || undefined}>
          <h2>{t('Thanh toán', 'Payment')}</h2>
          <dl>
            {termsOf(money, vi).map((term) => (
              <div key={term.key}>
                <dt><TermLabel term={term} vi={vi} help />{term.key === 'goods' ? t(`, ${units} món`, `, ${units} items`) : ''}</dt>
                <dd>{term.sign === '−' ? '−' : ''}{amount(term.value, order.currency)}</dd>
              </div>
            ))}
          </dl>
          <p className="od-bill-due">
            <span>{money.payment === 'cod' ? <HelpLabel help={orderHelp(vi).due} label={t('Giải thích', 'About')}>{t('Khách phải trả', 'Customer pays')}</HelpLabel> : t('Khách phải trả', 'Customer pays')}</span>
            <strong>{amount(money.due, order.currency)}</strong>
          </p>
          <p className="od-bill-how">{payState([order], money, vi)}<span>{payText(money, vi)}</span></p>
        </div>
        {many ? items : null}
      </section>
      {many ? null : delivery(false)}
    </>
  )
}

export function OrderSheet({ orders, details, selectedId, vi, onRetry }: SheetProps) {
  const t = sayIn(vi)
  const selected = selectedId ? orders.find((order) => order.id === selectedId) : undefined
  if (selected) {
    const detail = details[selected.id]
    if (!detail) return <section className="od-card"><LoadFailed order={selected} vi={vi} onRetry={onRetry} /></section>
    return (
      <section className="od-card od-swap" aria-label={t('Sản phẩm và tiền', 'Items and amounts')}>
        <Equation orders={[selected]} money={orderMoney(detail)} currency={detail.currency} vi={vi} />
        <Items order={detail} vi={vi} />
      </section>
    )
  }

  const people = peopleOf(orders)
  const { live, money } = moneyOf(orders, details)
  const currency = orders[0]?.currency ?? 'VND'
  if (people.length === 1) {
    return (
      <section className="od-card od-swap" aria-label={t('Sản phẩm và tiền của nhóm', 'Group items and amounts')}>
        {money ? <Equation orders={live} money={money} currency={currency} vi={vi} /> : null}
        {orders.map((order) => <OrderBlock key={order.id} {...{ order, details, vi, onRetry }} />)}
      </section>
    )
  }
  const units = live.reduce((sum, order) => sum + unitCount(order, details[order.id]), 0)
  return (
    <section className="od-card od-swap" aria-label={t('Sản phẩm và tiền của nhóm', 'Group items and amounts')}>
      {/* Từ 3 người trở lên thì xếp dọc, không chia cột hẹp. */}
      <div className="od-people" data-stacked={people.length > 2 || undefined}>
        {people.map((person, index) => <PersonColumn key={person.key} {...{ person, details, vi, onRetry }} help={index === 0} />)}
      </div>
      {money ? (
        <p className="od-group-total">
          <span>{money.payment === 'cod' ? t('Thu hộ riêng theo từng người nhận', 'Collected separately from each recipient') : null}</span>
          <span>{t(`Tổng nhóm, ${units} món`, `Group total, ${units} items`)} <b>{amount(money.due, currency)}</b></span>
        </p>
      ) : null}
    </section>
  )
}
