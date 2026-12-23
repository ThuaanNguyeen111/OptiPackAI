import { describe, expect, it } from 'vitest'
import { applyServerBins, pickListRowClass, pickProgressLabel } from '../lib/pick-list-display'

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

describe('applyServerBins (21/12/2026 — quét ở app làm ô kệ hết hàng, web theo sang ô dự trữ)', () => {
  const base = {
    key: 'g1|AO-1',
    bin_location_id: 'b-pick',
    bin_code: 'KA-D1-P01-T01-1',
    zone_code: 'KA',
    other_bins: [{ bin_location_id: 'b-res', bin_code: 'KR-D1-P01-T01-1', quantity_on_hand: 40 }],
    oldest_lot: null,
    pick_plan: [
      { bin_location_id: 'b-pick', bin_code: 'KA-D1-P01-T01-1', zone_type: 'pick' as const, quantity: 3, quantity_on_hand: 3 },
      { bin_location_id: 'b-res', bin_code: 'KR-D1-P01-T01-1', zone_type: 'reserve' as const, quantity: 2, quantity_on_hand: 40 },
    ],
    pick_plan_shortfall: 0,
    picked_bins: [],
    qtyPicked: 0,
  }

  it('máy chủ đã chuyển ô chính sang khu dự trữ → web đổi ô, báo dòng vừa đổi', () => {
    const server = new Map([[base.key, {
      bin_location_id: 'b-res',
      bin_code: 'KR-D1-P01-T01-1',
      zone_code: 'KR',
      other_bins: [],
      oldest_lot: null,
      pick_plan: [{ bin_location_id: 'b-res', bin_code: 'KR-D1-P01-T01-1', zone_type: 'reserve' as const, quantity: 2, quantity_on_hand: 40 }],
      pick_plan_shortfall: 0,
      picked_bins: [],
    }]])
    const { lines, moved } = applyServerBins([base], server)
    expect(lines[0]?.bin_code).toBe('KR-D1-P01-T01-1')
    expect(lines[0]?.zone_code).toBe('KR')
    expect(lines[0]?.pick_plan).toHaveLength(1)
    expect(lines[0]?.qtyPicked).toBe(0)
    expect(moved).toEqual([{ line: lines[0], fromBin: 'KA-D1-P01-T01-1' }])
  })

  it('máy chủ không đổi gì → giữ nguyên mảng cũ (không vẽ lại)', () => {
    const { bin_location_id, bin_code, zone_code, other_bins, oldest_lot, pick_plan, pick_plan_shortfall, picked_bins } = base
    const lines = [base]
    const out = applyServerBins(lines, new Map([[base.key, { bin_location_id, bin_code, zone_code, other_bins, oldest_lot, pick_plan, pick_plan_shortfall, picked_bins }]]))
    expect(out.lines).toBe(lines)
    expect(out.moved).toEqual([])
  })
})
