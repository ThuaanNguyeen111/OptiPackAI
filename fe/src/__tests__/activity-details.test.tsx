import { describe, expect, it } from 'vitest'
import { formatActivityDetails, hideActivityIds } from '../utils/activity-details'
import { displayRef } from '../utils/displayRef'

const objectId = '507f1f77bcf86cd799439011'

describe('displayRef', () => {
  it('hiện mã nghiệp vụ và dùng dấu thay thế khi thiếu mã hoặc chỉ có ObjectId', () => {
    expect(displayRef(' NG-251127-014 ')).toBe('NG-251127-014')
    expect(displayRef(undefined, 'Chưa có mã')).toBe('Chưa có mã')
    expect(displayRef(objectId)).toBe('—')
  })
})

describe('chi tiết lịch sử', () => {
  const details = {
    quantity_before: 7,
    toStatus: 'picking',
    followed_recommendation: false,
    weight_kg: 1.5,
    cost_vnd: 125000,
    tracking_code: objectId,
    order_id: 'không hiện',
    packerId: 'không hiện',
    version: 3,
    raw_response: 'không hiện',
    solver_result: { _id: 'không hiện', nested: [objectId, { label: 'Kết quả', rawPayload: {} }] },
  }

  it('hiện nhãn và giá trị nghiệp vụ cho nhân viên', () => {
    const { fields, technical } = formatActivityDetails(details, 'vi', false)
    expect(fields.map(({ label, value }) => [label, value])).toEqual([
      ['Số lượng trước', '7'],
      ['Trạng thái sau', 'Đang lấy hàng'],
      ['Làm theo gợi ý', 'Không'],
      ['Khối lượng', '1,5 kg'],
      ['Phí vận chuyển', '125.000 đ'],
    ])
    expect(Object.keys(technical)).toEqual([])
  })

  it('lọc cả ID và dữ liệu thô lồng nhau khỏi chi tiết kỹ thuật của Admin', () => {
    const { technical } = formatActivityDetails(details, 'vi', true)
    expect(technical).toEqual({ solver_result: { nested: [{ label: 'Kết quả' }] } })
    expect(hideActivityIds(`Nhóm_${objectId} đã được cập nhật`)).toBe('Nhóm_— đã được cập nhật')
  })
})
