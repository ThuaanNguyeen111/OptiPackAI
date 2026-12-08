import type { Vec3 } from './packing-layout'

/**
 * Bước gấp quần áo vẽ bằng các mảnh vải phẳng có bản lề (không dùng file 3D).
 * Món nằm úp: gấp mép vào lưng, gập gấu lên, rồi lật ngửa thành gói đúng khối `size`.
 * Hệ của món: x = ngang vai, z = từ cổ (−) xuống gấu (+), y = lên; gốc = tâm gói đã gấp.
 */

/** Điểm trên mảnh: [ra ngoài từ bản lề, xuống gấu], tỉ lệ 0–1. */
export type Outline = [number, number][]

export type GarmentPattern = {
  /** Mảnh hông, gấp quanh mép thân. Bề rộng tính theo bề rộng gói. */
  sides: { dir: 1 | -1; width: number; top: Outline; bottom?: Outline }[]
  /** 2 = có thêm lần gập gấu lên. */
  rows: 1 | 2
}

const TEE: Outline = [[0, 0.02], [0.42, 0.06], [1, 0.36], [0.74, 0.5], [0.42, 0.33], [0.42, 1], [0, 1]]
const JACKET: Outline = [[0, 0.02], [0.42, 0.05], [1, 0.84], [0.74, 0.93], [0.42, 0.38], [0.42, 1], [0, 1]]
const HEM: Outline = [[0, 0], [0.42, 0], [0.42, 1], [0, 1]]
const DRESS: Outline = [[0, 0.02], [0.18, 0.02], [0.22, 0.28], [0.4, 0.4], [0.3, 0.72], [0.5, 1], [0, 1]]
const SKIRT: Outline = [[0, 0], [0.5, 0], [1, 1], [0, 1]]
const LEG: Outline = [[0, 0], [0.96, 0], [1, 1], [0.08, 1], [0, 0.45]]
const LEG_END: Outline = [[0.08, 0], [1, 0], [0.94, 1], [0.14, 1]]

/** Hai mảnh hông rộng nửa gói: gấp vào gặp nhau ở giữa, không chồng lên nhau. */
const both = (top: Outline, bottom: Outline): GarmentPattern['sides'] => [
  { dir: -1, width: 0.5, top, bottom },
  { dir: 1, width: 0.5, top, bottom },
]

const PATTERNS: Partial<Record<string, GarmentPattern>> = {
  t_shirt: { sides: both(TEE, HEM), rows: 2 },
  shirt: { sides: both(TEE, HEM), rows: 2 },
  jacket: { sides: both(JACKET, HEM), rows: 2 },
  dress: { sides: both(DRESS, SKIRT), rows: 2 },
  trousers: { sides: [{ dir: 1, width: 1, top: LEG, bottom: LEG_END }], rows: 2 },
  shorts: { sides: [{ dir: 1, width: 1, top: LEG }], rows: 1 },
}

export function garmentPattern(category: string | null | undefined): GarmentPattern | null {
  return (category ? PATTERNS[category] : undefined) ?? null
}

/** Bề dày một mảnh: gấp xong chồng đủ lớp thì đúng bề dày gói. */
export function layerThickness(pattern: GarmentPattern, thickness: number): number {
  return thickness / (2 * pattern.rows)
}

const ease = (p: number, from: number, to: number): number => {
  const x = Math.min(1, Math.max(0, (p - from) / (to - from)))
  return x * x * x * (x * (x * 6 - 15) + 10)
}

export type GarmentFold = { sides: number[]; hem: number; flip: number; settle: number }

/** Góc (radian) của từng mảnh tại tiến độ thẳng 0–1; `settle` = món thu về đúng cỡ gói. */
export function garmentFoldAt(pattern: GarmentPattern, progress: number): GarmentFold {
  const slot = 0.46 / pattern.sides.length
  return {
    sides: pattern.sides.map((_, i) => Math.PI * ease(progress, 0.04 + slot * i, 0.04 + slot * (i + 1))),
    hem: pattern.rows === 2 ? Math.PI * ease(progress, 0.5, 0.72) : 0,
    flip: Math.PI * ease(progress, 0.75, 1),
    settle: ease(progress, 0, 0.72),
  }
}

/** Món lúc trải hết: tâm (x, z) so với tâm gói và cạnh dài nhất. */
export function spreadOf(pattern: GarmentPattern, [w, , d]: Vec3): { center: [number, number]; span: number } {
  const left = Math.max(0, ...pattern.sides.filter((s) => s.dir < 0).map((s) => s.width)) * w
  const right = Math.max(0, ...pattern.sides.filter((s) => s.dir > 0).map((s) => s.width)) * w
  return {
    center: [(right - left) / 2, ((pattern.rows - 1) * d) / 2],
    span: Math.max(w + left + right, pattern.rows * d),
  }
}

/** Kích thước món khi nằm phẳng (bề dày theo y) và trục bề dày của khối đã xếp. */
export function layFlat([x, y, z]: Vec3, orientation: string): { flat: Vec3; thickAxis: 0 | 1 | 2 } {
  const at = orientation.indexOf('H')
  if (at === 0) return { flat: [y, x, z], thickAxis: 0 }
  if (at === 1) return { flat: [x, z, y], thickAxis: 2 }
  return { flat: [x, y, z], thickAxis: 1 }
}

/** Góc xoay [x, y, z] đưa món nằm phẳng về đúng hướng đã xếp. */
export function standRotation(thickAxis: 0 | 1 | 2): Vec3 {
  if (thickAxis === 0) return [0, 0, -Math.PI / 2]
  if (thickAxis === 2) return [Math.PI / 2, 0, 0]
  return [0, 0, 0]
}
