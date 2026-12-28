import { formatVnd } from '../../lib/unit-cost'
import type { BinCostLevel, BinCostRecord } from '../../types/warehouse-admin'

/** Bảng mức giá chỉ hiện từng này dòng, phần còn lại xem ở tab Lô hàng. */
export const MAX_COST_ROWS = 5

/** Một mã trong ô kèm giá nhập của nó. `cost` null = có hàng mà máy chủ không có lô nào. */
export type BinSkuCost = {
  assignmentId: string
  label: string
  quantity: number
  cost: BinCostRecord | null
}

/**
 * Mức giá từ gấp đôi trở lên, hoặc từ một nửa trở xuống, so với mức giá ở giữa: hay gặp khi gõ thừa hoặc thiếu số 0.
 * Số mức giá chẵn thì không có mức ở giữa, so với mức gần nhất: có đúng hai giá lệch nhau xa thì cả hai cùng bị nhắc.
 */
export function oddCosts(levels: readonly BinCostLevel[]): Set<number> {
  const prices = levels
    .flatMap((level) => (level.unitCostVnd === null ? [] : [level.unitCostVnd]))
    .sort((a, b) => a - b)
  const low = prices[Math.floor((prices.length - 1) / 2)]
  const high = prices[Math.floor(prices.length / 2)]
  if (low === undefined || high === undefined || prices.length < 2) return new Set()
  return new Set(prices.filter((price) => price >= low * 2 || price * 2 <= high))
}

export type BinCostSummary = {
  price: string
  /** Dòng chữ nhỏ dưới giá; tối đa một dòng để cột không cao quá hai dòng. */
  note: string | null
  odd: boolean
}

/** null = ô không có hàng. */
export function summarizeBinCost(skus: readonly BinSkuCost[], vi: boolean): BinCostSummary | null {
  const stocked = skus.filter((sku) => sku.quantity > 0 || sku.cost !== null)
  if (stocked.length === 0) return null
  const levels = stocked.flatMap((sku) => sku.cost?.levels ?? [])
  const prices = levels.flatMap((level) => (level.unitCostVnd === null ? [] : [level.unitCostVnd]))
  if (prices.length === 0) return { price: vi ? 'Chưa có giá' : 'No cost', note: null, odd: false }

  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const price = min === max ? formatVnd(min) : `${min.toLocaleString('vi-VN')} – ${formatVnd(max)}`
  if (stocked.some((sku) => oddCosts(sku.cost?.levels ?? []).size > 0)) {
    return { price, note: vi ? 'Giá lạ, kiểm lại' : 'Unusual price, check', odd: true }
  }
  const count = new Set(prices).size
  const lots = stocked.reduce((sum, sku) => sum + (sku.cost?.lotCount ?? 0), 0)
  if (count > 1) return { price, note: vi ? `${count} mức giá, ${lots} lô` : `${count} prices, ${lots} lots`, odd: false }
  if (levels.some((level) => level.unitCostVnd === null) || stocked.some((sku) => sku.cost === null)) {
    return { price, note: vi ? 'Còn hàng chưa có giá' : 'Some without cost', odd: false }
  }
  return { price, note: levels.some((level) => level.estimated) ? (vi ? 'ước tính' : 'estimated') : null, odd: false }
}
