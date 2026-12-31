import type { ListReturnsParams, ReturnSort } from '../api/returns.api'
import type { ReturnRequest, ReturnTab } from '@optipack/ops-core/returns'
import { addDays, vnToday } from './dashboard-range'
import { vnDayStart, vnNextDayStart } from './vn-day'

/** `lost` là kiện mất, hỏng: không phải phiếu nên tải từ API khác. */
export const RETURNS_TABS = ['all', 'need_action', 'warehouse', 'done', 'lost'] as const
export type ReturnsTab = (typeof RETURNS_TABS)[number]

export const SLIP_STATUSES = ['waiting_decision', 'requested', 'awaiting_receipt', 'received', 'closed', 'rejected', 'canceled'] as const
type SlipStatus = (typeof SLIP_STATUSES)[number]
/** `carrier_returning` là vận đơn hãng đang hoàn, chưa phải phiếu: chỉ hiện bảng vận đơn. */
export type StatusChoice = SlipStatus | 'carrier_returning' | ''

export type CreatedPreset = '' | '7' | '30' | 'custom'

export type ReturnsView = {
  tab: ReturnsTab
  status: StatusChoice
  q: string
  reason: string
  created: CreatedPreset
  from: string
  to: string
  sort: 'loss_desc' | 'loss_asc' | ''
  page: number
  slip: string | null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const day = (value: string | null): string => (value && DAY.test(value) ? value : '')

/** Đọc bộ lọc từ địa chỉ. Vai trò không xem tiền thì bỏ tab kiện mất và cách xếp theo tiền. */
export function readReturnsView(params: URLSearchParams, seesMoney: boolean): ReturnsView {
  const status = params.get('status')
  const choice: StatusChoice = status === 'carrier_returning' ? status : (SLIP_STATUSES.find((s) => s === status) ?? '')
  const tab = RETURNS_TABS.find((t) => t === params.get('tab')) ?? 'all'
  const sort = params.get('sort')
  const created = params.get('created')
  return {
    tab: choice === 'carrier_returning' ? 'warehouse' : tab === 'lost' && !seesMoney ? 'all' : tab,
    status: choice,
    q: params.get('q') ?? '',
    reason: params.get('reason') ?? '',
    created: created === '7' || created === '30' || created === 'custom' ? created : '',
    from: day(params.get('from')),
    to: day(params.get('to')),
    sort: seesMoney && (sort === 'loss_desc' || sort === 'loss_asc') ? sort : '',
    page: Math.max(1, Math.trunc(Number(params.get('page'))) || 1),
    slip: params.get('slip'),
  }
}

/** Khoảng ngày tạo theo giờ Việt Nam. `to` là 0 giờ ngày kế sau vì API không tính chính mốc đó. */
export function createdRange(view: Pick<ReturnsView, 'created' | 'from' | 'to'>, now: Date): { from?: string; to?: string } {
  if (view.created === '') return {}
  if (view.created !== 'custom') return { from: vnDayStart(addDays(vnToday(now), 1 - Number(view.created))) }
  return {
    from: view.from ? vnDayStart(view.from) : undefined,
    to: view.to ? vnNextDayStart(view.to) : undefined,
  }
}

export const createdRangeInvalid = (view: Pick<ReturnsView, 'created' | 'from' | 'to'>): boolean =>
  view.created === 'custom' && view.from !== '' && view.to !== '' && view.from > view.to

/** Tham số GET /returns. Tab kiện mất và bảng hãng đang hoàn chỉ cần số trên tab nên lấy 1 phiếu. */
export function returnsQuery(view: ReturnsView, limit: number, now: Date): ListReturnsParams {
  const onlyCounts = view.tab === 'lost' || view.status === 'carrier_returning'
  const sort: ReturnSort = view.sort || (view.tab === 'all' ? 'work_first' : 'newest')
  return {
    q: view.q.trim() || undefined,
    reason_code: view.reason || undefined,
    ...createdRange(view, now),
    sort,
    ...(onlyCounts
      ? { page: 1, limit: 1 }
      : {
          tab: view.tab === 'all' || view.tab === 'lost' ? undefined : view.tab,
          status: view.status === 'carrier_returning' ? undefined : view.status || undefined,
          page: view.page,
          limit,
        }),
  }
}

/** Phiếu ở trạng thái này nằm ở những tab nào. Đã đóng vẫn có thể cần xử lý khi chưa tạo được đơn thay thế. */
const STATUS_TABS: Record<SlipStatus, readonly ReturnTab[]> = {
  waiting_decision: ['need_action'],
  requested: ['need_action'],
  awaiting_receipt: ['warehouse'],
  received: ['warehouse'],
  closed: ['done', 'need_action'],
  rejected: ['done'],
  canceled: ['done'],
}

/** Chọn trạng thái không thuộc tab đang mở thì về Tất cả, không để bảng rỗng khó hiểu. */
export function tabForStatus(tab: ReturnsTab, status: StatusChoice): ReturnsTab {
  if (status === '') return tab
  if (status === 'carrier_returning') return 'warehouse'
  return tab !== 'all' && tab !== 'lost' && STATUS_TABS[status].includes(tab) ? tab : 'all'
}

/** Tên hàng đứng đầu dòng và đầu ngăn chi tiết: cùng một chữ ở cả hai chỗ. */
export function slipTitle(slip: ReturnRequest, vi: boolean): string {
  const [first, ...rest] = slip.items
  if (!first) return slip.rmaCode
  const name = first.name ?? first.sellerSku
  if (rest.length === 0) return name
  return vi ? `${name}, thêm ${rest.length} món` : `${name}, ${rest.length} more`
}
