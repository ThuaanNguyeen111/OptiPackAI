import { PackageCheck, Timer, Truck, Warehouse } from 'lucide-react'
import type { TimeStage } from '../../lib/operations'
import type { BacklogStage, FlowBar } from '../../lib/report-operations'

/** Bốn mục của trang, theo thứ tự hàng đi qua kho. File xuất có thêm mục kênh bán, xem `lib/report-sections.ts`. */
export type ReportView = 'handling' | 'shipping' | 'packaging' | 'warehouse'
export const REPORT_VIEWS: { id: ReportView; vi: string; en: string; icon: typeof Timer }[] = [
  { id: 'handling', vi: 'Xử lý đơn', en: 'Order handling', icon: Timer },
  { id: 'shipping', vi: 'Vận chuyển', en: 'Shipping', icon: Truck },
  { id: 'packaging', vi: 'Bao bì', en: 'Packaging', icon: PackageCheck },
  { id: 'warehouse', vi: 'Kho', en: 'Warehouse', icon: Warehouse },
]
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

/** Tên ba khâu của khối "Đơn đang nằm ở khâu nào", viết hoa đầu dòng và viết trong câu. */
export const BACKLOG_NAMES: Record<BacklogStage, readonly [string, string, string, string]> = {
  toPack: ['Chờ đóng', 'To pack', 'chờ đóng', 'to pack'],
  toShip: ['Chờ gửi', 'To ship', 'chờ gửi', 'to ship'],
  delivering: ['Đang giao', 'Delivering', 'đang giao', 'on the way'],
}
