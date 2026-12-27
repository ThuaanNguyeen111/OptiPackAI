import { apiRequest } from '../lib/api'
import type { MarketplacePlatform } from '../lib/platforms'
import { mapDashboardSummary, type DashboardSummary } from '@optipack/ops-core/dashboard'

import {
  mapDashboardMoney,
  mapGroupMoney,
  mapLossEntries,
  mapMoneyEntries,
  mapOrdersByDay,
  mapProfitEntries,
  type DashboardMoney,
  type GroupMoney,
  type LossEntriesPage,
  type LossKind,
  type MoneyEntriesPage,
  type MoneyLine,
  type OrdersByDay,
  type ProfitEntriesPage,
  type ProfitLine,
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

/** Khung tiền kèm mốc khoảng ngày so sánh máy chủ đã dùng. */
export type DashboardMoneyReport = DashboardMoney & { range: { previousFrom: string; previousTo: string; generatedAt: string } }

/** Doanh thu và chi phí của AURELLE, Chợ Phiên trong kỳ. */
export async function getDashboardMoney(query: RangeQuery): Promise<DashboardMoneyReport> {
  const res = await apiRequest<{ money?: { range?: Partial<DashboardMoneyReport['range']> } }>(`/dashboard/money?${rangeQuery(query)}`, { auth: true })
  const range = res.money?.range
  return {
    ...mapDashboardMoney(res.money),
    range: { previousFrom: range?.previousFrom ?? '', previousTo: range?.previousTo ?? '', generatedAt: range?.generatedAt ?? '' },
  }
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

/** Từng dòng làm nên một trong ba khoản của tiền lời. */
export async function getProfitEntries(
  query: RangeQuery & { line: ProfitLine; page: number; limit: number },
): Promise<ProfitEntriesPage> {
  const qs = rangeQuery(query)
  qs.set('line', query.line)
  qs.set('page', String(query.page))
  qs.set('limit', String(query.limit))
  return mapProfitEntries(await apiRequest<unknown>(`/dashboard/money/entries?${qs}`, { auth: true }))
}

/** Từng khoản lỗ của một loại. */
export async function getLossEntries(
  query: RangeQuery & { kind: LossKind; page: number; limit: number },
): Promise<LossEntriesPage> {
  const qs = rangeQuery(query)
  qs.set('kind', query.kind)
  qs.set('page', String(query.page))
  qs.set('limit', String(query.limit))
  return mapLossEntries(await apiRequest<unknown>(`/dashboard/money/losses?${qs}`, { auth: true }))
}

/** Tiền của một nhóm đơn, cùng cách tính với khung tiền. */
export async function getGroupMoney({ groupId }: { groupId: string }): Promise<GroupMoney> {
  return mapGroupMoney(await apiRequest<unknown>(`/dashboard/money/order-groups/${encodeURIComponent(groupId)}`, { auth: true }))
}

export async function getOrdersByDay(query: RangeQuery): Promise<OrdersByDay> {
  return mapOrdersByDay(await apiRequest<unknown>(`/dashboard/orders-by-day?${rangeQuery(query)}`, { auth: true }))
}
