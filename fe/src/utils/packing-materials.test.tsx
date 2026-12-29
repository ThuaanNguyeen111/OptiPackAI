import { describe, expect, it } from 'vitest'
import { buildPackSteps, cartonLidAt } from './packing-layout'
import { closeNote, fillNote, fillSlots, generalStepNote, packOptionsFor, workMaterials } from './packing-materials'
import type { GuideProcedureStep, PackingPlacement } from '../types/packing-plan'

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

  /** Hộp bao (mm, hệ BE) của một chỗ nhét, để so chồng lấn. */
  const boxOf = (s: ReturnType<typeof fillSlots>[number], inner: { lengthMm: number; widthMm: number }): number[] => {
    const [cx, cy, cz] = s.center.map((v) => v * 1000)
    const [sx, sy, sz] = s.size.map((v) => v * 1000)
    const x = cx! + inner.lengthMm / 2
    const y = cz! + inner.widthMm / 2
    return [x - sx! / 2, x + sx! / 2, y - sz! / 2, y + sz! / 2, cy! - sy! / 2, cy! + sy! / 2]
  }
  const overlaps = (a: number[], b: number[]): boolean =>
    a[0]! < b[1]! - 1e-6 && a[1]! > b[0]! + 1e-6 && a[2]! < b[3]! - 1e-6 && a[3]! > b[2]! + 1e-6 && a[4]! < b[5]! - 1e-6 && a[5]! > b[4]! + 1e-6
  const PILLOW_RATIO = 128 / 80

  it('NG-261217-3E35A42662: túi 18×6×10 cm trong thùng 20×10×11 → gối, giấy, gối dàn đều trong khe 4 cm phía sau', () => {
    const inner = { lengthMm: 200, widthMm: 100, heightMm: 110 }
    const slots = fillSlots([at(0, 0, 0, 180, 60, 100)], inner, ['air_pillow', 'kraft_paper', 'air_pillow'])
    expect(slots).toHaveLength(3)
    for (const s of slots) {
      expect(inside(s, inner)).toBe(true)
      // Khe phía sau hàng: y 60–100 mm → nằm giữa khe (tâm z = 3 cm), dày không quá 4 cm, đứng từ đáy.
      expect(s.center[2]).toBeCloseTo(0.03, 5)
      expect(s.size[2]).toBeLessThanOrEqual(0.04 + 1e-9)
      expect(s.center[1] - s.size[1] / 2).toBeCloseTo(0, 6)
      expect(s.stand).toBe('z')
    }
    // Dàn đều: mỗi món giữa một phần ba chiều dài khe.
    slots.forEach((s, i) => expect(s.center[0]).toBeCloseTo(-0.1 + (0.2 / 3) * (i + 0.5), 6))
    // Khe hẹp mà cao: gối hơi dựng đứng (cạnh dài lên trên), vẫn giữ dáng gối (lệch tỉ lệ ≤ 25%), cao gần trọn khe.
    for (const p of [slots[0]!, slots[2]!]) {
      expect(p.turn).toBe(true)
      const ratio = p.size[1] / p.size[0]
      expect(ratio).toBeGreaterThan(PILLOW_RATIO / 1.25)
      expect(ratio).toBeLessThan(PILLOW_RATIO * 1.25)
      expect(p.size[1]).toBeGreaterThan(0.1)
    }
    for (const [i, a] of slots.entries()) for (const b of slots.slice(i + 1)) expect(overlaps(boxOf(a, inner), boxOf(b, inner))).toBe(false)
  })

  it('khe rộng thì món giữ cỡ thật (tối đa 1,3 lần), không phình kín khe', () => {
    const inner = { lengthMm: 600, widthMm: 400, heightMm: 300 }
    const [s] = fillSlots([at(0, 0, 0, 300, 400, 300)], inner, ['air_pillow'])
    expect(s).toBeDefined()
    // Khe chạy dọc z (dựng 'x'): dài theo z, cao theo y, dày theo x — dày chỉ ~0,6 lần cao.
    expect(s!.stand).toBe('x')
    expect(s!.size[2]).toBeLessThanOrEqual(0.128 * 1.3 * 1.25 + 1e-9)
    expect(s!.size[1]).toBeLessThanOrEqual(0.08 * 1.3 * 1.25 + 1e-9)
    expect(s!.size[0]).toBeLessThanOrEqual(s!.size[1] * 0.6 + 1e-9)
  })

  it('không món nào chạm vào hàng hay chồng lên nhau', () => {
    const inner = { lengthMm: 300, widthMm: 200, heightMm: 150 }
    const items = [at(0, 0, 0, 120, 200, 100), at(180, 0, 0, 120, 90, 150)]
    const slots = fillSlots(items, inner, ['air_pillow', 'air_pillow', 'air_pillow', 'kraft_paper', 'kraft_paper', 'air_pillow'])
    expect(slots).toHaveLength(6)
    for (const [i, a] of slots.entries()) for (const b of slots.slice(i + 1)) expect(overlaps(boxOf(a, inner), boxOf(b, inner))).toBe(false)
    for (const s of slots) {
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
    expect(fillSlots([at(0, 0, 0, 200, 100, 105)], { lengthMm: 200, widthMm: 100, heightMm: 110 }, ['air_pillow', 'kraft_paper'])).toEqual([])
  })
})

describe('AOFP-881 — lót đáy thùng: bước lót đứng đầu, vật tư lót không sinh bước bọc / chèn', () => {
  const pad = { materialType: 'air_pillow' as const, code: 'AIR-PILLOW', name: 'Gối hơi', layers: 1, thicknessMm: 20 }

  it('thùng có lót: chuẩn bị → lót đáy → … ; túi niêm phong thì không có bước lót', () => {
    expect(buildPackSteps([], undefined, { pad }).map((s) => s.kind)).toEqual(['prepare', 'pad', 'slip', 'close'])
    expect(buildPackSteps([], undefined, { pad, mailer: true }).map((s) => s.kind)).not.toContain('pad')
    const step = buildPackSteps([], undefined, { pad })[1]
    expect(step && generalStepNote(step, [], true)).toBe('Trải 1 lớp Gối hơi phẳng, kín đáy thùng (dày khoảng 20 mm) rồi mới đặt món.')
  })

  it('vật tư lót bị trừ khỏi danh sách dùng để dựng bước: lót gối hơi không biến thành bước chèn', () => {
    const only = { materials: [{ name: 'Gối hơi', code: 'AIR-PILLOW', quantity: 1 }], bottomPad: pad }
    expect(workMaterials(only)).toEqual([])
    expect(buildPackSteps([], undefined, { ...packOptionsFor(workMaterials(only)), pad }).map((s) => s.kind)).toEqual(['prepare', 'pad', 'slip', 'close'])
    // Kiện vừa lót vừa chèn gối hơi: phần chèn còn lại vẫn có bước chèn.
    const both = { materials: [{ name: 'Gối hơi', code: 'AIR-PILLOW', quantity: 3 }], bottomPad: pad }
    expect(workMaterials(both)).toEqual([{ name: 'Gối hơi', code: 'AIR-PILLOW', quantity: 2 }])
    expect(buildPackSteps([], undefined, { ...packOptionsFor(workMaterials(both)), pad }).map((s) => s.kind)).toEqual(['prepare', 'pad', 'fill', 'slip', 'close'])
    // Không lót thì trả nguyên danh sách.
    const plain = { materials: only.materials, bottomPad: null }
    expect(workMaterials(plain)).toBe(plain.materials)
  })

  it('quy trình mẫu của kho + có lót: lót vẫn đứng trước món, đếm và dán tem có hoạt ảnh, thùng giữ đóng khi dán tem', () => {
    const procedure = ['placements', 'count', 'slip', 'close', 'label'].map((code) => ({ code, text: code }) as GuideProcedureStep)
    const steps = buildPackSteps([], undefined, { pad, procedure })
    expect(steps.map((s) => s.kind)).toEqual(['prepare', 'pad', 'count', 'slip', 'close', 'label'])
    expect(cartonLidAt(steps, 1)).toEqual({ closing: false, closed: false, label: 'none' })
    expect(cartonLidAt(steps, 5)).toEqual({ closing: false, closed: true, label: 'applying' })
  })
})
