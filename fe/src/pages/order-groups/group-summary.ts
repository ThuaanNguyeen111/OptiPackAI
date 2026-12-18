import type { DashboardActionQueue } from '../../api/dashboard.api'
import type { IncidentSummary } from '../../api/order-groups.api'

/** Bộ lọc của trang Nhóm đơn, lưu trên địa chỉ. */
export type GroupFilter = {
  /** Chặng (nhiều trạng thái); null khi chọn một trạng thái cụ thể hoặc Tất cả. */
  stage: string | null
  status: string | null
  express: boolean
  shortage: boolean
  overdue: boolean
}

export type CardTone = 'danger' | 'warning' | 'neutral'

export type Card = {
  key: string
  label: string
  value: number
  /** Dòng phụ nhỏ dưới nhãn (VD "2 đã trễ · 1 sắp trễ"). */
  hint?: string
  tone: CardTone
  /** Bộ lọc áp khi bấm thẻ; không có = thẻ chỉ đọc hoặc là liên kết. */
  filter?: GroupFilter
  /** Đường dẫn khi bấm (dùng thay cho bộ lọc). */
  to?: string
}

export const NO_FILTER: GroupFilter = { stage: null, status: null, express: false, shortage: false, overdue: false }

export function buildSummaryCards(
  queue: DashboardActionQueue | null,
  incidents: IncidentSummary | null,
  vi: boolean,
  incidentsPath: string | null,
): Card[] {
  const cards: Card[] = []
  if (queue) {
    cards.push({
      key: 'review',
      label: vi ? 'Cần quyết định lấy thiếu' : 'Pick shortfall to decide',
      value: queue.partialNeedsReview,
      tone: 'danger',
      filter: { ...NO_FILTER, status: 'partial_needs_review' },
    })
    cards.push({
      key: 'shortage',
      label: vi ? 'Thiếu hàng trong kho' : 'Stock shortage',
      value: queue.stockShortageGroups,
      tone: 'danger',
      filter: { ...NO_FILTER, shortage: true },
    })
    const lateTotal = queue.expressOverdue + queue.expressDueSoon
    cards.push({
      key: 'express',
      label: vi ? 'Hỏa tốc sắp trễ / đã trễ' : 'Express late or due soon',
      value: lateTotal,
      hint:
        lateTotal > 0
          ? vi
            ? `${String(queue.expressOverdue)} đã trễ · ${String(queue.expressDueSoon)} sắp trễ`
            : `${String(queue.expressOverdue)} late · ${String(queue.expressDueSoon)} due soon`
          : undefined,
      tone: queue.expressOverdue > 0 ? 'danger' : 'warning',
      filter: { ...NO_FILTER, express: true, overdue: queue.expressOverdue > 0 },
    })
  }
  if (incidents) {
    cards.push({
      key: 'incidents',
      label: vi ? 'Sự cố lấy hàng chưa xử lý' : 'Open pick incidents',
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

