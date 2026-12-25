import { apiRequest } from '../lib/api'
import { asRecord, pickNumber, pickString, toIso } from '@optipack/ops-core/parse'

/** Kiện mất, hỏng và tiền bồi thường: API chỉ cho Admin và Chủ cửa hàng. */
export type LostParcelLoss = {
  orderId: string
  items: Array<{ sku: string; name: string; quantity: number }>
  state: 'waiting' | 'resending' | 'declined'
  resendOrderCode: string | null
}

export type CompensationEdit = {
  fromVnd: number | null
  toVnd: number | null
  note: string | null
  by: string | null
  at: string | null
}

export type LostParcel = {
  shipmentId: string
  shipmentCode: string
  orderGroupId: string
  orderGroupCode: string | null
  parcelNo: number
  orders: Array<{ id: string; code: string; platform: string; goodsVnd: number }>
  carrierName: string | null
  carrierOrderCode: string | null
  carrierStatusLabel: string | null
  lostConfirmedAt: string | null
  lostConfirmedBy: string | null
  lostNote: string | null
  losses: LostParcelLoss[]
  /** null = chưa nhập, không phải 0 ₫. */
  compensationVnd: number | null
  compensationNote: string | null
  compensationHistory: CompensationEdit[]
  packagingVnd: number | null
}

export type LostParcelPage = {
  items: LostParcel[]
  total: number
  totals: { parcels: number; compensatedVnd: number; withoutCompensation: number }
}

const amount = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const text = (value: unknown): string | null => pickString(value) || null

function rows<T>(value: unknown, map: (row: Record<string, unknown>) => T): T[] {
  return (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
    const row = asRecord(entry)
    return row ? [map(row)] : []
  })
}

function mapParcel(row: Record<string, unknown>): LostParcel {
  return {
    shipmentId: pickString(row.shipmentId),
    shipmentCode: pickString(row.shipmentCode),
    orderGroupId: pickString(row.orderGroupId),
    orderGroupCode: text(row.orderGroupCode),
    parcelNo: pickNumber(row.parcelNo),
    orders: rows(row.orders, (o) => ({
      id: pickString(o.id),
      code: pickString(o.code),
      platform: pickString(o.platform),
      goodsVnd: pickNumber(o.goodsVnd),
    })),
    carrierName: text(row.carrierName),
    carrierOrderCode: text(row.carrierOrderCode),
    carrierStatusLabel: text(row.carrierStatusLabel),
    lostConfirmedAt: toIso(row.lostConfirmedAt),
    lostConfirmedBy: text(row.lostConfirmedBy),
    lostNote: text(row.lostNote),
    losses: rows(row.losses, (l) => ({
      orderId: pickString(l.orderId),
      items: rows(l.items, (i) => ({ sku: pickString(i.sku), name: pickString(i.name), quantity: pickNumber(i.quantity) || 1 })),
      state: l.state === 'resending' || l.state === 'declined' ? l.state : 'waiting',
      resendOrderCode: text(l.resendOrderCode),
    })),
    compensationVnd: amount(row.compensationVnd),
    compensationNote: text(row.compensationNote),
    compensationHistory: rows(row.compensationHistory, (h) => ({
      fromVnd: amount(h.fromVnd),
      toVnd: amount(h.toVnd),
      note: text(h.note),
      by: text(h.by),
      at: toIso(h.at),
    })),
    packagingVnd: amount(row.packagingVnd),
  }
}

export async function listLostParcels(params: { page: number; limit: number }): Promise<LostParcelPage> {
  const res = await apiRequest<unknown>(`/shipments/lost-parcels?page=${params.page}&limit=${params.limit}`, { auth: true })
  const row = asRecord(res)
  const totals = asRecord(row?.totals)
  return {
    items: rows(row?.items, mapParcel),
    total: pickNumber(row?.total),
    totals: {
      parcels: pickNumber(totals?.parcels),
      compensatedVnd: pickNumber(totals?.compensatedVnd),
      withoutCompensation: pickNumber(totals?.withoutCompensation),
    },
  }
}

/** `amount_vnd` null = bỏ số đã nhập. */
export async function setParcelCompensation(
  shipmentId: string,
  parcelNo: number,
  input: { amount_vnd: number | null; note?: string },
): Promise<void> {
  await apiRequest<unknown>(`/shipments/${encodeURIComponent(shipmentId)}/parcels/${parcelNo}/compensation`, {
    method: 'PUT',
    body: { amount_vnd: input.amount_vnd, ...(input.note ? { note: input.note } : {}) },
    auth: true,
  })
}
