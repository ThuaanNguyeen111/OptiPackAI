import { apiRequest, apiRequestBlob } from '../lib/api'
import { sendToApp } from '../lib/embed-session'
import type { ShipmentToLocation } from './shipments.api'

export type ShippingCarrier = {
  id: string
  code: string
  name: string
  kind: 'table' | 'live' | string
  isSample: boolean
  services: { code: string; name: string }[]
}

export type ShippingServiceQuote = {
  carrierCode: string
  carrierName: string
  serviceCode: string
  serviceName: string
  etaMinDays: number
  etaMaxDays: number
  totalCostVnd: number
  isSample: boolean
  isLive: boolean
  unavailableReason: string | null
  assumptions: string[]
}

export type ShippingGroupQuote = {
  quotes: ShippingServiceQuote[]
  recommended: { carrierCode: string; serviceCode: string } | null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value
  }
  return ''
}

function pickNumber(...values: unknown[]): number {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return 0
}

function mapCarrier(value: unknown): ShippingCarrier | null {
  const row = asRecord(value)
  if (!row) return null
  const code = pickString(row.code)
  if (!code) return null
  const services = Array.isArray(row.services)
    ? row.services.flatMap((service) => {
        const entry = asRecord(service)
        if (!entry) return []
        const serviceCode = pickString(entry.code)
        if (!serviceCode) return []
        return [{ code: serviceCode, name: pickString(entry.name) || serviceCode }]
      })
    : []
  return {
    id: pickString(row.id),
    code,
    name: pickString(row.name) || code,
    kind: pickString(row.kind) || 'table',
    isSample: row.isSample === true,
    services,
  }
}

export async function listShippingCarriers(): Promise<ShippingCarrier[]> {
  const res = await apiRequest<unknown>('/shipping/carriers', { auth: true })
  if (!Array.isArray(res)) return []
  return res.flatMap((item) => {
    const mapped = mapCarrier(item)
    return mapped ? [mapped] : []
  })
}

export type ShippingSettings = {
  strategy: 'cheapest' | 'fastest' | 'fixed'
  defaultCarrierCode: string | null
  defaultServiceCode: string | null
  sender: { name: string; phone: string; address: string }
}

export type PackagingOptionsView = {
  totalCurrentVnd: number
  totalBestVnd: number
  totalSavingVnd: number
  lines: string[]
}

function mapShippingSettings(
  res: unknown,
  fallbackStrategy?: ShippingSettings['strategy'],
): ShippingSettings {
  const row = asRecord(res)
  const strategy = pickString(row?.strategy)
  const senderRow = asRecord(row?.sender)
  return {
    strategy:
      strategy === 'fastest' || strategy === 'fixed'
        ? strategy
        : fallbackStrategy === 'fastest' || fallbackStrategy === 'fixed'
          ? fallbackStrategy
          : 'cheapest',
    defaultCarrierCode:
      pickString(row?.defaultCarrierCode, row?.default_carrier_code) || null,
    defaultServiceCode:
      pickString(row?.defaultServiceCode, row?.default_service_code) || null,
    sender: {
      name: pickString(senderRow?.name, row?.sender_name),
      phone: pickString(senderRow?.phone, row?.sender_phone),
      address: pickString(senderRow?.address, row?.sender_address),
    },
  }
}

export async function getShippingSettings(): Promise<ShippingSettings> {
  const res = await apiRequest<unknown>('/shipping/settings', { auth: true })
  return mapShippingSettings(res)
}

export async function updateShippingSettings(input: {
  strategy?: ShippingSettings['strategy']
  default_carrier_code?: string
  default_service_code?: string
  sender_name?: string
  sender_phone?: string
  sender_address?: string
}): Promise<ShippingSettings> {
  const res = await apiRequest<unknown>('/shipping/settings', {
    method: 'PUT',
    auth: true,
    body: input,
  })
  return mapShippingSettings(res, input.strategy)
}

export async function createShippingCarrier(input: {
  code: string
  name: string
  services: {
    code: string
    name: string
    eta_min_days: number
    eta_max_days: number
    bands: { up_to_g: number; price_vnd: number }[]
  }[]
  is_sample?: boolean
}): Promise<ShippingCarrier> {
  const res = await apiRequest<unknown>('/shipping/carriers', {
    method: 'POST',
    auth: true,
    body: input,
  })
  const mapped = mapCarrier(res)
  if (!mapped) throw new Error('Server không trả hãng vận chuyển hợp lệ.')
  return mapped
}

export async function updateShippingCarrier(
  id: string,
  input: { is_active?: boolean },
): Promise<ShippingCarrier> {
  const res = await apiRequest<unknown>(
    `/shipping/carriers/${encodeURIComponent(id)}`,
    { method: 'PATCH', auth: true, body: input },
  )
  const mapped = mapCarrier(res)
  if (!mapped) throw new Error('Server không trả hãng vận chuyển hợp lệ.')
  return mapped
}

export async function quotePackagingOptions(
  groupId: string,
  carrierCode: string,
  serviceCode: string,
  location?: ShipmentToLocation,
): Promise<PackagingOptionsView> {
  const qs = new URLSearchParams({
    carrier_code: carrierCode,
    service_code: serviceCode,
  })
  if (location?.street !== undefined) qs.set('street', location.street)
  if (location?.ward_name) qs.set('ward_name', location.ward_name)
  if (location?.province_name) qs.set('province_name', location.province_name)
  if (location?.phone) qs.set('phone', location.phone)
  const res = await apiRequest<unknown>(
    `/shipping/packaging-options/${encodeURIComponent(groupId)}?${qs.toString()}`,
    { auth: true },
  )
  const row = asRecord(res)
  const parcels = Array.isArray(row?.parcels) ? row.parcels : []
  const lines = parcels.flatMap((item): string[] => {
    const parcel = asRecord(item)
    if (!parcel) return []
    const no = pickNumber(parcel.parcelNo)
    const current = asRecord(parcel.current)
    const best = asRecord(parcel.best)
    const currentCode = pickString(current?.boxCode) || '—'
    const bestCode = pickString(best?.boxCode)
    const saving = pickNumber(parcel.savingVnd)
    return [
      `Kiện ${no}: đang ${currentCode}${bestCode ? `, rẻ hơn ${bestCode}` : ''}${saving > 0 ? ` (−${saving}đ)` : ''}`,
    ]
  })
  return {
    totalCurrentVnd: pickNumber(row?.totalCurrentVnd),
    totalBestVnd: pickNumber(row?.totalBestVnd),
    totalSavingVnd: pickNumber(row?.totalSavingVnd),
    lines,
  }
}

export async function quoteShippingGroup(
  groupId: string,
  location?: ShipmentToLocation,
): Promise<ShippingGroupQuote> {
  const qs = new URLSearchParams()
  if (location?.street !== undefined) qs.set('street', location.street)
  if (location?.ward_name) qs.set('ward_name', location.ward_name)
  if (location?.province_name) qs.set('province_name', location.province_name)
  if (location?.phone) qs.set('phone', location.phone)
  const query = qs.toString()
  const res = await apiRequest<unknown>(
    `/shipping/quote/${encodeURIComponent(groupId)}${query ? `?${query}` : ''}`,
    { auth: true },
  )
  const row = asRecord(res)
  const quotes = Array.isArray(row?.quotes)
    ? row.quotes.flatMap((item): ShippingServiceQuote[] => {
        const quote = asRecord(item)
        if (!quote) return []
        const carrierCode = pickString(quote.carrierCode)
        const serviceCode = pickString(quote.serviceCode)
        if (!carrierCode || !serviceCode) return []
        const assumptions = Array.isArray(quote.assumptions)
          ? quote.assumptions.filter((line): line is string => typeof line === 'string')
          : []
        return [
          {
            carrierCode,
            carrierName: pickString(quote.carrierName) || carrierCode,
            serviceCode,
            serviceName: pickString(quote.serviceName) || serviceCode,
            etaMinDays: pickNumber(quote.etaMinDays),
            etaMaxDays: pickNumber(quote.etaMaxDays),
            totalCostVnd: pickNumber(quote.totalCostVnd),
            isSample: quote.isSample === true,
            isLive: quote.isLive === true,
            unavailableReason:
              typeof quote.unavailableReason === 'string' && quote.unavailableReason
                ? quote.unavailableReason
                : null,
            assumptions,
          },
        ]
      })
    : []
  const recommended = asRecord(row?.recommended)
  return {
    quotes,
    recommended:
      recommended && pickString(recommended.carrierCode) && pickString(recommended.serviceCode)
        ? {
            carrierCode: pickString(recommended.carrierCode),
            serviceCode: pickString(recommended.serviceCode),
          }
        : null,
  }
}

export type RecipientPreview = {
  orderId: string
  platformOrderId: string
  platform: string
  name: string
  phone: string | null
  street: string | null
  wardName: string | null
  provinceName: string | null
  address: string | null
  isDemo: boolean
  demoSeq: number | null
  assumptions: string[]
  errorCode: string | null
  errorMessage: string | null
}

function mapRecipientPreview(value: unknown): RecipientPreview | null {
  const row = asRecord(value)
  if (!row) return null
  const orderId = pickString(row.orderId, row.order_id)
  if (!orderId) return null
  const assumptions = Array.isArray(row.assumptions)
    ? row.assumptions.filter((line): line is string => typeof line === 'string')
    : []
  const demoSeqRaw = row.demoSeq ?? row.demo_seq
  return {
    orderId,
    platformOrderId: pickString(row.platformOrderId, row.platform_order_id),
    platform: pickString(row.platform),
    name: pickString(row.name),
    phone: pickString(row.phone) || null,
    street: pickString(row.street) || null,
    wardName: pickString(row.wardName, row.ward_name) || null,
    provinceName: pickString(row.provinceName, row.province_name) || null,
    address: pickString(row.address) || null,
    isDemo: row.isDemo === true || row.is_demo === true,
    demoSeq: typeof demoSeqRaw === 'number' && Number.isFinite(demoSeqRaw) ? demoSeqRaw : null,
    assumptions,
    errorCode: pickString(row.errorCode, row.error_code) || null,
    errorMessage: pickString(row.errorMessage, row.error_message) || null,
  }
}

/** Địa chỉ hệ thống sẽ gửi hãng cho từng đơn trong nhóm. Chỉ đọc. */
export async function getShippingRecipients(
  groupId: string,
): Promise<{ recipients: RecipientPreview[] }> {
  const res = await apiRequest<unknown>(
    `/shipping/recipients/${encodeURIComponent(groupId)}`,
    { auth: true },
  )
  const row = asRecord(res)
  const raw = Array.isArray(row?.recipients) ? row.recipients : []
  return {
    recipients: raw.flatMap((item) => {
      const mapped = mapRecipientPreview(item)
      return mapped ? [mapped] : []
    }),
  }
}

/**
 * Mở nhãn của hãng. Ahamove không có nhãn thật: BE trả trang HTML dạng `data:` mà trình duyệt
 * chặn mở thẳng ở tab mới, nên đổi sang blob URL. Nhãn GHN là link https, mở nguyên.
 */
export function openCarrierLabelUrl(url: string): void {
  if (!url.startsWith('data:')) {
    window.open(url, '_blank', 'noopener')
    return
  }
  const comma = url.indexOf(',')
  const meta = url.slice(5, comma)
  const body = url.slice(comma + 1)
  const type = meta.split(';')[0] || 'text/html'
  const content = meta.includes('base64')
    ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
    : decodeURIComponent(body)
  const blobUrl = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }))
  window.open(blobUrl, '_blank', 'noopener')
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
}

export type ShippingLabelCodes = {
  trackingCode: string
  parcels: { parcelNo: number; trackingCode: string }[]
}

export function getShippingLabelCodes(groupId: string): Promise<ShippingLabelCodes | null> {
  return apiRequest<ShippingLabelCodes | null>(
    `/documents/shipping-label/${encodeURIComponent(groupId)}/codes`,
    { auth: true },
  )
}

export async function openShippingDocument(path: string): Promise<void> {
  // Trong app: WebView Android không mở được PDF blob — app tải PDF bằng token của nó rồi mở / in.
  if (sendToApp({ type: 'optipack:document', path })) return
  const blob = await apiRequestBlob(path)
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener')
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
