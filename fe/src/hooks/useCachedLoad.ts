import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError, formatApiError } from '../lib/api'
import { cacheKey, openCache, readCache, subscribeCache, type CachedQuery } from '../lib/dashboard-cache'
import type { Loaded } from './useLoad'

type Settled = { slot: string; query: object; attempt: number; error: string | null }

export type CachedLoaded<T> = Loaded<T> & {
  /** Đang có số cũ trên màn và tải ngầm số mới. */
  refreshing: boolean
  /** Tải ngầm lỗi: số trên màn là số cũ, đây là lý do. */
  outdated: string | null
}

/**
 * Như `useLoad` nhưng nhớ kết quả qua các lần rời trang. Có số của đúng khoảng ngày thì trả ngay rồi tải ngầm,
 * chưa có thì `data` là null, không bao giờ trả số của khoảng khác. `hold`: chỉ đọc số đã nhớ, chưa gọi máy chủ.
 */
export function useCachedLoad<Q extends CachedQuery, T>(name: string, load: (query: Q) => Promise<T>, query: Q | null, hold = false): CachedLoaded<T> {
  const { account, range } = query ? cacheKey(name, query) : { account: '', range: '' }
  const slot = `${account}/${range}`
  // Mỗi `name` chỉ đi với một `load`, nên kiểu của số đã nhớ luôn là T.
  const data = useSyncExternalStore(subscribeCache, () => (query ? readCache({ account, range, name }) : undefined)) as T | undefined
  const [settled, setSettled] = useState<Settled | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!query || hold) return
    let live = true
    const save = openCache({ account, range, name })
    // Rời trang giữa chừng vẫn ghi vào bộ nhớ, để lần quay lại có số.
    load(query).then(save).then(
      () => {
        if (live) setSettled({ slot, query, attempt, error: null })
      },
      (err: unknown) => {
        // Hết quyền xem thì không được giữ số cũ trên màn.
        if (err instanceof ApiError && err.status === 403) save(undefined)
        if (live) setSettled({ slot, query, attempt, error: formatApiError(err) })
      },
    )
    return () => {
      live = false
    }
  }, [name, load, query, hold, attempt, account, range, slot])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const done = settled?.slot === slot && settled.query === query && settled.attempt === attempt
  const pending = query !== null && !hold && !done
  const error = done ? settled.error : null
  const has = data !== undefined
  return {
    data: data ?? null,
    error: has ? null : error,
    loading: pending && !has,
    retry,
    refreshing: pending && has,
    outdated: has ? error : null,
  }
}
