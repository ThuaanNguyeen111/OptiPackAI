import { describe, expect, it } from 'vitest'
import { BoxGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial, SphereGeometry, Vector3, type BufferGeometry } from 'three'
import { densifyGeometry, densifyMeshes } from './densify'

const _a = new Vector3()
const _b = new Vector3()
const _c = new Vector3()

function stats(g: BufferGeometry): { area: number; maxEdge: number } {
  const p = g.index ? g.toNonIndexed().attributes.position : g.attributes.position
  let area = 0
  let maxEdge = 0
  for (let i = 0; i < p.count; i += 3) {
    _a.fromBufferAttribute(p, i)
    _b.fromBufferAttribute(p, i + 1)
    _c.fromBufferAttribute(p, i + 2)
    maxEdge = Math.max(maxEdge, _a.distanceTo(_b), _b.distanceTo(_c), _c.distanceTo(_a))
    area += _b.clone().sub(_a).cross(_c.clone().sub(_a)).length() / 2
  }
  return { area, maxEdge }
}

describe('densify — chia lưới trước khi gập', () => {
  it('hộp 24 đỉnh (đáy túi zip, màng xốp hơi): mọi cạnh ≤ ngưỡng, diện tích giữ nguyên', () => {
    const box = new BoxGeometry(0.34, 0.002, 0.3)
    const out = densifyGeometry(box, 0.34 / 32)
    const before = stats(box)
    const after = stats(out)
    expect(after.maxEdge).toBeLessThanOrEqual(0.34 / 32 + 1e-9)
    expect(after.area).toBeCloseTo(before.area, 8)
    expect(out.attributes.position.count).toBeGreaterThan(1000)
  })

  it('giữ pháp tuyến đơn vị, uv, nhóm vật liệu và dữ liệu xương (không nội suy skinIndex)', () => {
    const box = new BoxGeometry(1, 1, 1)
    const n = box.attributes.position.count
    const idx = new Uint16Array(n * 4)
    const w = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      idx[i * 4] = i % 2 === 0 ? 1 : 3
      w[i * 4] = 1
    }
    box.setAttribute('skinIndex', new BufferAttribute(idx, 4))
    box.setAttribute('skinWeight', new BufferAttribute(w, 4))
    const out = densifyGeometry(box, 0.2)
    expect(Object.keys(out.attributes).sort()).toEqual(['normal', 'position', 'skinIndex', 'skinWeight', 'uv'])
    expect(out.attributes.skinIndex.array).toBeInstanceOf(Uint16Array)
    const si = out.attributes.skinIndex
    for (let i = 0; i < si.count; i++) expect([1, 3]).toContain(si.getX(i))
    const nor = out.attributes.normal
    for (let i = 0; i < nor.count; i++) expect(_a.fromBufferAttribute(nor, i).length()).toBeCloseTo(1, 5)
    expect(out.groups).toHaveLength(box.groups.length)
    expect(out.groups.reduce((s, g) => s + g.count, 0)).toBe(out.attributes.position.count)
  })

  it('lưới đã đủ dày thì giữ nguyên, kết quả dùng lại bộ đệm', () => {
    const sphere = new SphereGeometry(0.01, 32, 16)
    expect(densifyGeometry(sphere, 0.05)).toBe(sphere)
    const box = new BoxGeometry(1, 1, 1)
    expect(densifyGeometry(box, 0.1)).toBe(densifyGeometry(box, 0.1))
  })

  it('densifyMeshes thay hình học của bản clone, không đụng hình học gốc', () => {
    const shared = new BoxGeometry(0.3, 0.01, 0.3)
    const root = new Group()
    const mesh = new Mesh(shared, new MeshStandardMaterial())
    root.add(mesh)
    densifyMeshes(root)
    expect(mesh.geometry).not.toBe(shared)
    expect(shared.attributes.position.count).toBe(24)
    // Toạ độ lưu float32: dung sai cỡ 1e-7.
    expect(stats(mesh.geometry).maxEdge).toBeLessThanOrEqual(0.3 / 32 + 1e-6)
  })
})
