import type { Operations } from '../../api/operations.api'
import type { DashboardSummary } from '../../api/dashboard.api'
import type { Figure, ReportModel } from '../../lib/report-model'
import { issueCount } from '../../lib/report-operations'
import { changeText, hoursText, rateText, type ChangeStyle } from '../../lib/report-change'
import { rankStaff, reviewItems, type ReviewKind } from '../../lib/report-staff'
import type { HelpContent } from '../ui/HelpTip'
import { num, vnd } from './overview-format'

/* Mọi dấu "?" của trang Báo cáo vận hành. Mỗi dấu đúng 3 phần: ý nghĩa, cách tính, cần lưu ý khi. Số nào trong Cách tính cũng có tên; thiếu số thì bỏ câu đó. */

export type ReportHelpKey =
  | 'lead' | 'feeEach' | 'packagingEach' | 'parcelsEach'
  | 'backlog' | 'placedToPacked' | 'packedToShipped' | 'shippedToDelivered' | 'express' | 'finished'
  | 'carrierFirstTry' | 'carrierHours' | 'cameBack' | 'shipments' | 'feeByDay'
  | 'materials' | 'packagingChange' | 'category' | 'packagingByDay' | 'reuse' | 'saved'
  | 'rankPick' | 'rankPack' | 'review' | 'unitsEach' | 'weekday' | 'followed' | 'issues' | 'scan' | 'photo'

/** Tên việc cần làm với các mã được báo lặp lại. */
export const REVIEW_KINDS: Record<ReviewKind, readonly [string, string]> = {
  fragile: ['SKU cần xem lại mức độ dễ vỡ', 'SKUs whose fragility needs a review'],
  size: ['SKU cần đo lại kích thước', 'SKUs to measure again'],
  weight: ['SKU cần cân lại', 'SKUs to weigh again'],
  damaged: ['SKU bị hỏng khi đóng gói', 'SKUs damaged while packing'],
}

export type ReportHelp = Record<ReportHelpKey, HelpContent>

export function reportHelp(model: ReportModel, ops: Operations, summary: DashboardSummary, vi: boolean, before: { summary: DashboardSummary; ops: Operations; name: string } | null): ReportHelp {
  const w = (viText: string, enText: string): string => (vi ? viText : enText)
  const h = (title: string, meaning: string, how: (string | false | null)[], watch: string): HelpContent => ({
    title, text: meaning,
    parts: [
      { name: w('Ý nghĩa', 'What it is'), text: meaning },
      { name: w('Cách tính', 'How it is worked out'), text: how.filter(Boolean).join(' ') },
      { name: w('Cần lưu ý khi', 'Watch when'), text: watch },
    ],
  })
  const one = (value: number | null): string => num(value ?? 0, 1)
  const { express, delivery, costs } = summary
  const { packing, issues } = ops
  const settled = express.onTime + express.late
  const missing = ops.backlog?.ordersWithoutTime ?? 0
  const wait = ops.backlog?.toPack
  const hours = model.stages.map((stage) => one(stage.hours.now))
  const sum = model.materials
  const share = (part: number, whole: number): string => `${num(whole ? (part / whole) * 100 : 0, 1)}%`
  // Hãng giao nhiều nhất làm ví dụ, để người đọc đối chiếu được với bảng.
  const main = [...(model.carriers ?? [])].sort((a, b) => b.delivered - a.delivered)[0]
  const [first, tried] = [main?.firstAttempts ?? 0, main?.delivered ?? 0]
  const sizeWrong = reviewItems(packing).groups.some((group) => group.kind === 'size')
  /** "Ví dụ 7 trong 10 nhóm là 70%"; số lẻ không khớp tỷ lệ máy chủ trả thì bỏ câu. */
  const of = (rate: number | null, whole: number, viUnit: string, enUnit: string, viDid: string, enDid: string): string | false => {
    const part = Math.round((rate ?? 0) * whole)
    return rate !== null && whole > 0 && Math.abs(part / whole - rate) < 0.0006 && w(`Ví dụ ${viDid}${num(part)} trong ${num(whole)} ${viUnit} là ${share(part, whole)}.`, `For example, ${enDid}${num(part)} of ${num(whole)} ${enUnit} is ${share(part, whole)}.`)
  }
  /** Lấy một người làm từ 2 ngày trở lên để phép chia có nghĩa. */
  const example = (job: 'pick' | 'pack'): string | false => {
    const ranked = rankStaff(ops.staff, job)
    const row = ranked.find((item) => item.days > 1) ?? ranked[0]
    return row !== undefined && w(`Ví dụ ${num(row.total)} ${job === 'pick' ? 'món' : 'kiện'} trong ${num(row.days)} ngày là ${one(row.average)}.`, `For example, ${num(row.total)} ${job === 'pick' ? 'units' : 'parcels'} in ${num(row.days)} days is ${one(row.average)}.`)
  }
  const hoursOf = hoursText(vi)
  const old = before ? { orders: before.ops.completion?.orders ?? 0, settled: before.summary.express.onTime + before.summary.express.late, packing: before.ops.packing } : null
  /** "7 ngày trước là 3,9 giờ trên 21 đơn, nên lâu hơn 8,8 giờ." */
  const was = (figure: Figure | undefined, style: ChangeStyle, on: number | undefined, viUnit: string, enUnit: string): string | false => {
    const change = figure && changeText(figure, style, vi)
    if (!before || !figure || figure.before === null || !change || !on) return false
    const name = before.name.charAt(0).toUpperCase() + before.name.slice(1)
    const value = `${style.show(figure.before)}${style.unit ? ` ${style.unit}` : ''}`
    return w(`${name} là ${value} trên ${num(on)} ${viUnit}, nên ${change.text}.`, `${name}: ${value} over ${num(on)} ${enUnit}, so ${change.text}.`)
  }
  const stage = (key: string): string | false => was(model.stages.find((item) => item.key === key)?.hours, { show: hoursOf, kind: 'time' }, old?.orders, 'đơn', 'orders')
  const oneOf = (value: number): string => num(value, 1)
  const rate: ChangeStyle = { show: rateText, points: true }
  return {
    lead: h(w('Thời gian hoàn tất đơn', 'Time to complete an order'),
      w('Thời gian trung bình từ khi khách đặt hàng đến khi nhận hàng. Đơn Lazada và Tiki tính từ khi về OptiPack.', 'Average time from the customer ordering to receiving the goods. Lazada and Tiki orders count from when they reach OptiPack.'),
      hours.length === 3
        ? [w(`Đặt đến đóng xong ${hours[0]} giờ, đóng xong đến gửi ${hours[1]} giờ, gửi đến giao ${hours[2]} giờ, tổng ${one(model.lead.now)} giờ. Chỉ tính ${num(model.leadOrders)} đơn đã giao xong.`, `Order to packed ${hours[0]} h, packed to shipped ${hours[1]} h, shipped to delivered ${hours[2]} h, ${one(model.lead.now)} h in total. Only the ${num(model.leadOrders)} delivered orders count.`), was(model.lead, { show: hoursOf, kind: 'time' }, old?.orders, 'đơn', 'orders')]
        : [w('Cộng thời gian đặt đến đóng xong, đóng xong đến gửi và gửi đến giao. Chỉ tính đơn đã giao xong.', 'Order to packed, packed to shipped and shipped to delivered, added up. Delivered orders only.'), was(model.lead, { show: hoursOf, kind: 'time' }, old?.orders, 'đơn', 'orders')],
      w('Thời gian tăng: kiểm tra trước chặng tăng nhiều nhất. Nếu thời gian giảm trong khi còn nhiều đơn quá hạn thì chưa thể kết luận kho xử lý nhanh hơn, vì các đơn đó chưa được tính.', 'Time rises: check the stage that rose most first. If it falls while many orders are overdue, the warehouse is not necessarily faster, because those orders are not counted yet.')),
    feeEach: h(w('Phí mỗi vận đơn', 'Fee per shipment'),
      w('Chi phí trung bình trả cho hãng vận chuyển trên một lần gửi hàng.', 'Average cost paid to the carrier for one shipment.'),
      [delivery.shipmentsCreated
        ? w(`Tổng phí ${vnd(costs.shippingCostVnd)} chia cho ${num(delivery.shipmentsCreated)} vận đơn, bằng ${vnd(model.feeEach.now ?? 0)}.`, `Total fees of ${vnd(costs.shippingCostVnd)} over ${num(delivery.shipmentsCreated)} shipments is ${vnd(model.feeEach.now ?? 0)}.`)
        : w('Tổng phí chia cho số vận đơn.', 'Total fees over the number of shipments.'), was(model.feeEach, { show: vnd, kind: 'price' }, before?.summary.delivery.shipmentsCreated, 'vận đơn', 'shipments')],
      w('Phí tăng dù phí từng hãng không đổi: thường do hãng có phí cao được dùng nhiều hơn.', 'Fees rise while each carrier’s own fee stays the same: usually a more expensive carrier is used more.')),
    packagingEach: h(w('Bao bì mỗi đơn', 'Packaging per order'),
      w('Chi phí thùng, túi và vật liệu chèn trung bình cho một đơn.', 'Average cost of boxes, bags and filler for one order.'),
      [costs.ordersPacked
        ? w(`Tổng chi phí bao bì ${vnd(costs.packagingCostVnd)} chia cho ${num(costs.ordersPacked)} đơn đã đóng, bằng ${vnd(model.packagingEach.now ?? 0)}.`, `Total packaging cost of ${vnd(costs.packagingCostVnd)} over ${num(costs.ordersPacked)} orders packed is ${vnd(model.packagingEach.now ?? 0)}.`)
        : w('Tổng chi phí bao bì chia cho số đơn đã đóng.', 'Total packaging cost over the orders packed.'), was(model.packagingEach, { show: vnd, kind: 'price' }, before?.summary.costs.ordersPacked, 'đơn', 'orders')],
      w('Chi phí tăng trong khi loại hàng bán ra không đổi: kiểm tra kho có dùng thùng lớn hơn cần thiết hay không.', 'Cost rises while the products sold stay the same: check whether boxes are larger than needed.')),
    parcelsEach: h(w('Kiện mỗi người mỗi ngày', 'Parcels per person per day'),
      w('Số kiện trung bình một người đóng xong trong một ngày có làm việc.', 'Average parcels one person packs on a day they worked.'),
      [model.packDays
        ? w(`${num(model.namedParcels)} kiện chia cho ${num(model.packDays)} ngày công, bằng ${one(model.parcelsEach.now)}.`, `${num(model.namedParcels)} parcels over ${num(model.packDays)} person-days is ${one(model.parcelsEach.now)}.`)
        : w('Số kiện chia cho số ngày công.', 'Parcels over person-days.'),
      w('Một người làm một ngày là một ngày công, ngày nghỉ không tính.', 'One person working one day is one person-day. Days off do not count.'), was(model.parcelsEach, { show: oneOf, unit: w('kiện', 'parcels') }, before?.ops.staff.reduce((days, row) => days + (row.id ? row.packDays : 0), 0), 'ngày công', 'person-days')],
      w('Số giảm có thể do ít đơn, chưa hẳn do làm chậm. Nên đối chiếu với số đơn nhận trong cùng khoảng ngày.', 'A fall can come from fewer orders, not slower work. Compare it with the orders received on the same days.')),
    backlog: h(w('Đơn đang xử lý', 'Orders in progress'),
      w('Số đơn chưa hoàn tất tại từng khâu, tính đến ngày cuối đang xem.', 'Unfinished orders at each stage on the last day in view.'),
      [w('Chờ đóng: đã nhận, chưa đóng xong. Chờ gửi: đã đóng xong, chưa có vận đơn. Đang giao: đã có vận đơn, chưa kết thúc. Không gồm đơn đã hủy và đơn chờ thanh toán.', 'To pack: received, not packed yet. To ship: packed, no shipment yet. Delivering: has a shipment, not finished. Canceled and unpaid orders are left out.'),
        wait !== undefined && w(`Đơn chờ đóng quá ${num(wait.stuckAfterDays)} ngày kể từ khi nhận là đơn quá hạn.`, `Orders not packed ${num(wait.stuckAfterDays)} days after they arrived are overdue.`),
        missing > 0 && w(`Có ${num(missing)} đơn thiếu mốc giờ nên không tính ở đây.`, `${num(missing)} orders have no timestamps and are left out.`)],
      [w('Một khâu giữ nhiều đơn hơn hẳn các khâu khác, hoặc số đơn quá hạn tăng.', 'One stage holds far more orders than the others, or overdue orders increase.'),
        Boolean(wait?.steps?.approve) && w(`Ví dụ ${num(wait?.steps?.approve ?? 0)} đơn chờ chấp nhận kế hoạch nghĩa là hàng đã lấy xong, đang chờ tính hoặc duyệt kế hoạch đóng gói.`, `For example, ${num(wait?.steps?.approve ?? 0)} orders waiting for plan approval have been picked and are waiting for a packing plan to be computed or approved.`)].filter(Boolean).join(' ')),
    placedToPacked: h(w('Đặt đến đóng xong', 'Order to packed'),
      w('Thời gian từ khi đặt hàng đến khi niêm phong xong kiện. Đơn Lazada và Tiki tính từ khi về OptiPack.', 'Time from ordering to sealing the parcel. Lazada and Tiki orders count from when they reach OptiPack.'),
      [w(`Trung bình của ${num(model.leadOrders)} đơn đã giao có đủ mốc thời gian, gồm cả thời gian chờ qua đêm.`, `Average of ${num(model.leadOrders)} delivered orders with every timestamp, waiting overnight included.`), stage('placedToPacked')],
      w('Thời gian tăng khi lượng đơn tăng: kho có thể thiếu người. Tăng khi lượng đơn không đổi: kiểm tra đơn đang dừng ở bước nào.', 'It rises with more orders: the warehouse may be short of people. It rises with the same orders: check which step they stop at.')),
    packedToShipped: h(w('Đóng xong đến gửi', 'Packed to shipped'),
      w('Thời gian kiện chờ tại kho trước khi có vận đơn.', 'Time a parcel waits in the warehouse before it has a shipment.'),
      [w('Tính từ khi niêm phong đến khi tạo vận đơn, chưa phải lúc hãng đến lấy hàng.', 'From sealing to creating the shipment, not to the carrier picking it up.'), stage('packedToShipped')],
      w('Thời gian tăng: nên tạo vận đơn sớm hơn sau khi đóng xong.', 'It rises: create shipments sooner after packing.')),
    shippedToDelivered: h(w('Gửi đến giao', 'Shipped to delivered'),
      w('Thời gian từ khi tạo vận đơn đến khi khách nhận hàng.', 'Time from creating the shipment to the customer receiving it.'),
      [w('Gồm thời gian chờ hãng lấy hàng và thời gian vận chuyển.', 'Includes waiting for pickup and transport.'), stage('shippedToDelivered')],
      w('Thời gian tăng: so sánh các hãng trong bảng bên dưới.', 'It rises: compare the carriers in the table below.')),
    express: h(w('Hỏa tốc đúng hẹn', 'Express on time'),
      w('Tỷ lệ đơn hỏa tốc giao kịp thời hạn đã hẹn với khách.', 'Share of express orders delivered by the promised time.'),
      [settled > 0 && w(`${num(express.onTime)} đơn đúng hẹn chia cho ${num(settled)} đơn đã có kết quả.`, `${num(express.onTime)} on time over ${num(settled)} settled orders.`), w('Đơn chưa tới hạn không tính.', 'Orders not due yet are left out.'), was(model.express, rate, old?.settled, 'đơn đã có kết quả', 'settled orders')],
      w('Có bất kỳ đơn trễ nào, vì khách đã chọn dịch vụ giao nhanh.', 'Any order is late, because the customer chose fast delivery.')),
    finished: h(w('Đơn nhận đã giao xong', 'Received orders delivered'),
      w('Trong các đơn nhận ở những ngày đang xem, bao nhiêu phần đã giao xong.', 'Of the orders received on these days, the share delivered so far.'),
      [w('Số đơn đã giao xong tính tới lúc xem, chia cho số đơn đã nhận.', 'Orders delivered so far over the orders received.')],
      w('Khoảng ngày đã qua lâu mà tỷ lệ vẫn thấp. Khoảng ngày gần đây thấp là bình thường vì nhiều đơn còn đang giao.', 'It stays low for days long past. Recent days are low because orders are still on the way.')),
    carrierFirstTry: h(w('Giao lần đầu', 'First attempt'),
      w('Tỷ lệ vận đơn giao thành công ngay lần đầu.', 'Share of shipments delivered at the first try.'),
      [w('Số vận đơn giao xong ở lần đầu chia cho tổng số vận đơn hãng đã giao xong.', 'Shipments delivered at the first try over all shipments the carrier delivered.'),
        Boolean(tried) && w(`Ví dụ ${num(first)} trên ${num(tried)} vận đơn là ${share(first, tried)}.`, `For example, ${num(first)} of ${num(tried)} shipments is ${share(first, tried)}.`)],
      w('Một hãng thấp hơn hẳn các hãng còn lại. Mỗi lần giao lại làm khách chờ lâu hơn.', 'One carrier is clearly below the others. Every retry makes the customer wait longer.')),
    carrierHours: h(w('Thời gian giao', 'Delivery time'),
      w('Thời gian trung bình một hãng cần để giao hàng đến khách.', 'Average time a carrier needs to reach the customer.'),
      [w('Từ khi tạo vận đơn đến khi giao xong, gồm cả thời gian chờ lấy hàng.', 'From creating the shipment to delivery, including the wait for pickup.')],
      w('Hãng giao chậm hơn nhưng phí không thấp hơn.', 'A carrier is slower without being cheaper.')),
    cameBack: h(w('Kiện quay về kho', 'Parcels back at the warehouse'),
      w('Số kiện không giao được và đã trở lại kho.', 'Parcels that could not be delivered and came back.'),
      [w('Đếm theo ngày kho nhận lại kiện. Không gồm hàng khách đã nhận rồi trả.', 'Counted on the day the warehouse took them back. Goods returned by customers are not included.')],
      w('Số tăng. Nên kiểm tra địa chỉ, số điện thoại và lý do hãng ghi.', 'It rises. Check addresses, phone numbers and the reason the carrier noted.')),
    shipments: h(w('Vận đơn đã gửi', 'Shipments sent'),
      w('Số lần gửi hàng đi qua hãng vận chuyển.', 'Times goods were handed to a carrier.'),
      [w('Đếm theo ngày tạo vận đơn. Nhiều đơn đi chung một chuyến chỉ là một vận đơn, nên có thể ít hơn số đơn.', 'Counted on the day the shipment was created. Orders sent together are one shipment, so it can be lower than the orders.')],
      w('Số vận đơn tăng nhanh hơn số đơn. Có thể đang gửi lại nhiều hàng.', 'Shipments grow faster than orders. Goods may be sent again.')),
    feeByDay: h(w('Phí vận chuyển theo ngày', 'Shipping fees by day'),
      w('Tổng phí các hãng thu trong từng ngày.', 'Total charged by the carriers each day.'),
      [w('Ghi nhận vào ngày tạo vận đơn, không phải ngày giao xong. Ngày không có cột là ngày không phát sinh phí.', 'Counted on the day the shipment was created, not delivered. A day without a column had no fees.')],
      w('Phí tăng trong khi số vận đơn không tăng.', 'Fees rise while the shipments do not.')),
    materials: h(w('Chi phí theo vật liệu', 'Cost by material'),
      w('Chi phí của từng loại thùng, túi và vật liệu chèn.', 'Cost of each box, bag and filler.'),
      [w('Ghi nhận vào ngày đóng xong kiện. Thùng tái sử dụng vẫn tính đủ giá.', 'Counted on the day the parcel was packed. Reused boxes count at full price.')],
      w('Thùng lớn chiếm phần lớn chi phí trong khi hàng chủ yếu gọn nhẹ.', 'Large boxes take most of the cost while the goods are mostly small and light.')),
    packagingChange: h(w('Vì sao bao bì thay đổi', 'Why packaging changed'),
      w('Mức mỗi vật liệu làm bao bì mỗi đơn tăng hoặc giảm so với khoảng trước.', 'How much each material raised or cut packaging per order against the days before.'),
      [w('Số dương làm bao bì mỗi đơn tăng, số âm làm giảm. Chỉ hiện các vật liệu ảnh hưởng nhiều nhất.', 'A plus raises packaging per order, a minus cuts it. Only the materials with the largest effect are shown.')],
      w('Đây là phép tính trên chi phí, cần xem thêm loại hàng bán ra để biết nguyên nhân.', 'This is arithmetic on costs. Look at the products sold to find the cause.')),
    category: h(w('Bao bì theo loại hàng', 'Packaging by product type'),
      w('Chi phí bao bì trung bình cho đơn có từng loại hàng.', 'Average packaging cost of orders with each product type.'),
      [w('Kiện có nhiều loại hàng thì chi phí chia theo thể tích từng món.', 'In mixed parcels the cost is split by the volume of each item.')],
      w('Loại hàng gọn nhẹ có chi phí cao bất thường.', 'A small, light product type costs unusually much.')),
    packagingByDay: h(w('Tiền bao bì theo ngày', 'Packaging cost by day'),
      w('Tổng chi phí thùng, túi và vật tư của mỗi ngày.', 'Total cost of boxes, bags and materials each day.'),
      [w('Ghi vào ngày niêm phong xong kiện, không phải ngày gửi.', 'Counted on the day the parcel was sealed, not shipped.')],
      w('Ngày chi phí cao nhưng số đơn đã đóng không cao.', 'A day costs much without many orders packed.')),
    reuse: h(w('Tái sử dụng', 'Reused'),
      w('Tỷ lệ thùng, túi và vật tư được dùng lại thay vì lấy mới.', 'Share of boxes, bags and materials used again instead of new.'),
      [w(`${num(sum.reused)} cái dùng lại, chia cho ${num(sum.used)} cái đã dùng.`, `${num(sum.reused)} reused over ${num(sum.used)} used.`)],
      w('Tỷ lệ giảm trong khi hàng trả về vẫn nhiều.', 'It falls while many goods still come back.')),
    saved: h(w('Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'),
      w('Số tiền không phải bỏ ra vì dùng lại thùng và túi cũ.', 'Money not spent because old boxes and bags were used again.'),
      [w('Số cái dùng lại, nhân với giá mua mới. Số này không trừ vào tiền bao bì.', 'Items reused times the price of a new one. It is not taken off the packaging cost.')],
      w('Số giảm trong khi hàng trả về vẫn nhiều.', 'It falls while many goods still come back.')),
    rankPick: h(w('Năng suất lấy hàng', 'Picking output'),
      w('Số món trung bình mỗi người lấy trong một ngày có lấy hàng.', 'Average units each person picks on a day they picked.'),
      [w('Tổng số món chia cho số ngày có lấy hàng.', 'Units over the days with picking.'), example('pick'),
        model.unitsEach.now !== null && w(`Trung bình kho ${one(model.unitsEach.now)}, gồm cả tài khoản Quản trị.`, `The warehouse average is ${one(model.unitsEach.now)}, admin accounts included.`)],
      w('So sánh những người có số ngày làm gần nhau. Người làm 1 ngày có thể đứng đầu nhưng chưa phản ánh năng suất ổn định.', 'Compare people with a similar number of days. Someone with 1 day can lead without that being steady output.')),
    rankPack: h(w('Năng suất đóng gói', 'Packing output'),
      w('Số kiện trung bình mỗi người đóng xong trong một ngày có đóng gói.', 'Average parcels each person packs on a day they packed.'),
      [w('Tổng số kiện chia cho số ngày có đóng gói.', 'Parcels over the days with packing.'), example('pack'),
        model.parcelsEach.now !== null && w(`Trung bình kho ${one(model.parcelsEach.now)}, gồm cả tài khoản Quản trị.`, `The warehouse average is ${one(model.parcelsEach.now)}, admin accounts included.`)],
      w('Kiện nhiều món mất nhiều thời gian hơn. Nên xem cùng tổng số kiện và số ngày làm.', 'Parcels with many items take longer. Read it with the total parcels and the days worked.')),
    review: h(w('Mục cần xem lại', 'Items to review'),
      w('Các mã được nhân viên đóng gói báo nhiều lần cùng một vấn đề.', 'Codes that packers reported several times for the same problem.'),
      [w('Đếm số lần báo trong các ngày đang xem, hiện tối đa 5 mục.', 'Reports on the days in view, at most 5 items.')],
      w('Một mã xuất hiện nhiều lần: cập nhật hồ sơ sản phẩm để các gợi ý sau chính xác hơn.', 'A code appears many times: update the product profile so later suggestions are more accurate.')),
    unitsEach: h(w('Món lấy mỗi ngày làm', 'Units per working day'),
      w('Số món trung bình một người lấy khỏi kệ trong ngày có lấy hàng.', 'Average units one person takes off the shelves on a day they picked.'),
      [w('Tổng số món đã lấy, chia cho số ngày người đó có lấy hàng.', 'Units picked over the days that person picked.'), model.unitsEach.now !== null && w(`Mức trung bình cả kho là ${one(model.unitsEach.now)} món.`, `The warehouse average is ${one(model.unitsEach.now)} units.`)],
      w('Số giảm có thể do ít đơn. Nên xem cùng số đơn nhận.', 'A fall can come from fewer orders. Read it together with the orders received.')),
    weekday: h(w('Kho bận vào thứ mấy', 'Busiest weekdays'),
      w('Số kiện đóng xong trung bình của từng thứ trong tuần.', 'Average parcels packed on each weekday.'),
      [w('Tổng số kiện của các ngày cùng thứ, chia cho số ngày đó. Cần xem từ 14 ngày trở lên.', 'Parcels of the same weekday over the number of those days. Needs 14 days or more.')],
      w('Ngày bận nhất lặp lại qua nhiều tuần. Nên xếp thêm người vào ngày đó.', 'The busiest day repeats over weeks. Put more people on that day.')),
    followed: h(w('Làm theo gợi ý đóng gói', 'Packing suggestions followed'),
      w('Tỷ lệ kế hoạch đóng gói được thực hiện đúng như hệ thống gợi ý.', 'Share of packing plans carried out exactly as suggested.'),
      [w(`${num(packing.followed)} kế hoạch làm theo chia cho ${num(packing.plans)} kế hoạch đã lập, bằng ${share(packing.followed, packing.plans)}. Phần còn lại đã chỉnh hoặc bị từ chối.`, `${num(packing.followed)} plans followed over ${num(packing.plans)} plans made is ${share(packing.followed, packing.plans)}. The rest were adjusted or rejected.`), was(model.followed, rate, old?.packing.plans, 'kế hoạch', 'plans')],
      [w('Tỷ lệ giảm: xem lý do nhân viên chỉnh kế hoạch.', 'It falls: check why staff adjust plans.'),
        sizeWrong && w('Nguyên nhân thường gặp là kích thước sản phẩm khai chưa đúng.', 'A common cause is wrong product dimensions.')].filter(Boolean).join(' ')),
    issues: h(w('Sự cố trên 100 kiện', 'Issues per 100 parcels'),
      w('Số lần báo hàng hỏng, thiếu hoặc sai khi đóng gói, quy về 100 kiện để so sánh các khoảng ngày có số kiện khác nhau.', 'Reports of damaged, missing or wrong goods while packing, per 100 parcels so that ranges with different volumes compare.'),
      [packing.parcels
        ? w(`${num(issueCount(issues))} sự cố chia cho ${num(packing.parcels)} kiện, nhân 100, bằng ${one(model.issues.now)}.`, `${num(issueCount(issues))} issues over ${num(packing.parcels)} parcels, times 100, is ${one(model.issues.now)}.`)
        : w('Số sự cố chia cho số kiện, nhân 100.', 'Issues over parcels, times 100.'), was(model.issues, { show: oneOf, unit: w('sự cố', 'issues') }, old?.packing.parcels, 'kiện', 'parcels')],
      w('Số tăng: kiểm tra khâu lấy hàng và tình trạng hàng trên kệ. Ít kiện thì một sự cố cũng làm số tăng mạnh.', 'It rises: check picking and the goods on the shelves. With few parcels a single issue moves it a lot.')),
    scan: h(w('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'),
      w('Tỷ lệ nhóm đơn được quét mã đủ mọi món khi đóng gói.', 'Share of groups with every item scanned while packing.'),
      [w('Số nhóm quét đủ chia cho tổng số nhóm đã đóng.', 'Groups fully scanned over all groups packed.'), of(packing.scanRate, packing.groups, 'nhóm', 'groups', 'quét đủ ', ''), was(model.scan, rate, old?.packing.groups, 'nhóm', 'groups')],
      w('Tỷ lệ thấp: món không được quét dễ bị bỏ nhầm hoặc thiếu mà không phát hiện kịp.', 'It is low: items not scanned are easily mixed up or missed without anyone noticing in time.')),
    photo: h(w('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'),
      w('Tỷ lệ kiện được chụp ảnh khi niêm phong.', 'Share of parcels photographed when sealed.'),
      [w('Số kiện có ảnh chia cho tổng số kiện đã niêm phong.', 'Parcels with a photo over all parcels sealed.'), of(packing.sealPhotoRate, packing.parcels, 'kiện', 'parcels', '', ''), was(model.photo, rate, old?.packing.parcels, 'kiện', 'parcels')],
      w('Tỷ lệ thấp: khi khách báo thiếu hàng, các kiện không có ảnh sẽ thiếu bằng chứng để đối chiếu.', 'It is low: when a customer reports something missing, parcels without a photo have no proof to check against.')),
  }
}
