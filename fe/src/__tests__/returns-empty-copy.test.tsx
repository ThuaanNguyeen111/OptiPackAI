import { describe, expect, it } from 'vitest'
import { returnsEmptyCopy } from '../lib/returns-empty-copy'

describe('returnsEmptyCopy', () => {
  it('Chờ duyệt: gọi đúng tab và trỏ sang Tất cả', () => {
    const copy = returnsEmptyCopy({
      statusFilter: 'requested',
      query: '',
      vi: true,
    })
    expect(copy.title).toBe('Không có phiếu chờ duyệt')
    expect(copy.description).toMatch(/Tất cả/)
    expect(copy.action).toBe('show-all')
  })

  it('Tất cả + không phiếu: không CTA sang tab khác', () => {
    const copy = returnsEmptyCopy({
      statusFilter: 'all',
      query: '',
      vi: true,
    })
    expect(copy.title).toBe('Chưa có phiếu trả hàng')
    expect(copy.action).toBeNull()
  })

  it('tìm không khớp: CTA xóa tìm kiếm', () => {
    const copy = returnsEmptyCopy({
      statusFilter: 'requested',
      query: 'RMA-999',
      vi: true,
    })
    expect(copy.title).toContain('RMA-999')
    expect(copy.action).toBe('clear-search')
  })
})
