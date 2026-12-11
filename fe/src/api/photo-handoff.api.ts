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

export interface PhotoHandoffInfo {
  label: string
  count: number
  max: number
  expires_at: string
}

export function createPhotoHandoff(label: string): Promise<PhotoHandoff> {
  return apiRequest<PhotoHandoff>('/proof-photos/handoff', { method: 'POST', auth: true, body: { label } })
}

export async function getHandoffPhotos(token: string, signal?: AbortSignal): Promise<string[]> {
  const res = await apiRequest<{ urls?: unknown }>(`/proof-photos/handoff/${encodeURIComponent(token)}`, { auth: true, signal })
  return Array.isArray(res.urls) ? res.urls.filter((u): u is string => typeof u === 'string') : []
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
