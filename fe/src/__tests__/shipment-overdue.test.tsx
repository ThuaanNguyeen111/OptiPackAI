import { describe, expect, it } from 'vitest'
import { isShipmentDeliveryOverdue, type Shipment } from '../types/shipments'

const PAST = new Date(Date.now() - 60 * 60 * 1000).toISOString()
const FUTURE = new Date(Date.now() + 60 * 60 * 1000).toISOString()
const shipment = (over: Partial<Shipment>): Shipment => ({ status: 'out_for_delivery', dueAt: PAST, ...over }) as Shipment

describe('quá hạn giao', () => {
  it('đang giao mà quá hạn thì tính là quá hạn', () => {
    expect(isShipmentDeliveryOverdue(shipment({ status: 'out_for_delivery' }))).toBe(true)
    expect(isShipmentDeliveryOverdue(shipment({ status: 'awaiting_pickup' }))).toBe(true)
  })

  it('chưa tới hạn hoặc không có hạn thì không', () => {
    expect(isShipmentDeliveryOverdue(shipment({ dueAt: FUTURE }))).toBe(false)
    expect(isShipmentDeliveryOverdue(shipment({ dueAt: null }))).toBe(false)
  })

  it('đã giao, đang hoàn về, đã về kho, đã huỷ thì không còn là việc giao', () => {
    for (const status of ['delivered', 'returning_to_warehouse', 'returned_to_warehouse', 'cancelled']) {
      expect(isShipmentDeliveryOverdue(shipment({ status: status as Shipment['status'] }))).toBe(false)
    }
  })
})
