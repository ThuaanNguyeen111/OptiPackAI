import { describe, expect, it } from 'vitest'
import { adviseSpace, buildCells, buildRacks, checkFit, isFree, isGoodFit, nearestFit, suggestBins, zoneForCategory, type BinPickSku, type FitContext } from './bin-rules'
import { clearSpaceParams, readSpaceParams, spaceParams } from './space-link'
import { bin, categories, row, zones } from './test-data'

const parentOf = new Map(categories.map((item) => [item.code, item.parentCode]))
const sku: BinPickSku = { masterSku: 'AOTHUN-065-VANG-M', sellerSku: 'X', categoryCode: 'AOTHUN', size: 'M', colorCode: 'VANG' }
const ctx = (more: Partial<FitContext> = {}): FitContext => ({ mode: 'move', sku, qty: 10, hard: false, zoneCategories: new Map([['z-KA', new Set(['AOTHUN'])], ['z-KC', new Set(['DEP'])]]), parentOf, ...more })
const one = (stock: number, more: Parameters<typeof bin>[1] = {}, code = 'AOTHUN-065-VANG-M') =>
  buildCells([bin('KA-D1-P01-T01-1', { plan: 'AOTHUN', ...more })], zones, stock ? [row('KA-D1-P01-T01-1', code, stock)] : [])[0]!

describe('luật chọn ô', () => {
  it('loại hàng: ô khai loại khác thì chặn; ô chưa khai loại xét theo nhóm của khu; Khu lưu trữ nhận mọi loại', () => {
    expect(checkFit(one(0, { plan: 'SOMI' }), ctx())).toEqual({ ok: false, why: 'category', category: 'SOMI' })
    expect(checkFit(one(0, { designated: null }), ctx()).ok).toBe(true)
    expect(checkFit(one(0, { designated: null, zoneId: 'z-KC' }), ctx())).toEqual({ ok: false, why: 'zone' })
    expect(checkFit(one(0, { binCode: 'LUU-TRU', designated: null, capacity: null, zoneId: 'z-KC' }), ctx()).ok).toBe(true)
  })
  it('mỗi ô một mã: mã khác còn hàng thì chặn, mã khác đã gán mà không có hàng thì vẫn dùng được nhưng có cảnh báo', () => {
    expect(checkFit(one(5, {}, 'AOTHUN-066-DEN-S'), ctx())).toMatchObject({ ok: false, why: 'otherSku', sku: 'AOTHUN-066-DEN-S' })
    const left = buildCells([bin('KA-D1-P01-T01-1', { plan: 'AOTHUN' })], zones, [row('KA-D1-P01-T01-1', 'AOTHUN-066-DEN-S', 0)])[0]!
    expect(checkFit(left, ctx())).toMatchObject({ ok: true, tagged: 'AOTHUN-066-DEN-S' })
    expect(isGoodFit(checkFit(left, ctx()), left)).toBe(false)
    expect(isFree(left)).toBe(false)
    const home = buildCells([bin('KA-D1-P01-T01-1', { plan: 'AOTHUN' })], zones, [row('KA-D1-P01-T01-1', sku.masterSku!, 0)])[0]!
    expect(checkFit(home, ctx())).toEqual({ ok: true, note: 'home' })
  })
  it('sức chứa khi chuyển: hàng mềm vượt tới 30%, hàng cứng không vượt, ô chưa khai sức chứa thì chặn', () => {
    expect(checkFit(one(8), ctx({ qty: 12 }))).toMatchObject({ ok: true, note: 'room' })
    expect(checkFit(one(8), ctx({ qty: 18 }))).toMatchObject({ ok: true, note: 'over', max: 26 })
    expect(checkFit(one(8), ctx({ qty: 19 }))).toMatchObject({ ok: false, why: 'overLimit', room: 18 })
    expect(checkFit(one(8), ctx({ qty: 13, hard: true }))).toMatchObject({ ok: false, why: 'hardFull', room: 12 })
    expect(checkFit(one(0, { capacity: null }), ctx())).toEqual({ ok: false, why: 'noCapacity' })
    expect(checkFit(one(0, { capacity: null }), ctx({ mode: 'assign' })).ok).toBe(true)
  })
  it('nhập lại hàng hoàn: phần dư vào Khu lưu trữ; chuyển thì Khu lưu trữ tối đa 500 mỗi mã', () => {
    expect(checkFit(one(18), ctx({ mode: 'return', qty: 5 }))).toMatchObject({ ok: true, note: 'overflow', room: 2, extra: 3 })
    expect(checkFit(one(495, { binCode: 'LUU-TRU', capacity: null }), ctx())).toMatchObject({ ok: false, why: 'storageLimit', room: 5 })
  })
  it('không chuyển vào chính ô đang chứa', () => {
    expect(checkFit(one(5), ctx({ sourceBinId: 'KA-D1-P01-T01-1' }))).toEqual({ ok: false, why: 'source' })
  })
})

describe('gợi ý', () => {
  const bins = ['T01-1', 'T01-2', 'T01-3', 'T02-1'].map((at) => bin(`KA-D1-P01-${at}`, { plan: 'AOTHUN' })).concat(bin('KA-D1-P02-T01-1', { plan: 'AOTHUN' }))
  const cells = buildCells(bins, zones, [row('KA-D1-P01-T01-1', sku.masterSku!, 6), row('KA-D1-P01-T01-2', 'AOTHUN-065-VANG-L', 20), row('KA-D1-P02-T01-1', 'AOTHUN-099-DEN-S', 0)])
  const racks = buildRacks(cells)
  const fits = new Map(cells.map((cell) => [cell.bin.id, checkFit(cell, ctx())]))
  it('đúng mã còn chỗ đứng đầu, rồi ô cạnh cùng sản phẩm cùng màu; ô đã gán cho mã khác không được gợi ý', () => {
    expect(suggestBins(racks, fits, ctx(), 9).map((item) => [item.cell.bin.binCode.slice(6), item.reason])).toEqual([
      ['P01-T01-1', 'sameSku'], ['P01-T01-3', 'nextSameColor'], ['P01-T02-1', 'nextSameColor'],
    ])
  })
  it('tầng 1 vẽ dưới cùng; ô hợp gần nhất nằm cùng kệ', () => {
    expect(racks[0]!.tierNos).toEqual([2, 1])
    expect(nearestFit(cells[1]!, cells, fits)?.bin.binCode).toBe('KA-D1-P01-T01-1')
  })
})

describe('hết ô', () => {
  const shelf = (bay: string, perTier: number) => Array.from({ length: perTier }, (_, i) => bin(`KA-D1-T${bay}-T01-${i + 1}`, { plan: 'AOTHUN' }))
  const advise = (bins: ReturnType<typeof bin>[]) => {
    const racks = buildRacks(buildCells(bins, zones, []))
    return adviseSpace('AOTHUN', zoneForCategory('AOTHUN', racks, zones, parentOf), racks)
  }
  it('tầng chưa đủ 8 ô thì thêm ô; đủ rồi thì kệ số kế tiếp; lối đủ kệ thì lối mới; chưa có khu thì tạo khu', () => {
    expect(advise(shelf('01', 5))).toMatchObject({ kind: 'cells', aisle: 'D1', side: 'T', bay: 1, tier: 1, room: 3 })
    expect(advise(shelf('01', 8))).toMatchObject({ kind: 'rack', aisle: 'D1', side: 'T', bay: 2 })
    const fullAisle = ['T', 'P'].flatMap((side) => [1, 2, 3, 4, 5].flatMap((bay) => Array.from({ length: 8 }, (_, i) => bin(`KA-D1-${side}0${bay}-T01-${i + 1}`, { plan: 'AOTHUN' }))))
    expect(advise(fullAisle)).toMatchObject({ kind: 'aisle', aisle: 'D2' })
    expect(advise([bin('KC-D1-T01-T01-1', { plan: 'DEP' })])).toEqual({ kind: 'zone', zone: null })
  })
  it('địa chỉ Cấu hình kho mang đủ thông tin điền sẵn, giữ tham số khác, xóa được sạch', () => {
    const params = spaceParams(advise(shelf('01', 5)), sku, new URLSearchParams('tab=x&warehouse=assign'))
    expect(readSpaceParams(params)).toEqual({ kind: 'cells', zoneId: 'z-KA', aisle: 'D1', side: 'T', bay: 1, tier: 1, room: 3, category: 'AOTHUN', size: 'M', color: 'VANG', sku: 'AOTHUN-065-VANG-M' })
    expect(params.get('warehouse')).toBeNull()
    expect(clearSpaceParams(params).toString()).toBe('tab=x&area=warehouse')
    expect(readSpaceParams(new URLSearchParams('zone=z-KA'))).toBeNull()
    expect(readSpaceParams(new URLSearchParams('add=cells&tier=99&side=Q'))).toMatchObject({ tier: null, side: null })
  })
})
