/**
 * Dựng 7 mô hình phụ kiện (mũ lưỡi trai, mũ vành, dép, ví, thắt lưng cuộn, khăn gấp, tất cuộn) bằng hình học
 * của three.js rồi ghi .glb vào fe/public/models/accessories/. Tự dựng, không dùng asset ngoài.
 *
 * Chạy (từ gốc repo):  node fe/scripts/make-accessory-models.mjs
 *
 * Quy ước như các model đóng gói khác: đơn vị mét, trục Y hướng lên, đáy vật ở y = 0, tâm đáy ở gốc.
 * Hình chỉ là DÁNG — khi gắn cho SKU, cảnh 3D giãn theo số đo của SKU.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models', 'accessories')

// ---------------------------------------------------------------------------
// Ghi GLB: mỗi phần = 1 mesh 1 vật liệu (màu + độ nhám), không texture.
// ---------------------------------------------------------------------------
function writeGlb(file, parts) {
  const chunks = []
  let offset = 0
  const bufferViews = []
  const accessors = []
  const pushView = (typed, target) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength)
    const pad = (4 - (bytes.length % 4)) % 4
    chunks.push(bytes, Buffer.alloc(pad))
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target })
    offset += bytes.length + pad
    return bufferViews.length - 1
  }
  const materials = []
  const meshes = []
  const nodes = []
  for (const part of parts) {
    const g = part.geometry.index ? part.geometry : part.geometry.toNonIndexed()
    g.computeVertexNormals()
    const pos = g.attributes.position.array
    const nor = g.attributes.normal.array
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < pos.length; i += 3)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[i + k])
        max[k] = Math.max(max[k], pos[i + k])
      }
    const count = pos.length / 3
    accessors.push({ bufferView: pushView(new Float32Array(pos), 34962), componentType: 5126, count, type: 'VEC3', min, max })
    const posAcc = accessors.length - 1
    accessors.push({ bufferView: pushView(new Float32Array(nor), 34962), componentType: 5126, count, type: 'VEC3' })
    const norAcc = accessors.length - 1
    const prim = { attributes: { POSITION: posAcc, NORMAL: norAcc }, material: materials.length }
    if (g.index) {
      const idx = new Uint32Array(g.index.array)
      accessors.push({ bufferView: pushView(idx, 34963), componentType: 5125, count: idx.length, type: 'SCALAR' })
      prim.indices = accessors.length - 1
    }
    const c = new THREE.Color(part.color)
    materials.push({
      name: part.name,
      doubleSided: true,
      pbrMetallicRoughness: { baseColorFactor: [c.r, c.g, c.b, 1], metallicFactor: part.metal ?? 0, roughnessFactor: part.rough ?? 0.85 },
    })
    meshes.push({ name: part.name, primitives: [prim] })
    nodes.push({ name: part.name, mesh: meshes.length - 1 })
  }
  const bin = Buffer.concat(chunks)
  const gltf = {
    asset: { version: '2.0', generator: 'OptiPackAI make-accessory-models.mjs (three.js, tự dựng)' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: bin.length }],
  }
  let json = Buffer.from(JSON.stringify(gltf))
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)])
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8)
  const jh = Buffer.alloc(8)
  jh.writeUInt32LE(json.length, 0)
  jh.writeUInt32LE(0x4e4f534a, 4)
  const bh = Buffer.alloc(8)
  bh.writeUInt32LE(bin.length, 0)
  bh.writeUInt32LE(0x004e4942, 4)
  writeFileSync(join(OUT, file), Buffer.concat([header, jh, json, bh, bin]))
}

/** Đặt đáy cả nhóm về y = 0, tâm về gốc theo x/z. */
function grounded(parts) {
  const box = new THREE.Box3()
  for (const p of parts) {
    p.geometry.computeBoundingBox()
    box.union(p.geometry.boundingBox)
  }
  const c = box.getCenter(new THREE.Vector3())
  for (const p of parts) p.geometry.translate(-c.x, -box.min.y, -c.z)
  const s = box.getSize(new THREE.Vector3())
  return { parts, size: [s.x, s.y, s.z].map((v) => Math.round(v * 1000)) }
}

const M = (geometry, matrix) => geometry.applyMatrix4(matrix)
const rotX = (a) => new THREE.Matrix4().makeRotationX(a)
const rotY = (a) => new THREE.Matrix4().makeRotationY(a)
const rotZ = (a) => new THREE.Matrix4().makeRotationZ(a)
const move = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z)
const scale = (x, y, z) => new THREE.Matrix4().makeScale(x, y, z)

// ---------------------------------------------------------------------------
// Mũ lưỡi trai: thân 6 múi có đường may, lỗ thoáng, khe hở + quai sau; lưỡi trai cong có đường chỉ.
// ---------------------------------------------------------------------------
/** Lưới từ hàm (i, k) → điểm. `wrapI` / `wrapK`: nối cột / hàng cuối về đầu. */
function grid(cols, rows, point, { wrapI = false, wrapK = false } = {}) {
  const position = []
  const index = []
  for (let i = 0; i < cols; i++) for (let k = 0; k < rows; k++) position.push(...point(i, k).toArray())
  for (let i = 0; i < (wrapI ? cols : cols - 1); i++)
    for (let k = 0; k < (wrapK ? rows : rows - 1); k++) {
      const [a, b] = [i * rows, ((i + 1) % cols) * rows]
      const next = (k + 1) % rows
      index.push(a + k, a + next, b + k, a + next, b + next, b + k)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setIndex(index)
  return g
}

/** Đường chỉ: ống mảnh chạy theo hàm u ∈ [0, 1] → điểm. */
function thread(point, radius = 0.0009, steps = 32) {
  const pts = Array.from({ length: steps + 1 }, (_, i) => point(i / steps))
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps, radius, 5)
  g.deleteAttribute('uv')
  g.deleteAttribute('normal')
  return g
}

function cap() {
  const [rx, rz, height] = [0.092, 0.102, 0.118]
  const SQUARE = 0.78 // < 1: thành mũ đứng hơn nửa cầu
  /** Điểm trên thân: theta 0 = trước (+z), phi 0 = chân, PI / 2 = đỉnh. */
  const onCrown = (theta, phi, out = 1) => {
    const w = Math.max(0, Math.cos(phi)) ** SQUARE * out
    return new THREE.Vector3(rx * w * Math.sin(theta), height * Math.sin(phi) ** SQUARE * out, rz * w * Math.cos(theta))
  }
  const phiAt = (y) => Math.asin((y / height) ** (1 / SQUARE))
  // Khe hở hình vòm phía sau.
  const hemPhi = (theta) => {
    const d = (theta - Math.PI) / 0.46
    return Math.abs(d) < 1 ? phiAt(0.042 * Math.sqrt(1 - d * d)) : 0
  }
  const crown = grid(
    144,
    25,
    (i, k) => {
      const theta = (i / 144) * Math.PI * 2
      const from = hemPhi(theta)
      return onCrown(theta, from + (k / 24) * (Math.PI / 2 - from))
    },
    { wrapI: true },
  )
  const stitches = []
  for (let i = 0; i < 6; i++) {
    const theta = (i * Math.PI) / 3
    const from = hemPhi(theta)
    stitches.push(thread((u) => onCrown(theta, from + u * (Math.PI / 2 - from), 1.003)))
    // Lỗ thoáng giữa mỗi múi.
    const [a, phi] = [theta + Math.PI / 6, phiAt(0.088)]
    const at = onCrown(a, phi, 1.002)
    const du = onCrown(a + 0.01, phi).sub(onCrown(a - 0.01, phi))
    const dv = onCrown(a, phi + 0.01).sub(onCrown(a, phi - 0.01))
    const eyelet = new THREE.TorusGeometry(0.0034, 0.0011, 6, 16)
    eyelet.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), du.cross(dv).normalize()))
    eyelet.translate(at.x, at.y, at.z)
    eyelet.deleteAttribute('uv')
    eyelet.deleteAttribute('normal')
    stitches.push(eyelet)
  }
  // Lưỡi trai: mép trong bám chân thân, càng ra ngoài càng cong xuống; hai góc khép về thân.
  const onBrim = (t, v, lift = 0) => {
    const a = t * 1.31
    const taper = Math.sqrt(Math.max(0, 1 - t * t))
    const x = rx * 0.985 * Math.sin(a) * (1 + 0.06 * v)
    return new THREE.Vector3(x, 0.004 - v * taper * (0.004 + 1.8 * x * x) + lift, rz * 0.985 * Math.cos(a) + v * taper * 0.072)
  }
  const along = 10
  const ring = 2 * (along + 1)
  const brim = grid(
    49,
    ring,
    (i, k) => (k <= along ? onBrim(i / 24 - 1, k / along) : onBrim(i / 24 - 1, (ring - 1 - k) / along, -0.003)),
    { wrapK: true },
  )
  for (const v of [0.4, 0.64, 0.88]) stitches.push(thread((u) => onBrim((u * 2 - 1) * 0.95, v, 0.0005), 0.0007, 48))
  // Quai sau vắt ngang khe hở.
  const strap = grid(25, 2, (i, k) => onCrown(Math.PI + (i / 24 - 0.5) * 1.02, phiAt(0.003 + k * 0.013), 1.006))
  const button = new THREE.SphereGeometry(0.0075, 16, 8)
  M(button, scale(1, 0.55, 1))
  M(button, move(0, height, 0))
  return grounded([
    { name: 'cap_crown', geometry: crown, color: '#c8604a' },
    { name: 'cap_brim', geometry: brim, color: '#b14f3b' },
    { name: 'cap_stitch', geometry: mergeGeometries(stitches), color: '#f1e3c6' },
    { name: 'cap_strap', geometry: strap, color: '#97402e' },
    { name: 'cap_button', geometry: button, color: '#f1e3c6' },
  ])
}

// ---------------------------------------------------------------------------
// Mũ vành (bucket): tiện tròn — vành rộng dốc xuống, thân côn, đỉnh phẳng.
// ---------------------------------------------------------------------------
function bucketHat() {
  const pts = [
    [0.155, 0.0],
    [0.15, 0.004],
    [0.125, 0.018],
    [0.102, 0.026],
    [0.098, 0.03],
    [0.092, 0.07],
    [0.087, 0.088],
    [0.075, 0.094],
    [0.0, 0.096],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const body = new THREE.LatheGeometry(pts, 72)
  const band = new THREE.CylinderGeometry(0.0985, 0.0975, 0.012, 72, 1, true)
  M(band, move(0, 0.036, 0))
  return grounded([
    { name: 'bucket_body', geometry: body, color: '#c8b48a' },
    { name: 'bucket_band', geometry: band, color: '#6b4f2a' },
  ])
}

// ---------------------------------------------------------------------------
// Mũ len (beanie): thân đan gân dọc bo tròn đỉnh, vành lật gân to + mép cuộn, quả bông len trên đỉnh.
// ---------------------------------------------------------------------------
function beanie() {
  const [R, H, CUFF] = [0.088, 0.17, 0.058]
  /** Gân đan: bán kính dao động theo góc, mờ dần về đỉnh để chóp khép kín. */
  const rib = (theta, count, depth) => 1 + depth * Math.cos(theta * count)
  // Thân: thẳng tới 45% chiều cao rồi bo elip lên đỉnh.
  const body = grid(
    160,
    41,
    (i, k) => {
      const theta = (i / 160) * Math.PI * 2
      const t = k / 40
      const dome = Math.max(0, (t - 0.45) / 0.55)
      const r = R * Math.sqrt(1 - dome * dome) * rib(theta, 40, 0.02 * (1 - dome))
      return new THREE.Vector3(r * Math.sin(theta), H * t, r * Math.cos(theta))
    },
    { wrapI: true },
  )
  // Vành lật: ống hở bọc ngoài chân thân, gân to hơn.
  const cuff = grid(
    160,
    9,
    (i, k) => {
      const theta = (i / 160) * Math.PI * 2
      const r = R * 1.07 * rib(theta, 32, 0.03)
      return new THREE.Vector3(r * Math.sin(theta), (k / 8) * CUFF, r * Math.cos(theta))
    },
    { wrapI: true },
  )
  // Mép cuộn ở trên và dưới vành.
  const edges = [CUFF, 0.004].map((y) => {
    const lip = new THREE.TorusGeometry(R * 1.055, 0.006, 10, 96)
    M(lip, rotX(Math.PI / 2))
    M(lip, move(0, y, 0))
    lip.deleteAttribute('uv')
    lip.deleteAttribute('normal')
    return lip.toNonIndexed()
  })
  // Quả bông: cầu gợn nhẹ (xác định, không ngẫu nhiên) cho cảm giác sợi len.
  const pom = new THREE.SphereGeometry(0.032, 32, 20)
  const p = pom.attributes.position
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i)
    const fuzz = 1 + 0.07 * Math.sin(v.x * 420) * Math.sin(v.y * 380) * Math.sin(v.z * 450)
    p.setXYZ(i, v.x * fuzz, v.y * fuzz, v.z * fuzz)
  }
  M(pom, move(0, H + 0.022, 0))
  return grounded([
    { name: 'beanie_body', geometry: body, color: '#d6c2a3', rough: 0.95 },
    { name: 'beanie_cuff', geometry: mergeGeometries([cuff.toNonIndexed(), ...edges]), color: '#c9b08a', rough: 0.95 },
    { name: 'beanie_pompom', geometry: pom, color: '#efe5d6', rough: 1 },
  ])
}

// ---------------------------------------------------------------------------
// Dép quai ngang: 2 chiếc, đế hình bàn chân + quai vòm.
// ---------------------------------------------------------------------------
function sandals() {
  const foot = new THREE.Shape()
  const L = 0.27
  const W = 0.1
  const n = 48
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2
    // Mũi rộng, gót hẹp.
    const z = (L / 2) * Math.cos(t)
    const w = (W / 2) * (0.78 + 0.22 * Math.cos(t))
    const x = w * Math.sin(t)
    if (i === 0) foot.moveTo(x, z)
    else foot.lineTo(x, z)
  }
  const parts = []
  for (const side of [-1, 1]) {
    const sole = new THREE.ExtrudeGeometry(foot, { depth: 0.022, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 3, curveSegments: 6 })
    M(sole, rotX(-Math.PI / 2))
    M(sole, scale(side, 1, 1))
    M(sole, move(side * 0.062, 0.004, 0))
    // Quai ngang: vòm vắt qua bề ngang đế, bản rộng dọc chân, dày mỏng.
    const strap = new THREE.TorusGeometry(0.046, 0.006, 10, 40, Math.PI)
    M(strap, scale(1, 0.8, 3.6))
    M(strap, move(side * 0.062, 0.03, 0.04))
    parts.push({ name: `sandal_sole_${side < 0 ? 'l' : 'r'}`, geometry: sole, color: '#d9c7a7' })
    parts.push({ name: `sandal_strap_${side < 0 ? 'l' : 'r'}`, geometry: strap, color: '#1f2937' })
  }
  return grounded(parts)
}

// ---------------------------------------------------------------------------
// Ví gập đôi: thân bo góc + đường gập + nắp khuy.
// ---------------------------------------------------------------------------
function wallet() {
  const w = 0.115
  const h = 0.09
  const r = 0.008
  const s = new THREE.Shape()
  s.moveTo(-w / 2 + r, -h / 2)
  s.lineTo(w / 2 - r, -h / 2)
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r)
  s.lineTo(w / 2, h / 2 - r)
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2)
  s.lineTo(-w / 2 + r, h / 2)
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r)
  s.lineTo(-w / 2, -h / 2 + r)
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2)
  const body = new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 4, curveSegments: 6 })
  M(body, rotX(-Math.PI / 2))
  const seam = new THREE.BoxGeometry(w - 0.012, 0.0008, 0.0012)
  M(seam, move(0, 0.0196, h / 2 - 0.006))
  const seam2 = seam.clone()
  M(seam2, move(0, 0, -(h - 0.012)))
  return grounded([
    { name: 'wallet_body', geometry: body, color: '#6b3f22', rough: 0.6 },
    { name: 'wallet_stitch', geometry: mergeGeometries([seam.toNonIndexed(), seam2.toNonIndexed()]), color: '#d8b98a' },
  ])
}

// ---------------------------------------------------------------------------
// Thắt lưng cuộn tròn: 4 vòng da đồng tâm + khoá kim loại ở mép ngoài.
// ---------------------------------------------------------------------------
function belt() {
  const width = 0.035
  const rings = []
  for (let i = 0; i < 4; i++) {
    const r = 0.03 + i * 0.0085
    const ring = new THREE.CylinderGeometry(r, r, width, 72, 1, true)
    rings.push(ring.toNonIndexed())
    const inner = new THREE.CylinderGeometry(r - 0.003, r - 0.003, width, 72, 1, true)
    rings.push(inner.toNonIndexed())
    const lip = new THREE.RingGeometry(r - 0.003, r, 72)
    const top = lip.clone()
    M(top, rotX(-Math.PI / 2))
    M(top, move(0, width / 2, 0))
    M(lip, rotX(Math.PI / 2))
    M(lip, move(0, -width / 2, 0))
    rings.push(top.toNonIndexed(), lip.toNonIndexed())
  }
  const leather = mergeGeometries(rings)
  M(leather, move(0, width / 2, 0))
  const buckle = new THREE.TorusGeometry(0.024, 0.0032, 10, 4)
  M(buckle, rotZ(Math.PI / 4))
  M(buckle, scale(1.2, 1, 1))
  M(buckle, rotY(Math.PI / 2))
  M(buckle, move(0.0605, width / 2, 0))
  const prong = new THREE.CylinderGeometry(0.0015, 0.0015, 0.03, 8)
  M(prong, rotZ(Math.PI / 2))
  M(prong, rotY(Math.PI / 2))
  M(prong, move(0.0605, width / 2, 0))
  return grounded([
    { name: 'belt_leather', geometry: leather, color: '#3b2416', rough: 0.55 },
    { name: 'belt_buckle', geometry: mergeGeometries([buckle.toNonIndexed(), prong.toNonIndexed()]), color: '#c0c4c8', metal: 1, rough: 0.3 },
  ])
}

// ---------------------------------------------------------------------------
// Khăn gấp: các lớp vải mỏng xếp chồng, mép gập bo tròn, lệch nhẹ như vải thật.
// ---------------------------------------------------------------------------
function scarf() {
  const w = 0.2
  const d = 0.14
  const t = 0.005
  const layers = []
  for (let i = 0; i < 5; i++) {
    const g = new THREE.BoxGeometry(w - i * 0.004, t, d, 24, 1, 16)
    const p = g.attributes.position
    for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + 0.0012 * Math.sin(p.getX(k) * 60 + i) * Math.cos(p.getZ(k) * 40))
    M(g, rotY((i % 2 ? 1 : -1) * 0.015))
    M(g, move(i * 0.0015, t / 2 + i * t, 0))
    layers.push(g.toNonIndexed())
  }
  const folds = []
  for (let i = 0; i < 4; i += 2) {
    const f = new THREE.CylinderGeometry(t, t, d, 16, 1, true, 0, Math.PI)
    M(f, rotX(Math.PI / 2))
    M(f, move(w / 2 - i * 0.002, t + i * t, 0))
    folds.push(f.toNonIndexed())
  }
  return grounded([
    { name: 'scarf_layers', geometry: mergeGeometries(layers), color: '#b4536a' },
    { name: 'scarf_folds', geometry: mergeGeometries(folds), color: '#a64b61' },
  ])
}

// ---------------------------------------------------------------------------
// Tất cuộn: 2 đôi cuộn tròn nằm cạnh nhau, viền cổ tất khác màu.
// ---------------------------------------------------------------------------
function socks() {
  const parts = []
  for (const [i, color] of [
    [0, '#9ca3af'],
    [1, '#e5e7eb'],
  ]) {
    const roll = new THREE.CapsuleGeometry(0.026, 0.05, 8, 32)
    M(roll, rotZ(Math.PI / 2))
    M(roll, scale(1, 0.85, 1))
    M(roll, move(0, 0.022, (i - 0.5) * 0.058))
    const cuff = new THREE.CylinderGeometry(0.0265, 0.0265, 0.014, 32, 1, true)
    M(cuff, rotZ(Math.PI / 2))
    M(cuff, scale(1, 0.85, 1))
    M(cuff, move(0.03, 0.022, (i - 0.5) * 0.058))
    parts.push({ name: `sock_roll_${String(i)}`, geometry: roll, color })
    parts.push({ name: `sock_cuff_${String(i)}`, geometry: cuff, color: '#374151' })
  }
  return grounded(parts)
}

mkdirSync(OUT, { recursive: true })
const MODELS = { 'beanie.glb': beanie, 'cap.glb': cap, 'bucket_hat.glb': bucketHat, 'sandals.glb': sandals, 'wallet.glb': wallet, 'belt.glb': belt, 'scarf.glb': scarf, 'socks.glb': socks }
for (const [file, build] of Object.entries(MODELS)) {
  const { parts, size } = build()
  writeGlb(file, parts)
  console.log(`${file.padEnd(16)} ${size.join(' × ')} mm`)
}
