import { describe, expect, it } from 'vitest'
import { buildPackSteps } from './packing-layout'
import { closeNote, fillNote, fillSlots, packOptionsFor } from './packing-materials'
import type { PackingPlacement } from '../types/packing-plan'

describe('closeNote — lời bước gập nắp theo vật tư của kiện (AOFP-349)', () => {
  it('kiện không có vật tư chèn thì không bảo chèn', () => {
    const note = closeNote([{ name: 'Góc xốp bảo vệ hộp giày', code: 'FOAM-CORNER', quantity: 4 }], true)
    expect(note).toBe('Gập 2 nắp ngắn rồi 2 nắp dài, dán băng keo.')
  })

  it('kiện có gối hơi + tem dễ vỡ thì nói đúng số gối và dán tem', () => {
    const note = closeNote(
      [
        { name: 'Gối hơi lấp trống', code: 'AIR-PILLOW', quantity: 4 },
        { name: 'Tem cảnh báo hàng dễ vỡ', code: 'FRAGILE-TAPE', quantity: 1 },
      ],
      true,
    )
    expect(note).toBe('Gập 2 nắp ngắn rồi 2 nắp dài, dán băng keo, dán tem cảnh báo dễ vỡ lên nắp.')
    expect(fillNote([{ name: 'Gối hơi lấp trống', code: 'AIR-PILLOW', quantity: 4 }], true)).toBe(
      'Chèn 4 gối hơi vào khoảng trống cho hàng không xê dịch.',
    )
  })
})

describe('thứ tự bước cuối của thùng: chèn xong xuôi → đặt phiếu đơn hàng → gập nắp', () => {
  const materials = [
    { name: 'Gối hơi lấp trống', code: 'AIR-PILLOW', quantity: 2 },
    { name: 'Giấy kraft', code: 'KRAFT-PAPER', quantity: 1 },
  ]

  it('thùng có vật liệu chèn: bước chèn đứng trước phiếu, gập nắp sau cùng', () => {
    const kinds = buildPackSteps([], undefined, packOptionsFor(materials)).map((s) => s.kind)
    expect(kinds).toEqual(['prepare', 'fill', 'slip', 'close'])
  })

  it('không có vật liệu chèn hoặc là túi niêm phong thì không có bước chèn', () => {
    expect(buildPackSteps([], undefined, packOptionsFor([])).map((s) => s.kind)).toEqual(['prepare', 'slip', 'close'])
    expect(fillNote([], true)).toBeNull()
    const mailer = buildPackSteps([], undefined, { ...packOptionsFor(materials), mailer: true }).map((s) => s.kind)
    expect(mailer).not.toContain('fill')
  })
})

describe('fillSlots — gối hơi / giấy vò nhét vào khe trống cạnh hàng, không đặt lên nóc', () => {
  const at = (x: number, y: number, z: number, dx: number, dy: number, dz: number): PackingPlacement =>
    ({ itemKey: 'A#1', sku: 'A', step: 1, x, y, z, dx, dy, dz, orientation: 'LWH', folded: false }) as PackingPlacement
  const inside = (s: ReturnType<typeof fillSlots>[number], inner: { lengthMm: number; widthMm: number; heightMm: number }): boolean =>
    Math.abs(s.center[0]) + s.size[0] / 2 <= inner.lengthMm / 2000 + 1e-9 &&
    Math.abs(s.center[2]) + s.size[2] / 2 <= inner.widthMm / 2000 + 1e-9 &&
    s.center[1] - s.size[1] / 2 >= -1e-9 &&
    s.center[1] + s.size[1] / 2 <= inner.heightMm / 1000 + 1e-9

  it('NG-261217-3E35A42662: túi 18×6×10 cm trong thùng 20×10×11 → 3 món nằm trong khe 4 cm phía sau, từ đáy lên', () => {
    const inner = { lengthMm: 200, widthMm: 100, heightMm: 110 }
    const slots = fillSlots([at(0, 0, 0, 180, 60, 100)], inner, 3)
    expect(slots).toHaveLength(3)
    for (const s of slots) {
      expect(inside(s, inner)).toBe(true)
      // Khe phía sau hàng: y 60–100 mm → tâm z > 0, sâu 40 mm, cao trọn lòng thùng, dựng đứng mặt quay theo z.
      expect(s.center[2]).toBeCloseTo(0.03, 5)
      expect(s.size[2]).toBeCloseTo(0.04, 5)
      expect(s.size[1]).toBeCloseTo(0.11, 5)
      expect(s.stand).toBe('z')
    }
    // Ba món chia đều khe theo chiều dài, không chồng lên nhau.
    const xs = slots.map((s) => s.center[0]).sort((a, b) => a - b)
    expect(xs[1]! - xs[0]!).toBeCloseTo(0.2 / 3, 5)
  })

  it('không khe nào chạm vào hàng', () => {
    const inner = { lengthMm: 300, widthMm: 200, heightMm: 150 }
    const items = [at(0, 0, 0, 120, 200, 100), at(180, 0, 0, 120, 90, 150)]
    for (const s of fillSlots(items, inner, 6)) {
      expect(inside(s, inner)).toBe(true)
      const [x0, x1] = [s.center[0] * 1000 + 150 - (s.size[0] * 1000) / 2, s.center[0] * 1000 + 150 + (s.size[0] * 1000) / 2]
      const [y0, y1] = [s.center[2] * 1000 + 100 - (s.size[2] * 1000) / 2, s.center[2] * 1000 + 100 + (s.size[2] * 1000) / 2]
      const [z0, z1] = [s.center[1] * 1000 - (s.size[1] * 1000) / 2, s.center[1] * 1000 + (s.size[1] * 1000) / 2]
      for (const p of items) {
        const overlap = x0 < p.x + p.dx - 1e-6 && x1 > p.x + 1e-6 && y0 < p.y + p.dy - 1e-6 && y1 > p.y + 1e-6 && z0 < p.z + p.dz - 1e-6 && z1 > p.z + 1e-6
        expect(overlap).toBe(false)
      }
    }
  })

  it('thùng kín hàng thì không có khe', () => {
    expect(fillSlots([at(0, 0, 0, 200, 100, 105)], { lengthMm: 200, widthMm: 100, heightMm: 110 }, 2)).toEqual([])
  })
})
