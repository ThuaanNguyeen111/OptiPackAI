import { apiRequest } from '../lib/api'
import type {
  ListOrdersParams,
  ListOrdersResponse,
  MarketplaceLabels,
  MarketplaceOrderDetail,
  SyncLazadaResult,
} from '../types/marketplace-orders'
import type { MarketplacePlatform } from '../lib/platforms'

function toQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    qs.set(key, String(value))
  }
  const encoded = qs.toString()
  return encoded ? `?${encoded}` : ''
}

export async function listOrders(
  params: ListOrdersParams = {},
  opts: { signal?: AbortSignal } = {},
): Promise<ListOrdersResponse> {
  const query = toQuery({
    shop_id: params.shop_id,
    status: params.status,
    progress: params.progress,
    q: params.q,
    need_cancel_confirm: params.need_cancel_confirm ? 'true' : undefined,
    consolidated_group_id: params.consolidated_group_id,
    consolidated_group_code: params.consolidated_group_code,
    before: params.before,
    limit: params.limit ?? 20,
  })
  return apiRequest<ListOrdersResponse>(`/orders${query}`, { auth: true, signal: opts.signal })
}

export async function getOrderById(
  id: string,
): Promise<MarketplaceOrderDetail> {
  return apiRequest<MarketplaceOrderDetail>(`/orders/${id}`, { auth: true })
}

export async function syncPlatformOrders(
  platform: MarketplacePlatform,
  shopId: string,
): Promise<SyncLazadaResult> {
  const query = toQuery({ shop_id: shopId })
  return apiRequest<SyncLazadaResult>(`/orders/${platform}/sync${query}`, {
    method: 'POST',
    auth: true,
  })
}

/** Nhãn do sàn cấp (Tiki dropship, sau khi đã xác nhận đủ hàng). 409 ORD_MARKETPLACE_LABEL_UNAVAILABLE nếu chưa có. */
export async function getMarketplaceLabels(id: string): Promise<MarketplaceLabels> {
  return apiRequest<MarketplaceLabels>(`/orders/${id}/marketplace-labels`, { auth: true })
}

export async function syncLazadaOrders(
  shopId: string,
): Promise<SyncLazadaResult> {
  return syncPlatformOrders('lazada', shopId)
}
