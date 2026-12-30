// Cỡ khung kệ lớn (RackMap), tính riêng để khung chứa chừa đúng chỗ trước khi vẽ.
import type { ShelfRack } from '../../../lib/shelf-map'
import type { ShelfMark } from './ShelfMap'

export const TOP = 6
export const POST = 6
export const TAG = 24
const FOOT = 24
export const LABEL = 37
export const tagText = (mark: ShelfMark, many: boolean, vi: boolean): string => (many ? `${vi ? 'Ô' : 'Bin'} ${String(mark.cell)}, ${mark.text.charAt(0).toLowerCase()}${mark.text.slice(1)}` : mark.text)
const tagWidth = (text: string): number => Math.ceil(text.length * 8.6 + 16)

export type RackLayout = { cellWidth: number; rowHeight: number; tagged: boolean; /** Bề rộng cột nhãn tối thiểu: nhãn đổi chữ thì kệ không nhích. */ tag?: number }

export function rackSize(rack: ShelfRack, tiers: number, marks: readonly ShelfMark[], layout: RackLayout, vi: boolean): { width: number; height: number; x: number; tag: number } {
  const own = layout.tagged && marks.length > 0 ? Math.max(...marks.map((mark) => tagWidth(tagText(mark, marks.length > 1, vi)))) + 10 : 0
  const tag = own > 0 ? Math.max(own, layout.tag ?? 0) : 0
  const x = tag + LABEL
  return { width: x + POST + Math.max(1, rack.cells) * layout.cellWidth, height: TOP + tiers * layout.rowHeight + FOOT, x, tag }
}
