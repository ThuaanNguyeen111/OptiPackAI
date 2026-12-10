import { describe, expect, it } from 'vitest'
import { buildPackSteps } from './packing-layout'
import { closeNote, fillNote, packOptionsFor } from './packing-materials'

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
