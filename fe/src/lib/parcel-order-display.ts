import { platformName } from './platforms'
import { recipientBorderClass } from './recipient-color'

export type ParcelOrderFields = {
  parcelNo: number
  orderId?: string | null
  platformOrderId?: string | null
  recipientName?: string | null
  orderIds?: string[]
  platformOrderIds?: (string | null)[]
}

export type ParcelOrderGroup<T extends ParcelOrderFields> = {
  key: string
  recipientName: string | null
  /** Kiện gộp nhiều đơn: số đơn trong kiện. Kiện thường = 0. */
  sharedOrderCount: number
  parcels: T[]
}

/**
 * AOFP-474 — các tờ phiếu đơn hàng sẽ in cho kiện, mỗi đơn có hàng trong kiện 1 tờ.
 * Không in mã đơn sàn; kiện nhiều đơn đánh số «Đơn 1», «Đơn 2».
 */
export function parcelSlipLines(parcel: ParcelOrderFields, platformOf?: (orderId: string) => string): string[] {
  const ids = parcel.orderIds?.length ? parcel.orderIds : [parcel.orderId ?? '']
  return ids.map((id, i) => {
    const platform = id && platformOf ? platformName(platformOf(id)) : ''
    const order = ids.length > 1 ? `Đơn ${String(i + 1)}` : ''
    return [platform, order].filter(Boolean).join(' · ') || 'Phiếu đơn hàng'
  })
}

/** Số đơn trong kiện gộp. 0 nếu kiện chỉ thuộc 1 đơn. */
export function sharedOrderCount(parcel: ParcelOrderFields): number {
  const count = parcel.orderIds?.length ?? 0
  return count >= 2 ? count : 0
}

export function groupParcelsByOrder<T extends ParcelOrderFields>(
  parcels: T[],
): { multi: boolean; groups: ParcelOrderGroup<T>[] } {
  const buckets = new Map<string, ParcelOrderGroup<T>>()
  for (const parcel of parcels) {
    const shared = sharedOrderCount(parcel)
    const key = shared
      ? `shared-${[...(parcel.orderIds ?? [])].sort().join('+')}`
      : parcel.orderId || parcel.platformOrderId || `parcel-${String(parcel.parcelNo)}`
    const existing = buckets.get(key)
    if (existing) {
      existing.parcels.push(parcel)
      continue
    }
    buckets.set(key, {
      key,
      recipientName: parcel.recipientName ?? null,
      sharedOrderCount: shared,
      parcels: [parcel],
    })
  }
  const groups = [...buckets.values()]
  const names = new Set(
    groups
      .map((group) => (group.recipientName ?? '').trim())
      .filter((name) => name.length > 0 && !name.includes('*')),
  )
  const anyShared = groups.some((group) => group.sharedOrderCount > 0)
  return { multi: names.size >= 2 || anyShared, groups }
}

export function parcelOrderCaption(
  parcel: ParcelOrderFields,
  vi: boolean,
): string | null {
  const shared = sharedOrderCount(parcel)
  if (shared > 0) {
    return vi ? `Kiện chung ${String(shared)} đơn` : `Shared parcel: ${String(shared)} orders`
  }
  return (parcel.recipientName ?? '').trim() || null
}

export function parcelOrderHeading(
  group: ParcelOrderGroup<ParcelOrderFields>,
  vi: boolean,
): string {
  const count = group.parcels.length
  const name = (group.recipientName ?? '').trim()
  const countLabel = vi ? `${String(count)} kiện` : `${String(count)} parcel(s)`
  if (group.sharedOrderCount > 0) {
    return vi
      ? `Kiện chung ${String(group.sharedOrderCount)} đơn (${countLabel})`
      : `Shared: ${String(group.sharedOrderCount)} orders (${countLabel})`
  }
  return name ? `${name} (${countLabel})` : countLabel
}

export function parcelBorderClass(name: string | null | undefined, multi: boolean): string {
  if (!multi) return ''
  const color = recipientBorderClass(name)
  return color ? `border-l-4 ${color}` : ''
}
