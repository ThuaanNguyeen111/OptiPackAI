import { Box3, BufferAttribute, BufferGeometry, Mesh, Vector3, type Object3D, type TypedArray } from 'three'

/**
 * Chia nhỏ lưới trước khi gập. Gập (shader uốn ở hướng dẫn, gập CPU ở trang Vật liệu) chỉ dời được đỉnh:
 * mặt rộng mà ít đỉnh (đáy túi zip, màng xốp hơi = hộp 24 đỉnh) không có đỉnh trên đường gập nên bị kéo
 * xiên thành tam giác. Tách cạnh dài nhất tới khi mọi cạnh ≤ maxEdge.
 *
 * Khác TessellateModifier của three: giữ mọi thuộc tính (kể cả skinIndex / skinWeight của áo có xương)
 * và nhóm vật liệu.
 */

/** Số đoạn tối thiểu theo cạnh dài nhất của mỗi lưới. */
export const FOLD_SEGMENTS = 32
/** Trần số tam giác mỗi lưới sau khi chia — lưới quá dày giữ nguyên phần còn lại thay vì treo trình duyệt. */
const TRIANGLE_BUDGET = 150_000
/** Thuộc tính rời rạc: lấy theo một đầu cạnh, không nội suy. */
const SNAP_ATTRIBUTES = new Set(['skinIndex', 'skinWeight'])

type Attr = { name: string; size: number; src: ArrayLike<number>; out: number[]; snap: boolean; normal: boolean }

const cache = new WeakMap<BufferGeometry, Map<number, BufferGeometry>>()

export function densifyGeometry(source: BufferGeometry, maxEdge: number): BufferGeometry {
  if (!(maxEdge > 0) || !source.attributes.position) return source
  // shortcut: lưới có morph target giữ nguyên (chưa file nào gập có morph) — cần thì nội suy cả morphAttributes.
  if (Object.keys(source.morphAttributes).length > 0) return source
  const key = Math.round(maxEdge * 1e6)
  const hit = cache.get(source)?.get(key)
  if (hit) return hit

  const flat = source.index ? source.toNonIndexed() : source
  const pos = flat.attributes.position
  const attrs: Attr[] = Object.entries(flat.attributes).map(([name, a]) => ({
    name,
    size: a.itemSize,
    src: (a as BufferAttribute).array,
    out: [],
    snap: SNAP_ATTRIBUTES.has(name),
    normal: name === 'normal',
  }))
  const max2 = maxEdge * maxEdge
  const groups = flat.groups.length > 0 ? flat.groups : [{ start: 0, count: pos.count, materialIndex: 0 }]
  const outGroups: { start: number; count: number; materialIndex?: number }[] = []
  let written = 0
  let changed = false

  // Đỉnh tạm: chỉ số trong nguồn (>= 0) hoặc trong mảng đỉnh mới (< 0).
  const extra: number[][] = []
  const value = (v: number, ai: number, k: number): number => {
    const a = attrs[ai]
    return v >= 0 ? a.src[v * a.size + k] : extra[-v - 1][offsets[ai] + k]
  }
  const offsets: number[] = []
  let stride = 0
  for (const a of attrs) {
    offsets.push(stride)
    stride += a.size
  }
  const pi = attrs.findIndex((a) => a.name === 'position')
  const dist2 = (u: number, v: number): number => {
    let d = 0
    for (let k = 0; k < 3; k++) {
      const t = value(u, pi, k) - value(v, pi, k)
      d += t * t
    }
    return d
  }
  const midpoint = (u: number, v: number): number => {
    const rec: number[] = new Array<number>(stride)
    attrs.forEach((a, ai) => {
      let len = 0
      for (let k = 0; k < a.size; k++) {
        const x = a.snap ? value(u, ai, k) : (value(u, ai, k) + value(v, ai, k)) / 2
        rec[offsets[ai] + k] = x
        len += x * x
      }
      if (a.normal && len > 0) {
        const inv = 1 / Math.sqrt(len)
        for (let k = 0; k < a.size; k++) rec[offsets[ai] + k] *= inv
      }
    })
    extra.push(rec)
    return -extra.length
  }
  const emit = (tri: number[]): void => {
    for (const v of tri) attrs.forEach((a, ai) => {
      for (let k = 0; k < a.size; k++) a.out.push(value(v, ai, k))
    })
    written += 3
  }

  for (const g of groups) {
    const start = written
    const end = Math.min(g.start + g.count, pos.count)
    const stack: number[][] = []
    for (let i = g.start; i + 2 < end; i += 3) stack.push([i, i + 1, i + 2])
    // Giữ thứ tự tam giác: xử lý từ đầu danh sách.
    stack.reverse()
    while (stack.length > 0) {
      const tri = stack.pop() as number[]
      const [a, b, c] = tri
      const ab = dist2(a, b)
      const bc = dist2(b, c)
      const ca = dist2(c, a)
      const longest = Math.max(ab, bc, ca)
      if (longest <= max2 || written / 3 + stack.length >= TRIANGLE_BUDGET) {
        emit(tri)
        continue
      }
      changed = true
      // Tách cạnh dài nhất, giữ chiều quay của tam giác (mặt trước không đổi).
      if (longest === ab) {
        const m = midpoint(a, b)
        stack.push([m, b, c], [a, m, c])
      } else if (longest === bc) {
        const m = midpoint(b, c)
        stack.push([a, m, c], [a, b, m])
      } else {
        const m = midpoint(c, a)
        stack.push([m, b, c], [a, b, m])
      }
    }
    outGroups.push({ start, count: written - start, materialIndex: g.materialIndex })
  }

  let result = source
  if (changed) {
    result = new BufferGeometry()
    for (const a of attrs) {
      const original = flat.attributes[a.name] as BufferAttribute
      const Ctor = (original.array as TypedArray).constructor as new (n: number[]) => TypedArray
      result.setAttribute(a.name, new BufferAttribute(new Ctor(a.out), a.size, original.normalized))
    }
    if (flat.groups.length > 0) for (const g of outGroups) result.addGroup(g.start, g.count, g.materialIndex)
    result.name = source.name
    result.userData = { ...source.userData }
    result.computeBoundingBox()
    result.computeBoundingSphere()
  }
  let byKey = cache.get(source)
  if (!byKey) cache.set(source, (byKey = new Map()))
  byKey.set(key, result)
  return result
}

const _size = new Vector3()

/** Chia nhỏ mọi lưới trong cây (đổi geometry của bản clone, file trong cache của useGLTF không bị đụng). */
export function densifyMeshes(root: Object3D, segments = FOLD_SEGMENTS): void {
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    const geometry = obj.geometry as BufferGeometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const extent = (geometry.boundingBox ?? new Box3()).getSize(_size)
    const longest = Math.max(extent.x, extent.y, extent.z)
    obj.geometry = densifyGeometry(geometry, longest / segments)
  })
}
