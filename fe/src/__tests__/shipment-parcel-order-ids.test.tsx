// 21/12/2026 — Kiện gộp AURELLE + Chợ Phiên: vận đơn phải ghi nhận ĐỦ các đơn có hàng trong kiện.
import { describe, expect, it } from 'vitest'
import { mapShipment } from '@optipack/ops-core/shipments'

const base = {
  id: 's1',
  shipmentCode: 'SHP-261221-9A730F',
  orderGroupId: 'g1',
  status: 'delivered',
  version: 3,
}

describe('mapShipment — orderIds của kiện', () => {
  it('đọc đủ các đơn có hàng trong kiện gộp (đơn chủ + đơn kia)', () => {
    const shipment = mapShipment({
      ...base,
      carrierParcels: [{ parcelNo: 1, orderId: 'order-chophien', orderIds: ['order-chophien', 'order-aurelle'] }],
    })
    expect(shipment?.carrierParcels?.[0]?.orderId).toBe('order-chophien')
    expect(shipment?.carrierParcels?.[0]?.orderIds).toEqual(['order-chophien', 'order-aurelle'])
  })

  it('nhận cả tên snake_case của API', () => {
    const shipment = mapShipment({
      ...base,
      carrier_parcels: [{ parcel_no: 1, order_id: 'a', order_ids: ['a', 'b'] }],
    })
    expect(shipment?.carrierParcels?.[0]?.orderIds).toEqual(['a', 'b'])
  })

  it('vận đơn cũ chưa có orderIds thì để trống, không bịa', () => {
    const shipment = mapShipment({ ...base, carrierParcels: [{ parcelNo: 1, orderId: 'a' }] })
    expect(shipment?.carrierParcels?.[0]?.orderIds).toBeUndefined()
  })
})
