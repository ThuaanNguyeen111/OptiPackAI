import { describe, expect, it } from 'vitest'
import { applyServerPicked } from './pick-list-display'

const lines = [
  { key: 'g|A', qtyPicked: 0 },
  { key: 'g|B', qtyPicked: 1 },
]

describe('applyServerPicked', () => {
  it('giữ nguyên mảng khi máy chủ không đổi gì', () => {
    const out = applyServerPicked(lines, new Map([['g|A', 0], ['g|B', 1]]))
    expect(out.lines).toBe(lines)
    expect(out.bumped).toBeNull()
  })

  it('nhận số máy khác vừa lấy và chỉ ra dòng tăng nhiều nhất', () => {
    const out = applyServerPicked(lines, new Map([['g|A', 1], ['g|B', 3]]))
    expect(out.lines.map((line) => line.qtyPicked)).toEqual([1, 3])
    expect(out.bumped).toEqual({ line: { key: 'g|B', qtyPicked: 3 }, count: 2 })
  })

  it('«Lấy lại» ở máy khác làm số giảm: theo máy chủ, không hiện dấu tích', () => {
    const out = applyServerPicked(lines, new Map([['g|B', 0]]))
    expect(out.lines[1].qtyPicked).toBe(0)
    expect(out.bumped).toBeNull()
  })
})
