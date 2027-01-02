import type { BinPickSku, SpaceAdvice } from './bin-rules'

/** Việc thêm chỗ đang làm dở ở Cấu hình kho, đọc từ địa chỉ trang. */
export type SpaceDraft = {
  kind: SpaceAdvice['kind']
  zoneId: string | null
  aisle: string | null
  side: 'T' | 'P' | null
  bay: number | null
  tier: number | null
  room: number | null
  category: string
  size: string
  color: string
  sku: string
}

const KEYS = ['add', 'zone', 'aisle', 'side', 'bay', 'tier', 'room', 'category', 'size', 'color', 'forSku'] as const
const KINDS = ['cells', 'rack', 'aisle', 'zone'] as const

/** Ghi lời khuyên thành tham số địa chỉ, để form thêm ô, thêm kệ mở ra đã điền sẵn. */
export function spaceParams(advice: SpaceAdvice, sku: BinPickSku | null, base?: URLSearchParams): URLSearchParams {
  const params = clearSpaceParams(base ?? new URLSearchParams())
  params.set('area', 'warehouse')
  params.delete('warehouse')
  const values: Partial<Record<(typeof KEYS)[number], string | number | null | undefined>> = {
    add: advice.kind, category: sku?.categoryCode, size: sku?.size, color: sku?.colorCode, forSku: sku?.masterSku ?? sku?.sellerSku,
  }
  if (advice.kind !== 'zone') Object.assign(values, { zone: advice.zone.id, aisle: advice.aisle })
  if (advice.kind === 'rack' || advice.kind === 'cells') Object.assign(values, { side: advice.side, bay: advice.bay })
  if (advice.kind === 'cells') Object.assign(values, { tier: advice.tier, room: advice.room })
  for (const key of KEYS) if (values[key]) params.set(key, String(values[key]))
  return params
}

export function clearSpaceParams(base: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(base)
  for (const key of KEYS) params.delete(key)
  return params
}

const whole = (value: string | null, max: number): number | null => {
  const number = Number(value)
  return value && Number.isInteger(number) && number >= 1 && number <= max ? number : null
}

export function readSpaceParams(params: URLSearchParams): SpaceDraft | null {
  const kind = KINDS.find((item) => item === params.get('add'))
  if (!kind) return null
  const side = params.get('side')
  return {
    kind, zoneId: params.get('zone'), aisle: params.get('aisle'), side: side === 'T' || side === 'P' ? side : null,
    bay: whole(params.get('bay'), 99), tier: whole(params.get('tier'), 9), room: whole(params.get('room'), 9),
    category: params.get('category') ?? '', size: params.get('size') ?? '', color: params.get('color') ?? '', sku: params.get('forSku') ?? '',
  }
}
