/**
 * AOFP-772 — thứ tự đặt món trong một kiện. Bản chép của BE (be/src/modules/packing/utils/placement-order.util.ts)
 * để báo ngay trên màn; BE vẫn kiểm lại. Luật duy nhất: món đỡ bên dưới phải được đặt trước món nằm trên nó.
 */
export type OrderedPlacement = { itemKey: string; step: number; x: number; y: number; z: number; dx: number; dy: number; dz: number }

function overlapsInPlan(a: OrderedPlacement, b: OrderedPlacement): boolean {
  return a.x < b.x + b.dx && b.x < a.x + a.dx && a.y < b.y + b.dy && b.y < a.y + a.dy
}

/** Các món đỡ ngay bên dưới từng món, tính theo hình học. */
export function supportsOf(placements: readonly OrderedPlacement[]): Map<string, string[]> {
  const supports = new Map<string, string[]>()
  for (const p of placements) {
    supports.set(
      p.itemKey,
      placements.filter((q) => q.itemKey !== p.itemKey && p.z > 0 && q.z + q.dz === p.z && overlapsInPlan(p, q)).map((q) => q.itemKey),
    )
  }
  return supports
}

export type OrderViolation = { step: number; itemKey: string; missing: string[] }

/** Bước đầu tiên đặt một món khi món đỡ bên dưới chưa có; null = thứ tự hợp lệ. Thứ tự chưa đủ món vẫn kiểm được phần đã chọn. */
export function firstOrderViolation(placements: readonly OrderedPlacement[], order: readonly string[]): OrderViolation | null {
  const supports = supportsOf(placements)
  const placed = new Set<string>()
  for (const [index, key] of order.entries()) {
    const missing = (supports.get(key) ?? []).filter((below) => !placed.has(below))
    if (missing.length > 0) return { step: index + 1, itemKey: key, missing }
    placed.add(key)
  }
  return null
}

/** VD "Bước 2: ATHUN-021 nằm trên KINH-001, phải đặt KINH-001 trước." */
export function describeOrderViolation(violation: OrderViolation, nameOf: (itemKey: string) => string, vi: boolean): string {
  const below = violation.missing.map(nameOf).join(', ')
  return vi
    ? `Bước ${String(violation.step)}: ${nameOf(violation.itemKey)} nằm trên ${below}, phải đặt ${below} trước.`
    : `Step ${String(violation.step)}: ${nameOf(violation.itemKey)} sits on ${below}; place ${below} first.`
}
