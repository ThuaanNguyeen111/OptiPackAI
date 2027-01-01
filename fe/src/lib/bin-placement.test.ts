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

  it('ô sai loại hàng: báo không cho phép, nêu ô và loại', () => {
    const message = describeBinPlacementBlock(
      new ApiError(409, ['Không cho phép: ô "KA-01" chỉ để Áo thun, không để được Túi xách.'], 'WH_BIN_WRONG_CATEGORY', { binCode: 'KA-01' }),
      true,
    )
    expect(message).toContain('Không cho phép')
    expect(message).toContain('Túi xách')
  })

  it('bỏ qua lỗi sức chứa mềm', () => {
    expect(
      describeBinPlacementBlock(new ApiError(409, ['soft'], 'WH_BIN_OVER_CAPACITY'), true),
    ).toBeNull()
  })
})