import { useCallback, useEffect, useState } from 'react'
import { getOrderById, listOrders } from '../../../api/orders.api'
import { formatApiError, getApiErrorCode } from '../../../lib/api'
import type { MarketplaceOrderListItem, OrderDetail } from '../../../types/marketplace-orders'
import type { OrderDetails } from './OrderSheet'

export type OrderBundle = {
  /** Các đơn trong nhóm, cũ trước mới sau; đơn lẻ thì chỉ có chính nó. */
  orders: MarketplaceOrderListItem[]
  details: OrderDetails
  /** Không tải được danh sách đơn cùng nhóm. */
  groupError: string | null
}

async function loadBundle(id: string): Promise<OrderBundle> {
  const order = await getOrderById(id)
  let orders: MarketplaceOrderListItem[] = [order]
  let groupError: string | null = null
  if (order.isConsolidated && order.consolidatedGroupId) {
    try {
      const found = (await listOrders({ consolidated_group_id: order.consolidatedGroupId, limit: 100 })).orders
      if (found.some((row) => row.id === order.id)) orders = [...found].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    } catch (err: unknown) {
      groupError = formatApiError(err)
    }
  }
  // Một đơn lỗi thì chỉ phần của đơn đó báo lỗi, các đơn khác vẫn hiện.
  const loaded = await Promise.all(
    orders.map(async (row): Promise<[string, OrderDetail | null]> => {
      if (row.id === order.id) return [row.id, order]
      try {
        return [row.id, await getOrderById(row.id)]
      } catch {
        return [row.id, null]
      }
    }),
  )
  return { orders, details: Object.fromEntries(loaded), groupError }
}

type Settled = { id: string; attempt: number; bundle: OrderBundle | null; error: string | null; code: string | null }

/** Tải đơn cùng mọi đơn trong nhóm. Chuyển sang đơn cùng nhóm thì dùng lại, không tải lại. */
export function useOrderBundle(id: string | undefined): { bundle: OrderBundle | null; error: string | null; code: string | null; reload: () => void } {
  const [settled, setSettled] = useState<Settled | null>(null)
  const [attempt, setAttempt] = useState(0)
  const known = id !== undefined && settled !== null && (settled.id === id || Boolean(settled.bundle?.details[id]))
  const fresh = known && settled.attempt === attempt

  useEffect(() => {
    if (!id || fresh) return
    let live = true
    loadBundle(id).then(
      (bundle) => {
        if (live) setSettled({ id, attempt, bundle, error: null, code: null })
      },
      (err: unknown) => {
        if (live) setSettled({ id, attempt, bundle: null, error: formatApiError(err), code: getApiErrorCode(err) })
      },
    )
    return () => {
      live = false
    }
  }, [id, attempt, fresh])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  // Đang tải lại thì giữ số cũ trên màn hình; lỗi cũ thì bỏ để hiện khung chờ.
  const shown = known && (fresh || settled.bundle) ? settled : null
  return { bundle: shown?.bundle ?? null, error: shown?.error ?? null, code: shown?.code ?? null, reload }
}
