import { apiRequest } from '../lib/api'
import type { MarketplacePlatform } from '../lib/platforms'
import { mapDashboardSummary, type DashboardSummary } from '@optipack/ops-core/dashboard'

export type * from '@optipack/ops-core/dashboard'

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
