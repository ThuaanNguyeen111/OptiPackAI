import { apiRequest } from '../lib/api'
import type { DashboardPlatform } from './dashboard.api'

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
  units: number
  pickGroups: number
  pickMinutes: number | null
  pickDays: number
  parcels: number
  packGroups: number
  packMinutes: number | null
  packDays: number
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
  }
  issues: { damaged: number; missing: number; wrongItem: number }
  trend: { date: string; costVnd: number; orders: number }[]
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
