import { describe, expect, it } from 'vitest'
import { formatPackDuration } from './packing-report-display'

describe('formatPackDuration', () => {
  it('shows a dash when missing', () => {
    expect(formatPackDuration(null, true)).toBe('—')
  })

  it('keeps minutes under one hour', () => {
    expect(formatPackDuration(12.5, true)).toBe('12.5 phút')
    expect(formatPackDuration(12.5, false)).toBe('12.5 min')
  })

  it('switches to hours under two days', () => {
    expect(formatPackDuration(452.5, true)).toBe('7.5 giờ')
    expect(formatPackDuration(1579.9, true)).toBe('26.3 giờ')
  })

  it('switches to days from two days up', () => {
    expect(formatPackDuration(5713.6, true)).toBe('4 ngày')
    expect(formatPackDuration(5713.6, false)).toBe('4 d')
  })
})
