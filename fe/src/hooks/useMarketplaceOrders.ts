import { useAbortPrevious } from './useAbortPrevious'
import { useCallback, useState } from 'react'
import { getOrderById, listOrders, syncPlatformOrders } from '../api/orders.api'
import { formatApiError, getApiErrorCode, isRequestCanceled } from '../lib/api'
import type {
  ListOrdersParams,
  MarketplaceOrderDetail,
  MarketplaceOrderListItem,
  SyncLazadaResult,
} from '../types/marketplace-orders'
import type { MarketplacePlatform } from '../lib/platforms'

/** Khớp cỡ trang lớn nhất trên FE (10/20/50); BE tối đa 100. */
const PAGE_LIMIT = 50

export function useMarketplaceOrders() {
  const [orders, setOrders] = useState<MarketplaceOrderListItem[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [lastSync, setLastSync] = useState<SyncLazadaResult | null>(null)

  const captureError = useCallback((err: unknown) => {
    setError(formatApiError(err))
    setErrorCode(getApiErrorCode(err))
  }, [])

  const nextSignal = useAbortPrevious()

  const load = useCallback(async (params: ListOrdersParams = {}) => {
    const signal = nextSignal()
    setLoading(true)
    setError(null)
    setErrorCode(null)
    try {
      const res = await listOrders({ ...params, limit: params.limit ?? PAGE_LIMIT }, { signal })
      setOrders(res.orders)
      setNextCursor(res.nextCursor)
      return res
    } catch (err: unknown) {
      if (isRequestCanceled(err)) return null
      captureError(err)
      setOrders([])
      setNextCursor(null)
      return null
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [captureError, nextSignal])

  const loadMore = useCallback(
    async (params: Omit<ListOrdersParams, 'before'> = {}): Promise<boolean> => {
      if (!nextCursor || loadingMore) return false
      setLoadingMore(true)
      setError(null)
      try {
        const res = await listOrders({
          ...params,
          before: nextCursor,
          limit: params.limit ?? PAGE_LIMIT,
        })
        setOrders((prev) => [...prev, ...res.orders])
        setNextCursor(res.orders.length > 0 ? res.nextCursor : null)
        return res.orders.length > 0
      } catch (err: unknown) {
        captureError(err)
        return false
      } finally {
        setLoadingMore(false)
      }
    },
    [captureError, loadingMore, nextCursor],
  )

  /** Đồng bộ lần lượt từng shop; shop lỗi không chặn shop sau. null = mọi shop đều lỗi. */
  const sync = useCallback(async (
    shops: { platform: MarketplacePlatform; shopId: string }[],
    after: ListOrdersParams,
  ) => {
    setSyncing(true)
    setError(null)
    setErrorCode(null)
    setLastSync(null)
    const total: SyncLazadaResult = { fetched: 0, upserted: 0, newlyConsolidated: 0 }
    const failures: unknown[] = []
    for (const { platform, shopId } of shops) {
      try {
        const result = await syncPlatformOrders(platform, shopId)
        total.fetched += result.fetched
        total.upserted += result.upserted
        total.newlyConsolidated += result.newlyConsolidated
      } catch (err: unknown) {
        failures.push(err)
      }
    }
    const synced = failures.length < shops.length
    if (synced) {
      setLastSync(total)
      await load(after)
    }
    // Sau load() vì load() xoá lỗi cũ.
    if (failures.length > 0) captureError(failures[0])
    setSyncing(false)
    return synced ? total : null
  }, [captureError, load])

  const loadDetail = useCallback(
    async (id: string): Promise<MarketplaceOrderDetail | null> => {
      try {
        return await getOrderById(id)
      } catch (err: unknown) {
        captureError(err)
        return null
      }
    },
    [captureError],
  )

  return {
    orders,
    nextCursor,
    loading,
    loadingMore,
    syncing,
    error,
    errorCode,
    lastSync,
    setError,
    load,
    loadMore,
    sync,
    loadDetail,
  }
}
