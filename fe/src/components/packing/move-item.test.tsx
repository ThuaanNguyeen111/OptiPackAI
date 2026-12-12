import { describe, expect, it } from 'vitest'
import type { PackingPlan, PackingPlanParcel } from '../../types/packing-plan'
import { canMoveAnyItem, moveTargets, skuChoices } from './move-item'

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

describe('skuChoices (12/12/2026)', () => {
  it('gộp các cái cùng SKU thành 1 lựa chọn, đếm số cái, xếp theo mã', () => {
    const choices = skuChoices([
      { itemKey: 'SANDAL#2', sku: 'SANDAL' },
      { itemKey: 'JEAN#1', sku: 'JEAN' },
      { itemKey: 'SANDAL#3', sku: 'SANDAL' },
      { itemKey: 'SANDAL#1', sku: 'SANDAL' },
    ])
    expect(choices).toEqual([
      { sku: 'JEAN', itemKey: 'JEAN#1', count: 1 },
      { sku: 'SANDAL', itemKey: 'SANDAL#2', count: 3 },
    ])
  })
})
