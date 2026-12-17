/**
 * Trang người dùng định mở trước khi bị đưa tới màn đăng nhập (VD bấm nút trong email).
 * Lưu ở sessionStorage để còn nguyên khi đi qua Google, bước MFA, đổi mật khẩu bắt buộc.
 * Chỉ nhận đường dẫn nội bộ `/app…` — chống chuyển hướng ra trang ngoài.
 */
const KEY = 'optipack-after-login'
const MAX_AGE_MS = 30 * 60 * 1000

export function isSafeAppPath(path: unknown): path is string {
  return typeof path === 'string' && /^\/app(?:[/?#]|$)/.test(path) && !path.includes('//')
}

export function rememberAfterLogin(path: string): void {
  if (!isSafeAppPath(path)) return
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }))
  } catch {
    /* trình duyệt chặn sessionStorage: bỏ qua, về trang chủ theo vai trò */
  }
}

/** Xem trang đã nhớ (không xoá). */
export function peekAfterLogin(): string | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { path?: unknown; at?: unknown }
    if (typeof parsed.at !== 'number' || Date.now() - parsed.at > MAX_AGE_MS) {
      sessionStorage.removeItem(KEY)
      return null
    }
    return isSafeAppPath(parsed.path) ? parsed.path : null
  } catch {
    return null
  }
}

export function clearAfterLogin(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* bỏ qua */
  }
}

/** Đường đi sau khi đăng nhập: trang đã nhớ nếu có, không thì `fallback`. */
export function resolveAfterLogin(fallback: string): string {
  return peekAfterLogin() ?? fallback
}
