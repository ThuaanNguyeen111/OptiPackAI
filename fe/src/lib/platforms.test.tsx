import { describe, expect, it } from 'vitest'
import { MARKETPLACE_PLATFORMS, platformName } from './platforms'

describe('platformName', () => {
  it('hiện tên sàn, không hiện mã', () => {
    expect(MARKETPLACE_PLATFORMS.map(platformName)).toEqual(['Lazada', 'AURELLE', 'Chợ Phiên', 'Tiki'])
    expect(platformName('AURELLE')).toBe('AURELLE')
  })

  it('sàn chưa khai báo hoặc thiếu mã vẫn không lỗi', () => {
    expect(platformName('shopee')).toBe('Shopee')
    expect(platformName('')).toBe('')
  })
})
