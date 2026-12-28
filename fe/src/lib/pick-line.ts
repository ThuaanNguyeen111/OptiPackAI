import { placedOnTray } from '../pages/warehouse-tray-count'
import type { WarehousePickingListItem } from '../types/warehouse-admin'

export type PickLine = {
  /** `${group_id}|${sku}` — duy nhất cả khi lấy chung nhiều nhóm. */
  key: string
  group_id: string
  sku: string
  /** Tên và phân loại hàng lấy từ đơn; `null` thì chỉ hiện SKU. */
  name: string | null
  variation: string | null
  quantity: number
  length_cm: number
  width_cm: number
  height_cm: number
  weight_kg: number
  is_fragile: boolean
  zone_code: string
  bin_code: string
  bin_location_id: string | null
  master_sku: string | null
  other_bins: WarehousePickingListItem['other_bins']
  oldest_lot: WarehousePickingListItem['oldest_lot']
  order_allocations: WarehousePickingListItem['order_allocations']
  /** 21/12/2026 — số còn phải lấy chia theo ô (khu lấy hàng trước, rồi dự trữ). */
  pick_plan: WarehousePickingListItem['pick_plan']
  pick_plan_shortfall: number
  /** 23/12/2026 — ô đã lấy: tồn trước / sau. */
  picked_bins: WarehousePickingListItem['picked_bins']
  qtyPicked: number
  remainingStock: number | null
  /** AOFP-563 — khách đã đồng ý thiếu; Hoàn tất được khi qtyPicked >= quantity − số này. */
  short_allowed_quantity: number
}

export type PickTray = {
  /** `${groupId}|${orderId}` */
  key: string
  groupId: string
  groupCode: string | null
  orderId: string
  label: string
  recipientName: string
  /** Tên sàn của đơn; rỗng khi máy chủ không trả. */
  platform: string
}

export type TrayCounts = Record<string, number>

export function trayCountKey(line: Pick<PickLine, 'group_id' | 'sku'>, orderId: string): string {
  return `${line.group_id}|${line.sku}|${orderId}`
}

export const pickLineName = (line: Pick<PickLine, 'name' | 'sku'>): string => line.name?.trim() || line.sku

export const isLineDone = (line: Pick<PickLine, 'qtyPicked' | 'quantity'>): boolean => line.qtyPicked >= line.quantity

/** Số cái của món này còn phải bỏ vào một khay. */
export function trayStillNeeds(line: PickLine, orderId: string, counts: TrayCounts): number {
  const need = line.order_allocations.filter((row) => row.order_id === orderId).reduce((sum, row) => sum + row.quantity, 0)
  return Math.max(0, need - placedOnTray(line.order_allocations, orderId, line.qtyPicked, counts[trayCountKey(line, orderId)] ?? 0))
}

/** "Khay C 1 cái, E 2 cái" · "Mỗi khay 1 cái: A, D" · từ ba khay: "Khay A 1, B 1, E 2" · đủ mọi khay: "Mỗi khay 1 cái". */
export function traySentence(line: PickLine, trays: readonly PickTray[], vi: boolean): string {
  const rows = line.order_allocations.map((row) => ({
    label: trays.find((tray) => tray.groupId === line.group_id && tray.orderId === row.order_id)?.label ?? '?',
    quantity: row.quantity,
  })).sort((a, b) => a.label.localeCompare(b.label))
  const first = rows[0]
  if (!first) return ''
  const same = rows.length > 1 && rows.every((row) => row.quantity === first.quantity)
  if (same && rows.length === trays.filter((tray) => tray.groupId === line.group_id).length) {
    return vi ? `Mỗi khay ${String(first.quantity)} cái` : `${String(first.quantity)} per tray`
  }
  if (same && rows.length === 2) {
    const labels = rows.map((row) => row.label).join(', ')
    return vi ? `Mỗi khay ${String(first.quantity)} cái: ${labels}` : `${String(first.quantity)} per tray: ${labels}`
  }
  const unit = rows.length > 2 || !vi ? '' : ' cái'
  return `${vi ? 'Khay' : 'Tray'} ${rows.map((row) => `${row.label} ${String(row.quantity)}${unit}`).join(', ')}`
}

/** Tên dài thì rút họ và chữ lót đầu ("Nguyễn Hoàng Bảo Trâm" → "N. Bảo Trâm"). */
export function shortRecipient(name: string, max = 14): string {
  const words = name.trim().split(/\s+/)
  if (name.length <= max || words.length < 3) return name
  return `${words[0]![0]!}. ${words.slice(-2).join(' ')}`
}

/**
 * Mã đang gõ đã chắc chắn sai chưa: không phải đoạn đầu của mã nào trong danh sách.
 * Đang gõ dở một mã đúng thì chưa báo sai.
 */
export function isWrongScan(lines: readonly PickLine[], scanned: string): boolean {
  const value = scanned.trim().toLowerCase()
  if (!value) return false
  return !lines.some((line) =>
    [line.sku, line.master_sku, line.bin_code, `${line.bin_code} ${line.sku}`, ...line.other_bins.map((bin) => bin.bin_code), ...line.pick_plan.map((step) => step.bin_code)].some(
      (code) => Boolean(code) && code!.toLowerCase().startsWith(value),
    ),
  )
}
