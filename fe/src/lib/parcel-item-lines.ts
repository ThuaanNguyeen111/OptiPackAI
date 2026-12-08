import { platformName } from './consolidation-display'
import type { PackingPlan, PackingPlanParcel } from '../types/packing-plan'

export type ParcelSkuLine = {
  sku: string
  total: number
  scanned: number
  /** Món đã quét gần nhất của SKU này — đích của thao tác "gỡ 1 cái". */
  lastScannedKey: string | null
}

export type ParcelOrderBlock = {
  key: string
  /** "sàn · mã đơn · người nhận"; rỗng khi kế hoạch không có thông tin. */
  heading: string
  items: ParcelSkuLine[]
}

/** Món của một kiện, gom theo đơn rồi theo SKU, kèm số đã quét. */
export function groupParcelItems(
  parcel: PackingPlanParcel,
  orders: PackingPlan['orders'],
  /** Kế hoạch không lưu tên sàn; nơi gọi tra từ nhóm đơn. */
  platformOf?: (orderId: string) => string,
): ParcelOrderBlock[] {
  const scans = parcel.scans ?? []
  const placements = parcel.placements ?? []
  // Kiện xếp tay không có toạ độ: chỉ còn các món đã quét để liệt kê.
  const source: { itemKey: string; sku: string; orderId?: string | null }[] =
    placements.length > 0 ? placements : scans
  const singleOrder = (parcel.orderIds?.length ?? 0) < 2
  const scanOrder = new Map(scans.map((scan, index) => [scan.itemKey, index]))
  const blocks = new Map<string, Map<string, ParcelSkuLine & { lastIndex: number }>>()

  for (const item of source) {
    const orderId = item.orderId ?? (singleOrder ? parcel.orderId : null) ?? ''
    const lines = blocks.get(orderId) ?? new Map<string, ParcelSkuLine & { lastIndex: number }>()
    const line = lines.get(item.sku) ?? { sku: item.sku, total: 0, scanned: 0, lastScannedKey: null, lastIndex: -1 }
    line.total += 1
    const index = scanOrder.get(item.itemKey)
    if (index !== undefined) {
      line.scanned += 1
      if (index > line.lastIndex) {
        line.lastIndex = index
        line.lastScannedKey = item.itemKey
      }
    }
    lines.set(item.sku, line)
    blocks.set(orderId, lines)
  }

  return [...blocks].map(([orderId, lines]) => {
    const order = orders.find((row) => row.orderId === orderId)
    const orderIndex = parcel.orderIds?.indexOf(orderId) ?? -1
    const code = order?.platformOrderId ?? parcel.platformOrderIds?.[orderIndex] ?? (singleOrder ? parcel.platformOrderId : null)
    const name = order?.recipientName ?? (singleOrder ? parcel.recipientName : null)
    return {
      key: orderId,
      heading: [code && platformOf ? platformName(platformOf(orderId)) : null, code, name].filter(Boolean).join(' · '),
      items: [...lines.values()].map(({ sku, total, scanned, lastScannedKey }) => ({
        sku,
        total,
        scanned,
        lastScannedKey,
      })),
    }
  })
}
