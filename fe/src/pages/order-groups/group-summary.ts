import type { DashboardActionQueue } from '../../api/dashboard.api'
import type { IncidentSummary } from '../../api/order-groups.api'
import type { MarketplacePlatform } from '../../lib/platforms'
import type { OrderGroup } from '../../types/order-groups'

/** Bộ lọc của trang Nhóm đơn, lưu trên địa chỉ. */
export type GroupFilter = {
  /** Chặng (nhiều trạng thái); null khi chọn một trạng thái cụ thể hoặc Tất cả. */
  stage: string | null
  status: string | null
  express: boolean
  shortage: boolean
  overdue: boolean
  /** Hỏa tốc còn tối đa 60 phút tới hạn đóng gói. */
  dueSoon: boolean
  /** Sàn đang lọc (Tổng quan mang sang); null = mọi sàn. */
  platform: MarketplacePlatform | null
}

/** Chưa đóng gói xong: chỉ các bước này mới tính trễ hạn đóng gói. */
const PRE_PACK_STATUSES = ['awaiting_packaging', 'picking', 'picked', 'partial_needs_review', 'pending_approval', 'approved_for_packing']

/** Hỏa tốc quá hạn, cùng luật với số ở Tổng quan. Cờ `isOverdue` không tắt khi nhóm đã đóng xong nên không dùng để đếm. */
export function isExpressPackOverdue(group: OrderGroup, now = Date.now()): boolean {
  if (group.orderPriority !== 'express' || !group.packagingDeadline) return false
  return PRE_PACK_STATUSES.includes(group.fulfillmentStatus) && new Date(group.packagingDeadline).getTime() < now
}

export type CardTone = 'danger' | 'warning' | 'neutral'

export type Card = {
  key: string
  label: string
  value: number
  /** Dòng phụ nhỏ dưới nhãn (VD "2 đã trễ · 1 sắp trễ"). */
  hint?: string
  /** Giải thích dài hơn, hiện khi rê chuột. */
  description?: string
  tone: CardTone
  /** Bộ lọc áp khi bấm thẻ; không có = thẻ chỉ đọc hoặc là liên kết. */
  filter?: GroupFilter
  /** Đường dẫn khi bấm (dùng thay cho bộ lọc). */
  to?: string
}

export const NO_FILTER: GroupFilter = { stage: null, status: null, express: false, shortage: false, overdue: false, dueSoon: false, platform: null }

export function buildSummaryCards(
  queue: DashboardActionQueue | null,
  incidents: IncidentSummary | null,
  vi: boolean,
  incidentsPath: string | null,
  /** Số đếm đang theo sàn nào thì bấm thẻ cũng giữ sàn đó. */
  platform: GroupFilter['platform'] = null,
): Card[] {
  const base: GroupFilter = { ...NO_FILTER, platform }
  const cards: Card[] = []
  if (queue) {
    cards.push({
      key: 'review',
      label: vi ? 'Lấy thiếu · chờ duyệt' : 'Short pick · to review',
      description: vi
        ? 'Kho báo thiếu khi lấy hàng; cần chọn giao phần có sẵn hoặc lấy lại.'
        : 'Picker reported missing items; choose ship what is there or re-pick.',
      value: queue.partialNeedsReview,
      tone: 'danger',
      filter: { ...base, status: 'partial_needs_review' },
    })
    cards.push({
      key: 'shortage',
      label: vi ? 'Kho không đủ hàng' : 'Not enough stock',
      description: vi
        ? 'Tồn kho không đủ để giữ cho đơn; cần nhập thêm hàng.'
        : 'Stock cannot cover the orders; receive more stock.',
      value: queue.stockShortageGroups,
      tone: 'danger',
      filter: { ...base, shortage: true },
    })
    const lateTotal = queue.expressOverdue + queue.expressDueSoon
    cards.push({
      key: 'express',
      label: vi ? 'Hỏa tốc sắp trễ' : 'Express due soon',
      description: vi ? 'Gồm cả nhóm hỏa tốc đã quá hạn.' : 'Includes express groups already late.',
      value: lateTotal,
      hint:
        lateTotal > 0
          ? vi
            ? `${String(queue.expressOverdue)} đã trễ · ${String(queue.expressDueSoon)} sắp trễ`
            : `${String(queue.expressOverdue)} late · ${String(queue.expressDueSoon)} due soon`
          : undefined,
      tone: queue.expressOverdue > 0 ? 'danger' : 'warning',
      filter: { ...base, express: true, overdue: queue.expressOverdue > 0, dueSoon: queue.expressOverdue === 0 },
    })
  }
  if (incidents) {
    cards.push({
      key: 'incidents',
      label: vi ? 'Sự cố chưa xử lý' : 'Open incidents',
      description: vi ? 'Hàng thiếu, hư hoặc lấy nhầm khi lấy hàng.' : 'Missing, damaged or wrong items found while picking.',
      value: incidents.count,
      hint:
        incidents.count > 0
          ? vi
            ? `${String(incidents.openMissing)} thiếu hàng · ${String(incidents.openDamaged)} hàng hỏng`
            : `${String(incidents.openMissing)} missing · ${String(incidents.openDamaged)} damaged`
          : undefined,
      tone: 'warning',
      to: incidentsPath ?? undefined,
    })
  }
  return cards
}

