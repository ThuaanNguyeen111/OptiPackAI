import type { TimeStage } from '../../lib/operations'
import type { BacklogStage, FlowBar, PackWaitStep } from '../../lib/report-operations'

/** Các chỗ mở thẳng được bằng `?muc=`. Vận chuyển và Bao bì là hai cột của khung chi phí gửi hàng. */
export const REPORT_VIEWS = ['handling', 'shipping', 'packaging', 'warehouse'] as const
export type ReportView = (typeof REPORT_VIEWS)[number]
export const sectionId = (id: ReportView): string => `muc-${id}`

export const STAGE_NAMES: Record<TimeStage['key'], readonly [string, string]> = {
  placedToPacked: ['Đặt đến đóng xong', 'Order to packed'],
  packedToShipped: ['Đóng xong đến gửi', 'Packed to shipped'],
  shippedToDelivered: ['Gửi đến giao', 'Shipped to delivered'],
}

/** Biểu đồ tiền ghi số theo triệu khi có cột từ 10 triệu, còn lại theo nghìn. */
export const inMillions = (most: number): boolean => most >= 1e7
export const moneyUnit = (bars: readonly FlowBar[], read: (bar: FlowBar) => number, vi: boolean): string =>
  inMillions(Math.max(0, ...bars.map(read))) ? (vi ? 'triệu ₫' : 'million ₫') : vi ? 'nghìn ₫' : 'thousand ₫'

/** Việc đang giữ đơn chờ đóng, viết trong câu sau số đơn. */
export const PACK_WAIT_NAMES: Record<PackWaitStep, [string, string]> = {
  pick: ['chưa lấy xong hàng', 'not fully picked'],
  shortage: ['chờ quyết định hàng thiếu', 'waiting for a shortage decision'],
  approve: ['chờ chấp nhận kế hoạch', 'waiting for plan approval'],
  pack: ['đang đóng gói', 'being packed'],
}
/** Tên ba khâu: tiếng Việt, tiếng Anh, rồi tiếng Anh viết trong câu. */
export const BACKLOG_NAMES: Record<BacklogStage, readonly [string, string, string]> = {
  toPack: ['Chờ đóng', 'To pack', 'to pack'],
  toShip: ['Chờ gửi', 'To ship', 'to ship'],
  delivering: ['Đang giao', 'Delivering', 'on the way'],
}
