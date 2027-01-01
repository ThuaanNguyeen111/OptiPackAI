import { apiRequest } from '../lib/api'
import type { UserRole } from '../types/auth'
import type { PackingReport } from '../types/packing-plan'
import type { DashboardPlatform } from './dashboard.api'

export type CategoryCost = NonNullable<PackingReport['byCategory']>[number]

/** `costVnd` null: túi zip của các kiện chưa ghi giá túi. `code` rỗng: tiền vật tư kế hoạch cũ không rõ mã. */
export type MaterialUse = {
  code: string
  name: string
  kind: 'box' | 'mailer' | 'cushioning' | 'bag'
  used: number
  fresh: number
  reused: number
  costVnd: number | null
  savedVnd: number
}

/** `id` rỗng là phần không rõ người; `name` null khi tài khoản không còn. Thời gian tính bằng phút. */
export type StaffWork = {
  id: string
  name: string | null
  /** Máy chủ cũ chưa trả. */
  role?: UserRole | null
  units: number
  pickGroups: number
  pickMinutes: number | null
  pickDays: number
  parcels: number
  packGroups: number
  packMinutes: number | null
  packDays: number
}

/** Một hãng vận chuyển; `code` rỗng là vận đơn không ghi hãng. Vận đơn tạo trong khoảng ngày, trừ vận đơn đã hủy; `delivered` tính theo ngày giao xong. */
export type CarrierWork = {
  code: string
  name: string
  shipments: number
  feeVnd: number
  delivered: number
  firstAttempts: number
  avgDeliveryHours: number | null
}

/** Phí tính vào ngày tạo vận đơn. `orders` là số đơn đi trong các vận đơn đó; máy chủ cũ chưa trả. */
export type ShippingDay = { date: string; shipments: number; orders?: number; feeVnd: number; delivered: number }

/** `toPack`: đã nhận, chưa đóng xong. `toShip`: đã đóng, chưa có vận đơn. `delivering`: có vận đơn, chưa kết thúc. */
export type BacklogDay = { date: string; toPack: number; toShip: number; delivering: number }

/** Đơn chờ đóng của ngày cuối. `stuck`: chờ quá `stuckAfterDays` ngày. `steps` null khi khoảng ngày đã qua. */
export type PackWait = {
  total: number
  stuckAfterDays: number
  stuck: number
  oldestDays: number | null
  steps: { pick: number; shortage: number; approve: number; pack: number } | null
}

/** Số vận hành từ `GET /dashboard/operations`. */
export type Operations = {
  /** Trung bình của các đơn giao xong trong khoảng ngày, tính bằng phút; ba chặng cùng một nhóm đơn. */
  completion: { orders: number; placedToPacked: number; packedToShipped: number; shippedToDelivered: number } | null
  materials: MaterialUse[]
  staff: StaffWork[]
  pickMinutes: number | null
  packMinutes: number | null
  packing: {
    parcels: number
    groups: number
    orders: number
    scanRate: number | null
    sealPhotoRate: number | null
    plans: number
    followed: number
    adjusted: number
    rejected: number
    suggestions: string[]
    /** Cùng thứ tự với `suggestions`; máy chủ cũ chưa trả. */
    suggestionItems?: { type: 'sku' | 'box' | 'settings'; code: string | null; reason: string; count: number }[]
  }
  issues: { damaged: number; missing: number; wrongItem: number }
  /** Theo ngày đóng xong. `parcels`, `units` và `shipping`: máy chủ cũ chưa trả. */
  trend: { date: string; costVnd: number; orders: number; parcels?: number; units?: number }[]
  shipping?: { byCarrier: CarrierWork[]; trend: ShippingDay[] }
  /** Số đơn còn nằm ở từng khâu lúc hết mỗi ngày, không cộng các ngày với nhau. Máy chủ cũ chưa trả `backlog`, hoặc chưa trả `toPack`. */
  backlog?: { days: BacklogDay[]; ordersWithoutTime: number; toPack?: PackWait }
  /** Bao bì theo loại hàng, đã lọc theo sàn; máy chủ cũ chưa trả. */
  byCategory?: CategoryCost[]
}

export async function getOperations({ from, to, platform }: { from: string; to: string; platform?: DashboardPlatform | '' }): Promise<Operations> {
  const qs = new URLSearchParams({ from, to })
  if (platform) qs.set('platform', platform)
  const { operations } = await apiRequest<{ operations: Operations }>(`/dashboard/operations?${qs}`, { auth: true })
  return operations
}

/** Ngày Việt Nam của đơn đầu tiên trong hệ thống, cho nút "Tất cả"; null khi chưa có đơn nào. */
export async function getDashboardBounds(): Promise<{ firstOrderDay: string | null }> {
  return apiRequest<{ firstOrderDay: string | null }>('/dashboard/bounds', { auth: true })
}
