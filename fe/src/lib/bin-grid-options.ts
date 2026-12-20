import type { BinGridOption } from '../components/ui/BinGridPicker'
import type { BinLocationRecord, WarehouseZoneRecord } from '../types/warehouse-admin'

type SkuRow = { binLocationId: string; sellerSku: string; quantityOnHand?: number }

/** Lưới chọn ô: theo thứ tự khu, mã khu làm nhóm, SKU và tồn còn lại hiện trong ô. */
export function toBinGridOptions(
  bins: readonly BinLocationRecord[],
  zones: readonly WarehouseZoneRecord[],
  assignments: readonly SkuRow[],
): BinGridOption[] {
  const skusOf = (binId: string): BinGridOption['skus'] => {
    const totals = new Map<string, { quantity: number; known: boolean }>()
    for (const row of assignments) {
      if (row.binLocationId !== binId) continue
      const current = totals.get(row.sellerSku) ?? { quantity: 0, known: true }
      if (typeof row.quantityOnHand === 'number') current.quantity += row.quantityOnHand
      else current.known = false
      totals.set(row.sellerSku, current)
    }
    if (totals.size === 0) return undefined
    return [...totals.entries()].map(([sku, row]) => ({
      sku,
      quantity: row.known ? row.quantity : null,
    }))
  }
  const option = (bin: BinLocationRecord, group?: string, groupName?: string): BinGridOption => {
    const skus = skusOf(bin.id)
    return {
      id: bin.id,
      code: bin.binCode || bin.id,
      sku: skus ? skus.map((line) => line.sku).join(', ') : null,
      ...(skus ? { skus } : {}),
      ...(group ? { group } : {}),
      ...(groupName ? { groupName } : {}),
    }
  }
  const known = new Set(zones.map((zone) => zone.id))
  return [
    ...zones.flatMap((zone) =>
      bins
        .filter((bin) => bin.zoneId === zone.id)
        .map((bin) => option(bin, zone.zoneCode, zone.zoneName.trim() || undefined)),
    ),
    ...bins.filter((bin) => !known.has(bin.zoneId)).map((bin) => option(bin)),
  ]
}
