import type { PackingItemProfile, PackingMm, PackingPlacement } from '../types/packing-plan'
import { itemModelFor } from '../components/packing/product-models'
import { MM, placementToThree, type Vec3 } from './packing-layout'

/**
 * Hàm thuần cho phần vẽ vật tư chèn trong cảnh 3D (xốp hơi, gối hơi, tem…): nhận biết loại vật tư,
 * tìm chỗ trống trong thùng để lấp, tìm chỗ đặt vách ngăn. Không phụ thuộc three nên kiểm thử được.
 */

export type MaterialKind =
  | 'bubble_wrap'
  | 'air_pillow'
  | 'fragile_tape'
  | 'foam_corner'
  | 'corrugated_divider'
  | 'kraft_paper'
  | 'tissue_paper'

type MaterialRow = { name: string; quantity: number; code?: string | null }

const BY_CODE: Record<string, MaterialKind> = {
  BUBBLE_WRAP: 'bubble_wrap',
  AIR_PILLOW: 'air_pillow',
  FRAGILE_TAPE: 'fragile_tape',
  FOAM_CORNER: 'foam_corner',
  DIVIDER: 'corrugated_divider',
  CORRUGATED_DIVIDER: 'corrugated_divider',
  KRAFT_PAPER: 'kraft_paper',
  TISSUE_PAPER: 'tissue_paper',
}

/** Đoán loại vật tư từ mã (ưu tiên) rồi tên tiếng Việt — API chỉ trả mã và tên, không trả loại. */
export function materialKindOf(row: MaterialRow): MaterialKind | null {
  const code = (row.code ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '_')
  const byCode = BY_CODE[code]
  if (byCode) return byCode
  const name = row.name.toLowerCase()
  if (name.includes('xốp hơi')) return 'bubble_wrap'
  if (name.includes('gối hơi') || name.includes('túi khí')) return 'air_pillow'
  if (name.includes('tem')) return 'fragile_tape'
  if (name.includes('góc xốp')) return 'foam_corner'
  if (name.includes('ngăn') || name.includes('vách')) return 'corrugated_divider'
  if (name.includes('kraft')) return 'kraft_paper'
  if (name.includes('pelure') || name.includes('giấy lót') || name.includes('tissue')) return 'tissue_paper'
  return null
}

export function materialCounts(materials: MaterialRow[] | undefined): Map<MaterialKind, number> {
  const counts = new Map<MaterialKind, number>()
  for (const row of materials ?? []) {
    const kind = materialKindOf(row)
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + Math.max(1, Math.round(row.quantity)))
  }
  return counts
}

/**
 * Món bọc xốp hơi khi kiện có xốp hơi: phụ kiện và loại hàng không có mô hình riêng (dép, khác).
 * Quần áo, giày (đã có hộp) và túi xách (đã có túi chống bụi) không bọc thêm.
 */
export function needsBubbleSleeve(profile: PackingItemProfile | undefined, hasBubbleWrap: boolean): boolean {
  if (!hasBubbleWrap) return false
  const category = profile?.productCategory
  return category === 'accessory' || itemModelFor(category) === null
}

/** Một chỗ nhét vật liệu lấp trống, hệ `placementToThree` (m): gốc = tâm đáy lòng thùng, y = mặt sàn. */
export type FillSlot = {
  center: Vec3
  size: Vec3
  /** Trục ngang mỏng nhất của khe khi khe cao hơn bề dày: gối hơi phải dựng đứng, mặt phẳng quay về trục này. */
  stand: 'x' | 'z' | null
}

const GRID_MM = 10
/** Khe hẹp hơn chừng này không nhét nổi gối hơi / giấy vò. */
const MIN_GAP_MM = 15

type Rect = { x0: number; y0: number; x1: number; y1: number }

/** Hình chữ nhật toàn ô trống lớn nhất trên lưới (theo diện tích), null nếu không còn ô trống. */
function largestFreeRect(free: boolean[][], nx: number, ny: number): Rect | null {
  const heights = new Array<number>(ny).fill(0)
  let best: Rect | null = null
  let bestArea = 0
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) heights[iy] = free[ix]?.[iy] ? (heights[iy] ?? 0) + 1 : 0
    for (let a = 0; a < ny; a++) {
      let h = Number.POSITIVE_INFINITY
      for (let b = a; b < ny; b++) {
        h = Math.min(h, heights[b] ?? 0)
        if (h === 0) break
        const area = h * (b - a + 1)
        if (area > bestArea) {
          bestArea = area
          best = { x0: ix - h + 1, y0: a, x1: ix + 1, y1: b + 1 }
        }
      }
    }
  }
  return best
}

/**
 * Chỗ nhét vật liệu lấp trống (gối hơi, giấy vò) — đúng như người đóng làm: nhét xuống các khe trống cạnh hàng
 * (cột trống từ đáy tới miệng thùng), rồi tới lớp trống trên nóc chồng hàng. Khe lớn nhận nhiều món hơn;
 * mỗi khe chia đều theo cạnh dài. Trả mảng rỗng khi thùng không còn khe ≥ 15 mm.
 */
export function fillSlots(placements: PackingPlacement[], inner: PackingMm, count: number): FillSlot[] {
  if (count <= 0) return []
  const nx = Math.max(1, Math.round(inner.lengthMm / GRID_MM))
  const ny = Math.max(1, Math.round(inner.widthMm / GRID_MM))
  const cw = inner.lengthMm / nx
  const cd = inner.widthMm / ny
  const free = Array.from({ length: nx }, (_, ix) =>
    Array.from({ length: ny }, (_, iy) => {
      const [x0, y0] = [ix * cw, iy * cd]
      return !placements.some((p) => p.x < x0 + cw - 1 && p.x + p.dx > x0 + 1 && p.y < y0 + cd - 1 && p.y + p.dy > y0 + 1)
    }),
  )
  const H = inner.heightMm
  const gaps: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }[] = []
  for (;;) {
    const r = largestFreeRect(free, nx, ny)
    if (!r) break
    for (let ix = r.x0; ix < r.x1; ix++) for (let iy = r.y0; iy < r.y1; iy++) (free[ix] ?? [])[iy] = false
    const [x0, x1, y0, y1] = [r.x0 * cw, r.x1 * cw, r.y0 * cd, r.y1 * cd]
    if (Math.min(x1 - x0, y1 - y0) >= MIN_GAP_MM) gaps.push({ x0, y0, z0: 0, x1, y1, z1: H })
  }
  const top = placements.reduce((t, p) => Math.max(t, p.z + p.dz), 0)
  if (placements.length > 0 && H - top >= MIN_GAP_MM) {
    gaps.push({ x0: 0, y0: 0, z0: top, x1: inner.lengthMm, y1: inner.widthMm, z1: H })
  }
  if (gaps.length === 0) return []
  const vol = (g: (typeof gaps)[number]): number => (g.x1 - g.x0) * (g.y1 - g.y0) * (g.z1 - g.z0)
  const share = gaps.map(() => 0)
  for (let i = 0; i < count; i++) {
    let pick = 0
    gaps.forEach((g, k) => {
      if (vol(g) / ((share[k] ?? 0) + 1) > vol(gaps[pick]!) / ((share[pick] ?? 0) + 1)) pick = k
    })
    share[pick] = (share[pick] ?? 0) + 1
  }
  const slots: FillSlot[] = []
  gaps.forEach((g, k) => {
    const n = share[k] ?? 0
    const alongX = g.x1 - g.x0 >= g.y1 - g.y0
    for (let i = 0; i < n; i++) {
      const [x0, x1] = alongX ? [g.x0 + ((g.x1 - g.x0) * i) / n, g.x0 + ((g.x1 - g.x0) * (i + 1)) / n] : [g.x0, g.x1]
      const [y0, y1] = alongX ? [g.y0, g.y1] : [g.y0 + ((g.y1 - g.y0) * i) / n, g.y0 + ((g.y1 - g.y0) * (i + 1)) / n]
      const [sx, sy, sz] = [x1 - x0, g.z1 - g.z0, y1 - y0]
      const thin = Math.min(sx, sz)
      slots.push({
        center: [((x0 + x1) / 2 - inner.lengthMm / 2) * MM, ((g.z0 + g.z1) / 2) * MM, ((y0 + y1) / 2 - inner.widthMm / 2) * MM],
        size: [sx * MM, sy * MM, sz * MM],
        stand: sy > thin ? (sx <= sz ? 'x' : 'z') : null,
      })
    }
  })
  return slots
}

export type DividerSpot = {
  position: Vec3
  /** Cạnh phẳng của tấm: [rộng theo x, cao theo y, sâu theo z] (m). */
  size: Vec3
  /** Trục vuông góc với tấm: 'x' = tấm đứng giữa 2 món cạnh nhau theo x, 'y' = thẳng đứng theo z, 'h' = nằm ngang. */
  facing: 'x' | 'z' | 'h'
}

/** Vị trí vách ngăn: nằm giữa 2 món đầu tiên (theo trục mà 2 món tách nhau). Ít hơn 2 món thì không cần. */
export function dividerSpot(placements: PackingPlacement[], inner: PackingMm): DividerSpot | null {
  const [a, b] = placements;
  if (!a || !b) return null
  const gap = {
    x: Math.max(a.x, b.x) - Math.min(a.x + a.dx, b.x + b.dx),
    y: Math.max(a.y, b.y) - Math.min(a.y + a.dy, b.y + b.dy),
    z: Math.max(a.z, b.z) - Math.min(a.z + a.dz, b.z + b.dz),
  }
  const axis = (['x', 'y', 'z'] as const).reduce((best, k) => (gap[k] > gap[best] ? k : best), 'x' as 'x' | 'y' | 'z')
  if (gap[axis] < 0) return null
  const sa = placementToThree(a, inner)
  const sb = placementToThree(b, inner)
  const top = Math.max(a.z + a.dz, b.z + b.dz) * MM
  const mid = (u: number, v: number): number => (u + v) / 2
  if (axis === 'x') {
    const left = sa.center[0] < sb.center[0] ? sa : sb
    const right = left === sa ? sb : sa
    return {
      position: [mid(left.center[0] + left.size[0] / 2, right.center[0] - right.size[0] / 2), top / 2, 0],
      size: [0.004, top, inner.widthMm * MM],
      facing: 'x',
    }
  }
  if (axis === 'y') {
    const near = sa.center[2] < sb.center[2] ? sa : sb
    const far = near === sa ? sb : sa
    return {
      position: [0, top / 2, mid(near.center[2] + near.size[2] / 2, far.center[2] - far.size[2] / 2)],
      size: [inner.lengthMm * MM, top, 0.004],
      facing: 'z',
    }
  }
  const low = sa.center[1] < sb.center[1] ? sa : sb
  const high = low === sa ? sb : sa
  return {
    position: [0, mid(low.center[1] + low.size[1] / 2, high.center[1] - high.size[1] / 2), 0],
    size: [inner.lengthMm * MM, 0.004, inner.widthMm * MM],
    facing: 'h',
  }
}

/** Tuỳ chọn "bọc xốp hơi" của một kiện — danh sách bước chữ và hoạt ảnh 3D dùng chung để luôn cùng số bước. */
export function bubbleWrapFor(
  materials: MaterialRow[] | undefined,
): (profile: PackingItemProfile | undefined) => boolean {
  const hasBubbleWrap = materialCounts(materials).has('bubble_wrap')
  return (profile) => needsBubbleSleeve(profile, hasBubbleWrap)
}

const VOID_FILL: { kind: MaterialKind; vi: string; en: string }[] = [
  { kind: 'air_pillow', vi: 'gối hơi', en: 'air pillow(s)' },
  { kind: 'kraft_paper', vi: 'giấy kraft', en: 'kraft paper' },
  { kind: 'tissue_paper', vi: 'giấy lót', en: 'tissue paper' },
]

function fillParts(materials: MaterialRow[] | undefined, vi: boolean): string[] {
  const counts = materialCounts(materials)
  return VOID_FILL.filter((f) => counts.has(f.kind)).map((f) => `${String(counts.get(f.kind))} ${vi ? f.vi : f.en}`)
}

/**
 * Bước chèn riêng: chèn vật liệu lấp trống xong xuôi rồi mới đặt phiếu đơn hàng và gập nắp.
 * AOFP-349: chỉ có khi kiện thật sự có vật liệu chèn (từ AOFP-345 chỉ kiện dễ vỡ mới chèn gối hơi).
 */
export function fillNote(materials: MaterialRow[] | undefined, vi: boolean): string | null {
  const fill = fillParts(materials, vi)
  if (fill.length === 0) return null
  return vi ? `Chèn ${fill.join(' và ')} vào khoảng trống cho hàng không xê dịch.` : `Fill the gaps with ${fill.join(' and ')} so nothing shifts.`
}

/** Lời bước gập nắp — vật liệu chèn đã nằm ở bước chèn trước đó. */
export function closeNote(materials: MaterialRow[] | undefined, vi: boolean): string {
  const tape = materialCounts(materials).has('fragile_tape')
  if (vi) return `Gập 2 nắp ngắn rồi 2 nắp dài, dán băng keo${tape ? ', dán tem cảnh báo dễ vỡ lên nắp' : ''}.`
  return `Fold short flaps then long flaps, tape the box${tape ? ', put the fragile label on the lid' : ''}.`
}

/** Tuỳ chọn dựng bước của một kiện theo vật tư — danh sách bước chữ và hoạt ảnh 3D dùng chung. */
export function packOptionsFor(materials: MaterialRow[] | undefined): {
  wrapItem: (profile: PackingItemProfile | undefined) => boolean
  fill: boolean
} {
  return { wrapItem: bubbleWrapFor(materials), fill: fillParts(materials, true).length > 0 }
}
