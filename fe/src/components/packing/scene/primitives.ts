import { Group, Mesh, MeshStandardMaterial } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

/** AOFP-352 — hình đại diện: hộp trơn cho SKU chưa có mô hình 3D. */
export type PrimitiveSpec = { shape: 'box'; body_color: string }

/** Dựng trong khối đơn vị 1×1×1 tâm ở gốc; cảnh 3D giãn từng trục cho khớp số đo SKU. */
export function buildPrimitive(spec: PrimitiveSpec): Group {
  // Mép bo rất nhẹ như hộp giấy: cạnh sắc 90° trông như khối CAD.
  return new Group().add(new Mesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.012), new MeshStandardMaterial({ color: spec.body_color })))
}
