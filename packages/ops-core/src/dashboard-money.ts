import type { DashboardSummary } from './dashboard'
import { asRecord } from './parse'
import { isStorefrontPlatform } from './platforms'

/** Khung tiền và đơn theo ngày của Tổng quan (API_LIST mục 55). Chi phí là số âm. */
export const MONEY_LINES = [
  'revenue',
  'packaging',
  'return_shipping',
  'shipping_difference',
  'compensation',
  'box_recovered',
] as const
export type MoneyLine = (typeof MONEY_LINES)[number]

export type MoneyPeriod = {
  totals: Record<MoneyLine, number> & { remaining: number }
  deliveredOrders: number
  returnLoss: {
    totalVnd: number
    count: number
    estimatedCount: number
    byReason: { reasonCode: string; label: string; totalVnd: number; count: number }[]
  }
}

export const NOT_COUNTED_KEYS = [
  'ordersInTransit',
  'returnsNotInspected',
  'damagedUnits',
  'lostParcelsWithoutCompensation',
  'groupsMissingCarrierFee',
] as const
export type NotCountedKey = (typeof NOT_COUNTED_KEYS)[number]

export type DashboardMoney = {
  /** Sàn đang tính (AURELLE, Chợ Phiên). Rỗng: sàn đang lọc không áp dụng. */
  platforms: string[]
  current: MoneyPeriod
  previous: MoneyPeriod
  notCounted: Record<NotCountedKey, number>
}

export type MoneyEntry = {
  date: string
  reason: string
  amountVnd: number
  estimated: boolean
  groupId: string
  groupCode: string | null
  orders: { id: string; code: string; platform: string }[]
  returnId: string | null
  rmaCode: string | null
  parts: Record<string, number>
}

export type MoneyEntriesPage = { items: MoneyEntry[]; total: number; totalVnd: number }

export const ORDER_PLACES = [
  'delivered',
  'inTransit',
  'preparing',
  'returned',
  'incident',
  'canceled',
  'unpaid',
] as const
export type OrderPlace = (typeof ORDER_PLACES)[number]

export const RECEIVED_AGO = ['sameDay', 'oneDay', 'twoDays', 'threePlusDays'] as const
export type ReceivedAgo = (typeof RECEIVED_AGO)[number]

export type PlatformOrders = {
  platform: string
  ordersReceived: number
  ordersCanceled: number
  ordersCounted: number
  receivedVnd: number
  unitsSold: number
  ordersDelivered: number
  revenueNetVnd: number
}

export type OrdersBucket = {
  ordersReceived: number
  /** Không gồm đơn hủy và đơn chờ thanh toán. */
  ordersCounted: number
  receivedVnd: number
  ordersDelivered: number
  deliveredVnd: number
  refundedVnd: number
  revenueNetVnd: number
  /** Số món của `ordersCounted`, không trừ món khách trả sau đó. */
  unitsSold: number
  whereNow: Record<OrderPlace, number>
  /** Trong chính các đơn nhận ở đây, bao nhiêu đơn đã đóng, đã gửi, đã giao. */
  progress: { packed: number; shipped: number; delivered: number }
  receivedAgo: Record<ReceivedAgo, number>
  byPlatform: PlatformOrders[]
}

export type OrdersDay = OrdersBucket & { date: string }

export type TopProduct = {
  sku: string
  name: string
  variation: string | null
  quantity: number
  /** Đơn giá × số lượng, không gồm phí vận chuyển. */
  revenueVnd: number
  orders: number
}

export type OrdersByDay = {
  range: { from: string; to: string; previousFrom: string; previousTo: string; generatedAt: string }
  days: OrdersDay[]
  total: OrdersBucket
  previous: OrdersBucket
  topProducts: TopProduct[]
  /** Phiếu khách trả đã đóng của các đơn giao trong kỳ; `rate` theo số đơn, không vượt 1. */
  returns: { closed: number; rate: number | null; byType: { type: string; count: number }[] }
}

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map((item) => asRecord(item) ?? {}) : []

function counts<K extends string>(value: unknown, keys: readonly K[]): Record<K, number> {
  const row = asRecord(value) ?? {}
  return Object.fromEntries(keys.map((key) => [key, num(row[key])])) as Record<K, number>
}

function moneyPeriod(value: unknown): MoneyPeriod {
  const row = asRecord(value) ?? {}
  const loss = asRecord(row.returnLoss) ?? {}
  return {
    totals: counts(row.totals, [...MONEY_LINES, 'remaining'] as const),
    deliveredOrders: num(row.deliveredOrders),
    returnLoss: {
      totalVnd: num(loss.totalVnd),
      count: num(loss.count),
      estimatedCount: num(loss.estimatedCount),
      byReason: list(loss.byReason).map((item) => ({
        reasonCode: text(item.reasonCode),
        label: text(item.label),
        totalVnd: num(item.totalVnd),
        count: num(item.count),
      })),
    },
  }
}

export function mapDashboardMoney(value: unknown): DashboardMoney {
  const row = asRecord(value) ?? {}
  return {
    platforms: Array.isArray(row.platforms) ? row.platforms.filter((p): p is string => typeof p === 'string') : [],
    current: moneyPeriod(row.current),
    previous: moneyPeriod(row.previous),
    notCounted: counts(row.notCounted, NOT_COUNTED_KEYS),
  }
}

export function mapMoneyEntries(value: unknown): MoneyEntriesPage {
  const row = asRecord(value) ?? {}
  return {
    total: num(row.total),
    totalVnd: num(row.totalVnd),
    items: list(row.items).map((item) => ({
      date: text(item.date),
      reason: text(item.reason),
      amountVnd: num(item.amountVnd),
      estimated: item.estimated === true,
      groupId: text(item.groupId),
      groupCode: text(item.groupCode) || null,
      orders: list(item.orders).map((o) => ({ id: text(o.id), code: text(o.code), platform: text(o.platform) })),
      returnId: text(item.returnId) || null,
      rmaCode: text(item.rmaCode) || null,
      parts: Object.fromEntries(Object.entries(asRecord(item.parts) ?? {}).map(([key, v]) => [key, num(v)])),
    })),
  }
}

function ordersBucket(value: unknown): OrdersBucket {
  const row = asRecord(value) ?? {}
  return {
    ordersReceived: num(row.ordersReceived),
    ordersCounted: num(row.ordersCounted),
    receivedVnd: num(row.receivedVnd),
    ordersDelivered: num(row.ordersDelivered),
    deliveredVnd: num(row.deliveredVnd),
    refundedVnd: num(row.refundedVnd),
    revenueNetVnd: num(row.revenueNetVnd),
    unitsSold: num(row.unitsSold),
    progress: counts(row.progress, ['packed', 'shipped', 'delivered'] as const),
    whereNow: counts(row.whereNow, ORDER_PLACES),
    receivedAgo: counts(row.receivedAgo, RECEIVED_AGO),
    byPlatform: list(row.byPlatform).map((item) => ({
      platform: text(item.platform),
      ordersReceived: num(item.ordersReceived),
      ordersCanceled: num(item.ordersCanceled),
      ordersCounted: num(item.ordersCounted),
      receivedVnd: num(item.receivedVnd),
      unitsSold: num(item.unitsSold),
      ordersDelivered: num(item.ordersDelivered),
      revenueNetVnd: num(item.revenueNetVnd),
    })),
  }
}

export function mapOrdersByDay(value: unknown): OrdersByDay {
  const row = asRecord(value) ?? {}
  const returns = asRecord(row.returns) ?? {}
  const range = asRecord(row.range) ?? {}
  return {
    range: {
      from: text(range.from),
      to: text(range.to),
      previousFrom: text(range.previousFrom),
      previousTo: text(range.previousTo),
      generatedAt: text(range.generatedAt),
    },
    days: list(row.days).map((day) => ({ date: text(day.date), ...ordersBucket(day) })),
    total: ordersBucket(row.total),
    previous: ordersBucket(row.previous),
    topProducts: list(row.topProducts).map((item) => ({
      sku: text(item.sku),
      name: text(item.name),
      variation: text(item.variation) || null,
      quantity: num(item.quantity),
      revenueVnd: num(item.revenueVnd),
      orders: num(item.orders),
    })),
    returns: {
      closed: num(returns.closed),
      rate: typeof returns.rate === 'number' ? returns.rate : null,
      byType: list(returns.byType).map((item) => ({ type: text(item.type), count: num(item.count) })),
    },
  }
}

// ---------------------------------------------------------------- phép tính dùng chung cho web và app

export type SalesTileKey = 'placed' | 'delivered' | 'average' | 'units'
export type SalesTile = {
  key: SalesTileKey
  value: number
  before: number
  /** Phần của AURELLE và Chợ Phiên; phần còn lại là Lazada và Tiki. */
  ownStores: number
  marketplaces: number
}

/**
 * 4 ô đầu trang Tổng quan, tính cho mọi sàn (Thuận chốt 25/12/2026).
 * `placed`, `delivered`, `units`: hai phần cộng lại bằng `value`. `average` là trung bình nên không cộng.
 */
export function salesTiles(orders: Pick<OrdersByDay, 'total' | 'previous'>, { ownStoresOnly = false } = {}): SalesTile[] {
  // Số lớn chỉ tính AURELLE, Chợ Phiên; phần Lazada, Tiki vẫn trả ở `marketplaces` để hiện riêng.
  if (ownStoresOnly) {
    const ownOf = ({ byPlatform }: Pick<OrdersBucket, 'byPlatform'>): PlatformOrders[] => byPlatform.filter((row) => isStorefrontPlatform(row.platform))
    const before = salesTiles({ total: { ...orders.previous, byPlatform: ownOf(orders.previous) }, previous: orders.previous })
    return salesTiles(orders).map((tile, i) => ({ ...tile, value: tile.ownStores, before: before[i]?.ownStores ?? 0 }))
  }
  const own = orders.total.byPlatform.filter((row) => isStorefrontPlatform(row.platform))
  const rest = orders.total.byPlatform.filter((row) => !isStorefrontPlatform(row.platform))
  const sum = (rows: PlatformOrders[], key: Exclude<keyof PlatformOrders, 'platform'>): number =>
    rows.reduce((total, row) => total + row[key], 0)
  const average = (vnd: number, count: number): number => (count ? Math.round(vnd / count) : 0)
  const tile = (tileKey: SalesTileKey, key: 'receivedVnd' | 'revenueNetVnd' | 'unitsSold'): SalesTile => ({
    key: tileKey,
    value: orders.total[key],
    before: orders.previous[key],
    ownStores: sum(own, key),
    marketplaces: sum(rest, key),
  })
  return [
    tile('placed', 'receivedVnd'),
    tile('delivered', 'revenueNetVnd'),
    {
      key: 'average',
      value: average(orders.total.receivedVnd, orders.total.ordersCounted),
      before: average(orders.previous.receivedVnd, orders.previous.ordersCounted),
      ownStores: average(sum(own, 'receivedVnd'), sum(own, 'ordersCounted')),
      marketplaces: average(sum(rest, 'receivedVnd'), sum(rest, 'ordersCounted')),
    },
    tile('units', 'unitsSold'),
  ]
}

export type OrderStep = { key: 'received' | 'packed' | 'shipped' | 'delivered'; count: number; ofPrevious: number | null }

/** Nhận → Đóng gói → Gửi đi → Đã giao, theo chính các đơn nhận trong kỳ: tỷ lệ không vượt 100%. */
export function orderSteps(bucket: Pick<OrdersBucket, 'ordersReceived' | 'progress'>): OrderStep[] {
  const counts = [
    ['received', bucket.ordersReceived],
    ['packed', bucket.progress.packed],
    ['shipped', bucket.progress.shipped],
    ['delivered', bucket.progress.delivered],
  ] as const
  return counts.map(([key, count], i) => {
    const before = i === 0 ? 0 : (counts[i - 1]?.[1] ?? 0)
    return { key, count, ofPrevious: before ? count / before : null }
  })
}

export type CostRow = { value: number | null; before: number | null }

/**
 * Chi phí vận hành mỗi đơn. Tỷ lệ chia cho đúng số ở ô Doanh thu đặt hàng (`receivedVnd`),
 * nên người xem tự chia lại được.
 */
export function operatingCosts(
  costs: DashboardSummary['costs'],
  orders: Pick<OrdersByDay, 'total' | 'previous'>,
): { shippingPerOrder: CostRow; packagingPerOrder: CostRow; rate: CostRow } {
  const rate = (c: { shippingCostVnd: number; packagingCostVnd: number }, placed: number): number | null =>
    placed ? (c.shippingCostVnd + c.packagingCostVnd) / placed : null
  return {
    shippingPerOrder: { value: costs.shippingCostPerOrderVnd, before: costs.previous.shippingCostPerOrderVnd },
    packagingPerOrder: { value: costs.packagingCostPerOrderVnd, before: costs.previous.packagingCostPerOrderVnd },
    rate: { value: rate(costs, orders.total.receivedVnd), before: rate(costs.previous, orders.previous.receivedVnd) },
  }
}
