import { Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { fitToBlock, measureVisible } from './model-rigs'

/** Túi chống bụi như GLTFLoader trả về: morph rút miệng túi, hộp bao bị nới theo độ dời lớn nhất. */
function dustbag(): Mesh {
  const geometry: BufferGeometry = new BoxGeometry(0.394, 0.378, 0.23)
  const position = geometry.attributes.position
  const delta: number[] = []
  for (let i = 0; i < position.count; i++) {
    delta.push(...(position.getY(i) > 0 ? [-position.getX(i) * 0.74, 0, -position.getZ(i) * 0.66] : [0, 0, 0]))
  }
  geometry.morphAttributes.position = [new Float32BufferAttribute(delta, 3)]
  geometry.morphTargetsRelative = true
  geometry.boundingBox = new Box3(new Vector3(-0.343, -0.189, -0.194), new Vector3(0.343, 0.189, 0.194))
  const mesh = new Mesh(geometry)
  mesh.morphTargetInfluences = [1]
  return mesh
}

describe('measureVisible với lưới có morph', () => {
  it('đo cỡ thật, không theo hộp bao đã nới của GLTFLoader', () => {
    const size = measureVisible(dustbag()).getSize(new Vector3())
    expect(size.x).toBeCloseTo(0.394)
    expect(size.y).toBeCloseTo(0.378)
    expect(size.z).toBeCloseTo(0.23)
  })

  it('túi xách 18×6×10 cm đứng thẳng và cao gần hết khối', () => {
    const fit = fitToBlock(measureVisible(dustbag()), [0.18, 0.1, 0.06], true)
    const up = new Vector3(0, 1, 0).applyQuaternion(fit.quaternion)
    expect(Math.abs(up.y)).toBeCloseTo(1)
    expect(0.378 * fit.scale.y).toBeGreaterThan(0.09)
  })
})
