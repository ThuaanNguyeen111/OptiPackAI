import type { ColorRecord } from '../../../api/catalog.api'
import type { Cell } from './bin-rules'
import type { Names } from './bin-text'

export type Look = { name: string | null; code: string; product: string; color: string; hex: string | null; size: string; more: number; /** Đã gán mã nhưng đang không có hàng. */ waiting: boolean; plannedOnly: boolean; type: string }

/** Thứ cần đọc ở một ô: hàng đang có, mã đã gán nếu chưa có hàng, hoặc hàng dự kiến nếu ô trống. */
export function lookOf(cell: Cell, colors: Map<string, ColorRecord>, names: Names): Look {
  const top = cell.rows[0]
  const d = cell.bin.designated
  const code = top ? (top.masterSku ?? top.sellerSku) : ''
  const parts = code.split('-')
  const known = top?.masterSku && parts.length >= 4 && colors.has(parts[2] ?? '')
  const colorCode = top ? (known ? parts[2] : undefined) : d?.colorCode
  return {
    name: top?.productName ?? null,
    code,
    product: known ? parts.slice(0, 2).join('-') : '',
    color: names.color(colorCode),
    hex: colors.get(colorCode ?? '')?.hex ?? null,
    size: top ? (known ? parts.slice(3).join('-') : '') : (d?.size ?? ''),
    more: Math.max(0, cell.rows.filter((row) => cell.stock === 0 || row.quantityOnHand > 0).length - 1),
    waiting: cell.stock === 0 && top !== undefined,
    plannedOnly: !top,
    type: names.category(d?.categoryCode),
  }
}
