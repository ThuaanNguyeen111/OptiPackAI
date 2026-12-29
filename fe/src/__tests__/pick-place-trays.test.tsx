// Số khay, danh sách, tiến độ phải khớp nhau; sơ đồ kệ dựng từ ô có thật, tầng 01 ở dưới cùng.
import { describe, expect, it } from 'vitest'
import { buildShelfFace, nextPlace, parseBinPlace, placeDetail, placeTitle, racksAround } from '../lib/shelf-map'
import { isWrongScan, shortRecipient, traySentence, trayStillNeeds, type PickLine, type PickTray } from '../lib/pick-line'

const line = (over: Partial<PickLine> = {}): PickLine => ({
  key: 'g|AO', group_id: 'g', sku: 'AO', name: 'Áo', variation: null, quantity: 3, length_cm: 1, width_cm: 1, height_cm: 1, weight_kg: 1,
  is_fragile: false, zone_code: 'KA', bin_code: 'KA-D2-T03-T01-1', bin_location_id: 'b', master_sku: null, other_bins: [], oldest_lot: null,
  order_allocations: [], pick_plan: [], pick_plan_shortfall: 0, picked_bins: [], qtyPicked: 0, remainingStock: null, short_allowed_quantity: 0, ...over,
})
const give = (id: string, quantity: number) => ({ order_id: id, platform_order_id: id, recipient_name: id, quantity })
const tray = (label: string): PickTray => ({ key: `g|${label}`, groupId: 'g', groupCode: null, orderId: label, label, recipientName: label, platform: '' })
const trays = ['A', 'B', 'C', 'D'].map(tray)

describe('mã ô và mặt kệ', () => {
  const bins = ['KA-D2-T03-T01-1', 'KA-D2-T03-T02-2', 'KA-D2-T01-T01-1', 'KA-D2-P03-T01-1', 'KB-D2-T03-T01-1', 'KA-D1-T03-T01-1', 'LUU-TRU'].map((binCode) => ({ binCode, quantityOnHandTotal: 1 }))
  it('đọc khu, dãy, bên, kệ, tầng, ô', () => {
    expect(parseBinPlace(' ka-d2-p03-t01-1 ')).toEqual({ zone: 'KA', aisle: 2, side: 'P', rack: 3, tier: 1, cell: 1 })
    for (const code of ['A-01', 'A-03-10-04', 'LUU-TRU', 'CHƯA GÁN VỊ TRÍ', '']) expect(parseBinPlace(code)).toBeNull()
  })
  it('chỉ lấy kệ cùng khu, dãy, bên; ô không có trong kho thì không vẽ', () => {
    const face = buildShelfFace(bins, parseBinPlace('KA-D2-T03-T01-1')!)
    expect(face?.racks.map((rack) => rack.rack)).toEqual([1, 3])
    expect(face?.tiers).toBe(2)
    expect(buildShelfFace(bins, parseBinPlace('KA-D2-T09-T01-1')!)).toBeNull()
    expect(buildShelfFace([], parseBinPlace('KA-D2-T03-T01-1')!)).toBeNull()
  })
  it('màn hẹp giữ kệ cần tới trong khung', () => {
    const racks = [1, 2, 3, 4, 5].map((rack) => ({ rack, cells: 2, bins: [] }))
    for (const target of [1, 3, 5]) expect(racksAround(racks, target, 3).some((rack) => rack.rack === target)).toBe(true)
    expect(racksAround(racks, 5, 3).map((rack) => rack.rack)).toEqual([3, 4, 5])
  })
  it('câu chỉ đường chỉ nói phần thay đổi', () => {
    const from = parseBinPlace('KA-D2-T03-T01-1')!
    expect(placeTitle(from, true)).toBe('Khu KA, dãy D2, kệ trái 03')
    expect(placeDetail(from, true)).toBe('Tầng 01 (dưới cùng), ô 1')
    expect(nextPlace(from, 'KA-D2-P04-T02-1', true)).toBe('bên phải lối đi, kệ 04, tầng 02, ô 1')
    expect(nextPlace(from, 'KA-D2-T03-T03-2', true)).toBe('cùng kệ, tầng 03, ô 2')
    expect(nextPlace(from, 'KA-D2-T01-T04-2', true)).toBe('kệ 01, tầng 04, ô 2')
    expect(nextPlace(from, 'KA-D1-P04-T03-2', true)).toBe('dãy D1, kệ phải 04, tầng 03, ô 2')
    expect(nextPlace(from, 'KA-D2-P04-T02-1', false)).toBe('right side, rack 04, level 02, bin 1')
    expect(nextPlace(from, 'KB-D1-P02-T01-2', true)).toBe('khu KB, dãy D1, kệ phải 02, tầng 01, ô 2')
  })
})

describe('khay', () => {
  it('số còn phải bỏ giảm theo số đã xếp', () => {
    const row = line({ order_allocations: [give('A', 1), give('B', 2)], qtyPicked: 1 })
    expect([trayStillNeeds(row, 'A', { 'g|AO|A': 1 }), trayStillNeeds(row, 'B', { 'g|AO|A': 1 }), trayStillNeeds(row, 'C', {})]).toEqual([0, 2, 0])
    // Món chỉ của một đơn: tính theo số đã lấy trên máy chủ, không cần bộ đếm.
    expect(trayStillNeeds(line({ order_allocations: [give('A', 3)], qtyPicked: 2 }), 'A', {})).toBe(1)
  })
  it('câu chia khay theo thứ tự A, B, C', () => {
    expect(traySentence(line({ order_allocations: [give('C', 2), give('A', 1)] }), trays, true)).toBe('Khay A 1 cái, C 2 cái')
    expect(traySentence(line({ order_allocations: [give('D', 1), give('A', 1)] }), trays, true)).toBe('Mỗi khay 1 cái: A, D')
    expect(traySentence(line({ order_allocations: [give('C', 1), give('A', 1), give('B', 1)] }), trays, true)).toBe('Khay A 1, B 1, C 1')
    expect(traySentence(line({ order_allocations: trays.map((row) => give(row.label, 1)) }), trays, true)).toBe('Mỗi khay 1 cái')
    expect(traySentence(line(), trays, true)).toBe('')
  })
  it('tên dài rút gọn, tên ngắn giữ nguyên', () => {
    expect([shortRecipient('Nguyễn Hoàng Bảo Trâm'), shortRecipient('Trần Minh Anh'), shortRecipient('')]).toEqual(['N. Bảo Trâm', 'Trần Minh Anh', ''])
  })
})

it('đang gõ dở mã đúng thì chưa báo sai', () => {
  const rows = [line()]
  expect(['', 'KA-D2', 'ka-d2-t03-t01-1', 'AO', 'KA-D9'].map((code) => isWrongScan(rows, code))).toEqual([false, false, false, false, true])
})
