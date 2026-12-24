import { describe, expect, it } from 'vitest'
import { canAccessPath } from './rbac'
import { UserRole } from '../types/auth'
import {
  countdownLabel,
  expressEntries,
  expressTone,
  isLate,
  parcelNote,
  scheduleColumns,
  type PickupSchedule,
  type ScheduleRow,
} from './pickup-schedule'

const now = Date.parse('2026-12-23T05:00:00Z')
const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString()

const row = (over: Partial<ScheduleRow> = {}, waiting = true): ScheduleRow => ({
  shipmentId: 's1',
  shipmentCode: 'SHP-1',
  orderGroupId: 'g1',
  groupCode: 'NG-1',
  carrierCode: 'GHN',
  carrierName: 'GHN',
  status: 'awaiting_pickup',
  pickupShift: { id: 2, title: 'Ca 2', from: at(-1), to: at(4) },
  pickupAt: at(-1),
  etaTo: null,
  express: false,
  deliveryDeadline: null,
  previousDay: false,
  parcels: [{ parcelNo: 1, carrierOrderCode: 'A1', weightG: 400, carrierStatus: 'ready_to_pick', waiting, atShop: true, handedOverAt: null, handedOverByName: null, missingReason: null }],
  ...over,
})

describe('lịch bàn giao (AOFP-771)', () => {
  it('quá ca chỉ khi còn kiện chưa bàn giao', () => {
    const past = { id: 1, title: 'Ca 1', from: at(-6), to: at(-1) }
    expect(isLate(row({ pickupShift: past }), now)).toBe(true)
    expect(isLate(row({ pickupShift: past }, false), now)).toBe(false)
    expect(isLate(row(), now)).toBe(false)
    expect(isLate(row({ previousDay: true }), now)).toBe(true)
  })

  it('kiện đã bàn giao mà hãng chưa báo lấy thì nói rõ còn chờ hãng', () => {
    const parcel = { ...row().parcels[0], waiting: false, handedOverAt: at(-1) }
    expect(parcelNote({ ...parcel, atShop: true }, true)).toContain('chờ hãng xác nhận')
    expect(parcelNote({ ...parcel, atShop: false }, true)).toContain('hãng đã lấy')
  })

  it('cột theo hãng và giờ bắt đầu ca; ca trống còn nhận vẫn có cột', () => {
    const later = { carrierCode: 'GHN', id: 3, title: 'Ca 3', from: at(20), to: at(25) }
    const columns = scheduleColumns([row(), row({ shipmentId: 's2', pickupShift: null })], [later], now)
    expect(columns.map((c) => [c.shift?.id ?? null, c.rows.length])).toEqual([[2, 1], [3, 0], [null, 1]])
  })

  it('đơn hỏa tốc nằm ở làn riêng, sắp theo hạn; vàng, đỏ', () => {
    const schedule: PickupSchedule = {
      date: '2026-12-23', isToday: true, expressWarnMinutes: 60, canSimulate: true,
      rows: [row({ express: true, deliveryDeadline: at(2) })],
      unbooked: [{ orderGroupId: 'g2', groupCode: 'NG-2', parcelCount: 1, weightG: 300, express: true, handoverDeadline: at(0.5) }],
    }
    expect(expressEntries(schedule).map((e) => e.orderGroupId)).toEqual(['g2', 'g1'])
    expect(scheduleColumns(schedule.rows, [], now)).toEqual([])
    expect(expressTone(at(2), null, now, 60)).toBe('ok')
    expect(expressTone(at(0.5), null, now, 60)).toBe('warning')
    expect(expressTone(at(-0.1), null, now, 60)).toBe('danger')
    expect(expressTone(at(2), at(3), now, 60)).toBe('danger')
    expect(countdownLabel(at(1.5), now, true)).toBe('còn 1h30')
    expect(countdownLabel(at(-0.2), now, true)).toBe('quá 12 phút')
  })

  it('nhân viên kho xem được lịch nhưng không vào được trang Vận chuyển', () => {
    expect(canAccessPath(UserRole.WAREHOUSE_STAFF, '/app/shipping/schedule', ['picking'])).toBe(true)
    expect(canAccessPath(UserRole.WAREHOUSE_STAFF, '/app/shipping', ['picking'])).toBe(false)
    expect(canAccessPath(UserRole.SHIPPING_COORDINATOR, '/app/shipping/schedule', ['shipping'])).toBe(true)
    expect(canAccessPath(UserRole.PACKAGING_STAFF, '/app/shipping/schedule', ['packing'])).toBe(false)
  })
})
