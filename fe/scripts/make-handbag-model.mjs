/**
 * Dựng lại model 3D túi xách (handbag.glb) kèm clip hoạt ảnh `PackBag` (7,5 s) hoàn toàn bằng code
 * (three.js + PNG nhúng tự tạo bằng node:zlib), không dùng asset ngoài.
 *
 * Chạy (từ gốc repo):  node fe/scripts/make-handbag-model.mjs
 *
 * Quy ước như các model đóng gói khác:
 * - Đơn vị mét, trục Y hướng lên, đáy vật ở y = 0, mặt trước hướng +Z.
 * - Texture có nền sáng gần trắng để khi nhân `baseColorFactor` (và bảng màu minh hoạ ở
 *   `fe/src/components/packing/scene/flat-style.ts`) không bị sẫm màu.
 * - Bố trí túi và dustbag gọn cạnh nhau để `prepBox` nhỏ → túi hiện to, rõ nét trong bước chuẩn bị.
 * - Túi chống bụi (dustbag) may ôm dáng túi hơn để kiện hàng trông đầy đặn khi xếp vào thùng.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const OUT_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models', 'handbag.glb')

// ---------------------------------------------------------------------------
// Kích thước chuẩn (m) — dáng túi tote / satchel cứng cáp, sang, tỉ lệ lớn đẹp
// ---------------------------------------------------------------------------
const BAG_W_BOT = 0.340
const BAG_W_TOP = 0.300
const BAG_D_BOT = 0.150
const BAG_D_TOP = 0.106
const FOOT_H = 0.008
const BASE_H = 0.015
const BAG_H = 0.256 // chiều cao thân túi kể từ y = 0 (gồm chân đế đồng)
const BODY_Y0 = FOOT_H
const BODY_Y1 = BAG_H

const BAG_X0 = -0.205
const DUST_X = 0.215

const DUST_W_BOT = 0.394
const DUST_W_TOP = 0.390
const DUST_D_BOT = 0.230
const DUST_D_TOP = 0.222
const DUST_H = 0.372
const DUST_CINCH_Y = 0.312

const HANDLE_X = 0.088
const HANDLE_Z = 0.056
const HANDLE_Y = BODY_Y1 - 0.008

const FLAP_Z = -BAG_D_TOP / 2
const FLAP_Y = BODY_Y1 + 0.001
const FLAP_W_TOP = 0.256
const FLAP_W_BOT = 0.218
const FLAP_DEPTH = BAG_D_TOP + 0.008
const FLAP_DROP = 0.120
const PLATE_LOCAL_Y = -FLAP_DROP + 0.022
const PLATE_LOCAL_Z = FLAP_DEPTH + 0.016

// ---------------------------------------------------------------------------
// Bộ mã hoá PNG tối giản (không phụ thuộc thư viện ngoài)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    t[i] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const tag = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0)
  return Buffer.concat([len, tag, data, crc])
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1)
    raw[rowStart] = 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

// ---------------------------------------------------------------------------
// Nhiễu xác định + sinh texture hạt da mịn, vải linen dustbag, giấy nhăn
// ---------------------------------------------------------------------------
function hash2(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0
  h = ((h ^ (h >>> 13)) * 1274126177) | 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function valueNoise(x, y, seed = 0) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const a = hash2(xi, yi, seed)
  const b = hash2(xi + 1, yi, seed)
  const c = hash2(xi, yi + 1, seed)
  const d = hash2(xi + 1, yi + 1, seed)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

/** Texture hạt da sần mịn (pebbled leather), nền trung tính sáng để nhân màu giữ đúng tông ấm. */
function makeLeatherTexture(size = 256) {
  const rgba = Buffer.alloc(size * size * 4)
  const cells = 38
  const pts = []
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      pts.push([cx + 0.16 + 0.68 * hash2(cx, cy, 11), cy + 0.16 + 0.68 * hash2(cx, cy, 29)])
    }
  }
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells
    const cy = Math.floor(gy)
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells
      const cx = Math.floor(gx)
      let d1 = 9
      let d2 = 9
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (cx + ox + cells) % cells
          const ny = (cy + oy + cells) % cells
          const [px, py] = pts[ny * cells + nx]
          const dx = px + Math.floor((cx + ox) / cells) * cells - gx
          const dy = py + Math.floor((cy + oy) / cells) * cells - gy
          const d = Math.hypot(dx, dy)
          if (d < d1) {
            d2 = d1
            d1 = d
          } else if (d < d2) {
            d2 = d
          }
        }
      }
      const ridge = clamp01((d2 - d1) * 2.1)
      const pebble = 0.89 + 0.11 * Math.sqrt(ridge)
      const fine = 0.97 + 0.03 * valueNoise(x * 0.22, y * 0.22, 7)
      const macro = 0.97 + 0.03 * valueNoise(x * 0.04, y * 0.04, 3)
      const shade = clamp01(pebble * fine * macro)
      const i = (y * size + x) * 4
      rgba[i] = Math.round(255 * shade)
      rgba[i + 1] = Math.round(255 * clamp01(shade * 0.988))
      rgba[i + 2] = Math.round(255 * clamp01(shade * 0.972))
      rgba[i + 3] = 255
    }
  }
  return encodePng(size, size, rgba)
}

/** Texture vải linen kem của dustbag + biểu tượng huy hiệu hình hộp OptiPack in chính giữa mặt trước. */
function makeDustbagTexture(size = 512) {
  const rgba = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    const v = y / size // 0 = đỉnh, 1 = đáy
    for (let x = 0; x < size; x++) {
      const u = x / size
      const warp = Math.sin(x * 1.65) * 0.5 + 0.5
      const weft = Math.sin(y * 1.65) * 0.5 + 0.5
      const weave = 0.945 + 0.038 * ((x + y) % 2 === 0 ? warp : weft) + 0.018 * hash2(x, y, 5)
      const fold = 0.962 + 0.038 * Math.cos(u * Math.PI * 16)
      const seamTop = Math.abs(v - 0.186) < 0.009 ? 0.85 : Math.abs(v - 0.150) < 0.005 ? 0.90 : 1.0
      const seamBot = v > 0.955 ? 0.90 : 1.0
      let r = weave * fold * seamTop * seamBot
      let g = r * 0.992
      let b = r * 0.975

      // Huy hiệu boutique tối giản ở chính diện mặt trước (u = 0.5, v = 0.55)
      // Bù tỉ lệ chu vi / chiều cao (~3.35) để hình thoi & hộp OptiPack vuông vắn, không bị kéo ngang!
      const du = (u - 0.5) * 6.7
      const dv = (v - 0.55) * 2.0
      const manhattan = Math.abs(du) + Math.abs(dv)
      const outerDiamond = Math.abs(manhattan - 0.36) < 0.018
      const innerDiamond = Math.abs(manhattan - 0.295) < 0.009
      // Biểu tượng hộp lập phương tối giản (OptiPack) chính giữa hình thoi
      const ax = Math.abs(du)
      const cubeOutline =
        (Math.abs(ax * 0.85 + Math.abs(dv - 0.02)) < 0.014 && ax < 0.13) ||
        (Math.abs(ax - 0.115) < 0.013 && dv >= -0.075 && dv <= 0.065) ||
        (Math.abs(du) < 0.012 && dv >= -0.005 && dv <= 0.13) ||
        (Math.abs(ax - (dv + 0.075) * 0.88) < 0.013 && ax < 0.12 && dv >= -0.08 && dv <= 0.02) ||
        (Math.abs(ax - (0.065 - dv) * 0.88) < 0.013 && ax < 0.12 && dv >= -0.08 && dv <= 0.04) ||
        (Math.abs(ax - (0.13 - dv) * 0.90) < 0.013 && ax < 0.12 && dv >= 0.01 && dv <= 0.135)
      const rule = Math.abs(dv - 0.44) < 0.009 && ax < 0.28
      const dot = Math.hypot(ax - 0.32, dv - 0.44) < 0.018
      const frame = Math.abs(Math.max(ax * 0.72, Math.abs(dv) * 0.92) - 0.48) < 0.009
      if (outerDiamond || innerDiamond || cubeOutline || rule || dot || frame) {
        const ink = outerDiamond || cubeOutline ? 0.56 : 0.70
        r *= ink * 1.03
        g *= ink * 0.90
        b *= ink * 0.73
      }

      const i = (y * size + x) * 4
      rgba[i] = Math.round(255 * clamp01(r))
      rgba[i + 1] = Math.round(255 * clamp01(g))
      rgba[i + 2] = Math.round(255 * clamp01(b))
      rgba[i + 3] = 255
    }
  }
  return encodePng(size, size, rgba)
}

/** Texture giấy nhăn lót túi (stuffing paper). */
function makeTissueTexture(size = 128) {
  const rgba = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n1 = Math.abs(valueNoise(x * 0.08, y * 0.08, 13) - 0.5) * 2
      const n2 = Math.abs(valueNoise(x * 0.22, y * 0.22, 41) - 0.5) * 2
      const crease = clamp01(0.87 + 0.13 * (0.65 * n1 + 0.35 * n2))
      const i = (y * size + x) * 4
      rgba[i] = Math.round(255 * crease)
      rgba[i + 1] = Math.round(255 * crease)
      rgba[i + 2] = Math.round(255 * clamp01(crease * 0.985))
      rgba[i + 3] = 255
    }
  }
  return encodePng(size, size, rgba)
}

// ---------------------------------------------------------------------------
// Hàm tiện ích hình học & UV đồng nhất theo tỉ lệ thật (mét)
// ---------------------------------------------------------------------------
const LEATHER_TILE_M = 0.18 // 1 ô texture hạt da phủ ~18 cm để hạt mịn đều trên mọi chi tiết

function applyBoxWorldUV(g, tile = LEATHER_TILE_M) {
  g.computeVertexNormals()
  const pos = g.attributes.position
  const nor = g.attributes.normal
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const ax = Math.abs(nor.getX(i))
    const ay = Math.abs(nor.getY(i))
    const az = Math.abs(nor.getZ(i))
    if (az >= ax && az >= ay) {
      uv[i * 2] = x / tile
      uv[i * 2 + 1] = y / tile
    } else if (ax >= ay) {
      uv[i * 2] = z / tile
      uv[i * 2 + 1] = y / tile
    } else {
      uv[i * 2] = x / tile
      uv[i * 2 + 1] = z / tile
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

function ensureNonIndexedUV(g, boxUv = false) {
  const out = g.index ? g.toNonIndexed() : g.clone()
  out.computeVertexNormals()
  if (boxUv || !out.attributes.uv) {
    applyBoxWorldUV(out)
  }
  return out
}

function merge(list, { boxUv = false, weld = false } = {}) {
  const norm = list.map((g) => ensureNonIndexedUV(g, boxUv))
  const merged = mergeGeometries(norm, false)
  if (!merged) throw new Error('mergeGeometries failed')
  if (weld) {
    const welded = mergeVertices(merged, 1e-4)
    welded.computeVertexNormals()
    return welded
  }
  return merged
}

/** Tạo lưới từ hàm (u, v) -> [x, y, z] kèm UV sạch. */
function makeGrid(cols, rows, pointFn, { wrapU = false, flipWinding = false } = {}) {
  const pos = []
  const uvs = []
  const idx = []
  const stride = cols + 1
  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const p = pointFn(wrapU && i === cols ? 0 : u, v)
      pos.push(p[0], p[1], p[2])
      uvs.push(u, v)
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * stride + i
      const b = a + 1
      const c = a + stride
      const d = c + 1
      if (flipWinding) idx.push(a, b, c, b, d, c)
      else idx.push(a, c, b, b, c, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function roundedRectPoint(angle, halfW, halfD, n = 4.6) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const sgn = (x) => (x < 0 ? -1 : 1)
  return [
    sgn(c) * Math.pow(Math.abs(c), 2 / n) * halfW,
    sgn(s) * Math.pow(Math.abs(s), 2 / n) * halfD,
  ]
}

function bagHalfWidth(t) {
  const swell = Math.sin(t * Math.PI) * 0.008
  return THREE.MathUtils.lerp(BAG_W_BOT / 2, BAG_W_TOP / 2, Math.pow(t, 0.92)) + swell
}

function bagHalfDepth(t) {
  const belly = Math.sin(t * Math.PI) * 0.011
  return THREE.MathUtils.lerp(BAG_D_BOT / 2, BAG_D_TOP / 2, Math.pow(t, 1.05)) + belly
}

/** Mặt cắt ngoài chuẩn tại cao độ t ∈ [0, 1] và góc theta ∈ [0, 2π]. */
function bagOuterCross(theta, t, inset = 0) {
  const hw = bagHalfWidth(t) - inset
  const hd = bagHalfDepth(t) - inset
  const exp = THREE.MathUtils.lerp(5.2, 4.0, Math.abs(t - 0.5) * 1.4)
  let [x, z] = roundedRectPoint(theta, hw, hd, exp)
  const sideMask = Math.pow(Math.abs(Math.cos(theta)), 4.0)
  const pinch = sideMask * Math.sin(t * Math.PI) * 0.008
  x *= 1 - pinch / Math.max(0.05, hw)
  const y = THREE.MathUtils.lerp(BODY_Y0, BODY_Y1, t)
  return [x, y, z]
}

/** Độ sâu z chính xác trên mặt trước/sau của thân túi tại (x, t) để chỉ may & phụ kiện áp khít 100%! */
function bagFaceZ(x, t) {
  const hw = bagHalfWidth(t)
  const hd = bagHalfDepth(t)
  const exp = THREE.MathUtils.lerp(5.2, 4.0, Math.abs(t - 0.5) * 1.4)
  const r = clamp01(Math.abs(x) / Math.max(0.01, hw))
  return hd * Math.pow(Math.max(0, 1 - Math.pow(r, exp)), 1 / exp)
}

/** Tạo chuỗi mũi chỉ nổi 3D gọn nhẹ (hộp mảnh bo góc thay vì cylinder nhiều cạnh). */
function makeStitchLine(curve, { count = 36, thick = 0.0017, dashLen = 0.0040 } = {}) {
  const parts = []
  const unit = new THREE.BoxGeometry(thick, dashLen, thick)
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1)
    const p = curve.getPoint(t)
    const tan = curve.getTangent(t).normalize()
    q.setFromUnitVectors(up, tan)
    const g = unit.clone()
    g.applyQuaternion(q)
    g.translate(p.x, p.y, p.z)
    parts.push(g)
  }
  unit.dispose()
  return merge(parts)
}

function roundedPlate(w, h, thickness, radius = 0.012, bevel = 0.0022, curveSegs = 8) {
  const shape = new THREE.Shape()
  const hw = w / 2
  const hh = h / 2
  const r = Math.min(radius, hw * 0.8, hh * 0.8)
  shape.moveTo(-hw + r, -hh)
  shape.lineTo(hw - r, -hh)
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r)
  shape.lineTo(hw, hh - r)
  shape.quadraticCurveTo(hw, hh, hw - r, hh)
  shape.lineTo(-hw + r, hh)
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r)
  shape.lineTo(-hw, -hh + r)
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh)
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.0005, thickness - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: curveSegs,
  })
  g.translate(0, 0, -(thickness - bevel * 2) / 2)
  return applyBoxWorldUV(g)
}

function makeCap(t, inset = 0, flip = false) {
  const cols = 40
  const pos = []
  const uvs = []
  const idx = []
  const y = THREE.MathUtils.lerp(BODY_Y0, BODY_Y1, t)
  pos.push(0, y, 0)
  uvs.push(0, 0)
  for (let i = 0; i <= cols; i++) {
    const theta = (i / cols) * Math.PI * 2
    const [x, py, z] = bagOuterCross(theta, t, inset)
    pos.push(x, py, z)
    uvs.push(x / LEATHER_TILE_M, z / LEATHER_TILE_M)
  }
  for (let i = 1; i <= cols; i++) {
    if (flip) idx.push(0, i + 1, i)
    else idx.push(0, i, i + 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Tạo một quai xách da cuộn tròn (rolled top handle) có khoen vàng & đai nối. */
function buildHandle(zSign) {
  const leatherParts = []
  const darkParts = []
  const stitchParts = []
  const hardwareParts = []

  const riseY = 0.128
  // Hơi nghiêng ra ngoài một chút (zSign * 0.010) để khi gập xuống không chạm vào khoá xoay / nắp
  const archPts = [
    new THREE.Vector3(-HANDLE_X, 0.0, 0),
    new THREE.Vector3(-HANDLE_X * 0.96, riseY * 0.44, zSign * 0.006),
    new THREE.Vector3(-HANDLE_X * 0.68, riseY * 0.88, zSign * 0.009),
    new THREE.Vector3(0, riseY, zSign * 0.010),
    new THREE.Vector3(HANDLE_X * 0.68, riseY * 0.88, zSign * 0.009),
    new THREE.Vector3(HANDLE_X * 0.96, riseY * 0.44, zSign * 0.006),
    new THREE.Vector3(HANDLE_X, 0.0, 0),
  ]
  const curve = new THREE.CatmullRomCurve3(archPts)
  const tube = new THREE.TubeGeometry(curve, 32, 0.0098, 10, false)
  applyBoxWorldUV(tube)
  leatherParts.push(tube)

  // Dải sơn cạnh chạy dọc mép trong quai
  const innerCurve = new THREE.CatmullRomCurve3(
    archPts.map((pt, i) => new THREE.Vector3(pt.x * (i === 0 || i === archPts.length - 1 ? 1 : 0.97), pt.y - 0.0085, pt.z)),
  )
  darkParts.push(new THREE.TubeGeometry(innerCurve, 24, 0.0026, 5, false))

  // Đường chỉ khâu đôi tinh tế trên vùng nắm tay ở đỉnh
  const gripPts = []
  for (let i = 0; i <= 10; i++) {
    const u = 0.32 + (i / 10) * 0.36
    const pt = curve.getPoint(u)
    pt.y -= 0.0092
    pt.z += zSign * 0.004
    gripPts.push(pt)
  }
  stitchParts.push(makeStitchLine(new THREE.CatmullRomCurve3(gripPts), { count: 12, thick: 0.0014, dashLen: 0.0036 }))

  // Đai ôm da + khoen kim loại vàng ở hai đầu chân quai
  for (const sgn of [-1, 1]) {
    const x = sgn * HANDLE_X
    const collar = new THREE.CylinderGeometry(0.0124, 0.0118, 0.016, 12)
    collar.translate(x, 0.015, 0)
    darkParts.push(collar)

    const ferrule = new THREE.TorusGeometry(0.0122, 0.0028, 7, 14)
    ferrule.rotateX(Math.PI / 2)
    ferrule.translate(x, 0.0235, 0)
    hardwareParts.push(ferrule)

    const ring = new THREE.TorusGeometry(0.0125, 0.003, 7, 14)
    ring.translate(x, 0.0, 0)
    hardwareParts.push(ring)
  }

  return [
    { name: 'bag_leather', geo: merge(leatherParts, { boxUv: true, weld: true }) },
    { name: 'bag_edge_paint', geo: merge(darkParts, { weld: true }) },
    { name: 'bag_stitch', geo: merge(stitchParts, { weld: true }) },
    { name: 'bag_hardware', geo: merge(hardwareParts, { weld: true }) },
  ]
}

// ---------------------------------------------------------------------------
// Dựng thân túi, nắp gập, giấy lót, dustbag
// ---------------------------------------------------------------------------
function buildBagBodyPrims() {
  const leather = []
  const trim = []
  const dark = []
  const lining = []
  const hardware = []
  const hardwareDark = []
  const stitch = []
  const edgePaint = []

  // 1. Vỏ thân túi chính + UV hạt da đều theo mét
  const shell = makeGrid(
    52,
    18,
    (u, v) => bagOuterCross(u * Math.PI * 2 + Math.PI / 2, v, 0),
    { wrapU: true, flipWinding: true },
  )
  applyBoxWorldUV(shell)
  leather.push(shell)
  dark.push(makeCap(0.0, 0.002, true))

  // 2. Vành lót da lộn ấm áp bên trong (thấy rõ khi mở nắp!)
  const wallT = 0.006
  const innerWall = makeGrid(
    40,
    8,
    (u, v) => bagOuterCross(u * Math.PI * 2 + Math.PI / 2, THREE.MathUtils.lerp(0.14, 0.995, v), wallT),
    { wrapU: true, flipWinding: false },
  )
  lining.push(innerWall)
  lining.push(makeCap(0.14, wallT, false))

  // Viền mép trên sơn cạnh sắc sảo (collar rim)
  const rimPts = []
  for (let i = 0; i <= 52; i++) {
    const theta = (i / 52) * Math.PI * 2
    const [x, y, z] = bagOuterCross(theta, 1.0, wallT * 0.45)
    rimPts.push(new THREE.Vector3(x, y + 0.001, z))
  }
  edgePaint.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 52, 0.0046, 6, true))

  // 3. Đế da tăng cường bo góc ở đáy túi
  const basePlate = roundedPlate(BAG_W_BOT + 0.006, BAG_D_BOT + 0.006, BASE_H, 0.026, 0.003)
  basePlate.rotateX(Math.PI / 2)
  basePlate.translate(0, BODY_Y0 + BASE_H / 2 - 0.001, 0)
  dark.push(basePlate)

  // 4. Bốn chân đế đinh tán đồng (brass purse feet) nâng đáy túi chạm đúng y = 0
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const fx = sx * (BAG_W_BOT * 0.36)
      const fz = sz * (BAG_D_BOT * 0.33)
      const foot = new THREE.CylinderGeometry(0.0072, 0.0094, FOOT_H, 12)
      foot.translate(fx, FOOT_H / 2, fz)
      hardware.push(foot)
      const washer = new THREE.CylinderGeometry(0.0114, 0.0114, 0.0022, 12)
      washer.translate(fx, FOOT_H - 0.0005, fz)
      hardwareDark.push(washer)
    }
  }

  // 5. Viền ống nổi (piping) + chỉ khâu đôi áp KHÍT 100% lên bề mặt cong trước/sau!
  for (const zSign of [1, -1]) {
    const facePts = []
    const tLow = 0.085
    const tHigh = 0.915
    const xInset = 0.022
    const zPush = 0.0014
    const ptOnFace = (x, t) => new THREE.Vector3(x, THREE.MathUtils.lerp(BODY_Y0, BODY_Y1, t), zSign * (bagFaceZ(x, t) + zPush))

    // Đáy
    for (let i = 0; i <= 8; i++) {
      const hw = bagHalfWidth(tLow) - xInset
      facePts.push(ptOnFace(THREE.MathUtils.lerp(-hw, hw, i / 8), tLow))
    }
    // Cạnh phải đi lên
    for (let i = 1; i <= 8; i++) {
      const t = THREE.MathUtils.lerp(tLow, tHigh, i / 8)
      facePts.push(ptOnFace(bagHalfWidth(t) - xInset, t))
    }
    // Đỉnh (mặt trước không cần chỉ ở trên vì bị nắp che nhưng giữ gọn hai mép)
    for (let i = 1; i <= 8; i++) {
      const hw = bagHalfWidth(tHigh) - xInset
      facePts.push(ptOnFace(THREE.MathUtils.lerp(hw, -hw, i / 8), tHigh))
    }
    // Cạnh trái đi xuống
    for (let i = 1; i < 8; i++) {
      const t = THREE.MathUtils.lerp(tHigh, tLow, i / 8)
      facePts.push(ptOnFace(-(bagHalfWidth(t) - xInset), t))
    }
    const faceCurve = new THREE.CatmullRomCurve3(facePts, true, 'catmullrom', 0.2)
    stitch.push(makeStitchLine(faceCurve, { count: 72, thick: 0.0016, dashLen: 0.0040 }))

    // Đường viền ống da nổi chạy ĐÚNG trên 4 gờ bo góc thân túi (dùng chính bagOuterCross!)
    for (const cornerTheta of [
      zSign > 0 ? Math.PI * 0.145 : -Math.PI * 0.145,
      zSign > 0 ? Math.PI * 0.855 : -Math.PI * 0.855,
    ]) {
      const pPts = []
      for (let i = 0; i <= 16; i++) {
        const t = THREE.MathUtils.lerp(0.055, 0.97, i / 16)
        const [x, y, z] = bagOuterCross(cornerTheta, t, -0.0008)
        pPts.push(new THREE.Vector3(x, y, z))
      }
      edgePaint.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pPts), 16, 0.0028, 5, false))
    }
  }

  // 6. Đai da siết hông (side cinch straps) + khoá vàng + khoen D gắn dây đeo chéo
  const strapT = 0.72
  const strapY = THREE.MathUtils.lerp(BODY_Y0, BODY_Y1, strapT)
  const strapHW = bagHalfWidth(strapT)
  const strapHD = bagHalfDepth(strapT)
  for (const sgn of [-1, 1]) {
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sgn * (strapHW * 0.80), strapY, strapHD * 0.84),
      new THREE.Vector3(sgn * (strapHW * 0.96), strapY, strapHD * 0.42),
      new THREE.Vector3(sgn * (strapHW - 0.002), strapY, 0),
      new THREE.Vector3(sgn * (strapHW * 0.96), strapY, -strapHD * 0.42),
      new THREE.Vector3(sgn * (strapHW * 0.80), strapY, -strapHD * 0.84),
    ])
    const sGeo = new THREE.TubeGeometry(strapCurve, 14, 0.0048, 5, false)
    sGeo.scale(1, 1.5, 1)
    sGeo.translate(0, strapY * (1 - 1.5), 0)
    trim.push(applyBoxWorldUV(sGeo))

    const buckle = new THREE.TorusGeometry(0.0105, 0.0024, 6, 4)
    buckle.rotateY(Math.PI / 2)
    buckle.rotateX(Math.PI / 4)
    buckle.scale(1, 0.82, 1.12)
    buckle.translate(sgn * (strapHW - 0.001), strapY, 0)
    hardware.push(buckle)

    const tab = roundedPlate(0.018, 0.032, 0.007, 0.007, 0.0014)
    tab.rotateY(Math.PI / 2)
    tab.translate(sgn * (bagHalfWidth(0.92) + 0.001), BODY_Y1 - 0.016, 0)
    trim.push(tab)

    const dRing = new THREE.TorusGeometry(0.0112, 0.0026, 7, 14)
    dRing.rotateY(Math.PI / 2)
    dRing.translate(sgn * (bagHalfWidth(0.96) + 0.007), BODY_Y1 - 0.001, 0)
    hardware.push(dRing)
  }

  // 7. Ngăn phụ trượt sau lưng (back slip pocket) — cùng cỡ vân da với thân túi!
  const pktW = BAG_W_TOP * 0.72
  const pktH = 0.130
  const pktY = BODY_Y0 + 0.088
  const pktT = THREE.MathUtils.inverseLerp(BODY_Y0, BODY_Y1, pktY)
  const pktZ = -(bagHalfDepth(pktT) + 0.0022)
  const pocket = roundedPlate(pktW, pktH, 0.006, 0.013, 0.0014)
  pocket.translate(0, pktY, pktZ)
  trim.push(pocket)

  const lip = roundedPlate(pktW - 0.002, 0.006, 0.0076, 0.002, 0.001)
  lip.translate(0, pktY + pktH / 2 - 0.001, pktZ - 0.0006)
  edgePaint.push(lip)

  stitch.push(
    makeStitchLine(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-pktW / 2 + 0.009, pktY + pktH / 2 - 0.009, pktZ - 0.0042),
        new THREE.Vector3(pktW / 2 - 0.009, pktY + pktH / 2 - 0.009, pktZ - 0.0042),
      ]),
      { count: 28, thick: 0.0015, dashLen: 0.0036 },
    ),
  )

  // 8. Bốn tai gắn quai (leaf-shaped chapes) + đinh tán đồng áp khít mặt trước/sau
  for (const zSign of [1, -1]) {
    const tAnchor = 0.84
    const yA = THREE.MathUtils.lerp(BODY_Y0, BODY_Y1, tAnchor)
    for (const sgn of [-1, 1]) {
      const zA = zSign * (bagFaceZ(sgn * HANDLE_X, tAnchor) + 0.0012)
      const chape = roundedPlate(0.029, 0.056, 0.0075, 0.013, 0.0016)
      chape.translate(sgn * HANDLE_X, yA - 0.006, zA)
      trim.push(chape)

      const uPts = [
        new THREE.Vector3(sgn * HANDLE_X - 0.010, yA + 0.016, zA + zSign * 0.0044),
        new THREE.Vector3(sgn * HANDLE_X - 0.010, yA - 0.023, zA + zSign * 0.0044),
        new THREE.Vector3(sgn * HANDLE_X, yA - 0.029, zA + zSign * 0.0044),
        new THREE.Vector3(sgn * HANDLE_X + 0.010, yA - 0.023, zA + zSign * 0.0044),
        new THREE.Vector3(sgn * HANDLE_X + 0.010, yA + 0.016, zA + zSign * 0.0044),
      ]
      stitch.push(makeStitchLine(new THREE.CatmullRomCurve3(uPts), { count: 16, thick: 0.0014, dashLen: 0.0032 }))

      for (const ry of [0.006, -0.018]) {
        const rivet = new THREE.SphereGeometry(0.0038, 8, 6)
        rivet.scale(1, 1, 0.5)
        rivet.translate(sgn * HANDLE_X, yA + ry, zA + zSign * 0.0042)
        hardware.push(rivet)
      }
      const bridge = new THREE.CylinderGeometry(0.0042, 0.0042, 0.022, 8)
      bridge.rotateZ(Math.PI / 2)
      bridge.translate(sgn * HANDLE_X, HANDLE_Y, zSign * HANDLE_Z * 0.96)
      hardware.push(bridge)
    }
  }

  // 9. Chốt khoá xoay mạ vàng gắn ĐÚNG TÂM mặt ổ khoá trên nắp gập!
  const lockWorldY = FLAP_Y + PLATE_LOCAL_Y
  const lockWorldZ = FLAP_Z + PLATE_LOCAL_Z
  const lockBaseZ = bagFaceZ(0, THREE.MathUtils.inverseLerp(BODY_Y0, BODY_Y1, lockWorldY))
  const postBase = roundedPlate(0.032, 0.018, 0.005, 0.005, 0.001)
  postBase.translate(0, lockWorldY, lockBaseZ + 0.003)
  hardwareDark.push(postBase)
  const post = new THREE.CylinderGeometry(0.0052, 0.0052, Math.max(0.014, lockWorldZ - lockBaseZ + 0.004), 10)
  post.rotateX(Math.PI / 2)
  post.translate(0, lockWorldY, (lockBaseZ + lockWorldZ) / 2 + 0.002)
  hardware.push(post)
  // Thanh gài xoay chữ T nằm ngang, nổi hẳn phía trước mặt ổ khoá của nắp
  const bar = roundedPlate(0.024, 0.0072, 0.0056, 0.0032, 0.0012)
  bar.translate(0, lockWorldY, lockWorldZ + 0.0062)
  hardware.push(bar)

  // 10. Thẻ da treo (luggage fob / clochette) gắn liền mạch vào khoen trước phải
  const fobX = HANDLE_X + 0.022
  const fobY = BODY_Y1 - 0.068
  const fobZ = HANDLE_Z + 0.010
  const fobStrap = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(HANDLE_X + 0.008, HANDLE_Y, HANDLE_Z - 0.002),
      new THREE.Vector3(fobX, HANDLE_Y - 0.018, fobZ - 0.002),
      new THREE.Vector3(fobX, fobY + 0.022, fobZ),
    ]),
    8,
    0.0024,
    5,
    false,
  )
  dark.push(fobStrap)
  const fobShape = roundedPlate(0.028, 0.044, 0.0055, 0.012, 0.0014)
  fobShape.rotateY(0.12)
  fobShape.translate(fobX, fobY, fobZ)
  dark.push(fobShape)
  const fobDot = new THREE.CylinderGeometry(0.005, 0.005, 0.0072, 12)
  fobDot.rotateX(Math.PI / 2)
  fobDot.rotateY(0.12)
  fobDot.translate(fobX, fobY - 0.005, fobZ)
  hardware.push(fobDot)

  return [
    { name: 'bag_leather', geo: merge(leather, { boxUv: true, weld: true }) },
    { name: 'bag_leather_trim', geo: merge(trim, { boxUv: true, weld: true }) },
    { name: 'bag_leather_dark', geo: merge(dark, { boxUv: true, weld: true }) },
    { name: 'bag_lining', geo: merge(lining, { weld: true }) },
    { name: 'bag_hardware', geo: merge(hardware, { weld: true }) },
    { name: 'bag_hardware_dark', geo: merge(hardwareDark, { weld: true }) },
    { name: 'bag_stitch', geo: merge(stitch, { weld: true }) },
    { name: 'bag_edge_paint', geo: merge(edgePaint, { weld: true }) },
  ]
}

/**
 * Nắp gập mặt trước (`bag_flap`) kín cạnh, sắc sảo, gốc cục bộ nằm đúng bản lề mép sau trên đỉnh túi.
 */
function buildFlapPrims() {
  const cols = 22
  const rows = 16
  const thick = 0.009

  function flapPoint(u, v, offset) {
    const s = u * 2 - 1
    const arch = 0.006 * (1 - s * s)
    let x, y, z
    if (v <= 0.42) {
      const k = v / 0.42
      const halfW = THREE.MathUtils.lerp(FLAP_W_TOP / 2, (FLAP_W_TOP / 2) * 0.96, k)
      x = s * halfW
      z = THREE.MathUtils.lerp(0, FLAP_DEPTH, k)
      y = Math.sin(k * Math.PI) * 0.011 + offset
    } else {
      const k = (v - 0.42) / 0.58
      const halfW = THREE.MathUtils.lerp((FLAP_W_TOP / 2) * 0.96, FLAP_W_BOT / 2, Math.pow(k, 1.05))
      const tipRound = k > 0.7 ? Math.pow((k - 0.7) / 0.3, 2) * 0.028 : 0
      x = s * halfW * (1 - Math.abs(s) * tipRound)
      y = -k * FLAP_DROP + arch * (1 - k * 0.65) - (s * s) * 0.011 * Math.pow(k, 1.8)
      z = FLAP_DEPTH + Math.sin(k * Math.PI * 0.65) * 0.010 + offset
    }
    return [x, y, z]
  }

  const outer = applyBoxWorldUV(makeGrid(cols, rows, (u, v) => flapPoint(u, v, thick * 0.5), { flipWinding: false }))
  const inner = makeGrid(cols, rows, (u, v) => flapPoint(u, v, -thick * 0.5), { flipWinding: true })

  // Đóng kín dải cạnh 2 bên + mép dưới nắp (sơn cạnh sắc nét, không bị hở khe!)
  const walls = []
  const edgePts = []
  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    const [x, y, z] = flapPoint(0, v, 0)
    edgePts.push(new THREE.Vector3(x, y, z))
  }
  for (let i = 1; i <= cols; i++) {
    const u = i / cols
    const [x, y, z] = flapPoint(u, 1, 0)
    edgePts.push(new THREE.Vector3(x, y, z))
  }
  for (let j = rows - 1; j >= 0; j--) {
    const v = j / rows
    const [x, y, z] = flapPoint(1, v, 0)
    edgePts.push(new THREE.Vector3(x, y, z))
  }
  walls.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePts, false, 'catmullrom', 0.2), 48, thick * 0.52, 6, false))

  // Chỉ may cách mép 7mm ngay trên mặt ngoài nắp trước (v ∈ [0.44..0.98])
  const stPts = []
  for (let i = 0; i <= 6; i++) {
    const [x, y, z] = flapPoint(0.06, THREE.MathUtils.lerp(0.45, 0.94, i / 6), thick * 0.5 + 0.0012)
    stPts.push(new THREE.Vector3(x, y, z))
  }
  for (let i = 1; i <= 8; i++) {
    const [x, y, z] = flapPoint(THREE.MathUtils.lerp(0.06, 0.94, i / 8), 0.94, thick * 0.5 + 0.0012)
    stPts.push(new THREE.Vector3(x, y, z))
  }
  for (let i = 1; i <= 6; i++) {
    const [x, y, z] = flapPoint(0.94, THREE.MathUtils.lerp(0.94, 0.45, i / 6), thick * 0.5 + 0.0012)
    stPts.push(new THREE.Vector3(x, y, z))
  }
  const stGeo = makeStitchLine(new THREE.CatmullRomCurve3(stPts, false, 'catmullrom', 0.2), {
    count: 38,
    thick: 0.0014,
    dashLen: 0.0034,
  })

  // Mặt ổ khoá mạ vàng chữ nhật gắn ĐÚNG vị trí (0, PLATE_LOCAL_Y, PLATE_LOCAL_Z)
  const plate = roundedPlate(0.056, 0.036, 0.007, 0.007, 0.0018)
  plate.translate(0, PLATE_LOCAL_Y, PLATE_LOCAL_Z)

  const frameDark = roundedPlate(0.030, 0.013, 0.0085, 0.004, 0.0008)
  frameDark.translate(0, PLATE_LOCAL_Y, PLATE_LOCAL_Z + 0.0005)

  const rivets = []
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const r = new THREE.SphereGeometry(0.0028, 7, 5)
      r.scale(1, 1, 0.5)
      r.translate(sx * 0.021, PLATE_LOCAL_Y + sy * 0.011, PLATE_LOCAL_Z + 0.0038)
      rivets.push(r)
    }
  }

  return [
    { name: 'bag_leather_trim', geo: merge([outer], { boxUv: true, weld: true }) },
    { name: 'bag_lining', geo: merge([inner], { weld: true }) },
    { name: 'bag_edge_paint', geo: merge(walls, { weld: true }) },
    { name: 'bag_stitch', geo: merge([stGeo], { weld: true }) },
    { name: 'bag_hardware', geo: merge([plate, ...rivets], { weld: true }) },
    { name: 'bag_hardware_dark', geo: merge([frameDark], { weld: true }) },
  ]
}

/** Giấy lót nhăn (stuffing paper) tạo từ 3 khối giấy phồng gấp tay. */
function buildStuffingGeo() {
  const puffs = []
  const configs = [
    { pos: [-0.058, 0.004, 0.004], scale: [0.070, 0.062, 0.044], seed: 1 },
    { pos: [0.058, 0.002, -0.005], scale: [0.068, 0.060, 0.042], seed: 2 },
    { pos: [0.0, 0.020, 0.002], scale: [0.076, 0.068, 0.048], seed: 3 },
  ]
  for (const c of configs) {
    const g = new THREE.IcosahedronGeometry(1, 1)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const y = p.getY(i)
      const z = p.getZ(i)
      const crinkle =
        0.85 +
        0.20 * Math.sin(x * 5.2 + c.seed) * Math.cos(y * 4.8 - c.seed) +
        0.14 * Math.sin(z * 6.5 + x * 3.1)
      p.setXYZ(i, x * c.scale[0] * crinkle + c.pos[0], y * c.scale[1] * crinkle + c.pos[1], z * c.scale[2] * crinkle + c.pos[2])
    }
    g.computeVertexNormals()
    puffs.push(g)
  }
  return merge(puffs, { weld: true })
}

/**
 * Túi chống bụi (dustbag) may ôm dáng túi kèm morph target `cinch` để rút dây!
 */
function buildDustbagPrims() {
  const cols = 44
  const rows = 18

  function clothPoint(u, v, cinched) {
    // u = 0.5 → ang = +π/2 → chính diện +Z (huy hiệu logo nằm đúng mặt trước!)
    const ang = u * Math.PI * 2 - Math.PI / 2
    const hw0 = THREE.MathUtils.lerp(DUST_W_BOT / 2, DUST_W_TOP / 2, v)
    const hd0 = THREE.MathUtils.lerp(DUST_D_BOT / 2, DUST_D_TOP / 2, v)
    let [x, z] = roundedRectPoint(ang, hw0, hd0, THREE.MathUtils.lerp(4.4, 3.2, v))
    let y = THREE.MathUtils.lerp(0.001, DUST_H, v)

    const pleat = Math.sin(ang * 12) * 0.0032 * Math.pow(v, 1.5)
    x += Math.cos(ang) * pleat
    z += Math.sin(ang) * pleat

    if (cinched) {
      const throatT = DUST_CINCH_Y / DUST_H // ~0.837
      const startT = 0.71 // y ≈ 0.261 m — CAO HƠN toàn bộ thân túi (0.256 m) nên KHÔNG BAO GIỜ xuyên vải!
      if (v > startT) {
        const k = clamp01((v - startT) / (throatT - startT))
        const smooth = k * k * (3 - 2 * k)
        const above = v > throatT ? (v - throatT) / (1 - throatT) : 0
        // Rút dây thắt gọn phía trên đỉnh túi, phần bèo trên miệng hơi loe ra tự nhiên
        const pinchW = v <= throatT ? THREE.MathUtils.lerp(1.0, 0.26, smooth) : THREE.MathUtils.lerp(0.26, 0.42, Math.pow(above, 0.85))
        const pinchD = v <= throatT ? THREE.MathUtils.lerp(1.0, 0.34, smooth) : THREE.MathUtils.lerp(0.34, 0.54, Math.pow(above, 0.85))
        const ruffle = Math.sin(ang * 14) * 0.009 * (v > throatT ? 0.7 + above * 0.95 : smooth * 0.55)
        x = x * pinchW + Math.cos(ang) * ruffle
        z = z * pinchD + Math.sin(ang) * ruffle
        y += Math.sin(smooth * Math.PI) * 0.006 + above * 0.006
      }
    }
    return [x, y, z]
  }

  function makeClothGeo(cinched) {
    const wall = makeGrid(cols, rows, (u, v) => clothPoint(u, v, cinched), { wrapU: true, flipWinding: true })
    const uv = wall.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    const basePos = [0, 0.001, 0]
    const baseUv = [0.5, 0.98]
    const baseIdx = []
    for (let i = 0; i <= cols; i++) {
      const [x, y, z] = clothPoint(i / cols, 0, cinched)
      basePos.push(x, y, z)
      baseUv.push(0.5 + (x / DUST_W_BOT) * 0.2, 0.96)
    }
    for (let i = 1; i <= cols; i++) baseIdx.push(0, i + 1, i)
    const base = new THREE.BufferGeometry()
    base.setAttribute('position', new THREE.Float32BufferAttribute(basePos, 3))
    base.setAttribute('uv', new THREE.Float32BufferAttribute(baseUv, 2))
    base.setIndex(baseIdx)
    base.computeVertexNormals()
    return merge([wall, base])
  }

  function makeCordGeo(cinched) {
    const parts = []
    const tCinch = DUST_CINCH_Y / DUST_H
    const ringPts = []
    for (let i = 0; i <= 36; i++) {
      const [x, y, z] = clothPoint(i / 36, tCinch, cinched)
      const out = cinched ? 1.045 : 1.018
      ringPts.push(new THREE.Vector3(x * out, y, z * out))
    }
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ringPts, true), 36, 0.0038, 5, true))
    const frontZ = (cinched ? DUST_D_TOP * 0.36 * 1.06 : DUST_D_TOP) / 2 + 0.005
    const frontY = DUST_CINCH_Y + (cinched ? 0.005 : 0)
    for (const sgn of [-1, 1]) {
      parts.push(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(sgn * 0.004, frontY, frontZ),
            new THREE.Vector3(sgn * (cinched ? 0.028 : 0.018), frontY - 0.032, frontZ + (cinched ? 0.014 : 0.007)),
            new THREE.Vector3(sgn * (cinched ? 0.038 : 0.024), frontY - 0.072, frontZ + (cinched ? 0.018 : 0.010)),
          ]),
          10,
          0.0032,
          5,
          false,
        ),
      )
    }
    return merge(parts)
  }

  function makeBeadGeo(cinched) {
    const parts = []
    const frontZ = (cinched ? DUST_D_TOP * 0.36 * 1.06 : DUST_D_TOP) / 2 + 0.007
    const frontY = DUST_CINCH_Y + (cinched ? 0.005 : 0)
    for (const sgn of [-1, 1]) {
      const b = new THREE.SphereGeometry(0.0072, 8, 6)
      b.translate(sgn * (cinched ? 0.038 : 0.024), frontY - 0.074, frontZ + (cinched ? 0.018 : 0.010))
      parts.push(b)
    }
    const knot = new THREE.SphereGeometry(0.0076, 8, 6)
    knot.scale(1.2, 0.9, 0.8)
    knot.translate(0, frontY - 0.001, frontZ + 0.002)
    parts.push(knot)
    return merge(parts)
  }

  return [
    { name: 'dustbag_cloth', geo: makeClothGeo(false), morph: makeClothGeo(true) },
    { name: 'dustbag_cord', geo: makeCordGeo(false), morph: makeCordGeo(true) },
    { name: 'dustbag_tassel', geo: makeBeadGeo(false), morph: makeBeadGeo(true) },
  ]
}

// ---------------------------------------------------------------------------
// Hoạt ảnh PackBag (7,5 s, 180 khung hình ở 24 fps)
// ---------------------------------------------------------------------------
function smoothstep(t) {
  const x = clamp01(t)
  return x * x * (3 - 2 * x)
}

function seg(t, a, b) {
  return smoothstep((t - a) / (b - a))
}

function quatX(rad) {
  return [Math.sin(rad / 2), 0, 0, Math.cos(rad / 2)]
}

function buildAnimation(nodeIndex) {
  const FPS = 24
  const N = 180
  const times = []
  for (let i = 0; i < N; i++) times.push((i + 1) / FPS)

  const bagT = []
  const handleFT = []
  const handleFR = []
  const handleBT = []
  const handleBR = []
  const flapT = []
  const flapR = []
  const stuffT = []
  const stuffS = []
  const dustT = []
  const dustW = []

  for (const t of times) {
    const lift = seg(t, 3.30, 4.05)
    const glideX = seg(t, 3.55, 4.25)
    const drop = seg(t, 4.30, 5.15)
    const center = seg(t, 6.45, 7.45)

    const bx = THREE.MathUtils.lerp(BAG_X0, DUST_X, glideX) * (1 - center)
    const settleBounce = t > 5.05 && t < 5.35 ? Math.sin(((t - 5.05) / 0.30) * Math.PI) * 0.004 : 0
    const by = lift * 0.40 - drop * 0.394 + settleBounce
    bagT.push(bx, by, 0)

    // Gập hai quai xách sát xuống thân (~166° để nằm gọn trong dustbag & không chạm khoá xoay)
    const foldH = seg(t, 0.45, 1.35)
    handleFT.push(bx, by + HANDLE_Y, HANDLE_Z + foldH * 0.012)
    handleFR.push(...quatX(foldH * 2.90))
    handleBT.push(bx, by + HANDLE_Y, -HANDLE_Z - foldH * 0.012)
    handleBR.push(...quatX(-foldH * 2.90))

    // Nắp gập lật ngược ra sau để nhồi giấy rồi đóng kín
    const flapOpen = seg(t, 1.15, 1.75)
    const flapClose = seg(t, 2.75, 3.30)
    flapT.push(bx, by + FLAP_Y, FLAP_Z)
    flapR.push(...quatX(-(flapOpen - flapClose) * 1.48))

    // Giấy lót xuất hiện trên miệng túi (rõ ràng ở t=2.0–2.6s) rồi hạ lọt vào lòng túi
    const stIn = seg(t, 1.85, 2.72)
    const stScale = seg(t, 1.50, 1.95)
    const stuffLocalY = THREE.MathUtils.lerp(0.32, 0.145, stIn)
    stuffT.push(bx, by + stuffLocalY, 0)
    stuffS.push(stScale * 1.0, stScale * 0.90, stScale * 0.85)

    // Dustbag đứng chờ ở +DUST_X → thắt dây rút (5.3 → 6.35 s) → trượt về (0,0,0)
    const dx = DUST_X * (1 - center)
    dustT.push(dx, 0, 0)
    dustW.push(seg(t, 5.30, 6.35))
  }

  return {
    name: 'PackBag',
    times,
    tracks: [
      { node: nodeIndex.bag_body, path: 'translation', type: 'VEC3', data: bagT },
      { node: nodeIndex.bag_handle_front, path: 'translation', type: 'VEC3', data: handleFT },
      { node: nodeIndex.bag_handle_front, path: 'rotation', type: 'VEC4', data: handleFR },
      { node: nodeIndex.bag_handle_back, path: 'translation', type: 'VEC3', data: handleBT },
      { node: nodeIndex.bag_handle_back, path: 'rotation', type: 'VEC4', data: handleBR },
      { node: nodeIndex.bag_flap, path: 'translation', type: 'VEC3', data: flapT },
      { node: nodeIndex.bag_flap, path: 'rotation', type: 'VEC4', data: flapR },
      { node: nodeIndex.stuffing, path: 'translation', type: 'VEC3', data: stuffT },
      { node: nodeIndex.stuffing, path: 'scale', type: 'VEC3', data: stuffS },
      { node: nodeIndex.dustbag, path: 'translation', type: 'VEC3', data: dustT },
      { node: nodeIndex.dustbag, path: 'weights', type: 'SCALAR', data: dustW },
    ],
  }
}

// ---------------------------------------------------------------------------
// Ghi file GLB nhúng texture PNG + morph targets + animation
// ---------------------------------------------------------------------------
function writeGlb() {
  const chunks = []
  let offset = 0
  const bufferViews = []
  const accessors = []

  const pushBytes = (buf, target) => {
    const pad = (4 - (buf.length % 4)) % 4
    chunks.push(buf, Buffer.alloc(pad))
    const bv = { buffer: 0, byteOffset: offset, byteLength: buf.length }
    if (target) bv.target = target
    bufferViews.push(bv)
    offset += buf.length + pad
    return bufferViews.length - 1
  }

  const pushTyped = (typed, target) => pushBytes(Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength), target)

  const addVecAccessor = (arr, type, componentType = 5126, computeBounds = true) => {
    const comps = type === 'VEC4' ? 4 : type === 'VEC3' ? 3 : type === 'VEC2' ? 2 : 1
    const typed = componentType === 5125 ? new Uint32Array(arr) : new Float32Array(arr)
    const acc = {
      bufferView: pushTyped(
        typed,
        type === 'SCALAR' && componentType === 5125 ? 34963 : componentType === 5126 && comps >= 2 && comps <= 3 ? 34962 : undefined,
      ),
      componentType,
      count: arr.length / comps,
      type,
    }
    if (computeBounds) {
      const min = new Array(comps).fill(Infinity)
      const max = new Array(comps).fill(-Infinity)
      for (let i = 0; i < arr.length; i += comps) {
        for (let k = 0; k < comps; k++) {
          const v = arr[i + k]
          if (v < min[k]) min[k] = v
          if (v > max[k]) max[k] = v
        }
      }
      acc.min = min
      acc.max = max
    }
    accessors.push(acc)
    return accessors.length - 1
  }

  const leatherPng = makeLeatherTexture(256)
  const dustbagPng = makeDustbagTexture(512)
  const tissuePng = makeTissueTexture(128)
  const images = [
    { bufferView: pushBytes(leatherPng), mimeType: 'image/png', name: 'leather_grain' },
    { bufferView: pushBytes(dustbagPng), mimeType: 'image/png', name: 'dustbag_linen' },
    { bufferView: pushBytes(tissuePng), mimeType: 'image/png', name: 'tissue_crinkle' },
  ]
  const samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]
  const textures = images.map((_, i) => ({ sampler: 0, source: i }))

  const matSpecs = [
    { name: 'bag_leather', hex: '#a9714b', rough: 0.44, metal: 0.0, tex: 0 },
    { name: 'bag_leather_trim', hex: '#945b38', rough: 0.40, metal: 0.0, tex: 0 },
    { name: 'bag_leather_dark', hex: '#6c4024', rough: 0.36, metal: 0.0, tex: 0 },
    { name: 'bag_lining', hex: '#cc8f68', rough: 0.88, metal: 0.0 },
    { name: 'bag_hardware', hex: '#e2be62', rough: 0.22, metal: 0.92 },
    { name: 'bag_hardware_dark', hex: '#a37e32', rough: 0.34, metal: 0.85 },
    { name: 'bag_stitch', hex: '#f4e8ce', rough: 0.85, metal: 0.0 },
    { name: 'bag_edge_paint', hex: '#4a2917', rough: 0.32, metal: 0.0 },
    { name: 'dustbag_cloth', hex: '#f1e3c6', rough: 0.94, metal: 0.0, tex: 1 },
    { name: 'dustbag_cord', hex: '#b9824a', rough: 0.80, metal: 0.0 },
    { name: 'dustbag_tassel', hex: '#8d5b32', rough: 0.56, metal: 0.0 },
    { name: 'stuffing_paper', hex: '#f8faf9', rough: 0.92, metal: 0.0, tex: 2 },
  ]
  const matIndex = {}
  const materials = matSpecs.map((s, i) => {
    matIndex[s.name] = i
    const c = new THREE.Color(s.hex)
    const pbr = {
      baseColorFactor: [c.r, c.g, c.b, 1],
      metallicFactor: s.metal,
      roughnessFactor: s.rough,
    }
    if (s.tex !== undefined) pbr.baseColorTexture = { index: s.tex }
    return { name: s.name, doubleSided: true, pbrMetallicRoughness: pbr }
  })

  function makePrimitive(prim) {
    const g = prim.morph ? ensureNonIndexedUV(prim.geo) : prim.geo
    if (!g.attributes.normal) g.computeVertexNormals()
    const pos = Array.from(g.attributes.position.array)
    const nor = Array.from(g.attributes.normal.array)
    const uv = Array.from(g.attributes.uv.array)
    const out = {
      attributes: {
        POSITION: addVecAccessor(pos, 'VEC3'),
        NORMAL: addVecAccessor(nor, 'VEC3', 5126, false),
        TEXCOORD_0: addVecAccessor(uv, 'VEC2', 5126, false),
      },
      material: matIndex[prim.name],
    }
    if (g.index && !prim.morph) {
      out.indices = addVecAccessor(Array.from(g.index.array), 'SCALAR', 5125, false)
    }
    if (prim.morph) {
      const gm = ensureNonIndexedUV(prim.morph)
      const pm = gm.attributes.position.array
      const nm = gm.attributes.normal.array
      if (pm.length !== pos.length) {
        throw new Error(`Morph vertex count mismatch for ${prim.name}: ${pm.length} vs ${pos.length}`)
      }
      const dp = new Array(pos.length)
      const dn = new Array(nor.length)
      for (let i = 0; i < pos.length; i++) dp[i] = pm[i] - pos[i]
      for (let i = 0; i < nor.length; i++) dn[i] = nm[i] - nor[i]
      out.targets = [
        {
          POSITION: addVecAccessor(dp, 'VEC3'),
          NORMAL: addVecAccessor(dn, 'VEC3', 5126, false),
        },
      ]
    }
    return out
  }

  const meshes = [
    { name: 'bag_body', primitives: buildBagBodyPrims().map(makePrimitive) },
    { name: 'bag_handle_front', primitives: buildHandle(1).map(makePrimitive) },
    { name: 'bag_handle_back', primitives: buildHandle(-1).map(makePrimitive) },
    { name: 'bag_flap', primitives: buildFlapPrims().map(makePrimitive) },
    { name: 'stuffing', primitives: [{ name: 'stuffing_paper', geo: buildStuffingGeo() }].map(makePrimitive) },
    { name: 'dustbag', primitives: buildDustbagPrims().map(makePrimitive), weights: [0] },
  ]

  const nodes = [
    { name: 'bag_body', mesh: 0, translation: [BAG_X0, 0, 0] },
    { name: 'bag_handle_front', mesh: 1, translation: [BAG_X0, HANDLE_Y, HANDLE_Z] },
    { name: 'bag_handle_back', mesh: 2, translation: [BAG_X0, HANDLE_Y, -HANDLE_Z] },
    { name: 'bag_flap', mesh: 3, translation: [BAG_X0, FLAP_Y, FLAP_Z] },
    { name: 'stuffing', mesh: 4, translation: [BAG_X0, 0.32, 0], scale: [0, 0, 0] },
    { name: 'dustbag', mesh: 5, translation: [DUST_X, 0, 0] },
  ]
  const nodeIndex = Object.fromEntries(nodes.map((n, i) => [n.name, i]))

  const animSpec = buildAnimation(nodeIndex)
  const timeAcc = addVecAccessor(animSpec.times, 'SCALAR', 5126, true)
  const samplersAnim = []
  const channels = []
  for (const tr of animSpec.tracks) {
    const outAcc = addVecAccessor(tr.data, tr.type, 5126, false)
    const sIdx = samplersAnim.length
    samplersAnim.push({ input: timeAcc, interpolation: 'LINEAR', output: outAcc })
    channels.push({ sampler: sIdx, target: { node: tr.node, path: tr.path } })
  }
  const animations = [{ name: animSpec.name, samplers: samplersAnim, channels }]

  const bin = Buffer.concat(chunks)
  const gltf = {
    asset: { version: '2.0', generator: 'OptiPackAI make-handbag-model.mjs (three.js, tự dựng)' },
    scene: 0,
    scenes: [{ name: 'HandbagPack', nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    textures,
    images,
    samplers,
    animations,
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

  mkdirSync(dirname(OUT_FILE), { recursive: true })
  const full = Buffer.concat([header, jh, json, bh, bin])
  writeFileSync(OUT_FILE, full)

  let tris = 0
  for (const m of meshes) {
    for (const p of m.primitives) {
      tris += (p.indices !== undefined ? accessors[p.indices].count : accessors[p.attributes.POSITION].count) / 3
    }
  }
  console.log(`Wrote ${OUT_FILE}`)
  console.log(`  Size: ${(full.length / 1024).toFixed(1)} KB | Tris: ${tris} | Materials: ${materials.length} | Textures: ${images.length}`)
}

writeGlb()
