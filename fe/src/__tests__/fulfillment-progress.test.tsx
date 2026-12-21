import { describe, expect, it } from 'vitest'
import {
  currentFulfillmentProgressStep,
  fulfillmentProgressLabel,
  marketplaceStatusOverridesProgress,
} from '../lib/fulfillment-progress'

describe('fulfillmentProgressLabel', () => {
  it('đơn mới / chưa có nhóm: bước đang chờ là Bắt đầu lấy hàng', () => {
    expect(currentFulfillmentProgressStep(null)).toBe('pick-start')
    expect(fulfillmentProgressLabel(undefined, 'vi')).toBe('Bắt đầu lấy hàng')
  })

  it('đã có kế hoạch đóng gói: đang chờ Chấp nhận kế hoạch', () => {
    expect(fulfillmentProgressLabel('pending_approval', 'vi')).toBe('Chấp nhận kế hoạch')
  })

  it('đang lấy hàng: bước kế là Hoàn thành lấy hàng', () => {
    expect(fulfillmentProgressLabel('picking', 'vi')).toBe('Hoàn thành lấy hàng')
  })

  it('đã giao: Giao thành công', () => {
    expect(fulfillmentProgressLabel('delivered', 'vi')).toBe('Giao thành công')
  })

  it('sàn hủy/hoàn thì không dùng bước tiến trình', () => {
    expect(marketplaceStatusOverridesProgress('canceled')).toBe(true)
    expect(marketplaceStatusOverridesProgress('pending')).toBe(false)
  })
})

// 21/12/2026 — cột Trạng thái + ô lọc trang Đơn hàng ghi bước nhóm ĐANG Ở.
describe('groupCurrentStatusLabel', () => {
  it('ghi bước đang ở, không phải bước kế tiếp', async () => {
    const { groupCurrentStatusLabel } = await import('../lib/fulfillment-progress')
    expect(groupCurrentStatusLabel(null, 'vi')).toBe('Chờ lấy hàng')
    expect(groupCurrentStatusLabel('packed', 'vi')).toBe('Đã đóng gói')
    expect(groupCurrentStatusLabel('shipped', 'vi')).toBe('Đã giao vận')
    expect(groupCurrentStatusLabel('delivered', 'vi')).toBe('Đã giao')
    expect(groupCurrentStatusLabel('canceled', 'vi')).toBe('Đã hủy')
  })
})
