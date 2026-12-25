import { asRecord } from '@optipack/ops-core/parse'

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

export type OrdersBucket = {
  ordersReceived: number
  /** Không gồm đơn hủy và đơn chờ thanh toán. */
  ordersCounted: number
  receivedVnd: number
  ordersDelivered: number
  deliveredVnd: number
  refundedVnd: number
  revenueNetVnd: number
  whereNow: Record<OrderPlace, number>
  receivedAgo: Record<ReceivedAgo, number>
  byPlatform: {
    platform: string
    ordersReceived: number
    ordersCanceled: number
    ordersDelivered: number
    revenueNetVnd: number
  }[]
}

export type OrdersDay = OrdersBucket & { date: string }

export type OrdersByDay = {
  days: OrdersDay[]
  total: OrdersBucket
  returns: { closed: number; rate: number | null }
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
    whereNow: counts(row.whereNow, ORDER_PLACES),
    receivedAgo: counts(row.receivedAgo, RECEIVED_AGO),
    byPlatform: list(row.byPlatform).map((item) => ({
      platform: text(item.platform),
      ordersReceived: num(item.ordersReceived),
      ordersCanceled: num(item.ordersCanceled),
      ordersDelivered: num(item.ordersDelivered),
      revenueNetVnd: num(item.revenueNetVnd),
    })),
  }
}

export function mapOrdersByDay(value: unknown): OrdersByDay {
  const row = asRecord(value) ?? {}
  const returns = asRecord(row.returns) ?? {}
  return {
    days: list(row.days).map((day) => ({ date: text(day.date), ...ordersBucket(day) })),
    total: ordersBucket(row.total),
    returns: { closed: num(returns.closed), rate: typeof returns.rate === 'number' ? returns.rate : null },
  }
}
