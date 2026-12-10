import { describe, expect, it } from 'vitest'
import {
  canScheduleShipmentPickup,
  compactAddress,
  quoteUnavailableText,
  toDatetimeLocalValue,
} from './shipping-display'

describe('compactAddress', () => {
  it('bỏ phường lặp khi số nhà đã ghi sẵn', () => {
    expect(
      compactAddress(
        '46/22 Nguyễn Văn Đậu Phường Bình Lợi Trung Quận bình thạnh , Phường Bình Lợi Trung',
        'Phường Bình Lợi Trung',
        'Hồ Chí Minh',
      ),
    ).toBe('46/22 Nguyễn Văn Đậu Phường Bình Lợi Trung Quận bình thạnh, Hồ Chí Minh')
  })

  it('không nhầm "Phường 1" với "Phường 12", giữ tỉnh khi tên đường trùng tỉnh', () => {
    expect(compactAddress('5 đường Hồ Chí Minh, Phường 12', 'Phường 1', 'Hồ Chí Minh')).toBe(
      '5 đường Hồ Chí Minh, Phường 12, Phường 1, Hồ Chí Minh',
    )
  })

  it('bỏ qua phần trống', () => {
    expect(compactAddress('', 'Phường Gia Định', null)).toBe('Phường Gia Định')
  })
})

describe('quoteUnavailableText', () => {
  it('bỏ mã lỗi nội bộ', () => {
    expect(quoteUnavailableText('CARRIER_INVALID_REQUEST: Lỗi hệ thống', true)).toBe(
      'Hãng chưa báo giá được: Lỗi hệ thống',
    )
  })
})

describe('canScheduleShipmentPickup', () => {
  it('chỉ Chờ hãng lấy mới hẹn lịch', () => {
    expect(canScheduleShipmentPickup('awaiting_pickup')).toBe(true)
    expect(canScheduleShipmentPickup('delivered')).toBe(false)
    expect(canScheduleShipmentPickup('out_for_delivery')).toBe(false)
    expect(canScheduleShipmentPickup('cancelled')).toBe(false)
  })
})

describe('toDatetimeLocalValue', () => {
  it('rỗng khi thiếu hoặc không đọc được', () => {
    expect(toDatetimeLocalValue(null)).toBe('')
    expect(toDatetimeLocalValue('not-a-date')).toBe('')
  })
})
