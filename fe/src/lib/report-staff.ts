import type { Operations } from '../api/operations.api'
import { UserRole } from '../types/auth'

/* Xếp hạng nhân viên và gom mục cần xem lại của trang Báo cáo vận hành. */

type Staff = Operations['staff'][number]
export type Ranked = { row: Staff; admin: boolean; /** Hạng, bằng nhau thì cùng hạng (1, 2, 2, 4); Quản trị không xếp hạng. */ rank: number | null; average: number; total: number; days: number }

/** Số đang hiện chỉ có một chữ số lẻ, nên hai người cùng số hiện là bằng nhau. */
const shown = (value: number): number => Math.round(value * 10)

/** Trung bình mỗi ngày làm cao đứng trước, bằng nhau thì tổng nhiều hơn đứng trước nhưng cùng hạng; Quản trị luôn cuối. Ai không làm việc đó thì không có mặt. */
export function rankStaff(staff: readonly Staff[], job: 'pick' | 'pack'): Ranked[] {
  const rows = staff
    .map((row) => ({ row, admin: row.role === UserRole.ADMIN, total: job === 'pick' ? row.units : row.parcels, days: job === 'pick' ? row.pickDays : row.packDays }))
    .filter(({ row, days }) => row.id && days > 0)
    .map((item) => ({ ...item, average: item.total / item.days }))
    .sort((a, b) => Number(a.admin) - Number(b.admin) || shown(b.average) - shown(a.average) || b.total - a.total)
  return rows.map((item) => ({ ...item, rank: item.admin ? null : rows.findIndex((other) => shown(other.average) === shown(item.average)) + 1 }))
}

export type ReviewKind = 'fragile' | 'size' | 'weight' | 'damaged'
const KINDS: Record<string, ReviewKind> = {
  PRODUCT_MORE_FRAGILE_THAN_EXPECTED: 'fragile',
  ITEM_DIMENSION_WRONG: 'size', BOX_TOO_TIGHT: 'size', BOX_TOO_LOOSE: 'size',
  ITEM_WEIGHT_WRONG: 'weight', PRODUCT_WEIGHT_WRONG: 'weight',
  ITEM_DAMAGED: 'damaged',
}
export type Review = { groups: { kind: ReviewKind; codes: { code: string; count: number }[] }[]; /** Câu nguyên văn: lý do khác, hoặc máy chủ chưa tách từng mục. */ lines: string[] }

/** Cùng nhóm mà trùng mã thì cộng số lần. */
export function reviewItems({ suggestionItems, suggestions }: Operations['packing']): Review {
  if (!suggestionItems) return { groups: [], lines: suggestions }
  const groups = new Map<ReviewKind, Map<string, number>>()
  const lines: string[] = []
  suggestionItems.forEach(({ code, reason, count }, at) => {
    const kind = KINDS[reason]
    if (!kind || !code) { if (suggestions[at]) lines.push(suggestions[at]); return }
    const codes = groups.get(kind) ?? new Map<string, number>()
    codes.set(code, (codes.get(code) ?? 0) + count)
    groups.set(kind, codes)
  })
  return { groups: [...groups].map(([kind, codes]) => ({ kind, codes: [...codes].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count) })), lines }
}
