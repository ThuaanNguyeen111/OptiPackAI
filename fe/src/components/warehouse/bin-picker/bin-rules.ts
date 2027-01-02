import type { BinLocationRecord, SkuBinAssignmentRecord, WarehouseZoneRecord as ZoneRecord } from '../../../types/warehouse-admin'
import { SOFT_OVER_CAPACITY_RATIO } from '../../../lib/bin-capacity'
import { STORAGE_BIN_CODE } from '../../../lib/bin-occupancy'

/** Mỗi mã chỉ được để tối đa ngần này sản phẩm ở Khu lưu trữ (BE `RESERVE_MAX_PER_SKU`). */
export const STORAGE_MAX_PER_SKU = 500
/** Kệ nên đủ 8 ô mỗi tầng trước khi dựng kệ mới. */
export const FULL_TIER_CELLS = 8
export const MAX_BAYS = 5
export const MAX_AISLES = 5

/** assign: gán mã vào ô, chưa có hàng. move: chuyển hàng vào. return: nhập lại hàng hoàn. */
export type BinPickMode = 'assign' | 'move' | 'return'

export type BinPickSku = {
  platform?: string
  shopId?: string
  sellerSku?: string
  masterSku: string | null
  name?: string | null
  categoryCode: string | null
  size?: string | null
  colorCode?: string | null
}

export type Cell = {
  bin: BinLocationRecord
  zone: ZoneRecord | undefined
  isSystem: boolean
  /** Mọi mã đang gắn với ô, mã còn hàng đứng trước. */
  rows: SkuBinAssignmentRecord[]
  stock: number
  rackKey: string
  tier: number
  no: number
}

export type Fit =
  | { ok: true; note?: 'room' | 'sameFull' | 'over' | 'overflow' | 'otherPlan' | 'storage' | 'home'; room?: number; max?: number; extra?: number; /** Ô đã gán cho mã khác, đang không có hàng. */ tagged?: string }
  | { ok: false; why: 'inactive' | 'source' | 'category' | 'zone' | 'otherSku' | 'noCapacity' | 'hardFull' | 'overLimit' | 'storageLimit'; room?: number; max?: number; category?: string; sku?: string }

export type FitContext = {
  mode: BinPickMode
  sku: BinPickSku | null
  qty: number
  hard: boolean
  sourceBinId?: string
  /** Loại hàng đã có ở từng khu. */
  zoneCategories: Map<string, Set<string>>
  parentOf: Map<string, string | null>
}

const norm = (value: string | null | undefined): string => (value ?? '').trim().toUpperCase()

/** Cùng một mã hàng: trùng SKU nội bộ, hoặc chưa nối thì trùng shop và SKU sàn. */
export function isSameSku(row: SkuBinAssignmentRecord, sku: BinPickSku): boolean {
  if (sku.masterSku && row.masterSku) return norm(row.masterSku) === norm(sku.masterSku)
  return row.platform === sku.platform && row.shopId === sku.shopId && norm(row.sellerSku) !== '' && norm(row.sellerSku) === norm(sku.sellerSku)
}

/** Ô trống thật: không có hàng và chưa gán cho mã nào. Ô đã gán mà chưa nhập hàng thì không tính. */
export const isFree = (cell: Cell): boolean => cell.stock === 0 && cell.rows.length === 0

/** Mã khác đang được gán ở ô không có hàng. Máy chủ vẫn cho xếp, nhưng ô sẽ dính hai mã. */
function taggedBy(cell: Cell, sku: BinPickSku): { tagged?: string } {
  const row = cell.stock === 0 && !cell.rows.some((line) => isSameSku(line, sku)) ? cell.rows[0] : undefined
  return row ? { tagged: row.masterSku ?? row.sellerSku } : {}
}

function categoryProblem(cell: Cell, ctx: FitContext): Fit | null {
  const code = ctx.sku?.masterSku ? ctx.sku.categoryCode : null
  if (!code) return null
  const own = cell.bin.designated?.categoryCode
  if (own) return own === code ? null : { ok: false, why: 'category', category: own }
  if (cell.zone?.zoneType === 'reserve') return null
  // Chưa tải được danh mục thì không kết luận theo nhóm, để máy chủ kiểm.
  if (ctx.parentOf.size === 0) return null
  const here = ctx.zoneCategories.get(cell.bin.zoneId)
  if (!here || here.size === 0 || here.has(code)) return null
  const parent = ctx.parentOf.get(code) ?? code
  return [...here].some((other) => (ctx.parentOf.get(other) ?? other) === parent) ? null : { ok: false, why: 'zone' }
}

/** Cùng thứ tự và cùng luật với máy chủ: loại hàng, một mã mỗi ô, rồi tới sức chứa. */
export function checkFit(cell: Cell, ctx: FitContext): Fit {
  const { sku, mode } = ctx
  if (!cell.bin.isActive) return { ok: false, why: 'inactive' }
  if (ctx.sourceBinId === cell.bin.id) return { ok: false, why: 'source' }
  if (!sku) return { ok: true }
  const same = cell.rows.filter((row) => isSameSku(row, sku)).reduce((sum, row) => sum + row.quantityOnHand, 0)
  if (cell.isSystem) {
    return mode === 'move' && same + ctx.qty > STORAGE_MAX_PER_SKU ? { ok: false, why: 'storageLimit', room: Math.max(0, STORAGE_MAX_PER_SKU - same) } : { ok: true, note: 'storage' }
  }
  const wrong = categoryProblem(cell, ctx)
  if (wrong) return wrong
  const other = cell.rows.find((row) => row.quantityOnHand > 0 && !isSameSku(row, sku))
  if (other) return { ok: false, why: 'otherSku', sku: other.masterSku ?? other.sellerSku }
  const tag = taggedBy(cell, sku)
  const capacity = cell.bin.capacity
  const room = capacity === null ? Infinity : Math.max(0, capacity - cell.stock)
  if (mode === 'return') {
    return capacity !== null && ctx.qty > room ? { ok: true, note: 'overflow', room, extra: ctx.qty - room, ...tag } : { ok: true, ...plan(cell, sku), ...tag }
  }
  if (mode === 'assign' || ctx.qty <= 0) {
    if (cell.stock > 0) return { ok: true, note: room > 0 ? 'room' : 'sameFull', room }
    return { ok: true, ...plan(cell, sku), ...tag }
  }
  if (capacity === null) return { ok: false, why: 'noCapacity' }
  if (ctx.qty <= room) return { ok: true, ...(cell.stock > 0 ? { note: 'room' as const, room } : plan(cell, sku)), ...tag }
  if (ctx.hard) return { ok: false, why: 'hardFull', room }
  const max = Math.floor(capacity * (1 + SOFT_OVER_CAPACITY_RATIO))
  return cell.stock + ctx.qty > max ? { ok: false, why: 'overLimit', room: Math.max(0, max - cell.stock), max } : { ok: true, note: 'over', room, max, ...tag }
}

function plan(cell: Cell, sku: BinPickSku): { note?: 'otherPlan' | 'home' } {
  if (cell.stock === 0 && cell.rows.some((row) => isSameSku(row, sku))) return { note: 'home' }
  const d = cell.bin.designated
  const differs = (d?.size && sku.size && norm(d.size) !== norm(sku.size)) || (d?.colorCode && sku.colorCode && norm(d.colorCode) !== norm(sku.colorCode))
  return differs ? { note: 'otherPlan' } : {}
}

/** Ô đáng nổi lên: xếp được, còn chỗ và chưa gán cho mã khác. Ô đầy đúng mã vẫn bấm được nhưng không tính. */
export function isGoodFit(fit: Fit | undefined, cell: Cell): boolean {
  return fit?.ok === true && !cell.isSystem && !fit.tagged && fit.note !== 'sameFull' && fit.note !== 'over' && !(fit.note === 'overflow' && fit.room === 0)
}

/* ——— Kệ ——— */

export type Rack = { key: string; zoneId: string; aisle: string; side: 'T' | 'P' | null; no: number; legacy: boolean; tiers: Cell[][]; tierNos: number[]; cells: Cell[]; columns: number }

export function buildCells(bins: BinLocationRecord[], zones: ZoneRecord[], assignments: SkuBinAssignmentRecord[]): Cell[] {
  const zoneById = new Map(zones.map((zone) => [zone.id, zone]))
  const byBin = new Map<string, SkuBinAssignmentRecord[]>()
  for (const row of assignments) {
    const list = byBin.get(row.binLocationId)
    if (list) list.push(row)
    else byBin.set(row.binLocationId, [row])
  }
  return bins.map((bin) => {
    const zone = zoneById.get(bin.zoneId)
    const rows = (byBin.get(bin.id) ?? []).slice().sort((a, b) => b.quantityOnHand - a.quantityOnHand)
    return {
      bin,
      zone,
      isSystem: bin.binCode === STORAGE_BIN_CODE,
      rows,
      stock: bin.quantityOnHandTotal ?? rows.reduce((sum, row) => sum + row.quantityOnHand, 0),
      rackKey: `${bin.zoneId}|${bin.aisle}|${bin.side ?? ''}|${bin.rack}`,
      tier: bin.level,
      no: bin.cell ?? 0,
    }
  })
}

export function buildRacks(cells: Cell[]): Rack[] {
  const groups = new Map<string, Cell[]>()
  for (const cell of cells) {
    if (cell.isSystem) continue
    const list = groups.get(cell.rackKey)
    if (list) list.push(cell)
    else groups.set(cell.rackKey, [cell])
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const first = list[0]!.bin
      const top = Math.max(...list.map((cell) => cell.tier))
      const tierNos = Array.from({ length: top }, (_, index) => top - index)
      const tiers = tierNos.map((tier) => {
        const row = list.filter((cell) => cell.tier === tier).sort((a, b) => a.no - b.no || a.bin.binCode.localeCompare(b.bin.binCode, 'en', { numeric: true }))
        row.forEach((cell, index) => { if (!cell.no) cell.no = index + 1 })
        return row
      })
      return { key, zoneId: first.zoneId, aisle: first.aisle, side: first.side, no: first.rack, legacy: first.side === null, tiers, tierNos, cells: list, columns: Math.max(1, ...list.map((cell) => cell.no)) }
    })
    .sort((a, b) => a.aisle.localeCompare(b.aisle, 'en', { numeric: true }) || (a.side ?? '').localeCompare(b.side ?? '') * -1 || a.no - b.no)
}

/* ——— Gợi ý ——— */

export type SuggestReason = 'sameSku' | 'home' | 'nextSameColor' | 'sameRack' | 'planned' | 'sameType' | 'empty'
export type Suggestion = { cell: Cell; reason: SuggestReason }

const productOf = (sku: string | null | undefined): string => (sku ?? '').split('-').slice(0, 2).join('-')
const colorOf = (sku: string | null | undefined): string => (sku ?? '').split('-')[2] ?? ''

/** Tối đa 3 ô, xếp từ hợp nhất. Ô khai size, màu khác mã đang làm thì lùi sau; ô đã gán cho mã khác thì không gợi ý. */
export function suggestBins(racks: Rack[], fits: Map<string, Fit>, ctx: FitContext, limit = 3): Suggestion[] {
  const sku = ctx.sku
  if (!sku) return []
  const product = sku.masterSku ? productOf(sku.masterSku) : ''
  const color = norm(sku.colorCode) || colorOf(sku.masterSku)
  const out: { cell: Cell; reason: SuggestReason; score: number; order: number }[] = []
  let order = 0
  for (const rack of racks) {
    const inRack = product !== '' && rack.cells.some((cell) => cell.rows.some((row) => productOf(row.masterSku) === product))
    for (const cell of rack.cells) {
      order += 1
      const fit = fits.get(cell.bin.id)
      if (!isGoodFit(fit, cell)) continue
      const d = cell.bin.designated
      let reason: SuggestReason = d?.categoryCode && d.categoryCode === sku.categoryCode ? 'sameType' : 'empty'
      let score = 5
      if (cell.stock > 0) { reason = 'sameSku'; score = 0 }
      else if (fit?.ok && fit.note === 'home') { reason = 'home'; score = 0.5 }
      else if (inRack) {
        const near = rack.cells.filter((other) => (other.tier === cell.tier && Math.abs(other.no - cell.no) === 1) || (other.no === cell.no && Math.abs(other.tier - cell.tier) === 1))
        const beside = near.some((other) => other.rows.some((row) => productOf(row.masterSku) === product && colorOf(row.masterSku) === color))
        reason = beside ? 'nextSameColor' : 'sameRack'
        score = beside ? 1 : 2
      } else if (d?.size && norm(d.size) === norm(sku.size) && norm(d.colorCode) === color) { reason = 'planned'; score = 3 }
      if (fit?.ok && fit.note === 'otherPlan') score += 0.5
      out.push({ cell, reason, score, order })
    }
  }
  return out.sort((a, b) => a.score - b.score || a.order - b.order).slice(0, limit)
}

/** Ô hợp gần ô vừa bấm nhất: cùng kệ, rồi cùng lối, cùng khu, cuối cùng mới tới khu khác. */
export function nearestFit(from: Cell, cells: Cell[], fits: Map<string, Fit>): Cell | null {
  let best: Cell | null = null
  let bestScore = Infinity
  for (const cell of cells) {
    if (cell === from || !isGoodFit(fits.get(cell.bin.id), cell)) continue
    const score =
      (cell.bin.zoneId === from.bin.zoneId ? 0 : 1e6) +
      (cell.bin.aisle === from.bin.aisle ? 0 : 1e4) +
      (cell.rackKey === from.rackKey ? 0 : 500 + 100 * Math.abs(cell.bin.rack - from.bin.rack) + (cell.bin.side === from.bin.side ? 0 : 50)) +
      Math.abs(cell.tier - from.tier) * 2 + Math.abs(cell.no - from.no)
    if (score < bestScore) { best = cell; bestScore = score }
  }
  return best
}

/* ——— Hết ô thì nên thêm gì ——— */

export type SpaceAdvice =
  | { kind: 'cells'; zone: ZoneRecord; aisle: string; side: 'T' | 'P'; bay: number; tier: number; room: number }
  | { kind: 'rack'; zone: ZoneRecord; aisle: string; side: 'T' | 'P'; bay: number }
  | { kind: 'aisle'; zone: ZoneRecord; aisle: string }
  | { kind: 'zone'; zone: ZoneRecord | null }

/** Khu nhận loại hàng này: ưu tiên khu có nhiều ô của đúng loại, rồi tới khu cùng nhóm. */
export function zoneForCategory(code: string, racks: Rack[], zones: ZoneRecord[], parentOf: Map<string, string | null>): ZoneRecord | null {
  let best: ZoneRecord | null = null
  let bestCount = 0
  const parent = parentOf.get(code) ?? code
  for (const zone of zones) {
    if (!zone.isActive || zone.zoneType === 'reserve') continue
    let count = 0
    for (const rack of racks) if (rack.zoneId === zone.id) for (const cell of rack.cells) {
      const own = cell.bin.designated?.categoryCode
      if (own === code) count += 1000
      else if (own && (parentOf.get(own) ?? own) === parent) count += 1
    }
    if (count > bestCount) { best = zone; bestCount = count }
  }
  return best
}

export function adviseSpace(code: string, zone: ZoneRecord | null, racks: Rack[]): SpaceAdvice {
  if (!zone) return { kind: 'zone', zone: null }
  const own = racks.filter((rack) => rack.zoneId === zone.id && rack.side !== null && /^D\d+$/.test(rack.aisle))
  const share = (rack: Rack): number => rack.cells.filter((cell) => cell.bin.designated?.categoryCode === code).length / rack.cells.length
  const open = own
    .filter((rack) => share(rack) > 0)
    .flatMap((rack) => rack.tiers.map((row, index) => ({ rack, tier: rack.tierNos[index]!, room: FULL_TIER_CELLS - row.length, rate: share(rack) })))
    .filter((item) => item.room > 0)
    .sort((a, b) => b.rate - a.rate || b.room - a.room)[0]
  if (open) return { kind: 'cells', zone, aisle: open.rack.aisle, side: open.rack.side!, bay: open.rack.no, tier: open.tier, room: open.room }
  const aisles = Array.from({ length: MAX_AISLES }, (_, index) => `D${index + 1}`)
  for (const aisle of aisles.filter((name) => own.some((rack) => rack.aisle === name))) for (const side of ['T', 'P'] as const) {
    const used = new Set(own.filter((rack) => rack.aisle === aisle && rack.side === side).map((rack) => rack.no))
    const bay = Array.from({ length: MAX_BAYS }, (_, index) => index + 1).find((no) => !used.has(no))
    if (bay) return { kind: 'rack', zone, aisle, side, bay }
  }
  const next = aisles.find((name) => !own.some((rack) => rack.aisle === name))
  return next ? { kind: 'aisle', zone, aisle: next } : { kind: 'zone', zone }
}
