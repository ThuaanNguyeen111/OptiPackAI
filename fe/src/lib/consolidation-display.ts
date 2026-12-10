/**
 * FE-only helpers for consolidation display.
 *
 * 🔄 10/12/2026: nhóm ≥2 nền tảng khác nhau (VD AURELLE + Chợ Phiên)
 * hiện "Gộp đa sàn (N đơn)" — N = số đơn, không còn "Gộp N sàn".
 * Cùng sàn vẫn "Đơn gộp" / "Đơn lẻ". Hướng B detach (localStorage) giữ nguyên.
 */

import { displayOrderNumber } from '../types/marketplace-orders'
import { platformName } from './platforms'

const DETACH_STORAGE_KEY = 'optipack.detached-from-group.v1'

export type ConsolidationMember = {
  id: string
  platform: string
  platformOrderId: string
  platformOrderNumber?: string
  status?: string
}

export function distinctPlatforms(
  members: Array<{ platform: string }>,
): string[] {
  return [
    ...new Set(
      members
        .map((m) => m.platform.trim().toLowerCase())
        .filter(Boolean),
    ),
  ]
}

/** True khi nhóm có ≥2 sàn — hiện chỉ xuất hiện ở DEMO FE, không phải live BE. */
export function isMultiPlatformGroup(
  members: Array<{ platform: string }>,
): boolean {
  return distinctPlatforms(members).length >= 2
}

export function displayPlatformOrderId(member: {
  platformOrderId: string
  platformOrderNumber?: string
}): string {
  return displayOrderNumber(member)
}

/** Chuỗi mã đơn từng sàn, VD: "Lazada #123 · TikTok #456" */
export function formatPlatformOrderIds(
  members: ConsolidationMember[],
  locale: 'vi' | 'en' = 'vi',
): string {
  if (members.length === 0) return locale === 'vi' ? 'Chưa có mã đơn' : 'No order IDs'
  return members
    .map((m) => `${platformName(m.platform)} #${displayPlatformOrderId(m)}`)
    .join(' · ')
}

function readDetachMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(DETACH_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    return parsed as Record<string, string[]>
  } catch {
    return {}
  }
}

function writeDetachMap(map: Record<string, string[]>): void {
  localStorage.setItem(DETACH_STORAGE_KEY, JSON.stringify(map))
}

export function getDetachedOrderIds(groupKey: string): string[] {
  return readDetachMap()[groupKey] ?? []
}

export function isOrderDetachedFromGroup(
  groupKey: string,
  orderId: string,
): boolean {
  return getDetachedOrderIds(groupKey).includes(orderId)
}

/** Hướng B: gỡ đơn đã hủy khỏi group (FE demo, không gọi BE). */
export function detachOrderFromGroup(
  groupKey: string,
  orderId: string,
): void {
  const map = readDetachMap()
  const current = new Set(map[groupKey] ?? [])
  current.add(orderId)
  map[groupKey] = [...current]
  writeDetachMap(map)
}

export function filterActiveGroupMembers<T extends { id: string }>(
  groupKey: string,
  members: T[],
): T[] {
  const detached = new Set(getDetachedOrderIds(groupKey))
  return members.filter((m) => !detached.has(m.id))
}

export function consolidationBadgeLabel(
  multiPlatform: boolean,
  orderCount: number,
  locale: 'vi' | 'en' = 'vi',
  compact = false,
): { label: string; tone: 'primary' | 'default' | 'warning' } {
  // ≥2 nền tảng khác (AURELLE + Chợ Phiên, Lazada + website…) → Gộp đa sàn (N đơn)
  if (multiPlatform) {
    const orders = Math.max(orderCount, 2)
    return {
      label:
        locale === 'vi'
          ? `Gộp đa sàn (${orders} đơn)`
          : `Multi-platform (${orders})`,
      tone: 'warning',
    }
  }
  // Cùng sàn + cùng khách/địa chỉ → Đơn gộp
  if (orderCount > 1) {
    return {
      label: compact
        ? locale === 'vi'
          ? 'Đơn gộp'
          : 'Grouped'
        : locale === 'vi'
          ? `Đơn gộp (${orderCount} đơn · cùng sàn)`
          : `Grouped (${orderCount} · same platform)`,
      tone: 'primary',
    }
  }
  return {
    label: locale === 'vi' ? 'Đơn lẻ' : 'Standalone',
    tone: 'default',
  }
}
