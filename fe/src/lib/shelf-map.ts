/** Vị trí đọc từ mã ô kiểu KA-D2-T03-T01-1: khu, dãy, bên, kệ, tầng, ô. Mã kiểu khác thì `null`. */
export type BinPlace = { zone: string; aisle: number; side: 'T' | 'P'; rack: number; tier: number; cell: number }

export function parseBinPlace(code: string): BinPlace | null {
  const m = /^([A-Z0-9]+)-D(\d+)-([TP])(\d+)-T(\d+)-(\d+)$/.exec(code.trim().toUpperCase())
  if (!m) return null
  return { zone: m[1]!, aisle: Number(m[2]), side: m[3] === 'T' ? 'T' : 'P', rack: Number(m[4]), tier: Number(m[5]), cell: Number(m[6]) }
}

export type ShelfCell = { tier: number; cell: number; filled: boolean }
export type ShelfRack = { rack: number; cells: number; bins: ShelfCell[] }
export type ShelfFace = { racks: ShelfRack[]; tiers: number }
type BinLike = { binCode: string; isActive?: boolean; quantityOnHandTotal?: number }

export function sameFace(a: BinPlace, b: BinPlace): boolean {
  return a.zone === b.zone && a.aisle === b.aisle && a.side === b.side
}

/** Mặt kệ (một bên của một dãy) chứa ô cần tới, dựng từ các ô có thật trong kho. Không có ô đó thì `null`, không đoán. */
export function buildShelfFace(bins: readonly BinLike[], target: BinPlace): ShelfFace | null {
  const racks = new Map<number, ShelfRack>()
  let tiers = 0
  let found = false
  for (const bin of bins) {
    const place = parseBinPlace(bin.binCode)
    if (!place || !sameFace(place, target)) continue
    const isTarget = place.rack === target.rack && place.tier === target.tier && place.cell === target.cell
    if (bin.isActive === false && !isTarget) continue
    if (isTarget) found = true
    const rack = racks.get(place.rack) ?? { rack: place.rack, cells: 0, bins: [] }
    rack.cells = Math.max(rack.cells, place.cell)
    rack.bins.push({ tier: place.tier, cell: place.cell, filled: (bin.quantityOnHandTotal ?? 0) > 0 })
    racks.set(place.rack, rack)
    tiers = Math.max(tiers, place.tier)
  }
  return found ? { racks: [...racks.values()].sort((a, b) => a.rack - b.rack), tiers } : null
}

/** Dãy nhiều kệ hơn bề ngang màn thì chỉ vẽ các kệ quanh kệ cần tới. */
export function racksAround(racks: readonly ShelfRack[], target: number, max: number): ShelfRack[] {
  const at = racks.findIndex((row) => row.rack === target)
  const size = Math.max(1, max)
  if (at < 0 || racks.length <= size) return [...racks]
  const start = Math.min(racks.length - size, Math.max(0, at - Math.floor((size - 1) / 2)))
  return racks.slice(start, start + size)
}

const two = (value: number): string => String(value).padStart(2, '0')

export function placeTitle(p: BinPlace, vi: boolean): string {
  if (vi) return `Khu ${p.zone}, dãy D${String(p.aisle)}, kệ ${p.side === 'T' ? 'trái' : 'phải'} ${two(p.rack)}`
  return `Zone ${p.zone}, aisle D${String(p.aisle)}, ${p.side === 'T' ? 'left' : 'right'} rack ${two(p.rack)}`
}

export function placeDetail(p: BinPlace, vi: boolean): string {
  const bottom = p.tier === 1 ? (vi ? ' (dưới cùng)' : ' (bottom)') : ''
  return vi ? `Tầng ${two(p.tier)}${bottom}, ô ${String(p.cell)}` : `Level ${two(p.tier)}${bottom}, bin ${String(p.cell)}`
}

/** Đường đi từ ô đang đứng sang ô kế, chỉ nói phần thay đổi. */
export function nextPlace(from: BinPlace | null, toCode: string, vi: boolean): string {
  const to = parseBinPlace(toCode)
  if (!to) return toCode
  const spot = vi ? `tầng ${two(to.tier)}, ô ${String(to.cell)}` : `level ${two(to.tier)}, bin ${String(to.cell)}`
  if (!from || from.zone !== to.zone) return `${placeTitle(to, vi).replace(/^K/, 'k').replace(/^Z/, 'z')}, ${spot}`
  if (from.aisle !== to.aisle) {
    return vi
      ? `dãy D${String(to.aisle)}, kệ ${to.side === 'T' ? 'trái' : 'phải'} ${two(to.rack)}, ${spot}`
      : `aisle D${String(to.aisle)}, ${to.side === 'T' ? 'left' : 'right'} rack ${two(to.rack)}, ${spot}`
  }
  if (from.side !== to.side) {
    return vi
      ? `bên ${to.side === 'T' ? 'trái' : 'phải'} lối đi, kệ ${two(to.rack)}, ${spot}`
      : `${to.side === 'T' ? 'left' : 'right'} side, rack ${two(to.rack)}, ${spot}`
  }
  if (from.rack !== to.rack) return `${vi ? 'kệ' : 'rack'} ${two(to.rack)}, ${spot}`
  return `${vi ? 'cùng kệ' : 'same rack'}, ${spot}`
}
