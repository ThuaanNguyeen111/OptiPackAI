import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { getIncidentCount, getShortageCount } from '../api/order-groups.api'
import { getReturnWorkCount } from '../api/returns.api'
import { setVisibleInterval } from '../utils/visible-interval'

const POLL_MS = 60_000

/**
 * Số đếm cho menu bên. Lấy lại mỗi lần đổi trang và mỗi phút khi tab đang hiện.
 * Lỗi (mất mạng, không có quyền) thì giữ số cũ, chưa có số thì không hiện gì.
 */
function usePolledCount(fetchCount: () => Promise<number | null>, enabled: boolean): number | null {
  const { pathname } = useLocation()
  const [count, setCount] = useState<number | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const refresh = () => {
      fetchCount()
        .then((next) => {
          if (!cancelled) setCount(next)
        })
        .catch(() => {})
    }
    refresh()
    const stopPolling = setVisibleInterval(refresh, POLL_MS)
    return () => {
      cancelled = true
      stopPolling()
    }
  }, [enabled, pathname, fetchCount])

  return enabled ? count : null
}

/** Số nhóm thiếu hàng (mục Nhóm đơn). */
export function useShortageCount(enabled: boolean): number | null {
  return usePolledCount(getShortageCount, enabled)
}

/** Số sự cố lấy hàng đang chờ quyết định (mục Sự cố). */
export function useIncidentCount(enabled: boolean): number | null {
  return usePolledCount(getIncidentCount, enabled)
}

/** Phiếu trả chờ duyệt cộng vận đơn hãng đang hoàn về (mục Trả hàng). */
export function useReturnWorkCount(enabled: boolean): number | null {
  return usePolledCount(getReturnWorkCount, enabled)
}
