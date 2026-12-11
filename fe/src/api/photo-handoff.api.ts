import { apiRequest } from '../lib/api'
import { shrinkImage } from '../lib/shrink-image'

/** AOFP-525 — chụp bằng điện thoại khi đang làm trên web: web xin mã + QR, điện thoại gửi ảnh theo mã. */
export interface PhotoHandoff {
  token: string
  link: string
  /** Ảnh QR dạng data URL. */
  qr: string
  expires_at: string
}

export type HandoffKind = 'photo' | 'scan'

export interface PhotoHandoffInfo {
  /** AOFP-526 — `scan`: điện thoại làm máy quét mã vạch. */
  kind: HandoffKind
  label: string
  count: number
  max: number
  /** AOFP-527 — số ảnh máy tính đã nhận về (✓✓ trên điện thoại). */
  received: number
  expires_at: string
  /** AOFP-534 — mã loại `scan`: danh sách cần quét + kết quả gần nhất do web gửi. */
  board?: HandoffBoard | null
}

/** AOFP-534 — web gửi cho điện thoại đang làm máy quét: cần quét gì, lần quét vừa rồi ra sao. */
export interface HandoffBoard {
  note?: { text: string; tone: 'success' | 'danger' | 'info' }
  /** AOFP-538 — nút trên điện thoại; bấm = gửi `code` như một lần quét, web làm việc tương ứng. */
  action?: { code: string; label: string }
  items: { title: string; subtitle?: string; detail?: string; done: number; total: number; active?: boolean }[]
}

/** `max` (AOFP-527) — số chỗ ảnh còn trống của kiện; điện thoại không gửi quá số này. */
export function createPhotoHandoff(label: string, kind: HandoffKind = 'photo', max?: number): Promise<PhotoHandoff> {
  return apiRequest<PhotoHandoff>('/proof-photos/handoff', { method: 'POST', auth: true, body: { label, kind, ...(max ? { max } : {}) } })
}

/** AOFP-527 — web bấm Xong / Ngắt: đóng mã, điện thoại đang mở trang thấy mã hết hạn. */
export function revokeHandoff(token: string): Promise<void> {
  return apiRequest(`/proof-photos/handoff/${encodeURIComponent(token)}`, { method: 'DELETE', auth: true })
}

export function setHandoffBoard(token: string, board: HandoffBoard): Promise<void> {
  return apiRequest(`/proof-photos/handoff/${encodeURIComponent(token)}/board`, { method: 'PUT', auth: true, body: board })
}

const DEVICE_KEY = 'optipack-phone-handoff-device'
let memoryDevice = ''

/** AOFP-527 — mã ngẫu nhiên của trình duyệt điện thoại: máy chủ giao mỗi mã nối cho đúng 1 điện thoại. */
function phoneDevice(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY)
    if (saved) return saved
    const id = crypto.randomUUID()
    localStorage.setItem(DEVICE_KEY, id)
    return id
  } catch {
    memoryDevice ||= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    return memoryDevice
  }
}

const phonePath = (token: string, rest = ''): string =>
  `/photo-handoff/${encodeURIComponent(token)}${rest}?device=${encodeURIComponent(phoneDevice())}`

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((u): u is string => typeof u === 'string') : [])

/** Ảnh (`urls`) và mã vạch (`codes`) điện thoại đã gửi, theo đúng thứ tự gửi. */
export async function getHandoffItems(token: string, signal?: AbortSignal): Promise<{ urls: string[]; codes: string[]; phoneConnected: boolean }> {
  const res = await apiRequest<{ urls?: unknown; codes?: unknown; phone_connected?: unknown }>(`/proof-photos/handoff/${encodeURIComponent(token)}`, { auth: true, signal })
  return { urls: strings(res.urls), codes: strings(res.codes), phoneConnected: res.phone_connected === true }
}

/** Trang điện thoại — không đăng nhập, mã là chìa khoá. */
export function getHandoffInfo(token: string): Promise<PhotoHandoffInfo> {
  return apiRequest<PhotoHandoffInfo>(phonePath(token))
}

export async function sendHandoffPhoto(token: string, file: File): Promise<{ count: number; max: number }> {
  const form = new FormData()
  const ready = await shrinkImage(file)
  form.append('files', ready, ready.name)
  return apiRequest(phonePath(token, '/photos'), { method: 'POST', body: form, timeoutMs: 60_000 })
}

/** AOFP-526 — điện thoại gửi 1 mã vạch vừa quét. */
export function sendHandoffCode(token: string, code: string): Promise<{ count: number; max: number }> {
  return apiRequest(phonePath(token, '/codes'), { method: 'POST', body: { code } })
}
