import { describe, expect, it } from 'vitest'
import type { BoxComparisonRow } from '../../types/packing-plan'
import { ladder } from './BoxChoiceSteps'

const row = (boxCode: string, extra: Partial<BoxComparisonRow>): BoxComparisonRow =>
  ({ boxCode, boxName: boxCode, kind: 'box', isChosen: false, eligible: true, parcels: 1, billableWeightG: 1000, packagingCostVnd: 5000, folds: 0, available: 10, verdict: '', ...extra }) as BoxComparisonRow

describe('ladder — AOFP-575 vì sao chọn thùng', () => {
  it('loại theo bậc số kiện → cân tính cước → giá, còn đúng thùng được chọn', () => {
    const l = ladder(
      [
        row('CTN-001', { eligible: false }),
        row('CTN-002', { parcels: 2 }),
        row('CTN-003', { billableWeightG: 1500 }),
        row('CTN-004', { packagingCostVnd: 7000 }),
        row('CTN-005', { isChosen: true }),
      ],
      'fewest_parcels',
    )
    expect(l.unusable.map((r) => r.boxCode)).toEqual(['CTN-001'])
    expect(l.steps.map((s) => [s.tier.label, s.dropped.map((r) => r.boxCode)])).toEqual([
      ['Số kiện', ['CTN-002']],
      ['Cân tính cước', ['CTN-003']],
      ['Giá thùng + vật tư', ['CTN-004']],
    ])
    expect(l.chosen?.boxCode).toBe('CTN-005')
    expect(l.chosenMatches).toBe(true)
    expect(l.tiedWithChosen).toEqual([])
  })

  it('hòa mọi bậc thì nói hòa; thùng đổi tay thua bậc thì báo không khớp', () => {
    const tie = ladder([row('CTN-001', { isChosen: true }), row('CTN-002', {})], 'fewest_parcels')
    expect(tie.tiedWithChosen.map((r) => r.boxCode)).toEqual(['CTN-002'])
    const manual = ladder([row('CTN-001', { isChosen: true, billableWeightG: 2000 }), row('CTN-002', {})], 'fewest_parcels')
    expect(manual.chosenMatches).toBe(false)
  })

  it('kiện túi: túi và thùng vào chung một thang bậc, thùng thua ở bậc giá', () => {
    const l = ladder(
      [
        row('MAILER-20X30', { kind: 'mailer', isChosen: true, packagingCostVnd: 600 }),
        row('MAILER-25X35', { kind: 'mailer', packagingCostVnd: 800 }),
        row('CTN-015', { packagingCostVnd: 2000 }),
      ],
      'fewest_parcels',
    )
    expect(l.steps.map((s) => [s.tier.label, s.dropped.map((r) => r.boxCode)])).toEqual([['Giá thùng + vật tư', ['MAILER-25X35', 'CTN-015']]])
    expect(l.chosenMatches).toBe(true)
  })
})
