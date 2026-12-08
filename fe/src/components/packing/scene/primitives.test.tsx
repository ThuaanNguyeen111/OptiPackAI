import { Box3, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { orientedFit } from './model-rigs'
import { buildPrimitive } from './primitives'

it('AOFP-352 — hình đại diện khít khối đơn vị', () => {
  const size = new Box3().setFromObject(buildPrimitive({ shape: 'box', body_color: '#e2e8f0' })).getSize(new Vector3())
  for (const v of size.toArray()) expect(v).toBeCloseTo(1, 2)
})

describe('AOFP-352 — orientedFit theo orientation của bộ giải', () => {
  // Hộp cao: cao (Y) 0,2 m, đáy 0,06 × 0,06.
  const tall = new Box3(new Vector3(-0.03, -0.1, -0.03), new Vector3(0.03, 0.1, 0.03))

  function placed(box: Box3, size: [number, number, number], orientation: string): number[] {
    const fit = orientedFit(box, size, orientation)
    const out = new Box3()
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const p = new Vector3(x, y, z).add(fit.offset).applyQuaternion(fit.quaternion).multiply(fit.scale)
          out.expandByPoint(p)
        }
      }
    }
    return out.getSize(new Vector3()).toArray()
  }

  it('LWH: hộp đứng, giãn khớp khối', () => {
    const s = placed(tall, [0.06, 0.2, 0.06], 'LWH')
    expect(s[0]).toBeCloseTo(0.06)
    expect(s[1]).toBeCloseTo(0.2)
    expect(s[2]).toBeCloseTo(0.06)
  })

  it('HLW: hộp nằm ngang theo trục x của thùng', () => {
    // BE: x = H (0,2), y = L (0,06), z = W (0,06) → cảnh [x, y↑, z] = [0,2, 0,06, 0,06]
    const s = placed(tall, [0.2, 0.06, 0.06], 'HLW')
    expect(s[0]).toBeCloseTo(0.2)
    expect(s[1]).toBeCloseTo(0.06)
    expect(s[2]).toBeCloseTo(0.06)
  })

  it('giãn từng trục: số đo SKU khác tỉ lệ mô hình vẫn khít', () => {
    const s = placed(tall, [0.1, 0.15, 0.04], 'LWH')
    expect(s).toEqual([expect.closeTo(0.1), expect.closeTo(0.15), expect.closeTo(0.04)])
  })
})
