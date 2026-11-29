import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector2,
  type Material,
  type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

/**
 * AOFP-352 — mô hình "dựng từ hình cơ bản" (docs/specs/PRODUCT_3D_MODELS.md §5.3).
 * Dựng trong khối đơn vị 1×1×1 tâm ở gốc, trục cao +Y = chiều cao SKU, X = dài, Z = rộng.
 * Cảnh 3D giãn từng trục cho khớp số đo SKU — dáng chỉ là tỉ lệ, không phải kích thước thật.
 * Mọi chi tiết (khía nắp, vòi bơm…) phải nằm trong khối đơn vị — primitives.test.tsx kiểm.
 */
export const PRIMITIVE_FINISHES = ['matte', 'satin', 'gloss', 'glass', 'frosted_glass', 'metal'] as const
export type PrimitiveFinish = (typeof PRIMITIVE_FINISHES)[number]
export const PRIMITIVE_CLOSURES = ['screw', 'flip', 'pump', 'dropper', 'spray'] as const
export type PrimitiveClosure = (typeof PRIMITIVE_CLOSURES)[number]

/** Kiểu nắp hợp với từng dáng; phần tử đầu là mặc định. Khớp CLOSURES_BY_SHAPE ở BE. */
export const CLOSURES_BY_SHAPE: Record<PrimitiveSpec['shape'], readonly PrimitiveClosure[]> = {
  box: [],
  cylinder: ['screw'],
  bottle: ['screw', 'pump', 'dropper', 'spray'],
  tube: ['screw', 'flip'],
}

export type PrimitiveSpec = {
  shape: 'box' | 'cylinder' | 'bottle' | 'tube'
  corner_radius_pct: number | null
  cap_height_pct: number | null
  shoulder_pct: number | null
  neck_height_pct: number | null
  neck_diameter_pct: number | null
  crimp_pct: number | null
  body_color: string
  cap_color: string | null
  /** null = satin (dáng cũ trước khi có chất liệu). */
  finish?: PrimitiveFinish | null
  /** null = kiểu đầu tiên của dáng (nắp vặn). */
  closure?: PrimitiveClosure | null
}

const pct = (v: number | null, fallback: number): number => (v ?? fallback) / 100
const RADIAL = 48

function bodyMaterial(finish: PrimitiveFinish, color: string, envMap: Texture | null): Material {
  switch (finish) {
    case 'matte':
      return new MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, envMap, envMapIntensity: 0.4 })
    case 'gloss':
      return new MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08, envMap, envMapIntensity: 0.8 })
    case 'glass':
    case 'frosted_glass': {
      const frosted = finish === 'frosted_glass'
      // Không dùng transmission: canvas nền trong suốt nên khúc xạ ra đen. Kính = trong mờ + phản chiếu bóng.
      return new MeshPhysicalMaterial({
        color,
        roughness: frosted ? 0.45 : 0.05,
        metalness: 0,
        clearcoat: frosted ? 0.2 : 1,
        clearcoatRoughness: frosted ? 0.5 : 0.03,
        transparent: true,
        opacity: frosted ? 0.9 : 0.82,
        envMap,
        // Phản chiếu môi trường cộng đèn cảnh làm kính màu bị bạc; giữ thấp để màu kính còn đậm.
        envMapIntensity: 0.35,
      })
    }
    case 'metal':
      return new MeshStandardMaterial({ color, roughness: 0.28, metalness: 1, envMap, envMapIntensity: 1 })
    case 'satin':
    default:
      return new MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.05, envMap, envMapIntensity: 0.6 })
  }
}

function capMaterial(color: string, envMap: Texture | null): Material {
  return new MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, envMap, envMapIntensity: 0.7 })
}

function rubberMaterial(color: string): Material {
  return new MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 })
}

function mesh(geometry: BufferGeometry, material: Material, y = 0): Mesh {
  const m = new Mesh(geometry, material)
  m.position.y = y
  m.castShadow = true
  m.receiveShadow = true
  return m
}

/** Lathe từ các điểm (bán kính, y), đã đóng tâm hai đầu. */
function lathe(points: [number, number][]): LatheGeometry {
  return new LatheGeometry(points.map(([r, y]) => new Vector2(Math.max(0, r), y)), RADIAL)
}

/** Trụ có cạnh bo nhẹ trên/dưới, từ y0 đến y1. */
function softCylinder(r: number, y0: number, y1: number, bevel = 0.06): LatheGeometry {
  const b = Math.min(bevel * r, (y1 - y0) / 3)
  return lathe([
    [0, y0],
    [r - b, y0],
    [r - b * 0.3, y0 + b * 0.3],
    [r, y0 + b],
    [r, y1 - b],
    [r - b * 0.3, y1 - b * 0.3],
    [r - b, y1],
    [0, y1],
  ])
}

/** Nắp vặn có khía dọc: khía lõm vào trong để không vượt bán kính r. */
function knurledCap(r: number, y0: number, y1: number): BufferGeometry {
  const h = y1 - y0
  const g = new CylinderGeometry(r, r, h, 96, 4)
  const pos = g.getAttribute('position')
  const ribs = 36
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const rr = Math.hypot(x, z)
    // Bỏ tâm nắp và hai vành trên/dưới: vành giữ đủ bán kính để nắp khít khối, khía chỉ ở giữa.
    if (rr < r * 0.99 || Math.abs(pos.getY(i)) > h / 2 - 1e-6) continue
    const a = Math.atan2(z, x)
    const k = 1 - 0.035 * (0.5 + 0.5 * Math.cos(a * ribs))
    pos.setXYZ(i, x * k, pos.getY(i), z * k)
  }
  g.translate(0, (y0 + y1) / 2, 0)
  g.computeVertexNormals()
  return g
}

/**
 * Lưới "loft": mỗi hàng là một elip (nửa trục a theo X, b theo Z) ở độ cao y.
 * Dùng cho tuýp: tròn ở gần nắp, dẹt dần thành mép dán.
 */
function loft(rows: { y: number; a: number; b: number }[]): BufferGeometry {
  const seg = RADIAL
  const verts: number[] = []
  const index: number[] = []
  for (const row of rows) {
    for (let j = 0; j <= seg; j += 1) {
      const t = (j / seg) * Math.PI * 2
      verts.push(Math.cos(t) * row.a, row.y, Math.sin(t) * row.b)
    }
  }
  for (let i = 0; i < rows.length - 1; i += 1) {
    for (let j = 0; j < seg; j += 1) {
      const p = i * (seg + 1) + j
      const q = p + seg + 1
      index.push(p, p + 1, q, p + 1, q + 1, q)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(verts, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

const smooth = (t: number): number => t * t * (3 - 2 * t)

function addBottleClosure(group: Group, closure: PrimitiveClosure, rn: number, y0: number, capColor: string, envMap: Texture | null): void {
  const hc = 0.5 - y0
  const cap = capMaterial(capColor, envMap)
  const rc = Math.min(0.5, rn * 1.18)
  switch (closure) {
    case 'pump': {
      // Cổ vặn + ống bơm + đầu nhấn có vòi chìa ngang.
      const collar = y0 + hc * 0.3
      group.add(mesh(knurledCap(rc, y0, collar), cap))
      const stemTop = y0 + hc * 0.62
      group.add(mesh(new CylinderGeometry(rn * 0.28, rn * 0.28, stemTop - collar, 24), cap, (collar + stemTop) / 2))
      const head = new RoundedBoxGeometry(rc * 1.5, 0.5 - stemTop, rc * 1.1, 3, Math.min(0.02, (0.5 - stemTop) / 3))
      group.add(mesh(head, cap, (stemTop + 0.5) / 2))
      const nozzleLen = Math.min(0.5 - rc * 0.75, rc * 0.9)
      if (nozzleLen > 0.01) {
        const rz = Math.min(rn * 0.12, (0.5 - stemTop) * 0.35)
        const nozzle = new CylinderGeometry(rz, rz, nozzleLen, 16)
        nozzle.rotateZ(Math.PI / 2)
        const n = mesh(nozzle, cap, 0.5 - (0.5 - stemTop) * 0.45)
        n.position.x = rc * 0.75 + nozzleLen / 2
        group.add(n)
      }
      break
    }
    case 'dropper': {
      // Vòng vặn + quả bóp cao su bo tròn.
      const collar = y0 + hc * 0.38
      group.add(mesh(knurledCap(rc, y0, collar), cap))
      const rb = Math.min(rc * 0.85, 0.5)
      const bulbH = 0.5 - collar
      const bulb = lathe([
        [0, collar],
        [rb, collar],
        [rb, collar + bulbH * 0.45],
        [rb * 0.92, collar + bulbH * 0.75],
        [rb * 0.6, collar + bulbH * 0.94],
        [0, 0.5],
      ])
      group.add(mesh(bulb, rubberMaterial(capColor)))
      break
    }
    case 'spray': {
      // Vòng vặn + đầu xịt trụ thấp có lỗ phun.
      const collar = y0 + hc * 0.35
      group.add(mesh(knurledCap(rc, y0, collar), cap))
      group.add(mesh(softCylinder(rc * 0.8, collar, 0.5, 0.15), cap))
      const hole = new SphereGeometry(Math.min(rc * 0.12, (0.5 - collar) * 0.3), 12, 8)
      const h = mesh(hole, rubberMaterial('#111827'), collar + (0.5 - collar) * 0.6)
      h.position.x = rc * 0.74
      group.add(h)
      break
    }
    case 'screw':
    case 'flip':
    default:
      group.add(mesh(knurledCap(rc, y0, 0.5), cap))
      break
  }
}

export function buildPrimitive(spec: PrimitiveSpec, envMap: Texture | null = null): Group {
  const group = new Group()
  const capColor = spec.cap_color ?? '#334155'
  const finish = spec.finish ?? 'satin'
  const allowed = CLOSURES_BY_SHAPE[spec.shape]
  const closure = spec.closure && allowed.includes(spec.closure) ? spec.closure : allowed[0] ?? 'screw'
  const body = bodyMaterial(finish, spec.body_color, envMap)
  switch (spec.shape) {
    case 'box': {
      // Hộp giấy luôn có mép bo rất nhẹ — cạnh sắc 90° trông như khối CAD.
      const r = Math.min(0.49, Math.max(0.012, pct(spec.corner_radius_pct, 0)))
      group.add(mesh(new RoundedBoxGeometry(1, 1, 1, r > 0.05 ? 5 : 2, r), body))
      break
    }
    case 'cylinder': {
      // Hũ: thân bo đáy, gờ ren dưới nắp, nắp vặn có khía.
      const hc = pct(spec.cap_height_pct, 0)
      const top = 0.5 - hc
      if (hc > 0) {
        group.add(mesh(softCylinder(0.47, -0.5, top - 0.012, 0.08), body))
        group.add(mesh(new CylinderGeometry(0.44, 0.44, 0.012, RADIAL), body, top - 0.006))
        group.add(mesh(knurledCap(0.5, top, 0.5), capMaterial(capColor, envMap)))
      } else {
        group.add(mesh(softCylinder(0.5, -0.5, 0.5, 0.08), body))
      }
      break
    }
    case 'bottle': {
      const hs = pct(spec.shoulder_pct, 15)
      const hn = pct(spec.neck_height_pct, 20)
      const hc = pct(spec.cap_height_pct, 8)
      const rn = 0.5 * pct(spec.neck_diameter_pct, 40)
      const bodyTop = 0.5 - hc - hn - hs
      const neckTop = 0.5 - hc
      // Mặt cắt nửa chai: đáy lõm nhẹ, mép đáy bo, thân, vai cong (Bezier), cổ, gờ miệng.
      const profile: [number, number][] = [
        [0, -0.5 + 0.02],
        [0.4, -0.5],
        [0.47, -0.5 + 0.004],
        [0.495, -0.5 + 0.018],
        [0.5, -0.5 + 0.04],
        [0.5, bodyTop],
      ]
      for (let i = 1; i <= 10; i += 1) {
        const t = i / 10
        // Bezier bậc 2: thân (0.5, bodyTop) → điểm điều khiển (0.5, bodyTop+hs) → cổ (rn, bodyTop+hs).
        const r = (1 - t) * (1 - t) * 0.5 + 2 * (1 - t) * t * 0.5 + t * t * rn
        const y = (1 - t) * (1 - t) * bodyTop + 2 * (1 - t) * t * (bodyTop + hs) + t * t * (bodyTop + hs)
        profile.push([r, y])
      }
      const lip = Math.min(0.015, hn / 4)
      profile.push([rn, neckTop - lip * 2], [Math.min(0.5, rn * 1.08), neckTop - lip * 1.5], [Math.min(0.5, rn * 1.08), neckTop - lip * 0.5], [rn, neckTop], [0, neckTop])
      group.add(mesh(lathe(profile), body))
      if (hc > 0) addBottleClosure(group, closure, rn, neckTop, capColor, envMap)
      break
    }
    case 'tube': {
      // Tuýp đứng trên nắp: nắp dưới, vai ngắn, thân tròn dẹt dần lên mép dán phẳng ở trên.
      const hc = pct(spec.cap_height_pct, 12)
      const hk = pct(spec.crimp_pct, 8)
      const yCap = -0.5 + hc
      const yCrimp = 0.5 - hk
      const shoulder = Math.min(0.05, (yCrimp - yCap) * 0.15)
      const rows: { y: number; a: number; b: number }[] = []
      const neck = 0.2
      for (let i = 0; i <= 6; i += 1) {
        const t = smooth(i / 6)
        rows.push({ y: yCap + shoulder * (i / 6), a: neck + (0.34 - neck) * t, b: neck + (0.5 - neck) * t })
      }
      for (let i = 1; i <= 24; i += 1) {
        const t = smooth(i / 24)
        rows.push({ y: yCap + shoulder + (yCrimp - yCap - shoulder) * (i / 24), a: 0.34 + (0.5 - 0.34) * t, b: 0.5 + (0.025 - 0.5) * t })
      }
      group.add(mesh(loft(rows), body))
      // Mép dán có gân ngang.
      group.add(mesh(new BoxGeometry(1, hk, 0.05), body, 0.5 - hk / 2))
      for (let i = 1; i <= 3; i += 1) {
        group.add(mesh(new BoxGeometry(1, hk * 0.08, 0.06), body, yCrimp + (hk * i) / 4))
      }
      const cap = capMaterial(capColor, envMap)
      if (closure === 'flip') {
        // Nắp bật: trụ dẹt rộng, có đường bản lề.
        const g = softCylinder(0.42, -0.5, yCap, 0.12)
        g.scale(1, 1, 0.8)
        group.add(mesh(g, cap))
        const hinge = mesh(new BoxGeometry(0.4, Math.min(0.012, hc / 6), 0.012), rubberMaterial('#0f172a'), yCap - hc * 0.3)
        hinge.position.z = -0.33
        group.add(hinge)
      } else {
        group.add(mesh(knurledCap(0.3, -0.5, yCap), cap))
      }
      break
    }
  }
  return group
}
