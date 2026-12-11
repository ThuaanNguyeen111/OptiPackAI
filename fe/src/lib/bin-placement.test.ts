import { describe, expect, it } from 'vitest'
import { ApiError } from './api'
import { describeBinPlacementBlock } from './bin-placement'

describe('describeBinPlacementBlock', () => {
  it('nói rõ ô đang chứa mã nào, không hỏi vẫn xếp', () => {
    const message = describeBinPlacementBlock(
      new ApiError(409, ['busy'], 'WH_BIN_HAS_OTHER_SKU', {
        binCode: 'A-01',
        currentSkus: ['GIAY-001'],
        incomingSku: 'AO-M',
      }),
      true,
    )
    expect(message).toContain('Ô A-01')
    expect(message).toContain('GIAY-001')
    expect(message).not.toContain('vẫn')
  })

  it('hàng cứng chỉ báo số còn chỗ, không có force', () => {
    const message = describeBinPlacementBlock(
      new ApiError(409, ['hard'], 'WH_BIN_OVER_CAPACITY_HARD', {
        binCode: 'B-02',
        capacity: 10,
        current: 8,
        incoming: 3,
        remaining: 2,
      }),
      true,
    )
    expect(message).toContain('B-02')
    expect(message).toContain('8/10')
    expect(message).toContain('2')
    expect(message).not.toMatch(/force|vẫn xếp/i)
  })

  it('khu lưu trữ hết chỗ: nói số còn và việc cần làm, không mã LUU-TRU', () => {
    const message = describeBinPlacementBlock(
      new ApiError(409, ['limit'], 'WH_RESERVE_LIMIT', {
        binCode: 'LUU-TRU',
        remaining: 500,
        limit: 500,
        sku: 'QUANDAI-006-TRANG-M',
      }),
      true,
    )
    expect(message).toBe(
      'Mã QUANDAI-006-TRANG-M: khu lưu trữ còn chỗ 500 cái. Giảm phần dư rồi lưu.',
    )
    expect(message).not.toContain('LUU-TRU')
    expect(message).not.toContain('Khu dự trữ')
  })

  it('bỏ qua lỗi sức chứa mềm', () => {
    expect(
      describeBinPlacementBlock(new ApiError(409, ['soft'], 'WH_BIN_OVER_CAPACITY'), true),
    ).toBeNull()
  })
})