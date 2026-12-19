import { describe, expect, it } from 'vitest'
import { binFillMessage, checkBinFill, hardCategoryCodes, skuCategoryCode, skuIsHardCategory } from './bin-capacity'

describe('checkBinFill', () => {
  it('allows filling up to capacity', () => {
    expect(checkBinFill({ current: 4, incoming: 6, capacity: 10, hard: true })).toEqual({ kind: 'ok' })
  })

  it('blocks hard goods over capacity and reports the remaining room', () => {
    expect(checkBinFill({ current: 0, incoming: 50, capacity: 10, hard: true })).toEqual({ kind: 'over_hard', room: 10 })
  })

  it('lets soft goods go up to capacity +30% after confirmation', () => {
    expect(checkBinFill({ current: 10, incoming: 3, capacity: 10, hard: false })).toEqual({ kind: 'over_soft', room: 0, max: 13 })
  })

  it('blocks soft goods above capacity +30%', () => {
    expect(checkBinFill({ current: 10, incoming: 4, capacity: 10, hard: false })).toEqual({ kind: 'over_limit', room: 3, max: 13 })
  })

  it('blocks a bin without capacity', () => {
    expect(checkBinFill({ current: 0, incoming: 1, capacity: null, hard: false })).toEqual({ kind: 'no_capacity' })
  })
})

describe('binFillMessage', () => {
  it('explains the hard-goods limit in Vietnamese', () => {
    expect(binFillMessage({ kind: 'over_hard', room: 10 }, 10, true)).toContain('tối đa 10')
  })

  it('has nothing to say when the quantity fits', () => {
    expect(binFillMessage({ kind: 'ok' }, 10, true)).toBeNull()
  })
})

describe('hardCategoryCodes', () => {
  it('collects categories that forbid overfilling, including children', () => {
    const codes = hardCategoryCodes([
      { code: 'AO', name: 'Áo', allowOverCapacity: true },
      { code: 'GIAY', allowOverCapacity: false, children: [{ code: 'SANDAL', allowOverCapacity: false }] },
    ])
    expect([...codes].sort()).toEqual(['GIAY', 'SANDAL'])
  })

  it('treats GIAY/PHUKIEN groups as hard even when the type still allows over-capacity', () => {
    const codes = hardCategoryCodes([
      {
        code: 'GIAY',
        name: 'Giày dép',
        allowOverCapacity: true,
        children: [{ code: 'DEP', name: 'Dép', allowOverCapacity: true }],
      },
      {
        code: 'PHUKIEN',
        name: 'Phụ kiện',
        children: [{ code: 'TUIXACH', name: 'Túi xách', allowOverCapacity: true }],
      },
    ])
    expect([...codes].sort()).toEqual(['DEP', 'GIAY', 'PHUKIEN', 'TUIXACH'])
  })
})

describe('skuIsHardCategory', () => {
  const hard = new Set(['DEP', 'TUIXACH'])

  it('reads the category prefix of a master SKU', () => {
    expect(skuCategoryCode('DEP-008-XANHLA-28')).toBe('DEP')
    expect(skuIsHardCategory('TUIXACH-009-XANHDUONG-18', hard)).toBe(true)
    expect(skuIsHardCategory('AOTHUN-001-DEN-M', hard)).toBe(false)
  })
})
