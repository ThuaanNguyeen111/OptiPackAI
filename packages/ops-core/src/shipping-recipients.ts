import { asRecord, pickString } from './parse'

/** `GET /shipping/recipients/:groupId` — người nhận từng đơn của nhóm (địa chỉ đã chuẩn hoá cho hãng). */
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

export function mapRecipientPreview(value: unknown): RecipientPreview | null {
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

export function readRecipients(raw: unknown): RecipientPreview[] {
  const list = asRecord(raw)?.recipients
  return Array.isArray(list) ? list.flatMap((item) => mapRecipientPreview(item) ?? []) : []
}

/** Giá trị mà mọi người nhận trong nhóm đều giống nhau; khác nhau → '' (địa chỉ gửi kèm áp cho mọi kiện). */
export function agreedValue(rows: RecipientPreview[], pick: (row: RecipientPreview) => string | null): string {
  const values = new Set(rows.map((row) => pick(row)?.trim() ?? ''))
  return values.size === 1 ? ([...values][0] ?? '') : ''
}

/** Cùng người + cùng địa chỉ (nhiều đơn của một người) chỉ hiện một dòng. */
export function dedupeRecipients(rows: RecipientPreview[]): RecipientPreview[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    const key = [row.name, row.phone, row.street, row.wardName, row.provinceName, row.address].join('|')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
