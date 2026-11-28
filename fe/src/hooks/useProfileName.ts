import { useEffect, useState } from 'react'
import { fetchMyProfile } from '../api/users.api'
import { useAuth } from '../context/use-auth'

// Thanh trên được dựng lại ở mỗi trang: nhớ tên theo phiên để không gọi lại và không nhấp nháy.
let cache: { token: string; name: string } | null = null

/** Tên người đang đăng nhập; `null` khi chưa tải được. */
export function useProfileName(): string | null {
  const { session } = useAuth()
  const token = session?.accessToken
  const [loaded, setLoaded] = useState(cache)

  useEffect(() => {
    if (!token || cache?.token === token) return
    let cancelled = false
    void fetchMyProfile()
      .then((profile) => {
        cache = { token, name: profile.name }
        if (!cancelled) setLoaded(cache)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [token])

  if (!token) return null
  if (cache?.token === token) return cache.name
  return loaded?.token === token ? loaded.name : null
}
