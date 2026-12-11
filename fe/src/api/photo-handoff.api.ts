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
  expires_at: string
}

export function createPhotoHandoff(label: string, kind: HandoffKind = 'photo'): Promise<PhotoHandoff> {
  return apiRequest<PhotoHandoff>('/proof-photos/handoff', { method: 'POST', auth: true, body: { label, kind } })
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((u): u is string => typeof u === 'string') : [])

/** Ảnh (`urls`) và mã vạch (`codes`) điện thoại đã gửi, theo đúng thứ tự gửi. */
export async function getHandoffItems(token: string, signal?: AbortSignal): Promise<{ urls: string[]; codes: string[] }> {
  const res = await apiRequest<{ urls?: unknown; codes?: unknown }>(`/proof-photos/handoff/${encodeURIComponent(token)}`, { auth: true, signal })
  return { urls: strings(res.urls), codes: strings(res.codes) }
}

/** Trang điện thoại — không đăng nhập, mã là chìa khoá. */
export function getHandoffInfo(token: string): Promise<PhotoHandoffInfo> {
  return apiRequest<PhotoHandoffInfo>(`/photo-handoff/${encodeURIComponent(token)}`)
}

export async function sendHandoffPhoto(token: string, file: File): Promise<{ count: number; max: number }> {
  const form = new FormData()
  const ready = await shrinkImage(file)
  form.append('files', ready, ready.name)
  return apiRequest(`/photo-handoff/${encodeURIComponent(token)}/photos`, { method: 'POST', body: form, timeoutMs: 60_000 })
}

/** AOFP-526 — điện thoại gửi 1 mã vạch vừa quét. */
export function sendHandoffCode(token: string, code: string): Promise<{ count: number; max: number }> {
  return apiRequest(`/photo-handoff/${encodeURIComponent(token)}/codes`, { method: 'POST', body: { code } })
}
