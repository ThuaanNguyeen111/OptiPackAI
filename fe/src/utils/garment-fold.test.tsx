import { describe, expect, it } from 'vitest'
import { Euler, Vector3 } from 'three'
import { garmentFoldAt, garmentPattern, layFlat, layerThickness, spreadOf, standRotation } from './garment-fold'
import type { Vec3 } from './packing-layout'

const CATEGORIES = ['t_shirt', 'shirt', 'jacket', 'dress', 'trousers', 'shorts']

describe('gấp quần áo bằng mảnh vải', () => {
  it.each(CATEGORIES)('%s: bắt đầu trải phẳng, kết thúc gấp hết', (category) => {
    const pattern = garmentPattern(category)!
    const start = garmentFoldAt(pattern, 0)
    const end = garmentFoldAt(pattern, 1)
    expect([...start.sides, start.hem, start.flip, start.settle].every((v) => v === 0)).toBe(true)
    for (const angle of [...end.sides, end.flip]) expect(angle).toBeCloseTo(Math.PI)
    expect(end.hem).toBeCloseTo(pattern.rows === 2 ? Math.PI : 0)
    expect(end.settle).toBe(1)
  })

  it.each(CATEGORIES)('%s: chỉ gập gấu khi các mép đã vào hết, chỉ lật khi đã gập xong', (category) => {
    const pattern = garmentPattern(category)!
    for (let p = 0; p <= 1; p += 0.01) {
      const f = garmentFoldAt(pattern, p)
      if (f.hem > 0) for (const s of f.sides) expect(s).toBeCloseTo(Math.PI)
      if (f.flip > 0 && pattern.rows === 2) expect(f.hem).toBeCloseTo(Math.PI)
    }
  })

  it.each(CATEGORIES)('%s: gấp xong nằm gọn trong gói, đủ bề dày', (category) => {
    const pattern = garmentPattern(category)!
    expect(layerThickness(pattern, 0.04) * 2 * pattern.rows).toBeCloseTo(0.04)
    const folded = pattern.sides.reduce((sum, s) => sum + s.width, 0)
    expect(folded).toBeLessThanOrEqual(1)
    for (const side of pattern.sides) {
      for (const [a, v] of [...side.top, ...(side.bottom ?? [])]) {
        expect(Math.min(a, v)).toBeGreaterThanOrEqual(0)
        expect(Math.max(a, v)).toBeLessThanOrEqual(1)
      }
    }
    expect(spreadOf(pattern, [0.2, 0.04, 0.3]).span).toBeGreaterThan(0.3 - 1e-9)
  })

  it.each(['LWH', 'WLH', 'LHW', 'HLW', 'WHL', 'HWL'])('hướng %s: gấp phẳng rồi dựng lại đúng khối engine xếp', (orientation) => {
    const size: Vec3 = [0.1, 0.2, 0.3]
    const { flat, thickAxis } = layFlat(size, orientation)
    const back = new Vector3(...flat).applyEuler(new Euler(...standRotation(thickAxis)))
    expect([back.x, back.y, back.z].map((n) => +Math.abs(n).toFixed(6))).toEqual(size)
    expect(flat[1]).toBe(size[thickAxis])
  })
})
