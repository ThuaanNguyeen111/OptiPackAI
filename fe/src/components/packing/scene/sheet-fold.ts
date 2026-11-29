import { Matrix3, Matrix4, Vector3, type BufferAttribute, type BufferGeometry, type Mesh } from 'three'
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js'

/** Một mesh của tấm vật liệu: toạ độ / pháp tuyến lúc nằm phẳng + ma trận sang khung gốc của file. */
export type Sheet = {
  mesh: Mesh
  rest: Float32Array
  restNormal: Float32Array | null
  toRoot: Matrix4
  fromRoot: Matrix4
  normalToRoot: Matrix3
  normalFromRoot: Matrix3
}

/** Gập gần hết 180° để hai nửa không trùng mặt. */
export const FOLD_ANGLE = Math.PI * 0.97
/** Số đoạn tối thiểu theo chiều gập: màng xốp hơi trong file chỉ là hộp 24 đỉnh, không chia thì gập ra tam giác. */
const FOLD_SEGMENTS = 48
const _v = new Vector3()
const _n = new Vector3()

/** Gập đôi tấm quanh đường giữa (trục z của khung gốc), làm trên CPU vì file không có xương. */
export function foldSheets(sheets: Sheet[], hingeX: number, hingeY: number, angle: number): void {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  for (const { mesh, rest, restNormal, toRoot, fromRoot, normalToRoot, normalFromRoot } of sheets) {
    const pos = mesh.geometry.attributes.position as BufferAttribute
    const nor = mesh.geometry.attributes.normal as BufferAttribute | undefined
    for (let i = 0; i < pos.count; i++) {
      _v.fromArray(rest, i * 3).applyMatrix4(toRoot)
      const folded = _v.x > hingeX
      if (folded) {
        const dx = _v.x - hingeX
        const dy = _v.y - hingeY
        _v.set(hingeX + dx * c - dy * s, hingeY + dx * s + dy * c, _v.z)
      }
      _v.applyMatrix4(fromRoot)
      pos.setXYZ(i, _v.x, _v.y, _v.z)
      if (nor && restNormal) {
        // Nửa lật sang phải xoay cả pháp tuyến, không thì mặt gập sáng/tối sai.
        _n.fromArray(restNormal, i * 3)
        if (folded) {
          _n.applyMatrix3(normalToRoot)
          _n.set(_n.x * c - _n.y * s, _n.x * s + _n.y * c, _n.z)
          _n.applyMatrix3(normalFromRoot).normalize()
        }
        nor.setXYZ(i, _n.x, _n.y, _n.z)
      }
    }
    pos.needsUpdate = true
    if (nor) nor.needsUpdate = true
  }
}

/** Chia nhỏ hình học cho đủ đỉnh dọc chiều gập (cạnh dài nhất ≤ span / FOLD_SEGMENTS). */
export function tessellateForFold(geometry: BufferGeometry, span: number): BufferGeometry {
  const maxEdge = Math.max(span / FOLD_SEGMENTS, 1e-6)
  return new TessellateModifier(maxEdge, 10).modify(geometry)
}

/** Chuẩn bị một mesh để gập: chia nhỏ hình học (bản mới, không đụng file trong cache) và lưu trạng thái phẳng. */
export function prepareSheet(mesh: Mesh, toRoot: Matrix4, span: number): Sheet {
  // span đo trong khung gốc; cạnh của TessellateModifier đo trong khung mesh.
  const scale = new Vector3().setFromMatrixScale(toRoot).x || 1
  const geometry = tessellateForFold(mesh.geometry, span / scale)
  mesh.geometry = geometry
  const normal = geometry.attributes.normal as BufferAttribute | undefined
  const fromRoot = toRoot.clone().invert()
  return {
    mesh,
    rest: Float32Array.from(geometry.attributes.position.array),
    restNormal: normal ? Float32Array.from(normal.array) : null,
    toRoot,
    fromRoot,
    normalToRoot: new Matrix3().getNormalMatrix(toRoot),
    normalFromRoot: new Matrix3().getNormalMatrix(fromRoot),
  }
}
