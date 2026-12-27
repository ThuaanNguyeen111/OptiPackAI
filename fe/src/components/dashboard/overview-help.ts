import type { HelpContent } from '../ui/HelpTip'
import { stepWords, type PlotStep } from '../../lib/dashboard-group'
import { num, signedPercent, versusAverage, vnd, money } from './overview-format'
import type { ExpectedMoney, LossKind, MoneyLine, MoneyPeriod, OrdersBucket, ProfitLine, SalesTileKey } from '../../lib/dashboard-money'

/* Câu giải thích Thuận chốt 25/12/2026. Số trong ví dụ là số đang hiện trên trang; thiếu số thì bỏ ví dụ. */

const example = (has: boolean | number, vi: boolean, text: string): string | undefined =>
  has ? `${vi ? 'Ví dụ' : 'Example'}: ${text}` : undefined

const goodsNote = (vi: boolean): string =>
  vi
    ? 'AURELLE và Chợ Phiên chỉ tính tiền hàng, không gồm phí vận chuyển. Lazada và Tiki tính tổng tiền đơn.'
    : 'AURELLE and Chợ Phiên count goods only, without shipping. Lazada and Tiki count the full order total.'

export type OrderHelpInput = {
  bucket: OrdersBucket
  /** Số ngày trên biểu đồ. */
  days: number
  /** Chỉ xem một ngày: trung bình lấy theo 7 ngày trên biểu đồ. */
  singleDay: boolean
  average: { received: number; delivered: number }
}

export type OrderHelpKey =
  | 'received' | 'counted' | 'canceled' | 'canceledUnpaid' | 'receivedValue' | 'receivedAverage'
  | 'receivedPerDay' | 'receivedVersus' | 'whereNow'
  | 'delivered' | 'platformRevenue' | 'deliveredValue' | 'refunded' | 'netRevenue' | 'deliveredAverage'
  | 'deliveredPerDay' | 'deliveredVersus' | 'leadTime'

export function orderHelp(input: OrderHelpInput, vi: boolean): Record<OrderHelpKey, HelpContent> {
  const { bucket: x, days, singleDay, average } = input
  const { canceled, unpaid } = x.whereNow
  const period = singleDay
    ? vi ? `trong ${days} ngày trên biểu đồ` : `over the ${days} days on the chart`
    : vi ? 'trong khoảng ngày đang chọn' : 'over the selected days'
  if (!vi) {
    return {
      received: { title: 'Orders received', text: 'Orders customers placed on the selected days, by order date, including orders canceled later.' },
      counted: { title: 'Valid orders', text: 'Orders received, without canceled orders and orders awaiting payment.', example: example(x.ordersReceived, vi, `${num(x.ordersReceived)} received, ${canceled} canceled, ${unpaid} awaiting payment, ${num(x.ordersCounted)} left.`) },
      canceled: { title: 'Canceled orders', text: 'Orders that were canceled. Not counted in the order value.' },
      canceledUnpaid: { title: 'Canceled / awaiting payment', text: 'Left: canceled orders. Right: orders placed but not paid yet. Neither counts in the order value.' },
      receivedValue: { title: 'Value of valid orders', text: `Total of the valid orders. ${goodsNote(vi)} This is not revenue yet, orders may still be undelivered.` },
      receivedAverage: { title: 'Average value per order', text: 'Value of valid orders divided by the number of valid orders.', example: example(x.ordersCounted, vi, `${money(x.receivedVnd)} ÷ ${num(x.ordersCounted)} = ${vnd(x.receivedVnd / x.ordersCounted)}.`) },
      receivedPerDay: { title: 'Average orders per day', text: 'Orders received divided by the number of selected days.', example: example(x.ordersReceived, vi, `${num(x.ordersReceived)} ÷ ${days} = ${num(x.ordersReceived / days, 1)} orders.`) },
      receivedVersus: { title: 'Orders versus daily average', text: `Orders received on this day against the daily average ${period}. This compares orders, not money.`, example: example(average.received, vi, `${num(x.ordersReceived)} orders against ${num(average.received, 1)} is ${signedPercent(versusAverage(x.ordersReceived, average.received))}.`) },
      whereNow: { title: 'Current status of orders received', text: 'Where the orders placed on the selected days are right now, not when they were placed.' },
      delivered: { title: 'Orders delivered', text: 'Orders delivered on the selected days, by delivery date, including orders placed earlier.' },
      platformRevenue: { title: 'Revenue', text: `Revenue after refunds. ${goodsNote(vi)}` },
      deliveredValue: { title: 'Value of delivered orders', text: `Total of the delivered orders, before refunds. ${goodsNote(vi)}` },
      refunded: { title: 'Refunded to customers', text: 'Goods money returned to customers. It is deducted on the day the order was delivered, not the day of the refund. AURELLE and Chợ Phiên only.' },
      netRevenue: { title: 'Revenue after refunds', text: 'Value of delivered orders minus refunds.', example: example(x.ordersDelivered, vi, `${money(x.deliveredVnd)} − ${money(x.refundedVnd)} = ${vnd(x.revenueNetVnd)}.`) },
      deliveredAverage: { title: 'Average revenue per order', text: 'Revenue after refunds divided by the number of delivered orders.', example: example(x.ordersDelivered, vi, `${money(x.revenueNetVnd)} ÷ ${num(x.ordersDelivered)} = ${vnd(x.revenueNetVnd / x.ordersDelivered)}.`) },
      deliveredPerDay: { title: 'Average orders per day', text: 'Delivered orders divided by the number of selected days.', example: example(x.ordersDelivered, vi, `${num(x.ordersDelivered)} ÷ ${days} = ${num(x.ordersDelivered / days, 1)} orders.`) },
      deliveredVersus: { title: 'Orders versus daily average', text: `Orders delivered on this day against the daily average ${period}. This compares orders, not money.` },
      leadTime: { title: 'Time from order to delivery', text: 'Days between the order date and the delivery date. "Same day" means ordered and delivered on one day.' },
    }
  }
  return {
    received: { title: 'Đơn tiếp nhận', text: 'Đơn khách đặt trong khoảng thời gian đang xem, tính theo ngày đặt, gồm cả đơn sau đó bị hủy.' },
    counted: { title: 'Đơn hợp lệ', text: 'Đơn tiếp nhận, không gồm đơn đã hủy và đơn chưa thanh toán.', example: example(x.ordersReceived, vi, `${num(x.ordersReceived)} đơn nhận, ${canceled} hủy, ${unpaid} chờ thanh toán, còn ${num(x.ordersCounted)} đơn.`) },
    canceled: { title: 'Đơn hủy', text: 'Số đơn đã hủy. Không tính vào giá trị đơn.' },
    canceledUnpaid: { title: 'Đơn hủy / chờ thanh toán', text: 'Số bên trái là đơn đã hủy. Số bên phải là đơn khách đặt nhưng chưa thanh toán. Cả hai không tính vào giá trị đơn.' },
    receivedValue: { title: 'Giá trị đơn hợp lệ', text: `Tổng tiền của các đơn hợp lệ. ${goodsNote(vi)} Đây chưa phải doanh thu, vì đơn có thể chưa giao xong.` },
    receivedAverage: { title: 'Giá trị trung bình mỗi đơn', text: 'Giá trị đơn hợp lệ chia cho số đơn hợp lệ.', example: example(x.ordersCounted, vi, `${money(x.receivedVnd)} ÷ ${num(x.ordersCounted)} = ${vnd(x.receivedVnd / x.ordersCounted)}.`) },
    receivedPerDay: { title: 'Số đơn trung bình mỗi ngày', text: 'Tổng đơn tiếp nhận chia cho số ngày trong khoảng ngày đang chọn.', example: example(x.ordersReceived, vi, `${num(x.ordersReceived)} ÷ ${days} = ${num(x.ordersReceived / days, 1)} đơn.`) },
    receivedVersus: { title: 'Số đơn so với trung bình ngày', text: `So số đơn nhận của ngày này với số đơn trung bình mỗi ngày ${period}. Đây là số đơn, không phải số tiền.`, example: example(average.received, vi, `${num(x.ordersReceived)} đơn so với ${num(average.received, 1)} đơn là ${signedPercent(versusAverage(x.ordersReceived, average.received))}.`) },
    whereNow: { title: 'Tình trạng hiện tại của đơn tiếp nhận', text: 'Các đơn đặt trong thời gian đang xem hiện đang ở bước nào. Đây là tình trạng lúc xem, không phải lúc đặt.' },
    delivered: { title: 'Đơn đã giao', text: 'Đơn giao thành công trong khoảng thời gian đang xem, tính theo ngày giao, kể cả đơn khách đặt từ trước đó.' },
    platformRevenue: { title: 'Doanh thu', text: `Doanh thu sau hoàn trả. ${goodsNote(vi)}` },
    deliveredValue: { title: 'Giá trị đơn đã giao', text: `Tổng tiền các đơn đã giao, chưa trừ tiền hoàn. ${goodsNote(vi)}` },
    refunded: { title: 'Hoàn tiền cho khách', text: 'Tiền hàng đã hoàn lại cho khách. Khoản này trừ vào ngày đơn được giao, không phải ngày hoàn tiền. Chỉ tính cho AURELLE và Chợ Phiên.' },
    netRevenue: { title: 'Doanh thu sau hoàn trả', text: 'Giá trị đơn đã giao trừ tiền hoàn cho khách.', example: example(x.ordersDelivered, vi, `${money(x.deliveredVnd)} − ${money(x.refundedVnd)} = ${vnd(x.revenueNetVnd)}.`) },
    deliveredAverage: { title: 'Doanh thu trung bình mỗi đơn', text: 'Doanh thu sau hoàn trả chia cho số đơn đã giao.', example: example(x.ordersDelivered, vi, `${money(x.revenueNetVnd)} ÷ ${num(x.ordersDelivered)} = ${vnd(x.revenueNetVnd / x.ordersDelivered)}.`) },
    deliveredPerDay: { title: 'Số đơn trung bình mỗi ngày', text: 'Số đơn đã giao chia cho số ngày trong khoảng ngày đang chọn.', example: example(x.ordersDelivered, vi, `${num(x.ordersDelivered)} ÷ ${days} = ${num(x.ordersDelivered / days, 1)} đơn.`) },
    deliveredVersus: { title: 'Số đơn so với trung bình ngày', text: `So số đơn giao của ngày này với số đơn giao trung bình mỗi ngày ${period}. Đây là số đơn, không phải số tiền.` },
    leadTime: { title: 'Thời gian từ khi nhận đơn đến khi giao', text: 'Đếm số ngày từ ngày khách đặt đến ngày giao thành công. "Trong ngày" là đặt và giao cùng ngày.' },
  }
}

/** 4 ô đầu trang (Thuận chốt 25/12/2026). */
export function salesHelp(x: OrdersBucket, vi: boolean): Record<SalesTileKey, HelpContent> {
  const counted = num(x.ordersCounted)
  const done = num(x.ordersDelivered)
  const average = example(x.ordersCounted, vi, `${money(x.receivedVnd)} ÷ ${num(x.ordersCounted)} = ${vnd(x.receivedVnd / x.ordersCounted)}.`)
  if (!vi) {
    return {
      placed: { title: 'Revenue placed', text: 'Money of the orders placed on the selected days, without canceled orders and orders awaiting payment. Same as Value of valid orders in the Orders tab. Orders may still be undelivered.', example: x.ordersCounted ? `Now ${counted} valid orders.` : undefined },
      delivered: { title: 'Revenue delivered', text: 'Money of the orders delivered on the selected days, minus refunds. It covers all 4 platforms, while the money card below covers AURELLE and Chợ Phiên only.', example: x.ordersDelivered ? `Now ${done} orders delivered.` : undefined },
      average: { title: 'Average value per order', text: 'Revenue placed divided by the number of valid orders.', example: average },
      units: { title: 'Units sold', text: 'Units in the valid orders. Units returned later still count as sold, see Returns.', example: x.ordersCounted ? `Now ${num(x.unitsSold)} units in ${counted} valid orders.` : undefined },
    }
  }
  return {
    placed: { title: 'Doanh thu đặt hàng', text: 'Tiền của các đơn khách đặt trong khoảng ngày đang chọn, không gồm đơn hủy và đơn chờ thanh toán. Bằng Giá trị đơn hợp lệ ở tab Đơn hàng. Đơn có thể chưa giao xong.', example: x.ordersCounted ? `Hiện có ${counted} đơn hợp lệ.` : undefined },
    delivered: { title: 'Doanh thu đã giao', text: 'Tiền của các đơn giao xong trong khoảng ngày đang chọn, đã trừ tiền hoàn cho khách. Tính cả 4 sàn, còn khung tiền bên dưới chỉ gồm AURELLE và Chợ Phiên.', example: x.ordersDelivered ? `Hiện có ${done} đơn đã giao.` : undefined },
    average: { title: 'Giá trị trung bình mỗi đơn', text: 'Doanh thu đặt hàng chia cho số đơn hợp lệ.', example: average },
    units: { title: 'Số món đã bán', text: 'Tổng số món trong các đơn hợp lệ. Khách trả hàng sau đó vẫn tính là đã bán, xem phần Trả hàng.', example: x.ordersCounted ? `Hiện có ${num(x.unitsSold)} món trong ${counted} đơn hợp lệ.` : undefined },
  }
}

/** Phiếu trả chưa có phí hãng thu, số tiền đang là tạm tính. */
export const estimateText = (count: number, vi: boolean): string =>
  vi ? `${num(count)} phiếu chưa có phí thật` : `${num(count)} slips without the real fee`
export const feeNote = (vi: boolean): string =>
  vi
    ? 'Chưa có phí hãng thu cho chuyến gửi về. Hệ thống tạm tính bằng phí chuyến giao đi; không biết phí đó thì lấy 30.000 ₫. Nhập phí thật ở trang Trả hàng thì số tiền tự cập nhật.'
    : 'The carrier has not charged the trip back yet. The outbound fee is used for now, or 30.000 ₫ when it is unknown. Enter the real fee in Returns and the amount updates.'

export type MoneyHelpKey = MoneyLine | 'remaining' | 'costs' | 'offsets' | 'notCounted'

export type MoneyHelpInput = {
  revenue: number
  /** `costs`, `offsets` là số dương. */
  costs: number
  offsets: number
  remaining: number
  deliveredOrders: number
  refunded: number
  /** Số phiếu trả hãng chưa báo phí. */
  estimated: number
  /** Khoản chi lớn nhất và phần của nó trong chi phí, 0 đến 1. */
  largest: { line: MoneyLine; share: number } | null
}

export function moneyHelp(
  { revenue, costs, offsets, remaining, deliveredOrders, refunded, estimated, largest }: MoneyHelpInput,
  vi: boolean,
): Record<MoneyHelpKey, HelpContent> {
  const share = (line: MoneyLine): string | undefined => {
    const parts = [
      largest?.line === line ? (vi ? `chiếm ${num(largest.share * 100)}% chi phí` : `${num(largest.share * 100)}% of costs`) : null,
      line === 'return_shipping' && estimated ? (vi ? `${num(estimated)} phiếu chưa có phí thật` : `${num(estimated)} slips without the real fee`) : null,
    ].filter(Boolean)
    return parts.length ? `${vi ? 'Hiện ' : 'Now '}${parts.join(', ')}.` : undefined
  }
  const sum = example(revenue || costs || offsets, vi, `${money(revenue)} − ${money(costs)} + ${money(offsets)} = ${vnd(remaining)}.`)
  const adjusted = (text: string): string | undefined => (sum ? `${sum} ${text} ${vnd(offsets - costs)}.` : undefined)
  const orders = deliveredOrders
    ? vi
      ? `Hiện có ${num(deliveredOrders)} đơn đã giao${refunded ? `, đã trừ ${money(refunded)} hoàn cho khách` : ''}.`
      : `Now ${num(deliveredOrders)} orders delivered${refunded ? `, ${money(refunded)} refunded` : ''}.`
    : undefined
  if (!vi) {
    return {
      remaining: { title: 'Left after shipping and packaging', text: 'Revenue after refunds, minus costs, plus offsets. The cost of goods, wages, rent and other costs are not deducted.', example: adjusted('Offsets minus costs is') },
      revenue: { title: 'Revenue after refunds', text: 'Goods money of delivered AURELLE and Chợ Phiên orders, minus refunds. Shipping paid by customers is not included. Lazada and Tiki have their own card.', example: orders },
      costs: { title: 'Costs', text: 'Everything that lowers the amount left on the selected days.' },
      packaging: { title: 'Packaging and materials', text: 'Boxes, bags and materials of parcels sent, including failed deliveries, lost parcels and exchange parcels.', example: share('packaging') },
      return_shipping: { title: 'Shipping of returns, exchanges and failed deliveries', text: 'Bringing returned and undelivered goods back to the warehouse and sending exchanges, paid by the shop. Slips without a carrier fee use an estimate.', example: share('return_shipping') },
      offsets: { title: 'Offsets', text: 'Everything besides revenue that raises the amount left on the selected days.' },
      compensation: { title: 'Carrier compensation', text: 'Paid by the carrier for lost or damaged parcels. Counted on the day the loss is confirmed, not the day it is paid.' },
      box_recovered: { title: 'Reusable packaging recovered', text: 'Value of boxes and bags taken back from returns and still usable. It offsets part of the packaging cost.' },
      shipping_difference: { title: 'Shipping difference', text: 'Shipping paid by customers minus the carrier fee. Positive: customers paid more, usually when orders share a parcel. Negative: the shop covers it, for example on a failed delivery.', example: 'Illustration: two orders share a parcel, customers pay 56.000, the carrier charges 28.000, the difference is +28.000 ₫.' },
      notCounted: { title: 'Not recorded yet', text: 'Items without enough data, so they are not in the figures of this card, for example orders in transit or lost parcels without compensation.' },
    }
  }
  return {
    remaining: { title: 'Còn lại sau phí vận chuyển và bao bì', text: 'Doanh thu sau hoàn trả, trừ các khoản chi phí, cộng các khoản bù đắp. Chưa trừ tiền hàng, cũng chưa trừ lương, mặt bằng và chi phí khác.', example: adjusted('Tổng điều chỉnh, tức bù đắp trừ chi phí, là') },
    revenue: { title: 'Doanh thu sau hoàn trả', text: 'Tiền hàng của các đơn AURELLE và Chợ Phiên đã giao, trừ tiền hoàn cho khách. Không gồm phí vận chuyển khách trả. Lazada và Tiki được tính ở khung riêng.', example: orders },
    costs: { title: 'Chi phí', text: 'Tổng các khoản làm giảm số tiền còn lại trong khoảng ngày đang chọn.' },
    packaging: { title: 'Bao bì và vật tư đóng gói', text: 'Giá thùng, bịch và vật tư của các kiện đã gửi, gồm cả kiện giao thất bại, kiện bị mất và kiện gửi hàng đổi.', example: share('packaging') },
    return_shipping: { title: 'Phí vận chuyển hàng trả, hàng đổi và giao thất bại', text: 'Phí đưa hàng khách trả và hàng giao thất bại về kho, phí gửi hàng đổi cho khách, do shop chịu.' + (estimated ? ` ${estimateText(estimated, vi)}: ${feeNote(vi)}` : ''), example: share('return_shipping') },
    offsets: { title: 'Khoản bù đắp', text: 'Tổng các khoản làm tăng số tiền còn lại trong khoảng ngày đang chọn, ngoài doanh thu.' },
    compensation: { title: 'Bồi thường từ hãng vận chuyển', text: 'Tiền hãng trả cho kiện bị mất hoặc hư hỏng. Tính vào ngày xác nhận mất kiện, không phải ngày nhận tiền.' },
    box_recovered: { title: 'Bao bì thu hồi dùng lại được', text: 'Giá thùng, bịch lấy lại từ hàng hoàn về và còn dùng được. Khoản này bù lại một phần chi phí bao bì.' },
    shipping_difference: { title: 'Chênh lệch phí vận chuyển', text: 'Phí vận chuyển khách trả trừ phí hãng thu của shop. Dương là khách trả nhiều hơn, thường do gộp nhiều đơn vào một kiện. Âm là shop phải bù, ví dụ khi giao thất bại.', example: 'Ví dụ minh họa: hai đơn gộp một kiện, khách trả 56.000, hãng thu 28.000, chênh lệch +28.000 ₫.' },
    notCounted: { title: 'Chưa ghi nhận', text: 'Các việc chưa đủ dữ liệu nên chưa cộng, trừ vào các số ở khung này, ví dụ đơn còn đang vận chuyển hoặc kiện mất chưa có tiền bồi thường.' },
  }
}

/** Cách đọc biểu đồ "Đơn theo ngày": hai trục, hai kiểu cột. */
export function plotHelp(unit: 'orders' | 'money', step: PlotStep, vi: boolean): HelpContent {
  const one = stepWords(step, vi).one
  const grouped = step === 'day' ? '' : vi ? ` Đang xem nhiều ngày nên các ngày được cộng lại, mỗi cột là một ${one}.` : ` This is a long period, so days are added up and each column is a ${one}.`
  const title = vi ? 'Cách đọc biểu đồ' : 'Reading the chart'
  if (unit === 'money') {
    return {
      title,
      text: vi
        ? `Hai cột cùng đọc trục bên phải. Mũi nhỏ cạnh trục chỉ mức trung bình mỗi ${one}. Doanh thu đã giao tính theo ngày giao, nên có ${one} cao hơn doanh thu đặt hàng.${grouped}`
        : `Both bars read against the right axis. The small arrows mark the average per ${one}. Delivered revenue counts by delivery day, so it can exceed revenue placed in the same ${one}.${grouped}`,
    }
  }
  return {
    title,
    text: vi
      ? `Hai cột đặc là số đơn, đọc trục bên trái. Cột viền xanh dương là doanh thu đã giao, đọc trục bên phải. Mũi nhỏ cạnh trục trái chỉ số đơn trung bình mỗi ${one}. Chọn một cột để xem đủ số của ${one} đó.${grouped}`
      : `The two solid bars are order counts on the left axis. The outlined blue bar is delivered revenue on the right axis. The small arrows on the left axis mark the averages per ${one}. Pick a column for that ${one} in full.${grouped}`,
  }
}

/** Giải thích một khoản, không kèm số ví dụ của Tổng quan. */
export const moneyLineHelp = (line: MoneyLine, vi: boolean): HelpContent =>
  moneyHelp({ revenue: 0, costs: 0, offsets: 0, remaining: 0, deliveredOrders: 0, refunded: 0, estimated: 0, largest: null }, vi)[line]

const estimateNote = (vi: boolean): string =>
  vi
    ? 'Lô nhập trước 26/12/2026 không ghi giá nên hệ thống tạm lấy bằng 50% giá bán trên AURELLE, ghi là "ước tính". Admin sửa lại giá thật ở Tình trạng kho, tab Lô hàng thì số tự đúng theo.'
    : 'Lots received before 26/12/2026 had no price, so half of the AURELLE sale price is used and marked "estimate". An admin can enter the real price under Inventory, Lots tab.'

/** Ba khoản của hàng hóa và Tiền lời. */
export function profitHelp({ totals, profit }: Pick<MoneyPeriod, 'totals' | 'profit'>, vi: boolean): Record<ProfitLine | 'total', HelpContent> {
  const sum = [totals.remaining, profit.goodsCostVnd, profit.goodsRestockedVnd, profit.warehouseLossVnd]
  const written = `${money(totals.remaining)} ${sum.slice(1).map((v) => `${v < 0 ? '−' : '+'} ${num(v)}`).join(' ')} = ${vnd(profit.totalVnd)}.`
  const estimated = profit.estimatedCostVnd !== 0
  if (!vi) {
    return {
      goods_cost: { title: 'Cost of goods sold', text: `Purchase price of the goods that left the warehouse: delivered, lost, or returned after a failed delivery.${estimated ? ` ${estimateNote(vi)}` : ''}`, example: estimated ? `Now ${vnd(-profit.estimatedCostVnd)} is estimated.` : undefined },
      goods_restocked: { title: 'Goods put back in stock', text: 'Purchase price of returned goods that passed inspection and went back on the shelf. The shop still has them, so their cost is added back.' },
      warehouse_loss: { title: 'Goods damaged in the warehouse', text: 'Purchase price of goods damaged on the shelf, after picking or rejected while packing. Counted on the day it was reported.' },
      total: { title: 'Profit', text: 'The amount left minus the cost of goods, plus goods back in stock, minus goods damaged in the warehouse. Wages, rent and advertising are not deducted.', example: example(sum.some(Boolean), vi, written) },
    }
  }
  return {
    goods_cost: { title: 'Giá vốn hàng bán', text: `Tiền nhập của hàng đã rời kho: hàng đã giao, hàng hãng làm mất, hàng giao thất bại quay về.${estimated ? ` ${estimateNote(vi)}` : ''}`, example: estimated ? `Hiện có ${vnd(-profit.estimatedCostVnd)} là số ước tính.` : undefined },
    goods_restocked: { title: 'Hàng nhập lại kho', text: 'Tiền nhập của hàng khách trả hoặc giao thất bại mà kho kiểm đạt và cất lại lên kệ. Shop vẫn còn hàng nên cộng lại.' },
    warehouse_loss: { title: 'Hàng hỏng trong kho', text: 'Tiền nhập của hàng hỏng trên kệ, hỏng sau khi lấy hoặc bị loại lúc đóng gói. Tính vào ngày báo hỏng.' },
    total: { title: 'Tiền lời', text: 'Số còn lại, trừ giá vốn, cộng hàng nhập lại kho, trừ hàng hỏng trong kho. Chưa trừ lương, mặt bằng và quảng cáo.', example: example(sum.some(Boolean), vi, written) },
  }
}

type EquationKey = MoneyHelpKey | ProfitLine | 'total' | 'fees' | 'goods'
export type EquationHelp = Record<EquationKey, HelpContent>

/** Hai nhóm của khung tiền: phí vận chuyển và bao bì, tiền hàng. Thanh ở mỗi nhóm có thước riêng nên phải nói rõ. */
export function groupHelp({ costs, offsets, profit }: { costs: number; offsets: number; profit: MoneyPeriod['profit'] }, vi: boolean): Pick<EquationHelp, 'fees' | 'goods'> {
  const parts = [profit.goodsCostVnd, profit.goodsRestockedVnd, profit.warehouseLossVnd]
  const goods = `${money(parts[0])} ${parts.slice(1).map((v) => `${v < 0 ? '−' : '+'} ${num(v)}`).join(' ')} = ${vnd(parts.reduce((sum, v) => sum + v, 0))}.`
  const fees = `−${num(costs)} + ${num(offsets)} = ${vnd(offsets - costs)}.`
  if (!vi) {
    return {
      fees: { title: 'Shipping and packaging', text: 'Costs plus offsets. Bars compare the items of this group with each other, the largest fills the bar. They are not measured against revenue.', example: example(costs || offsets, vi, fees) },
      goods: { title: 'Cost of goods', text: 'Cost of goods sold, plus goods back in stock, minus goods damaged in the warehouse. Bars compare the items of this group with each other, not against revenue.', example: example(parts.some(Boolean), vi, goods) },
    }
  }
  return {
    fees: { title: 'Phí vận chuyển và bao bì', text: 'Chi phí cộng với khoản bù đắp. Thanh so các khoản trong nhóm này với nhau, khoản lớn nhất dài hết thanh. Thanh không so với doanh thu.', example: example(costs || offsets, vi, fees) },
    goods: { title: 'Tiền hàng', text: 'Giá vốn hàng bán, cộng hàng nhập lại kho, trừ hàng hỏng trong kho. Thanh so các khoản trong nhóm này với nhau, không so với doanh thu.', example: example(parts.some(Boolean), vi, goods) },
  }
}

/** Ô "Nếu giao hết". */
export function expectedHelp({ ordersPending, pending, estimate }: ExpectedMoney, vi: boolean): HelpContent {
  const rest = pending.revenueVnd + pending.shippingDifferenceVnd + pending.packagingVnd + pending.goodsCostVnd
  if (!vi) {
    return {
      title: 'If all orders arrive',
      text: `"So far" is what these orders have already brought in. "If all arrive" adds the orders not delivered yet, assuming each one arrives and nobody returns anything. Orders not packed yet use the average packaging cost${estimate.packagingPerOrderVnd === null ? '' : `, ${vnd(estimate.packagingPerOrderVnd)} per order`}; goods not picked yet use the price of the newest lot.`,
      example: example(ordersPending, vi, `${num(ordersPending)} orders on the way add ${vnd(pending.revenueVnd)} revenue and ${vnd(rest)} profit.`),
    }
  }
  return {
    title: 'Nếu giao hết',
    text: `"Đã được" là tiền các đơn này đã mang về. "Nếu giao hết" cộng thêm các đơn chưa giao, giả sử đơn nào cũng giao được và không ai trả hàng. Đơn chưa đóng gói thì lấy tiền bao bì bình quân${estimate.packagingPerOrderVnd === null ? '' : `, ${vnd(estimate.packagingPerOrderVnd)} một đơn`}. Món chưa lấy khỏi kệ thì lấy giá của lô mới nhất.`,
    example: example(ordersPending, vi, `${num(ordersPending)} đơn chưa giao thêm ${vnd(pending.revenueVnd)} doanh thu, ${vnd(rest)} tiền lời.`),
  }
}

/** Ô "Các khoản lỗ". */
export function lossHelp(vi: boolean): Record<LossKind | 'total', HelpContent> {
  if (!vi) {
    return {
      total: { title: 'Losses', text: 'Costs that brought nothing back, gathered so you can see where money leaks. They are already inside Profit, so do not subtract them again.' },
      discarded_goods: { title: 'Returned goods discarded', text: 'Purchase price of returned or undelivered goods that failed inspection.' },
      lost_goods: { title: 'Goods lost by the carrier', text: 'Purchase price of lost goods minus the compensation received.' },
      warehouse_loss: { title: 'Goods damaged in the warehouse', text: 'Same figure as in Profit: goods damaged on the shelf, after picking or while packing.' },
      return_shipping: { title: 'Shipping of returns and exchanges', text: 'Bringing goods back from the customer and sending exchanges, paid by the shop.' },
      failed_delivery: { title: 'Shipping of failed deliveries', text: 'Carrier fees both ways when the customer did not receive the order.' },
      packaging: { title: 'Packaging not recovered', text: 'Boxes, bags and materials of returned or lost parcels that cannot be used again.' },
    }
  }
  return {
    total: { title: 'Các khoản lỗ', text: 'Các khoản tốn tiền mà không thu lại được, gom vào một chỗ để thấy tiền mất ở đâu. Tất cả đã nằm trong Tiền lời, không trừ thêm lần nữa.' },
    discarded_goods: { title: 'Hàng trả về phải bỏ', text: 'Tiền nhập của hàng khách trả hoặc giao thất bại mà kho kiểm không đạt.' },
    lost_goods: { title: 'Hàng hãng làm mất', text: 'Tiền nhập của hàng bị mất, đã trừ tiền hãng bồi thường.' },
    warehouse_loss: { title: 'Hàng hỏng trong kho', text: 'Cùng số với dòng Hàng hỏng trong kho ở phần Tiền lời: hỏng trên kệ, hỏng sau khi lấy hoặc bị loại lúc đóng gói.' },
    return_shipping: { title: 'Phí vận chuyển hàng trả và hàng đổi', text: 'Phí đưa hàng từ khách về kho và phí gửi hàng đổi, do shop chịu.' },
    failed_delivery: { title: 'Phí vận chuyển đơn giao thất bại', text: 'Phí hãng thu cả chuyến đi và chuyến về khi khách không nhận hàng.' },
    packaging: { title: 'Bao bì không thu hồi được', text: 'Thùng, bịch và vật tư của kiện bị trả hoặc bị mất, không dùng lại được.' },
  }
}

/** Khối "Chi phí vận hành mỗi đơn". */
export function operatingHelp(period: MoneyPeriod | null, vi: boolean): HelpContent {
  const x = period?.operating
  const sum = x && x.perOrderVnd !== null
    ? `(${money(x.shippingVnd)} + ${money(x.packagingVnd)}) ÷ ${num(x.deliveredOrders)} = ${vnd(x.perOrderVnd)}.`
    : ''
  return vi
    ? { title: 'Chi phí vận hành mỗi đơn', text: 'Phí hãng vận chuyển thu, gồm cả chuyến trả và chuyến đổi hàng, cộng tiền bao bì, chia cho số đơn đã giao. Chỉ tính AURELLE và Chợ Phiên.', example: example(Boolean(sum), vi, sum) }
    : { title: 'Operating cost per order', text: 'Carrier fees, including return and exchange trips, plus packaging, divided by the orders delivered. AURELLE and Chợ Phiên only.', example: example(Boolean(sum), vi, sum) }
}
