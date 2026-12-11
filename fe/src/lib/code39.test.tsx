import { describe, expect, it } from 'vitest'
import { code39Bars } from './code39'

describe('code39Bars (AOFP-534)', () => {
  it('khớp bwip-js cho *A*: vạch-khe 1,3,1,1,3,1,3,1,1 | 1 | 3,1,1,1,1,3,1,1,3 | 1 | …', () => {
    const r = code39Bars('a')
    expect(r).not.toBeNull()
    // bwip-js raw('code39','A').sbs bỏ khe cuối
    const sbs = [1, 3, 1, 1, 3, 1, 3, 1, 1, 1, 3, 1, 1, 1, 1, 3, 1, 1, 3, 1, 1, 3, 1, 1, 3, 1, 3, 1, 1]
    const expected: { x: number; w: number }[] = []
    let x = 0
    sbs.forEach((w, i) => {
      // sau mỗi 9 phần tử có 1 khe giữa ký tự → vạch là phần tử chẵn trong từng khối 10
      if (i % 10 < 9 && (i % 10) % 2 === 0) expected.push({ x, w })
      x += w
    })
    expect(r?.bars).toEqual(expected)
    expect(r?.width).toBe(x)
  })

  it('mã có ký tự ngoài Code39 → null', () => {
    expect(code39Bars('KA_01')).toBeNull()
    expect(code39Bars('KA-D2-T03-T02-2')?.bars.length).toBe(17 * 5)
  })
})
