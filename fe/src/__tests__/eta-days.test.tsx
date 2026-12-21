import { describe, expect, it } from 'vitest'
import { formatEtaDays } from '../lib/eta-days'

describe('formatEtaDays', () => {
  it('hai số bằng nhau thì chỉ ghi một số', () => {
    expect(formatEtaDays(2, 2, true)).toBe('2 ngày')
  })
  it('hai số khác nhau thì ghi khoảng', () => {
    expect(formatEtaDays(2, 3, true)).toBe('2–3 ngày')
  })
  it('tiếng Anh: 1 ngày là day, còn lại là days', () => {
    expect(formatEtaDays(1, 1, false)).toBe('1 day')
    expect(formatEtaDays(2, 2, false)).toBe('2 days')
    expect(formatEtaDays(1, 3, false)).toBe('1–3 days')
  })
})
