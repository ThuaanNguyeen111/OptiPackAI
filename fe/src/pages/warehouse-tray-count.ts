export type TrayAllocation = {
  order_id: string
  quantity: number
}

/**
 * Số món của một dòng đã xếp vào một khay.
 * SKU chỉ thuộc một đơn: số đã quét trên máy chủ là số đã xếp vào khay đó.
 * Bộ đếm phiên mất khi tải lại trang, không được tính khay thành thiếu.
 * SKU chia nhiều đơn vẫn dùng bộ đếm phiên, vì máy chủ không biết món nào vào khay nào —
 * trừ khi đã lấy đủ cả dòng: khi đó khay nào cũng đủ (AOFP-535).
 */
export function placedOnTray(
  allocations: readonly TrayAllocation[] | null | undefined,
  orderId: string,
  qtyPicked: number,
  sessionCount: number,
): number {
  const rows = allocations ?? []
  const mine = rows.filter((row) => row.order_id === orderId)
  if (mine.length === 0) return 0
  const cap = mine.reduce((sum, row) => sum + row.quantity, 0)
  if (qtyPicked >= rows.reduce((sum, row) => sum + row.quantity, 0)) return cap
  const orderIds = new Set(rows.map((row) => row.order_id))
  const counted = orderIds.size === 1 ? Math.max(sessionCount, qtyPicked) : sessionCount
  return Math.min(cap, Math.max(0, counted))
}

/**
 * Số món đã lấy nhưng chưa xếp vào khay nào (SKU chia ≥ 2 đơn).
 * Lấy đủ cả dòng thì khay nào cũng đủ → 0 (AOFP-535).
 */
export function unplacedOnTrays(
  allocations: readonly TrayAllocation[] | null | undefined,
  qtyPicked: number,
  sessionCounts: Readonly<Record<string, number>>,
): number {
  const rows = allocations ?? []
  const orderIds = [...new Set(rows.map((row) => row.order_id))]
  if (orderIds.length < 2 || qtyPicked < 1) return 0
  const placed = orderIds.reduce((sum, id) => sum + placedOnTray(rows, id, qtyPicked, sessionCounts[id] ?? 0), 0)
  return Math.max(0, qtyPicked - placed)
}
