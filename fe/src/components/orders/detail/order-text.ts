import { formatCurrency } from '../../../utils/format'
import type { DeliveryState } from '../../../lib/order-view'
import type { HelpContent } from '../../ui/HelpTip'

export type Say = (vi: string, en: string) => string
export const sayIn = (vi: boolean): Say => (viText, enText) => (vi ? viText : enText)

export const amount = (value: number, currency: string): string => formatCurrency(value, currency)

/** Các chỗ có dấu "?" của trang (Thuận chốt 28/12/2026); Tiền lời nằm ở `GroupMoneyCard`. */
export function orderHelp(vi: boolean): Record<'people' | 'shipping' | 'due' | 'platform' | 'shortage' | 'samePhone', HelpContent> {
  const t = sayIn(vi)
  return {
    people: {
      title: t('Đơn cùng nhóm', 'Orders in one group'),
      text: t('Các đơn trùng số điện thoại và địa chỉ được xử lý chung một nhóm. Khác tên người nhận thì đóng kiện riêng.', 'Orders with the same phone number and address are handled as one group. Different recipient names are packed separately.'),
    },
    shipping: {
      title: t('Phí vận chuyển khách trả', 'Shipping paid by customer'),
      text: t('Bằng tổng tiền đơn trừ tiền hàng. Đây là khoản khách trả, không phải cước shop trả cho hãng vận chuyển.', 'Order total minus goods. This is what the customer pays, not what the shop pays the carrier.'),
    },
    due: {
      title: t('Khách phải trả', 'Customer pays'),
      text: t('Hãng vận chuyển thu hộ khi giao hàng. OptiPack chưa theo dõi thời điểm hãng chuyển tiền về shop.', 'The carrier collects this on delivery. OptiPack does not track when the carrier transfers it to the shop.'),
    },
    platform: {
      title: t('Trạng thái trên sàn', 'Platform status'),
      text: t('Trạng thái do sàn ghi nhận, có thể khác bước xử lý trong kho.', 'Status recorded by the platform. It can differ from the warehouse step.'),
    },
    shortage: {
      title: t('Trừ phần giao thiếu', 'Short shipment'),
      text: t('Tiền của món kho không đủ để giao. Khách không phải trả phần này, phí vận chuyển giữ nguyên.', 'Value of items the warehouse could not ship. The customer does not pay for them; shipping stays the same.'),
    },
    samePhone: {
      title: t('Đơn cùng số điện thoại', 'Orders with the same phone'),
      text: t('Tìm theo số điện thoại người nhận nên có thể là người khác tên. Đơn bị sàn che số điện thoại không có ở đây.', 'Matched by the recipient phone number, so the name can differ. Orders whose phone is hidden by the platform are not listed.'),
    },
  }
}

export function deliveryLabel(state: Exclude<DeliveryState, 'other'>, t: Say): string {
  return {
    canceled: t('Đã hủy', 'Canceled'),
    delivered: t('Đã giao', 'Delivered'),
    shipping: t('Đang giao', 'On the way'),
    waiting: t('Chưa giao', 'Not shipped'),
  }[state]
}
