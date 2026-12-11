import { describe, expect, it } from 'vitest'
import { pickListRowClass, pickProgressLabel } from '../lib/pick-list-display'

describe('pickProgressLabel', () => {
  it('một SKU: chỉ số món, không ghi 0/1 SKU', () => {
    expect(
      pickProgressLabel({
        vi: true,
        pickedCount: 0,
        lineCount: 1,
        pickedUnits: 2,
        totalUnits: 3,
      }),
    ).toBe('2/3 món')
  })

  it('nhiều SKU chưa đủ: kèm số SKU đủ', () => {
    expect(
      pickProgressLabel({
        vi: true,
        pickedCount: 0,
        lineCount: 2,
        pickedUnits: 2,
        totalUnits: 5,
      }),
    ).toBe('2/5 món · 0/2 SKU đủ số')
  })
})

describe('pickListRowClass', () => {
  it('chưa đủ số thì không sơn xanh', () => {
    const row = pickListRowClass({
      done: false,
      selected: true,
      damaged: false,
      missing: false,
    })
    expect(row).toContain('bg-primary-soft')
    expect(row).not.toContain('bg-success-soft')
  })

  it('đủ số thì xanh', () => {
    expect(
      pickListRowClass({
        done: true,
        selected: false,
        damaged: false,
        missing: false,
      }),
    ).toContain('bg-success-soft')
  })
})
