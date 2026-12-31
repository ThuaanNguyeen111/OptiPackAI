import type { FailedDeliveryReason, FailedTrip, ReturnedParcel, ReturnRequest } from '@optipack/ops-core/returns'

export type ParcelAddress = { street: string; ward: string; province: string; phone: string }
export type ParcelDraft = {
  slipId: string
  choice: 'redeliver' | 'restock' | null
  reason: FailedDeliveryReason
  agreed: boolean
  address: ParcelAddress
  editing: boolean
  when: string
  error: 'address' | 'phone' | 'agreed' | null
}

/** Kiện giao thất bại nằm kho bao lâu rồi; từ 3 ngày thì màn hình tô đỏ. */
export function waitingText(days: number, vi: boolean): string {
  if (days === 0) return vi ? 'Về kho hôm nay' : 'Back today'
  return vi ? `Đã chờ ${days} ngày` : `Waiting ${days} ${days === 1 ? 'day' : 'days'}`
}

const addressOf = (p: ReturnedParcel): ParcelAddress => ({ street: p.street, ward: p.ward, province: p.province, phone: p.phone })
export const lastTrip = (p: ReturnedParcel): FailedTrip | undefined => p.trips[p.trips.length - 1]

export function newParcelDraft(slip: ReturnRequest): ParcelDraft {
  const parcel = slip.parcel
  return {
    slipId: slip.id,
    choice: null,
    reason: (parcel && lastTrip(parcel)?.code) ?? 'other',
    agreed: false,
    address: parcel ? addressOf(parcel) : { street: '', ward: '', province: '', phone: '' },
    editing: false,
    when: '',
    error: null,
  }
}

export const addressChanged = (parcel: ReturnedParcel, a: ParcelAddress): boolean => {
  const before = addressOf(parcel)
  return (Object.keys(before) as (keyof ParcelAddress)[]).some((key) => before[key].trim() !== a[key].trim())
}
