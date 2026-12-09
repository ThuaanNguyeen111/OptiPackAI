import { useCallback, useRef, useSyncExternalStore } from 'react'

/**
 * Bản nháp giữ trong bộ nhớ của tab trình duyệt: đổi trang rồi quay lại vẫn còn.
 * Mất khi tải lại trang (ảnh chưa tải lên là `File`, không lưu được ra đĩa).
 * Mỗi nơi dùng đặt khoá riêng theo đối tượng đang làm (nhóm đơn, kiện, vận đơn…).
 */
const drafts = new Map<string, unknown>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function emit(): void {
  listeners.forEach((listener) => listener())
}

/** Xoá bản nháp, VD sau khi lưu thành công. */
export function clearDraft(key: string): void {
  if (drafts.delete(key)) emit()
}

/**
 * Giống `useState`, nhưng giá trị nằm trong kho bản nháp theo `key`.
 * `initial` nên là hằng số hoặc giá trị rỗng; chỉ dùng khi chưa có bản nháp.
 */
export function useDraft<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const initialRef = useRef(initial)
  const value = useSyncExternalStore(
    subscribe,
    () => (drafts.has(key) ? (drafts.get(key) as T) : initialRef.current),
  )
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const prev = drafts.has(key) ? (drafts.get(key) as T) : initialRef.current
      const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
      if (Object.is(prev, resolved)) return
      drafts.set(key, resolved)
      emit()
    },
    [key],
  )
  return [value, set]
}
