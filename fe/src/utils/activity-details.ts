import type { Locale } from '../context/portal-context-value'
import { ORDER_STATUS_LABELS } from '../types/marketplace-orders'
import { GROUP_FULFILLMENT_STATUS_LABELS } from '../types/order-groups'
import { RETURN_STATUS_LABELS } from '../types/returns'
import { SHIPMENT_STATUS_LABELS } from '../types/shipments'
import { formatCm, formatGAsKg, formatKg, formatMmAsCm } from './units'

type DetailValue = string | number | boolean
type DetailLabel = Record<Locale, string> & {
  format?: (value: DetailValue, locale: Locale) => string
}

const STATUS_LABELS: ReadonlyArray<Record<string, Record<Locale, string>>> = [
  GROUP_FULFILLMENT_STATUS_LABELS,
  SHIPMENT_STATUS_LABELS,
  RETURN_STATUS_LABELS,
  ORDER_STATUS_LABELS,
]

export function activityStatusLabel(status: string, locale: Locale): string {
  for (const labels of STATUS_LABELS) {
    if (Object.hasOwn(labels, status)) return labels[status][locale]
  }
  return '—'
}

function dateLabel(value: DetailValue): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return '—'
  const date = new Date(value)
  return `${date.toLocaleDateString('en-GB')} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

function measure(format: (value: number) => string) {
  return (value: DetailValue) => typeof value === 'number' ? format(value) : '—'
}

const money = measure((value) => `${value.toLocaleString('vi-VN')} đ`)
const centimeters = measure((value) => `${formatCm(value)} cm`)
const millimeters = measure((value) => `${formatMmAsCm(value)} cm`)
const statusLabel = (value: DetailValue, locale: Locale) => activityStatusLabel(String(value), locale)

const ACTIVITY_DETAIL_LABELS: Record<string, DetailLabel> = {
  sku: { vi: 'SKU', en: 'SKU' },
  skus: { vi: 'SKU', en: 'SKUs' },
  bin: { vi: 'Mã ô kệ', en: 'Bin code' },
  binCode: { vi: 'Mã ô kệ', en: 'Bin code' },
  quantity: { vi: 'Số lượng', en: 'Quantity' },
  quantityBefore: { vi: 'Số lượng trước', en: 'Quantity before' },
  quantityAfter: { vi: 'Số lượng sau', en: 'Quantity after' },
  balanceAfter: { vi: 'Tồn sau thao tác', en: 'Balance after' },
  fromStatus: { vi: 'Trạng thái trước', en: 'Previous status', format: statusLabel },
  toStatus: { vi: 'Trạng thái sau', en: 'New status', format: statusLabel },
  reason: { vi: 'Lý do', en: 'Reason' },
  reasonCode: { vi: 'Lý do', en: 'Reason' },
  note: { vi: 'Ghi chú', en: 'Note' },
  customerNote: { vi: 'Ghi chú của khách', en: 'Customer note' },
  lotCode: { vi: 'Mã lô', en: 'Lot code' },
  receivedAt: { vi: 'Thời gian nhập', en: 'Received at', format: dateLabel },
  supplier: { vi: 'Nhà cung cấp', en: 'Supplier' },
  lines: { vi: 'Sản phẩm', en: 'Items' },
  carrier: { vi: 'Hãng vận chuyển', en: 'Carrier' },
  service: { vi: 'Dịch vụ', en: 'Service' },
  trackingCode: { vi: 'Mã vận đơn hãng', en: 'Tracking code' },
  shipmentCode: { vi: 'Mã vận đơn', en: 'Shipment code' },
  tripCode: { vi: 'Mã chuyến', en: 'Trip code' },
  parcelCount: { vi: 'Số kiện', en: 'Parcel count' },
  parcelNo: { vi: 'Kiện số', en: 'Parcel number' },
  box: { vi: 'Mã thùng', en: 'Box code' },
  boxCode: { vi: 'Mã thùng', en: 'Box code' },
  weightKg: { vi: 'Khối lượng', en: 'Weight', format: measure(formatKg) },
  weightG: { vi: 'Khối lượng', en: 'Weight', format: measure(formatGAsKg) },
  lengthCm: { vi: 'Chiều dài', en: 'Length', format: centimeters },
  widthCm: { vi: 'Chiều rộng', en: 'Width', format: centimeters },
  heightCm: { vi: 'Chiều cao', en: 'Height', format: centimeters },
  lengthMm: { vi: 'Chiều dài', en: 'Length', format: millimeters },
  widthMm: { vi: 'Chiều rộng', en: 'Width', format: millimeters },
  heightMm: { vi: 'Chiều cao', en: 'Height', format: millimeters },
  costVnd: { vi: 'Phí vận chuyển', en: 'Shipping cost', format: money },
  savingVnd: { vi: 'Tiết kiệm', en: 'Savings', format: money },
  attempt: { vi: 'Lần giao', en: 'Delivery attempt' },
  recipientName: { vi: 'Người nhận', en: 'Recipient' },
  recipientPhone: { vi: 'Số điện thoại người nhận', en: 'Recipient phone' },
  recipientAddress: { vi: 'Địa chỉ người nhận', en: 'Recipient address' },
  followedRecommendation: { vi: 'Làm theo gợi ý', en: 'Followed recommendation' },
  platform: { vi: 'Kênh bán', en: 'Sales channel' },
  email: { vi: 'Email', en: 'Email' },
  ip: { vi: 'Địa chỉ IP', en: 'IP address' },
  device: { vi: 'Thiết bị', en: 'Device' },
}

const OBJECT_ID = /(?<![\da-f])[\da-f]{24}(?![\da-f])/gi
const HIDDEN_KEY = /^(?:_?id|__v|version|metadata|raw.*|\$oid)$/i

export function hideActivityIds(text: string): string {
  return text.replace(OBJECT_ID, '—')
}

function visibleEntries(record: Record<string, unknown>): [string, unknown][] {
  return Object.entries(record).filter(([key]) => !HIDDEN_KEY.test(key) && !/(?:_ids?|Ids?)$/.test(key))
}

function safeDetail(value: unknown): unknown {
  if (typeof value === 'string') {
    if (/^[\da-f]{24}$/i.test(value.trim())) return undefined
    return hideActivityIds(value)
  }
  if (Array.isArray(value)) return value.map(safeDetail).filter((item) => item !== undefined)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      visibleEntries(value as Record<string, unknown>)
        .map(([key, item]) => [key, safeDetail(item)])
        .filter(([, item]) => item !== undefined),
    )
  }
  return value
}

function plainLabel(value: DetailValue, locale: Locale): string {
  if (typeof value === 'boolean') return locale === 'vi' ? (value ? 'Có' : 'Không') : (value ? 'Yes' : 'No')
  return typeof value === 'number' ? value.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-GB') : value
}

function isScalar(value: unknown): value is DetailValue {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

export function formatActivityDetails(
  details: Record<string, unknown> | undefined,
  locale: Locale,
  includeTechnical: boolean,
) {
  const fields: { key: string; label: string; value: string }[] = []
  const technical: Record<string, unknown> = Object.create(null)
  for (const [key, raw] of visibleEntries(details ?? {})) {
    const normalized = key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())
    const label = Object.hasOwn(ACTIVITY_DETAIL_LABELS, normalized) ? ACTIVITY_DETAIL_LABELS[normalized] : undefined
    if (!label && !includeTechnical) continue
    const value = safeDetail(raw)
    if (value == null || value === '') continue
    if (label && (isScalar(value) || (Array.isArray(value) && value.every(isScalar)))) {
      const values = Array.isArray(value) ? value : [value]
      if (values.length > 0) {
        fields.push({ key, label: label[locale], value: values.map((item) => (label.format ?? plainLabel)(item, locale)).join(', ') })
      }
    } else if (includeTechnical) {
      technical[key] = value
    }
  }
  return { fields, technical }
}
