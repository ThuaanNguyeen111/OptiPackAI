import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { getShortageCount } from '../api/order-groups.api'
import { setVisibleInterval } from '../utils/visible-interval'

const POLL_MS = 60_000

/**
 * Số nhóm thiếu hàng cho menu bên. Lấy lại mỗi lần đổi trang và mỗi phút khi tab đang hiện.
 * Lỗi (mất mạng, không có quyền) thì giữ số cũ, chưa có số thì không hiện gì.
 */
export function useShortageCount(enabled: boolean): number | null {
  const { pathname } = useLocation()
  const [count, setCount] = useState<number | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const refresh = () => {
      getShortageCount()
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
  }, [enabled, pathname])

  return enabled ? count : null
}
