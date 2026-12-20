/**
 * FE-only helpers for consolidation display.
 *
 * ĐÃ ĐỔI (2026-09-16, khớp BE sync từ main): `consolidation_key` BE
 * gồm `platform` → live chỉ gộp cùng sàn. Tab/badge "đa sàn" chỉ còn
 * cho dữ liệu DEMO FE; nhóm live `isConsolidated` = "Đơn gộp".
 * Hướng B detach (localStorage) giữ nguyên — không gọi BE.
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

function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/**
 * Các tên người nhận khác nhau trong một nhóm gộp, tên của `first` đứng đầu.
 * So như khoá gộp BE (bỏ dấu, chữ thường): "Nguyễn Văn Đậu" và "nguyen van dau" là một tên.
 * Tên bị sàn che (có "*") không tính là tên khác.
 */
export function distinctRecipientNames(
  members: Array<{ recipientName: string }>,
  first?: { recipientName: string },
): string[] {
  const seen = new Set<string>()
  const names: string[] = []
  for (const member of first ? [first, ...members] : members) {
    const name = member.recipientName.trim()
    if (!name || name.includes('*')) continue
    const key = nameKey(name)
    if (seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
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
): { label: string; tone: 'primary' | 'default' | 'info' } {
  // Đơn của các website (AURELLE, Chợ Phiên) cùng người nhận được BE gộp chung nhóm.
  if (multiPlatform) {
    return {
      label: compact
        ? locale === 'vi'
          ? 'Gộp đa sàn'
          : 'Multi-platform'
        : locale === 'vi'
          ? `Gộp đa sàn (${orderCount} đơn)`
          : `Multi-platform (${orderCount})`,
      // 20/12/2026 — gộp đa sàn là thông tin, không phải cảnh báo (vàng dành cho khác tên người nhận).
      tone: 'info',
    }
  }
  // Live BE: cùng sàn + cùng khách/địa chỉ → Đơn gộp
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
