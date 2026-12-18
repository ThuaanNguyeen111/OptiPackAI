import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { dustBagGeometry } from './DrawnItem'

describe('dustBagGeometry — túi chống bụi nằm gọn trong khối engine tính', () => {
  it.each([
    ['túi 18 × 10 × 6 cm (NG-261217-3E35A42662)', [0.18, 0.1, 0.06]],
    ['túi to 35 × 28 × 12 cm', [0.35, 0.28, 0.12]],
  ] as const)('%s: không lòi khỏi khối, đủ 3 nhóm vật liệu (thân, quai, dây)', (_, size) => {
    const g = dustBagGeometry([...size])
    g.computeBoundingBox()
    const box = g.boundingBox!
    const half = new Vector3(size[0] / 2, size[1] / 2, size[2] / 2).addScalar(1e-6)
    expect(box.max.x).toBeLessThanOrEqual(half.x)
    expect(box.min.x).toBeGreaterThanOrEqual(-half.x)
    expect(box.max.y).toBeLessThanOrEqual(half.y)
    expect(box.min.y).toBeGreaterThanOrEqual(-half.y)
    expect(box.max.z).toBeLessThanOrEqual(half.z)
    expect(box.min.z).toBeGreaterThanOrEqual(-half.z)
    // Chạm đáy khối: túi nằm trên sàn, không lơ lửng.
    expect(box.min.y).toBeCloseTo(-size[1] / 2, 6)
    expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1, 2])
  })
})
