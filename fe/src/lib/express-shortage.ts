/**
 * AOFP-563 — thiếu hàng hỏa tốc: chờ khách / cho phép hoàn tất lấy dù thiếu món đã đồng ý.
 * Chỉ hỏa tốc (`customerConfirmation.express`) dùng đếm ngược + copy riêng; nhóm thường giữ UI cũ.
 */

import type { CustomerConfirmation } from '../types/order-groups'

export type { CustomerConfirmation, ShortAllowance, ShortItem } from '../types/order-groups'

/** Đang chờ khách xác nhận thiếu hàng (hỏa tốc hoặc thường). */
export function isWaitingCustomer(
  confirmation: CustomerConfirmation | null | undefined,
): boolean {
  return Boolean(confirmation?.deadlineAt)
}

/** Đang chờ khách xác nhận thiếu hàng hỏa tốc (đếm ngược + copy riêng). */
export function isWaitingExpressCustomer(
  confirmation: Pick<CustomerConfirmation, 'express'> | null | undefined,
): boolean {
  return confirmation?.express === true
}

/** Còn dưới 5 phút tới hạn → nhấn đỏ trên badge. */
export function expressWaitUrgent(deadlineAt: string, nowMs: number = Date.now()): boolean {
  const end = Date.parse(deadlineAt)
  if (!Number.isFinite(end)) return false
  return end - nowMs > 0 && end - nowMs < 5 * 60_000
}

/** Dòng hiển thị món thiếu: SKU × số (+ mã đơn / người nhận nếu có). */
export function formatShortItemLine(
  item: { orderId: string; sku: string; quantity: number },
  orders: Array<{ id: string; platformOrderId?: string; recipientName?: string }> | undefined,
): string {
  const order = orders?.find((row) => row.id === item.orderId)
  const parts = [`${item.sku} × ${item.quantity}`]
  if (order?.platformOrderId) parts.push(order.platformOrderId)
  if (order?.recipientName?.trim()) parts.push(order.recipientName.trim())
  return parts.join(' · ')
}

/** Số cái khách đã cho phép thiếu trên dòng lấy hàng (BE `short_allowed_quantity`). */
export function shortAllowedQty(line: { short_allowed_quantity?: number | null }): number {
  const n = line.short_allowed_quantity
  return typeof n === 'number' && n > 0 ? n : 0
}

/** Dòng đủ để «Hoàn tất lấy hàng»: đã lấy >= đặt − phần khách đồng ý thiếu. */
export function lineCompleteEnough(line: {
  quantity: number
  qtyPicked?: number
  picked_quantity?: number | null
  short_allowed_quantity?: number | null
}): boolean {
  const picked =
    typeof line.qtyPicked === 'number'
      ? line.qtyPicked
      : typeof line.picked_quantity === 'number'
        ? line.picked_quantity
        : 0
  return picked >= line.quantity - shortAllowedQty(line)
}

/** «còn 12 phút» / «còn 45 giây» / «đã hết hạn». `nowMs` để test. */
export function formatExpressWaitRemaining(
  deadlineAt: string,
  vi: boolean,
  nowMs: number = Date.now(),
): string {
  const end = Date.parse(deadlineAt)
  if (!Number.isFinite(end)) return vi ? '—' : '—'
  const ms = end - nowMs
  if (ms <= 0) return vi ? 'đã hết hạn' : 'deadline passed'
  const totalSec = Math.ceil(ms / 1000)
  if (totalSec < 60) {
    return vi ? `còn ${totalSec} giây` : `${totalSec}s left`
  }
  const minutes = Math.ceil(totalSec / 60)
  return vi ? `còn ${minutes} phút` : `${minutes} min left`
}
