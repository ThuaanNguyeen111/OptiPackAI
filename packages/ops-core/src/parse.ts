/** Đọc response JSON không tin cậy (camelCase hoặc snake_case). */

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

export function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return ''
}

export function pickNumber(...values: unknown[]): number {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return 0
}

export function toIso(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  if (typeof value === 'string' && value.length > 0) return value
  return null
}

/** 23/12/2026 — 1 dòng sản phẩm của nhóm đơn / vận đơn (trang Giao hàng). */
export type ProductLine = { name: string; variation: string | null; quantity: number }

export function pickProductLines(raw: unknown): ProductLine[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    const name = pickString(row?.name)
    return row && name
      ? [{ name, variation: pickString(row.variation) || null, quantity: pickNumber(row.quantity) }]
      : []
  })
}

/** 24/12/2026 — sản phẩm của một người nhận trong nhóm đơn, kèm các sàn người đó đặt. */
export type RecipientProducts = { name: string | null; platforms: string[]; products: ProductLine[] }

export function pickRecipientProducts(raw: unknown): RecipientProducts[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const platforms = Array.isArray(row.platforms)
      ? row.platforms.filter((code): code is string => typeof code === 'string' && code !== '')
      : []
    return [{ name: pickString(row.name) || null, platforms, products: pickProductLines(row.products) }]
  })
}
