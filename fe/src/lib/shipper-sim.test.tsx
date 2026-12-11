import { describe, expect, it } from 'vitest'
import { shipperActions } from './shipper-sim'

const statuses = (s: string) => shipperActions(s).map((a) => a.status)

describe('Nút shipper giả lập theo trạng thái GHN của kiện', () => {
  it('đi tới theo thứ tự lấy → giao → xong', () => {
    expect(statuses('ready_to_pick')).toEqual(['picked'])
    expect(statuses('transporting')).toEqual(['delivering'])
    expect(statuses('delivering')[0]).toBe('delivered')
    expect(statuses('delivering')).toContain('delivery_fail')
    expect(statuses('delivery_fail')).toEqual(['delivering', 'returning'])
  })

  it('giao thất bại kèm mã lý do GHN', () => {
    expect(shipperActions('delivering').filter((a) => a.status === 'delivery_fail').every((a) => a.reasonCode?.startsWith('GHN-'))).toBe(true)
  })

  it('đã giao / đang hoàn / đã huỷ: shipper không còn nút', () => {
    for (const s of ['delivered', 'returning', 'cancel']) expect(shipperActions(s)).toEqual([])
  })
})
