import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { RungList } from './BoxChoiceSteps'
import type { BoxComparisonRow } from '../../types/packing-plan'

const box = (code: string, name: string): BoxComparisonRow =>
  ({ boxCode: code, boxName: name, kind: 'box', isChosen: false, eligible: true, rank: 2, score: 0, criteria: null, billableWeightG: null, packagingCostVnd: null, fillRatio: null, folds: null, estimatedWeightG: null, available: null, verdict: 'x' }) as BoxComparisonRow

describe('Thùng bị bỏ ở một bước — AOFP-699', () => {
  afterEach(cleanup)
  it('cùng lý do: nói một lần, mỗi thùng chỉ còn mã + cỡ cm', () => {
    const dropped = [box('CTN-013', 'Thùng carton 0201 · 190×170×70 mm lọt lòng · 3 lớp'), box('CTN-034', 'Thùng carton 0201 · 200×200×200 mm lọt lòng · 3 lớp')]
    render(<RungList rungs={[{ count: 1, from: 3, unit: 'loại thùng', title: 'Bậc 1', method: 'So', note: '', dropped, why: () => 'cần 2 kiện' }]} />)
    expect(screen.getByText('Cùng lý do: cần 2 kiện')).toBeTruthy()
    expect(screen.getByText('19 × 17 × 7 cm')).toBeTruthy()
    expect(screen.queryByText(/lọt lòng/)).toBeNull()
  })
})
