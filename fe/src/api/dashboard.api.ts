import { apiRequest } from '../lib/api'
import type { MarketplacePlatform } from '../lib/platforms'
import { mapDashboardSummary, type DashboardSummary } from '@optipack/ops-core/dashboard'

import {
  mapDashboardMoney,
  mapMoneyEntries,
  mapOrdersByDay,
  type DashboardMoney,
  type MoneyEntriesPage,
  type MoneyLine,
  type OrdersByDay,
} from '../lib/dashboard-money'

export type * from '@optipack/ops-core/dashboard'
export type * from '../lib/dashboard-money'

export type DashboardPlatform = MarketplacePlatform

export async function getDashboardSummary(params: {
  from: string
  to: string
  platform?: DashboardPlatform | ''
}): Promise<DashboardSummary> {
  const qs = new URLSearchParams({ from: params.from, to: params.to })
  if (params.platform) qs.set('platform', params.platform)
  const res = await apiRequest<{ summary?: unknown }>(`/dashboard/summary?${qs.toString()}`, {
    auth: true,
  })
  return mapDashboardSummary(res.summary)
}

type RangeQuery = { from: string; to: string; platform?: DashboardPlatform | '' }

function rangeQuery({ from, to, platform }: RangeQuery): URLSearchParams {
  const qs = new URLSearchParams({ from, to })
  if (platform) qs.set('platform', platform)
  return qs
}

/** Doanh thu và chi phí của AURELLE, Chợ Phiên trong kỳ. */
export async function getDashboardMoney(query: RangeQuery): Promise<DashboardMoney> {
  const res = await apiRequest<{ money?: unknown }>(`/dashboard/money?${rangeQuery(query)}`, { auth: true })
  return mapDashboardMoney(res.money)
}

/** Từng dòng làm nên một khoản của khung tiền. */
export async function getMoneyEntries(
  query: RangeQuery & { line: MoneyLine; page: number; limit: number },
): Promise<MoneyEntriesPage> {
  const qs = rangeQuery(query)
  qs.set('line', query.line)
  qs.set('page', String(query.page))
  qs.set('limit', String(query.limit))
  return mapMoneyEntries(await apiRequest<unknown>(`/dashboard/money/entries?${qs}`, { auth: true }))
}

export async function getOrdersByDay(query: RangeQuery): Promise<OrdersByDay> {
  return mapOrdersByDay(await apiRequest<unknown>(`/dashboard/orders-by-day?${rangeQuery(query)}`, { auth: true }))
}
