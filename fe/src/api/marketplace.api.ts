import { apiRequest } from '../lib/api'
import { MARKETPLACE_PLATFORMS, type MarketplacePlatform } from '../lib/platforms'
import type {
  ConnectedMarketplaceShop,
  LazadaConnectResponse,
} from '../types/marketplace-orders'

export async function fetchMarketplaceConnectUrl(
  platform: MarketplacePlatform,
): Promise<LazadaConnectResponse> {
  return apiRequest<LazadaConnectResponse>(`/marketplace/${platform}/connect`, {
    auth: true,
  })
}

export async function fetchLazadaConnectUrl(): Promise<LazadaConnectResponse> {
  return fetchMarketplaceConnectUrl('lazada')
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value
  }
  return ''
}

/** Danh sách shop đã từng kết nối OAuth, kể cả shop đã ngắt. */
export async function listMarketplaceShops(
  platform: MarketplacePlatform,
): Promise<ConnectedMarketplaceShop[]> {
  const res = await apiRequest<unknown>(
    `/marketplace/${platform}/shops`,
    { auth: true },
  )
  const row = asRecord(res)
  const raw = row?.shops
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const shop = asRecord(item)
    if (!shop) return []
    const shopId = pickString(shop.shopId, shop.shop_id)
    if (!shopId) return []
    return [
      {
        shopId,
        shopName: pickString(shop.shopName, shop.shop_name) || null,
        environment: pickString(shop.environment) || 'production',
        isActive: shop.isActive === true || shop.is_active === true,
        accessTokenExpiresAt:
          pickString(shop.accessTokenExpiresAt, shop.access_token_expires_at) ||
          null,
        refreshTokenExpiresAt:
          pickString(
            shop.refreshTokenExpiresAt,
            shop.refresh_token_expires_at,
          ) || null,
        lastPolledAt:
          pickString(shop.lastPolledAt, shop.last_polled_at) || null,
        connectedAt: pickString(shop.connectedAt, shop.connected_at) || null,
        disconnectedAt:
          pickString(shop.disconnectedAt, shop.disconnected_at) || null,
      },
    ]
  })
}

export type PlatformShop = ConnectedMarketplaceShop & { platform: MarketplacePlatform }

/** Shop của mọi sàn, theo thứ tự MARKETPLACE_PLATFORMS. */
export async function listAllMarketplaceShops(): Promise<PlatformShop[]> {
  const lists = await Promise.all(
    MARKETPLACE_PLATFORMS.map(async (platform) =>
      (await listMarketplaceShops(platform)).map((shop) => ({ ...shop, platform })),
    ),
  )
  return lists.flat()
}

/** Ngắt OAuth của shop. Chỉ Admin. Đơn đã kéo vẫn giữ. */
export async function disconnectMarketplaceShop(
  platform: MarketplacePlatform,
  shopId: string,
): Promise<void> {
  await apiRequest<unknown>(
    `/marketplace/${platform}/shops/${encodeURIComponent(shopId)}`,
    { method: 'DELETE', auth: true },
  )
}

export type StockPushResult = {
  checked: number
  pushed: number
  unchanged: number
  unmanaged: number
  failed: number
}

/** Đẩy tồn bán được sang các website đã kết nối ngay; force = gửi lại cả mã không đổi số. */
export function pushStorefrontStock(force: boolean): Promise<StockPushResult> {
  return apiRequest<StockPushResult>(`/marketplace-writeback/stock/push${force ? '?force=true' : ''}`, {
    method: 'POST',
    auth: true,
  })
}

/** AOFP-330 — dòng báo trạng thái lên website đã dừng sau 8 lần lỗi (BE `GET /admin/writeback/failed`). */
export type FailedWriteback = {
  id: string
  orderGroupId: string
  orderGroupCode?: string | null
  orderId: string | null
  kind: string
  status: string
  attempts: number
  lastError: string | null
  eventTime: string
  updatedAt: string | null
}

export async function listFailedWritebacks(): Promise<FailedWriteback[]> {
  const res = await apiRequest<{ rows: FailedWriteback[] }>('/admin/writeback/failed', { auth: true })
  return res.rows
}

export async function retryWriteback(id: string): Promise<void> {
  await apiRequest<unknown>(`/admin/writeback/${encodeURIComponent(id)}/retry`, { method: 'POST', auth: true })
}
