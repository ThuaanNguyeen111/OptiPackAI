const KEY = 'optipack-chunk-reload-at'
/** Trong khoảng này mà vẫn lỗi thì không tải lại nữa, tránh lặp vô hạn. */
const COOLDOWN_MS = 60_000

/** Trình duyệt báo không tải được file của trang (Chrome / Firefox / Safari / Vite CSS). */
export function isMissingChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(message)
}

/** Tải lại web để lấy bản mới; trả false nếu vừa tải lại xong mà vẫn lỗi (hoặc không ghi nhớ được). */
export function reloadOnceForNewVersion(now = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0)
    if (now - last < COOLDOWN_MS) return false
    sessionStorage.setItem(KEY, String(now))
  } catch {
    return false
  }
  window.location.reload()
  return true
}
