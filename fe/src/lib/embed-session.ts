import { writeSession } from './auth-storage'
import { isUserRole } from '../types/auth'

/**
 * Chế độ nhúng: app mobile mở các trang `/embed/*` (khung 3D đóng gói) và mọi trang `/app/*` trong WebView.
 * Trang `/app/*` cần thêm `embed=1` vào fragment để biết là đang chạy trong app.
 *
 * App đưa phiên đăng nhập qua **fragment** của URL (`#t=<access>&r=<role>&a=<địa chỉ API>`):
 * fragment không gửi lên máy chủ và không vào log. Hàm này chạy trước khi React dựng, ghi phiên vào
 * `localStorage` của WebView rồi xoá fragment khỏi thanh địa chỉ.
 *
 * Chỉ truyền access token. Refresh token là giá trị giữ chỗ: refresh token của BE xoay vòng và có
 * phát hiện dùng lại, nên nếu WebView cũng tự làm mới thì sẽ làm app bị đăng xuất. Hết hạn thì
 * trang hỏi app token mới (`requestEmbedToken`) — app làm mới bằng refresh token của chính nó.
 */
const EMBED_FLAG = 'optipack-embed'
const EMBED_API = 'optipack-embed-api'

export function bootstrapEmbedSession(): void {
  if (typeof window === 'undefined') return
  const hash = window.location.hash.replace(/^#/, '')
  const params = new URLSearchParams(hash)
  if (!window.location.pathname.startsWith('/embed/') && params.get('embed') !== '1') return

  const accessToken = params.get('t')
  const role = Number(params.get('r'))
  const api = params.get('a')

  sessionStorage.setItem(EMBED_FLAG, '1')
  if (api) sessionStorage.setItem(EMBED_API, api.replace(/\/+$/, ''))
  if (accessToken && isUserRole(role)) {
    writeSession({
      accessToken,
      refreshToken: 'embed',
      role,
      mustChangePassword: false,
    })
  }
  // Xoá fragment (chứa token) khỏi lịch sử trình duyệt.
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

// Chạy ngay khi file được nạp: `lib/api.ts` đọc `embedApiBase()` lúc nạp module (trước khi `main.tsx`
// chạy), nên phiên và địa chỉ API phải được ghi trước đó.
bootstrapEmbedSession()

export function isEmbedMode(): boolean {
  return typeof window !== 'undefined' && sessionStorage.getItem(EMBED_FLAG) === '1'
}

// Trong app: CSS ẩn phần khung web trùng với khung của app (xem styles/stages.css).
if (isEmbedMode()) document.documentElement.classList.add('in-app')

/** Địa chỉ API do app truyền vào (trong WebView `localhost` là chính điện thoại, không phải máy dev). */
export function embedApiBase(): string | null {
  if (typeof window === 'undefined') return null
  return sessionStorage.getItem(EMBED_API)
}

type NativeBridge = { postMessage(message: string): void }

function nativeBridge(): NativeBridge | null {
  if (typeof window === 'undefined') return null
  return (window as unknown as { ReactNativeWebView?: NativeBridge }).ReactNativeWebView ?? null
}

/** Gửi một việc cho app làm (mở tài liệu, đăng xuất). false = không chạy trong app. */
export function sendToApp(message: { type: string } & Record<string, unknown>): boolean {
  const bridge = isEmbedMode() ? nativeBridge() : null
  if (!bridge) return false
  bridge.postMessage(JSON.stringify(message))
  return true
}

/**
 * Trong app: nhờ camera gốc của app quét mã vạch / QR (WebView không có BarcodeDetector chắc chắn).
 * App trả về bằng sự kiện `optipack:scan` (detail = mã, null = đóng không quét). Không trong app → null ngay.
 */
export function requestAppScan(title: string): Promise<string | null> {
  if (!isEmbedMode() || !nativeBridge()) return Promise.resolve(null)
  return new Promise((resolve) => {
    const onScan = (event: Event): void => {
      window.removeEventListener('optipack:scan', onScan)
      const detail = (event as CustomEvent<unknown>).detail
      resolve(typeof detail === 'string' && detail.trim() !== '' ? detail.trim() : null)
    }
    window.addEventListener('optipack:scan', onScan)
    sendToApp({ type: 'optipack:scan', title })
  })
}

/**
 * Token hết hạn trong WebView: hỏi app token mới. App trả lời bằng sự kiện `optipack:token`
 * (detail = access token, hoặc null khi phiên app cũng đã hết). Quá hạn chờ → null.
 */
export function requestEmbedToken(stale: string | null, timeoutMs = 15_000): Promise<string | null> {
  if (!nativeBridge()) return Promise.resolve(null)
  return new Promise((resolve) => {
    const finish = (token: string | null): void => {
      window.removeEventListener('optipack:token', onToken)
      window.clearTimeout(timer)
      resolve(token)
    }
    const onToken = (event: Event): void => {
      const detail = (event as CustomEvent<unknown>).detail
      finish(typeof detail === 'string' && detail !== '' ? detail : null)
    }
    const timer = window.setTimeout(() => finish(null), timeoutMs)
    window.addEventListener('optipack:token', onToken)
    sendToApp({ type: 'optipack:token-request', stale })
  })
}
