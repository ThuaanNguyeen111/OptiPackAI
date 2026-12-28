/** Phép tính và cách gom của trang Chi tiết đơn. Không gọi máy chủ, không có giao diện. */
import { nameKey } from './consolidation-display'
import { isStorefrontPlatform } from './platforms'
import type { MarketplaceOrderListItem, OrderDetail } from '../types/marketplace-orders'

export type OrderMoney = {
  goods: number
  discount: number
  /** Phần tổng đơn hơn tiền hàng. `shipping`: phí vận chuyển khách trả; `difference`: chưa rõ là khoản gì. */
  extra: { kind: 'shipping' | 'difference'; value: number } | null
  shortage: number
  /** Số khách phải trả. */
  due: number
  /** `cod`: hãng thu hộ; `other`: sàn có ghi cách trả khác; `unknown`: sàn không cho biết. */
  payment: 'cod' | 'other' | 'unknown'
  method: string | null
}

export function orderMoney(order: OrderDetail): OrderMoney {
  const storefront = isStorefrontPlatform(order.platform)
  const goods = order.subtotalAmount ?? order.items.reduce((sum, item) => sum + item.lineTotal, 0)
  const discount = order.discountAmount ?? 0
  const extra = order.shippingFee ?? order.totalAmount - goods + discount
  // Website của shop: tổng đơn trừ tiền hàng là phí vận chuyển (luật tính tiền của máy chủ). Sàn khác không tự đặt tên khoản chênh.
  const isShipping = order.shippingFee != null || (storefront && extra >= 0)
  const method = order.paymentMethod?.trim() || null
  // Website chỉ nhận COD nên đơn cũ chưa lưu cách trả vẫn là COD, giống `codAmountOf` ở máy chủ.
  const payment = method ? (method.toUpperCase() === 'COD' ? 'cod' : 'other') : storefront ? 'cod' : 'unknown'
  const due = payment === 'cod' ? (order.codAmountVnd ?? order.totalAmount) : order.totalAmount
  return {
    goods,
    discount,
    extra: isShipping ? { kind: 'shipping', value: extra } : extra === 0 ? null : { kind: 'difference', value: extra },
    shortage: Math.max(0, order.totalAmount - due),
    due,
    payment,
    method,
  }
}

export function addMoney(list: OrderMoney[]): OrderMoney {
  const sum = (pick: (m: OrderMoney) => number): number => list.reduce((total, m) => total + pick(m), 0)
  const extras = list.flatMap((m) => (m.extra ? [m.extra] : []))
  const first = list[0]
  return {
    goods: sum((m) => m.goods),
    discount: sum((m) => m.discount),
    extra: extras.length ? { kind: extras.every((e) => e.kind === 'shipping') ? 'shipping' : 'difference', value: extras.reduce((t, e) => t + e.value, 0) } : null,
    shortage: sum((m) => m.shortage),
    due: sum((m) => m.due),
    payment: first && list.every((m) => m.payment === first.payment) ? first.payment : 'unknown',
    method: first && list.every((m) => m.method === first.method) ? first.method : null,
  }
}

export type DeliveryState = 'canceled' | 'delivered' | 'shipping' | 'waiting' | 'other'

const NOT_DELIVERED = new Set(['returned', 'failed', 'lost', 'lost_by_3pl', 'damaged_by_3pl', 'failed_delivery', 'shipped_back', 'shipped_back_success', 'shipped_back_failed', 'package_scrapped', 'unpaid'])

/** Đơn tới tay khách chưa. `other`: hoàn về, thất lạc, chưa thanh toán… thì ghi nguyên trạng thái sàn. */
export function deliveryState(order: Pick<MarketplaceOrderListItem, 'status' | 'fulfillmentStatus'>): DeliveryState {
  const { status, fulfillmentStatus } = order
  if (status === 'canceled') return 'canceled'
  if (status === 'delivered') return 'delivered'
  if (NOT_DELIVERED.has(status)) return 'other'
  if (fulfillmentStatus === 'delivered') return 'delivered'
  if (fulfillmentStatus === 'canceled') return 'canceled'
  if (status === 'shipped' || fulfillmentStatus === 'shipped') return 'shipping'
  return 'waiting'
}

export function unitCount(order: MarketplaceOrderListItem, detail: OrderDetail | null | undefined): number {
  return detail ? detail.items.reduce((sum, item) => sum + item.quantity, 0) : order.itemCount
}

export type Person = { key: string; name: string; orders: MarketplaceOrderListItem[] }

/** Gom đơn theo tên người nhận. Tên bị sàn che (`*`) không gom được nên mỗi đơn là một người. */
export function peopleOf(orders: MarketplaceOrderListItem[]): Person[] {
  const people = new Map<string, Person>()
  for (const order of orders) {
    const name = order.recipientName.trim()
    const key = name && !name.includes('*') ? nameKey(name) : `#${order.id}`
    const person = people.get(key)
    if (person) person.orders.push(order)
    else people.set(key, { key, name, orders: [order] })
  }
  return [...people.values()]
}

export function addressOf(order: OrderDetail): string {
  const seen = new Set<string>()
  return [order.recipientAddressLine1, order.recipientAddressLine2, order.recipientCity, order.recipientPostalCode]
    .flatMap((part) => (part ? part.split(',') : []))
    .map((part) => part.trim())
    .filter((part) => part && !seen.has(nameKey(part)) && seen.add(nameKey(part)))
    .join(', ')
}
