import type { PackingPlan, PackingPlanParcel } from '../../types/packing-plan'

/** Kiện nhận được món: cùng đơn của món, hoặc cùng bài gộp một người nhận (khớp luật BE). */
export function moveTargets(plan: PackingPlan, source: PackingPlanParcel, itemKey: string): PackingPlanParcel[] {
  const owner = source.placements?.find((p) => p.itemKey === itemKey)?.orderId ?? source.orderId
  return plan.parcels.filter((parcel) => {
    if (parcel.parcelNo === source.parcelNo) return false
    if (source.shareGroup && parcel.shareGroup === source.shareGroup) return true
    const orders = parcel.orderIds?.length ? parcel.orderIds : [parcel.orderId]
    return Boolean(owner) && orders.includes(owner as string)
  })
}

/** Có gì để chuyển không: nhiều hơn một kiện, hoặc một kiện có từ hai món (tách được). */
export function canMoveAnyItem(plan: PackingPlan): boolean {
  return plan.parcels.some((parcel) => (parcel.placements?.length ?? 0) > 1) || plan.parcels.length > 1
}

/** Mỗi SKU một lựa chọn (các cái cùng SKU giống nhau, chuyển cái nào cũng được), xếp theo mã. */
export function skuChoices(placements: { itemKey: string; sku: string }[]): { sku: string; itemKey: string; count: number }[] {
  const bySku = new Map<string, { sku: string; itemKey: string; count: number }>()
  for (const p of placements) {
    const seen = bySku.get(p.sku)
    if (seen) seen.count += 1
    else bySku.set(p.sku, { sku: p.sku, itemKey: p.itemKey, count: 1 })
  }
  return [...bySku.values()].sort((a, b) => a.sku.localeCompare(b.sku))
}
