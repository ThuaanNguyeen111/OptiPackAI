import { describe, expect, it } from 'vitest'
import { applyPickToLine, binStockChanges, extraStockWhenShort, formatPickPlan, heldBinLine, lastPickedBin, partialPickMessage, type PickPlanLine } from '../utils/pick-plan'
import { matchPickScan } from '../utils/pick-scan'

// 21/12/2026 — cần 25, ô lấy hàng KA còn 20, ô dự trữ KR còn 200.
function line(): PickPlanLine {
  return {
    bin_location_id: 'bin-ka',
    bin_code: 'KA-D1-P02-T01-1',
    zone_code: 'KA',
    oldest_lot: null,
    other_bins: [{ bin_location_id: 'bin-kr', bin_code: 'KR-D1-P01-T01-1', quantity_on_hand: 200, oldest_lot: null }],
    pick_plan: [
      { bin_location_id: 'bin-ka', bin_code: 'KA-D1-P02-T01-1', zone_type: 'pick', quantity: 20, quantity_on_hand: 20 },
      { bin_location_id: 'bin-kr', bin_code: 'KR-D1-P01-T01-1', zone_type: 'reserve', quantity: 5, quantity_on_hand: 200 },
    ],
    pick_plan_shortfall: 0,
    picked_bins: [],
  }
}

describe('applyPickToLine', () => {
  it('ô chính hết sau khi trừ 20 → ô chính chuyển sang ô dự trữ, kế hoạch còn 5', () => {
    const { line: next, movedTo } = applyPickToLine(line(), 'bin-ka', 20, 0)
    expect(movedTo).toEqual({ bin_code: 'KR-D1-P01-T01-1', zone_type: 'reserve', quantity_on_hand: 200 })
    expect(next.bin_location_id).toBe('bin-kr')
    expect(next.zone_code).toBe('KR')
    expect(next.other_bins).toEqual([])
    expect(next.pick_plan).toEqual([expect.objectContaining({ bin_location_id: 'bin-kr', quantity: 5 })])
  })

  it('ô chính còn hàng → giữ ô chính, chỉ giảm số trong kế hoạch', () => {
    const { line: next, movedTo } = applyPickToLine(line(), 'bin-ka', 8, 12)
    expect(movedTo).toBeNull()
    expect(next.bin_location_id).toBe('bin-ka')
    expect(next.pick_plan[0]).toMatchObject({ quantity: 12, quantity_on_hand: 12 })
  })

  it('ô chính hết mà không còn ô nào có hàng → không đổi ô chính', () => {
    const only = { ...line(), other_bins: [], pick_plan: line().pick_plan.slice(0, 1) }
    const { line: next, movedTo } = applyPickToLine(only, 'bin-ka', 20, 0)
    expect(movedTo).toBeNull()
    expect(next.bin_location_id).toBe('bin-ka')
    expect(next.pick_plan).toEqual([])
  })
})

describe('formatPickPlan / partialPickMessage', () => {
  it('ghi từng ô và số cần lấy', () => {
    expect(formatPickPlan(line().pick_plan, true)).toBe('KA-D1-P02-T01-1: 20 · KR-D1-P01-T01-1 (dự trữ): 5')
  })

  it('nói rõ đã trừ hết ô và sang ô nào', () => {
    expect(
      partialPickMessage(
        { emptiedBin: 'KA-D1-P02-T01-1', taken: 20, shortBy: 5, movedTo: { bin_code: 'KR-D1-P01-T01-1', zone_type: 'reserve', quantity_on_hand: 200 } },
        true,
      ),
    ).toBe('Ô KA-D1-P02-T01-1 chỉ còn 20 cái — đã trừ hết. Còn 5 cái: sang ô KR-D1-P01-T01-1 (khu dự trữ) rồi quét tiếp.')
  })
})

describe('matchPickScan — quét mã ô trong kế hoạch (21/12/2026)', () => {
  it('ô dự trữ có trong pick_plan nhưng chưa có trong other_bins → vẫn khớp, ghi đúng ô dự trữ', () => {
    const line = {
      sku: 'AO-1',
      master_sku: null,
      bin_code: 'KA-D1-P01-T01-1',
      bin_location_id: 'b-pick',
      other_bins: [],
      pick_plan: [
        { bin_location_id: 'b-pick', bin_code: 'KA-D1-P01-T01-1', quantity_on_hand: 3 },
        { bin_location_id: 'b-res', bin_code: 'KR-D1-P01-T01-1', quantity_on_hand: 40 },
      ],
    }
    expect(matchPickScan(line, 'kr-d1-p01-t01-1')).toEqual({ kind: 'other_bin', code: 'KR-D1-P01-T01-1', binLocationId: 'b-res', quantityOnHand: 40 })
    expect(matchPickScan(line, 'KA-D1-P01-T01-1')?.kind).toBe('bin')
  })
})

describe('tồn ô trước / sau khi lấy (23/12/2026)', () => {
  // Đơn cần 1, ô có 30, khu lưu trữ 480 (đúng trường hợp Thuận chụp).
  const enough: PickPlanLine = {
    ...line(),
    other_bins: [{ bin_location_id: 'luu-tru', bin_code: 'LUU-TRU', zone_type: 'reserve', quantity_on_hand: 480, oldest_lot: null }],
    pick_plan: [{ bin_location_id: 'bin-ka', bin_code: 'KA-D1-P02-T01-1', zone_type: 'pick', quantity: 1, quantity_on_hand: 30 }],
  }

  it('ô đủ cho đơn → 30 / 29, không hiện khu lưu trữ', () => {
    expect(binStockChanges(enough)).toEqual([{ key: 'bin-ka', binCode: 'KA-D1-P02-T01-1', before: 30, after: 29 }])
    expect(extraStockWhenShort(enough)).toBeNull()
  })

  it('lấy xong vẫn giữ 30 / 29', () => {
    const { line: done } = applyPickToLine(enough, 'bin-ka', 1, 29)
    expect(done.pick_plan).toEqual([])
    expect(binStockChanges(done)).toEqual([{ key: 'bin-ka', binCode: 'KA-D1-P02-T01-1', before: 30, after: 29 }])
    expect(extraStockWhenShort(done)).toBeNull()
  })

  it('ô không đủ → hiện số còn trong khu lưu trữ', () => {
    expect(binStockChanges(line())).toEqual([{ key: 'bin-ka', binCode: 'KA-D1-P02-T01-1', before: 20, after: 0 }])
    expect(extraStockWhenShort(line())).toEqual({ storage: 200, others: [] })
  })

  it('ô không đủ mà khu lưu trữ hết → hiện 0', () => {
    const empty = { ...line(), other_bins: [], pick_plan: line().pick_plan.slice(0, 1), pick_plan_shortfall: 5 }
    expect(extraStockWhenShort(empty)).toEqual({ storage: 0, others: [] })
  })

  it('lấy hết ô rồi sang khu dự trữ → mỗi ô một dòng, không lặp số khu dự trữ', () => {
    const { line: next } = applyPickToLine(line(), 'bin-ka', 20, 0)
    expect(binStockChanges(next)).toEqual([
      { key: 'bin-ka', binCode: 'KA-D1-P02-T01-1', before: 20, after: 0 },
      { key: 'bin-kr', binCode: 'KR-D1-P01-T01-1', before: 200, after: 195 },
    ])
    expect(extraStockWhenShort(next)).toBeNull()
  })

  it('lấy dở 8 trong 20 → tồn trước vẫn là 20', () => {
    const { line: next } = applyPickToLine(line(), 'bin-ka', 8, 12)
    expect(binStockChanges(next)[0]).toMatchObject({ before: 20, after: 0 })
  })
})

describe('ô vừa lấy trong giờ giữ dấu tích', () => {
  const lot = (code: string) => ({ lot_code: code, received_at: '2026-12-18T03:00:00.000Z', quantity_remaining: 9 })
  const before: PickPlanLine = {
    bin_location_id: 'a', bin_code: 'KA-D1-T01-T01-1', zone_code: 'KA', oldest_lot: lot('LO-A'),
    other_bins: [{ bin_location_id: 'b', bin_code: 'KA-D1-T02-T01-1', zone_type: 'pick', quantity_on_hand: 10, oldest_lot: lot('LO-B') }],
    pick_plan: [{ bin_location_id: 'a', bin_code: 'KA-D1-T01-T01-1', zone_type: 'pick', quantity: 3, quantity_on_hand: 3 }],
    pick_plan_shortfall: 0, picked_bins: [],
  }
  it('lấy hết ô chính: vẫn là tồn và lô của ô chính, dù dòng đã chuyển sang ô kế', () => {
    const { line: now, movedTo } = applyPickToLine(before, 'a', 3, 0)
    expect(movedTo?.bin_code).toBe('KA-D1-T02-T01-1')
    expect(lastPickedBin(before, now)).toBe('KA-D1-T01-T01-1')
    const held = heldBinLine(before, now, 'KA-D1-T01-T01-1')
    expect(held.oldest_lot?.lot_code).toBe('LO-A')
    expect(binStockChanges(held)).toMatchObject([{ before: 3, after: 0 }])
  })
  it('lấy ở ô phụ: tồn và lô của ô phụ', () => {
    const now = applyPickToLine(before, 'b', 2, 8).line
    expect(lastPickedBin(before, now)).toBe('KA-D1-T02-T01-1')
    const held = heldBinLine(before, now, 'KA-D1-T02-T01-1')
    expect(held.oldest_lot?.lot_code).toBe('LO-B')
    expect(binStockChanges(held)).toMatchObject([{ before: 10, after: 8 }])
  })
  it('máy chủ không cho biết ô: coi là ô chính trước khi lấy', () => {
    expect(lastPickedBin(before, { ...before, bin_code: 'KA-D1-T02-T01-1' })).toBe('KA-D1-T01-T01-1')
  })
})
