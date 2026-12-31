import type { LossKind, MoneyLine, Profit, ProfitLine } from '../../lib/dashboard-money'
import { num } from './overview-format'

type Name = { vi: string; en: string }

/** Nghĩa của từng khoản nằm ở dấu "?", xem `moneyHelp`, `profitHelp`, `lossHelp`. */
export const MONEY_NAMES: Record<MoneyLine | ProfitLine, Name> = {
  revenue: { vi: 'Doanh thu sau hoàn trả', en: 'Revenue after refunds' },
  packaging: { vi: 'Bao bì và vật tư đóng gói', en: 'Packaging and materials' },
  return_shipping: { vi: 'Phí vận chuyển hàng trả, hàng đổi và giao thất bại', en: 'Shipping of returns, exchanges and failed deliveries' },
  compensation: { vi: 'Bồi thường từ hãng vận chuyển', en: 'Carrier compensation' },
  box_recovered: { vi: 'Bao bì thu hồi dùng lại được', en: 'Reusable packaging recovered' },
  shipping_difference: { vi: 'Chênh lệch phí vận chuyển', en: 'Shipping difference' },
  goods_cost: { vi: 'Giá vốn hàng bán', en: 'Cost of goods sold' },
  goods_restocked: { vi: 'Hàng nhập lại kho', en: 'Goods put back in stock' },
  warehouse_loss: { vi: 'Hàng hỏng trong kho', en: 'Goods damaged in the warehouse' },
}

export const LOSS_NAMES: Record<LossKind, Name> = {
  discarded_goods: { vi: 'Hàng trả về phải bỏ', en: 'Returned goods discarded' },
  lost_goods: { vi: 'Hàng hãng làm mất', en: 'Goods lost by the carrier' },
  warehouse_loss: { vi: 'Hàng hỏng trong kho', en: 'Goods damaged in the warehouse' },
  return_shipping: { vi: 'Phí vận chuyển hàng trả và hàng đổi', en: 'Shipping of returns and exchanges' },
  failed_delivery: { vi: 'Phí vận chuyển đơn giao thất bại', en: 'Shipping of failed deliveries' },
  packaging: { vi: 'Bao bì không thu hồi được', en: 'Packaging not recovered' },
}

const REASONS: Record<string, Name> = {
  delivered: { vi: 'Đã giao', en: 'Delivered' },
  merged: { vi: 'Gộp nhiều đơn', en: 'Orders merged' },
  quote_mismatch: { vi: 'Hãng tính khác giá báo lúc đặt', en: 'Carrier fee differs from quote' },
  free_shipping: { vi: 'Đơn cũ được miễn phí vận chuyển', en: 'Older order with free shipping' },
  redelivery: { vi: 'Khách trả thêm phí giao lại', en: 'Redelivery fee paid by the customer' },
  resend: { vi: 'Gửi lại hàng bị mất', en: 'Lost goods sent again' },
  failed_delivery: { vi: 'Giao thất bại', en: 'Delivery failed' },
  return: { vi: 'Khách trả hàng', en: 'Customer return' },
  exchange: { vi: 'Đổi hàng', en: 'Exchange' },
  lost: { vi: 'Hãng làm mất kiện', en: 'Lost by carrier' },
  damaged_on_shelf: { vi: 'Hỏng trên kệ', en: 'Damaged on the shelf' },
  damaged_after_pick: { vi: 'Hỏng sau khi lấy', en: 'Damaged after picking' },
  rejected_at_packing: { vi: 'Bị loại lúc đóng gói', en: 'Rejected while packing' },
}

export const reasonName = (reason: string, vi: boolean): string => REASONS[reason]?.[vi ? 'vi' : 'en'] ?? reason

const VALUE: Record<ProfitLine, 'goodsCostVnd' | 'goodsRestockedVnd' | 'warehouseLossVnd'> = {
  goods_cost: 'goodsCostVnd',
  goods_restocked: 'goodsRestockedVnd',
  warehouse_loss: 'warehouseLossVnd',
}

export const profitAmount = (profit: Profit, line: ProfitLine): number => profit[VALUE[line]]

/** Dữ liệu còn thiếu làm tiền lời cao hơn thật. Rỗng: không thiếu gì. */
export function profitWarnings(profit: Pick<Profit, 'unitsWithoutCost' | 'groupsWithoutGoodsCost'>, vi: boolean): string[] {
  const { unitsWithoutCost: units, groupsWithoutGoodsCost: groups } = profit
  return [
    units ? (vi ? `Có ${num(units)} món chưa có giá nhập, tiền lời đang cao hơn thật` : `${num(units)} units have no purchase price, so profit reads higher than it is`) : null,
    groups ? (vi ? `Có ${num(groups)} nhóm đơn cũ thiếu dữ liệu, tiền lời đang cao hơn thật` : `${num(groups)} older order groups lack data, so profit reads higher than it is`) : null,
  ].filter((text): text is string => text !== null)
}
