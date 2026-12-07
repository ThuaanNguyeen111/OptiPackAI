import { describe, expect, it } from 'vitest'
import type { PackingPlan, PackingPlanParcel } from '../../types/packing-plan'
import { canMoveAnyItem, moveTargets } from './move-item'

const parcel = (parcelNo: number, orderId: string, extra: Partial<PackingPlanParcel> = {}) =>
  ({ parcelNo, orderId, placements: [{ itemKey: `A#${parcelNo}`, sku: 'A', orderId }], ...extra }) as PackingPlanParcel

const plan = (parcels: PackingPlanParcel[]) => ({ parcels }) as PackingPlan

describe('chuyển món giữa kiện', () => {
  it('chỉ cho kiện cùng đơn hoặc cùng bài gộp', () => {
    const source = parcel(1, 'o1', { shareGroup: 'g1' })
    const parcels = [source, parcel(2, 'o1'), parcel(3, 'o2'), parcel(4, 'o3', { shareGroup: 'g1' })]
    expect(moveTargets(plan(parcels), source, 'A#1').map((p) => p.parcelNo)).toEqual([2, 4])
  })

  it('một kiện một món thì không có gì để chuyển', () => {
    expect(canMoveAnyItem(plan([parcel(1, 'o1')]))).toBe(false)
    expect(canMoveAnyItem(plan([parcel(1, 'o1'), parcel(2, 'o1')]))).toBe(true)
  })
})
