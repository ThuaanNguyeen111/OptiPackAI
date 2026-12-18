import { CanvasTexture, SRGBColorSpace } from 'three'
import { categoryColor } from '../product-models'

/**
 * Nét vẽ của món đã gấp, cùng phong cách hình thùng hàng ở trang giới thiệu: khối màu phẳng, chi tiết vẽ lên mặt.
 * Toạ độ vẽ là mm thật của món. Mặt trên: cổ áo / cạp quần nằm ở v = 0.
 */

const SHADE = 'rgba(21,45,53,0.28)'
const LIGHT = 'rgba(255,255,255,0.35)'
const STITCH = '#e2a45c'
const CARD_INK = 'rgba(94,58,22,0.6)'

type Ctx = CanvasRenderingContext2D
type Draw = (ctx: Ctx, w: number, h: number) => void
type Stroke = { color: string; width: number; dash?: number[]; cap?: CanvasLineCap }

function line(ctx: Ctx, d: string, { color, width, dash = [], cap = 'round' }: Stroke): void {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = cap
  ctx.lineJoin = 'round'
  ctx.setLineDash(dash)
  ctx.stroke(new Path2D(d))
}

function fill(ctx: Ctx, d: string, color: string): void {
  ctx.fillStyle = color
  ctx.fill(new Path2D(d))
}

/** Mép vải xếp lớp ở cạnh món. */
const folds: Draw = (ctx, w, h) => {
  const layers = Math.min(6, Math.max(2, Math.round(h / 18)))
  for (let i = 1; i < layers; i++) {
    const v = (h * i) / layers
    const bow = i % 2 ? -1.5 : 1.5
    line(ctx, `M3 ${v} Q${w / 2} ${v + bow} ${w - 3} ${v}`, { color: SHADE, width: 1.6 })
    line(ctx, `M5 ${v + 2} Q${w / 2} ${v + 2 + bow} ${w - 5} ${v + 2}`, { color: LIGHT, width: 1 })
  }
}

const knitHem: Draw = (ctx, w, h) => {
  folds(ctx, w, h)
  line(ctx, `M2 ${h - 7} H${w - 2}`, { color: 'rgba(255,226,214,0.3)', width: 12, dash: [2, 5], cap: 'butt' })
}

/** Nửa bề rộng cổ áo. */
const neck = (w: number): number => Math.min(34, w * 0.2)

const sleeveCreases: Draw = (ctx, w, h) => {
  const s = w * 0.17
  line(ctx, `M${s} 6 V${h - 4} M${w - s} 6 V${h - 4}`, { color: SHADE, width: 1.2 })
}

const shirtTop: Draw = (ctx, w, h) => {
  const n = neck(w)
  const c = w / 2
  sleeveCreases(ctx, w, h)
  line(ctx, `M4 ${h - 22} H${w - 4} M4 ${h - 13} H${w - 4}`, { color: 'rgba(63,122,112,0.75)', width: 4, cap: 'butt' })
  const collar = `M${c - n} 2 L${c} ${n * 0.9} L${c + n} 2 L${c + n * 0.7} -1 H${c - n * 0.7} Z`
  fill(ctx, collar, '#fff8e8')
  line(ctx, collar, { color: SHADE, width: 1.6 })
  line(ctx, `M${c} ${n * 0.9} V${n * 1.8}`, { color: 'rgba(21,45,53,0.1)', width: 9 })
  line(ctx, `M${c} ${n * 1.15} v0.1 M${c} ${n * 1.5} v0.1`, { color: '#8a7347', width: 4.5 })
}

const teeTop: Draw = (ctx, w, h) => {
  const n = neck(w)
  const c = w / 2
  sleeveCreases(ctx, w, h)
  line(ctx, `M${c - n} 12 Q${c} ${12 + n} ${c + n} 12`, { color: '#9fb6ad', width: 6 })
  ctx.save()
  ctx.translate(c - 17, h / 2 + 2)
  line(ctx, 'M2 9 L17 2 L32 9 V26 L17 33 L2 26 Z M2 9 L17 16 L32 9 M17 16 V33', { color: '#3f7a70', width: 3 })
  ctx.restore()
}

const dressTop: Draw = (ctx, w, h) => {
  const n = neck(w)
  const c = w / 2
  let rows = ''
  for (let v = 8; v < h - 8; v += 10) {
    rows += `M8 ${v} `
    for (let u = 8; u < w - 16; u += 10) rows += 'l5 6 l5 -6 '
  }
  line(ctx, rows, { color: 'rgba(255,226,214,0.42)', width: 2 })
  const collar = `M${c - n} 1 Q${c} ${n} ${c + n} 1`
  line(ctx, collar, { color: '#97402e', width: 11 })
  line(ctx, collar, { color: 'rgba(255,226,214,0.5)', width: 11, dash: [1.5, 5], cap: 'butt' })
}

const jacketTop: Draw = (ctx, w, h) => {
  const c = w / 2
  const hood = `M${w * 0.14} 0 H${w * 0.86} L${w * 0.78} 28 H${w * 0.22} Z`
  fill(ctx, hood, '#265149')
  line(ctx, hood, { color: SHADE, width: 1.6 })
  line(ctx, `M${c} 2 V${h}`, { color: '#1d4640', width: 8, cap: 'butt' })
  line(ctx, `M${c} 2 V${h}`, { color: '#d9e4df', width: 4, dash: [2, 2.4], cap: 'butt' })
  fill(ctx, `M${c - 4} 40 h8 v15 h-8 z`, '#e2b07a')
  const p = h * 0.55
  line(ctx, `M${w * 0.14} ${p} l${w * 0.2} ${h * 0.15} M${w * 0.86} ${p} l${-w * 0.2} ${h * 0.15}`, { color: '#1d4640', width: 4 })
  line(ctx, `M4 ${h * 0.38} H${c - 6} M${c + 6} ${h * 0.38} H${w - 4}`, { color: LIGHT, width: 1.6 })
}

const trousersTop: Draw = (ctx, w, h) => {
  const stitch: Stroke = { color: STITCH, width: 1.4, dash: [5, 3], cap: 'butt' }
  fill(ctx, `M0 0 H${w} V20 H0 Z`, 'rgba(21,36,58,0.3)')
  line(ctx, `M4 4 H${w - 4} M4 16 H${w - 4}`, stitch)
  line(ctx, `M${w * 0.22} 0 v23 M${w * 0.78} 0 v23`, { color: 'rgba(21,36,58,0.5)', width: 6, cap: 'butt' })
  const s = Math.min(26, w * 0.26)
  const c = w / 2
  const pocket = (r: number, top: number): string =>
    `M${c - r} ${top} H${c + r} V${top + r * 1.5} L${c} ${top + r * 2.1} L${c - r} ${top + r * 1.5} Z`
  if (h > 46 + s * 2.1) {
    fill(ctx, pocket(s, 42), 'rgba(21,36,58,0.16)')
    line(ctx, pocket(s, 42), { color: 'rgba(21,36,58,0.5)', width: 1.6 })
    line(ctx, pocket(s - 4, 46), stitch)
  }
  line(ctx, `M8 24 V${h} M12 24 V${h}`, { ...stitch, width: 1.2 })
}

const shoeTop: Draw = (ctx, w, h) => {
  const k = Math.min(1, (w * 0.7) / 92, (h * 0.7) / 50)
  ctx.save()
  ctx.translate(w / 2 - 46 * k, h / 2 - 26 * k)
  ctx.scale(k, k)
  line(
    ctx,
    'M2 36 V16 C2 8 8 4 14 4 L28 18 C38 26 52 28 66 30 C80 32 90 34 90 42 V46 H2 Z M2 38 H90 M30 20 l6 -7 M39 25 l6 -7 M48 28 l5 -7',
    { color: 'rgba(94,58,22,0.55)', width: 2.4 },
  )
  ctx.restore()
}

const shoeSide: Draw = (ctx, w, h) => {
  const lid = h * 0.27
  fill(ctx, `M0 0 H${w} V${lid} H0 Z`, 'rgba(255,236,208,0.22)')
  line(ctx, `M0 ${lid} H${w}`, { color: CARD_INK, width: 2, cap: 'butt' })
  line(ctx, `M0 ${lid + 3} H${w}`, { color: 'rgba(94,58,22,0.25)', width: 3, cap: 'butt' })
  ctx.fillStyle = 'rgba(70,42,14,0.65)'
  ctx.beginPath()
  ctx.arc(w / 2, h * 0.57, Math.min(8, h * 0.09), 0, Math.PI * 2)
  ctx.fill()
}

/** Túi xách đã nhồi giấy, nằm trong túi chống bụi: miệng rút dây ở một đầu, thân vải nhăn nhẹ. */
const dustBagTop: Draw = (ctx, w, h) => {
  const c = Math.min(w * 0.16, 30)
  const m = h / 2
  // Vải dồn về miệng túi.
  for (let i = 1; i < 6; i++) line(ctx, `M2 ${(h * i) / 6} Q${c * 0.6} ${m + (i - 3) * 2} ${c} ${m + (i - 3) * 1.2}`, { color: SHADE, width: 1.2 })
  for (let i = 1; i < 4; i++) line(ctx, `M${c + 8} ${(h * i) / 4} Q${w / 2} ${(h * i) / 4 + (i % 2 ? -3 : 3)} ${w - 6} ${(h * i) / 4}`, { color: LIGHT, width: 1.4 })
  // Dây rút + nút thắt.
  line(ctx, `M${c} 3 V${h - 3}`, { color: '#b9824a', width: 3 })
  line(ctx, `M${c} ${m} q-${c * 0.5} ${h * 0.12} -${c * 0.7} ${h * 0.3} M${c} ${m} q-${c * 0.3} ${h * 0.16} -${c * 0.25} ${h * 0.36}`, { color: '#b9824a', width: 2 })
}

/** Thân túi chống bụi: vải mềm, vài nếp nhăn chéo, đường may sát đáy. */
const dustBagSide: Draw = (ctx, w, h) => {
  line(ctx, `M${w * 0.12} ${h * 0.2} Q${w * 0.3} ${h * 0.45} ${w * 0.22} ${h * 0.8} M${w * 0.62} ${h * 0.15} Q${w * 0.55} ${h * 0.5} ${w * 0.7} ${h * 0.85}`, { color: SHADE, width: 1.4 })
  line(ctx, `M${w * 0.4} ${h * 0.25} Q${w * 0.47} ${h * 0.5} ${w * 0.42} ${h * 0.75}`, { color: LIGHT, width: 2 })
  line(ctx, `M3 ${h - 4} H${w - 3}`, { color: 'rgba(185,130,74,0.6)', width: 1.2, dash: [4, 3], cap: 'butt' })
}

type Art = {
  top: Draw
  side: Draw
  /** Hộp cứng: cạnh sắc. */
  hard?: boolean
  /** Cổ áo / cạp luôn ở cạnh ngắn. */
  shortEdge?: boolean
  /** Màu khối khác màu loại hàng (túi xách nằm trong túi chống bụi màu vải mộc). */
  color?: string
}

const ART: Partial<Record<string, Art>> = {
  shirt: { top: shirtTop, side: folds },
  t_shirt: { top: teeTop, side: folds },
  dress: { top: dressTop, side: knitHem },
  jacket: { top: jacketTop, side: folds, shortEdge: true },
  trousers: { top: trousersTop, side: folds, shortEdge: true },
  shorts: { top: trousersTop, side: folds, shortEdge: true },
  shoes: { top: shoeTop, side: shoeSide, hard: true },
  bag: { top: dustBagTop, side: dustBagSide, color: '#f1e3c6' },
}

export function artFor(category: string | null | undefined): Art | null {
  return (category ? ART[category] : undefined) ?? null
}

/** Màu khối vẽ của món: màu riêng của nét vẽ (túi chống bụi) hoặc màu loại hàng. */
export function artColor(category: string): string {
  return ART[category]?.color ?? categoryColor(category)
}

/** Cổ áo nằm giữa cạnh ngắn; món gập đôi thành dải dài thì nằm giữa cạnh dài. */
export function collarOnSide(w: number, h: number, shortEdge: boolean): boolean {
  const long = Math.max(w, h) / Math.min(w, h)
  const wantWide = !shortEdge && long > 1.55
  return wantWide ? w < h : w > h
}

/** Túi zip: mép khoá ở một đầu và vệt bóng của màng nhựa. */
const zipTop: Draw = (ctx, w, h) => {
  line(ctx, `M3 5 H${w - 3} M3 9 H${w - 3}`, { color: '#8fbcc4', width: 1.8 })
  line(ctx, `M${w - 22} 2 v10`, { color: '#3b7c8a', width: 6 })
  const a = h * 0.75
  const gloss = `M${w * 0.08} ${h - 8} l${a * 0.6} ${-a} h${w * 0.12} l${-a * 0.6} ${a} Z M${w * 0.27} ${h - 8} l${a * 0.6} ${-a} h${w * 0.03} l${-a * 0.6} ${a} Z`
  fill(ctx, gloss, 'rgba(255,255,255,0.22)')
}

const PX_PER_MM = 3
const MAX_PX = 1024

function paint(w: number, h: number, color: string | null, draws: Draw[], turned: boolean): CanvasTexture {
  const canvas = document.createElement('canvas')
  const k = Math.min(PX_PER_MM, MAX_PX / Math.max(w, h))
  canvas.width = Math.max(2, Math.round(w * k))
  canvas.height = Math.max(2, Math.round(h * k))
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.scale(k, k)
    if (color) {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, w, h)
    }
    ctx.save()
    if (turned) {
      // Xoay 90°: cổ áo nằm dọc cạnh trái, phía xa người xem.
      ctx.translate(0, h)
      ctx.rotate(-Math.PI / 2)
    }
    for (const draw of draws) {
      ctx.save()
      if (turned) draw(ctx, h, w)
      else draw(ctx, w, h)
      ctx.restore()
    }
    ctx.restore()
    ctx.setLineDash([])
    ctx.strokeStyle = 'rgba(21,45,53,0.35)'
    ctx.lineWidth = 1.4
    ctx.strokeRect(0, 0, w, h)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Mặt hông dài × dày (mm). */
export function sideTexture(category: string, length: number, thick: number): CanvasTexture {
  return paint(length, thick, artColor(category), [ART[category]?.side ?? folds], false)
}

/** Mặt trên của món rộng × sâu (mm). */
export function topTexture(category: string, w: number, d: number, zip: boolean): CanvasTexture {
  const art = ART[category]
  return paint(w, d, artColor(category), [...(art ? [art.top] : []), ...(zip ? [zipTop] : [])], collarOnSide(w, d, art?.shortEdge ?? false))
}

/** Riêng mép khoá và vệt bóng, nền trong suốt: hiện dần lên gói khi túi zip ôm sát. */
export function zipOverlayTexture(w: number, d: number): CanvasTexture {
  return paint(w, d, null, [zipTop], false)
}
