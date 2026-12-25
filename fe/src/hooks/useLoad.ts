import { useCallback, useEffect, useState } from 'react'
import { formatApiError } from '../lib/api'

type Settled<Q, T> = { query: Q; attempt: number; data: T | null; error: string | null }

export type Loaded<T> = {
  /** Giữ số cũ trong lúc tải kỳ mới để trang không nháy; tải lỗi thì thành null. */
  data: T | null
  error: string | null
  loading: boolean
  retry: () => void
}

/**
 * Gọi API theo `query`. `load` phải là hàm cố định và `query` phải được memo;
 * `query` null thì không gọi. Kết quả về trễ của lượt trước bị bỏ.
 */
export function useLoad<Q extends object, T>(load: (query: Q) => Promise<T>, query: Q | null): Loaded<T> {
  const [settled, setSettled] = useState<Settled<Q, T> | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!query) return
    let live = true
    load(query)
      .then((data) => {
        if (live) setSettled({ query, attempt, data, error: null })
      })
      .catch((err: unknown) => {
        if (live) setSettled({ query, attempt, data: null, error: formatApiError(err) })
      })
    return () => {
      live = false
    }
  }, [load, query, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const loading = query !== null && (settled?.query !== query || settled.attempt !== attempt)
  return { data: settled?.data ?? null, error: loading ? null : (settled?.error ?? null), loading, retry }
}
