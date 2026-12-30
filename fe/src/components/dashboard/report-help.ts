import type { Operations } from '../../api/operations.api'
import type { DashboardSummary } from '../../api/dashboard.api'
import type { ReportModel } from '../../lib/report-model'
import { issueCount } from '../../lib/report-operations'
import type { HelpContent } from '../ui/HelpTip'
import { num, vnd } from './overview-format'

/* Mọi dấu "?" của trang Báo cáo vận hành. Mỗi dấu đúng 3 phần: ý nghĩa, cách tính, cần lưu ý khi. Số nào trong Cách tính cũng có tên; thiếu số thì bỏ câu đó. */

export type ReportHelpKey =
  | 'lead' | 'feeEach' | 'packagingEach' | 'parcelsEach'
  | 'backlog' | 'placedToPacked' | 'packedToShipped' | 'shippedToDelivered' | 'express' | 'finished'
  | 'carrierFirstTry' | 'carrierHours' | 'cameBack' | 'shipments' | 'feeByDay'
  | 'materials' | 'packagingChange' | 'category' | 'packagingByDay' | 'reuse' | 'saved'
  | 'average' | 'unitsEach' | 'weekday' | 'followed' | 'issues' | 'scan' | 'photo'

export type ReportHelp = Record<ReportHelpKey, HelpContent>

export function reportHelp(model: ReportModel, ops: Operations, summary: DashboardSummary, vi: boolean): ReportHelp {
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
  return {
    lead: h(w('Thời gian hoàn tất đơn', 'Time to complete an order'),
      w('Thời gian trung bình từ lúc đặt hàng đến lúc khách nhận được hàng. Với Lazada và Tiki, tính từ lúc đơn về OptiPack. Chỉ tính các đơn đã giao xong.', 'Average time from ordering to the customer receiving the goods. For Lazada and Tiki it starts when the order reaches OptiPack. Delivered orders only.'),
      hours.length === 3
        ? [w(`Đặt đến đóng xong ${hours[0]} giờ, đóng xong đến gửi ${hours[1]} giờ, gửi đến giao ${hours[2]} giờ. Tổng cộng ${one(model.lead.now)} giờ.`, `Order to packed ${hours[0]} h, packed to shipped ${hours[1]} h, shipped to delivered ${hours[2]} h. ${one(model.lead.now)} h in total.`)]
        : [w('Cộng thời gian đặt đến đóng xong, đóng xong đến gửi và gửi đến giao.', 'Order to packed, packed to shipped and shipped to delivered, added up.')],
      w('Thời gian tăng. Chặng tăng nhiều nhất là nơi cần kiểm tra trước. Thời gian giảm trong khi còn nhiều đơn kẹt thì chưa phải là kho làm nhanh hơn.', 'It rises. Check the stage that rose most first. A fall while many orders are stuck does not mean the warehouse got faster.')),
    feeEach: h(w('Phí mỗi vận đơn', 'Fee per shipment'),
      w('Số tiền trung bình phải trả hãng vận chuyển cho một lần gửi hàng.', 'Average amount paid to the carrier for one shipment.'),
      [w('Tổng phí hãng thu', 'Total carrier fees'), Boolean(delivery.shipmentsCreated) && vnd(costs.shippingCostVnd) + ',', w('chia cho', 'over'), Boolean(delivery.shipmentsCreated) && num(delivery.shipmentsCreated), delivery.shipmentsCreated ? w(`vận đơn đã gửi, bằng ${vnd(model.feeEach.now ?? 0)}.`, `shipments sent, is ${vnd(model.feeEach.now ?? 0)}.`) : w('số vận đơn đã gửi.', 'the shipments sent.')],
      w('Phí tăng dù giá từng hãng không đổi. Khi đó thường do dùng hãng đắt nhiều hơn.', 'It rises while each carrier’s price stays the same. A dearer carrier is usually used more.')),
    packagingEach: h(w('Bao bì mỗi đơn', 'Packaging per order'),
      w('Chi phí thùng, túi và vật tư trung bình để đóng gói một đơn hàng.', 'Average cost of boxes, bags and materials to pack one order.'),
      [costs.ordersPacked
        ? w(`Tổng chi phí bao bì ${vnd(costs.packagingCostVnd)}, chia cho ${num(costs.ordersPacked)} đơn đã đóng, bằng ${vnd(model.packagingEach.now ?? 0)}.`, `Total packaging cost ${vnd(costs.packagingCostVnd)} over ${num(costs.ordersPacked)} orders packed is ${vnd(model.packagingEach.now ?? 0)}.`)
        : w('Tổng chi phí bao bì, chia cho số đơn đã đóng.', 'Total packaging cost over the orders packed.')],
      w('Chi phí tăng trong khi loại hàng bán ra không đổi. Nên kiểm tra kho có đang dùng thùng lớn hơn mức cần thiết không.', 'It rises while the products sold stay the same. Check whether boxes are larger than needed.')),
    parcelsEach: h(w('Kiện mỗi người mỗi ngày', 'Parcels per person per day'),
      w('Số kiện trung bình một nhân viên đóng được trong một ngày có làm việc.', 'Average parcels one person packs on a day they worked.'),
      [model.packDays
        ? w(`${num(model.namedParcels)} kiện, chia cho ${num(model.packDays)} ngày công đóng gói, bằng ${one(model.parcelsEach.now)}.`, `${num(model.namedParcels)} parcels over ${num(model.packDays)} packing days is ${one(model.parcelsEach.now)}.`)
        : w('Số kiện, chia cho số ngày công đóng gói.', 'Parcels over the packing days.'),
      w('Ngày nghỉ không tính.', 'Days off are not counted.')],
      w('Số giảm có thể do ít đơn, chưa chắc nhân viên làm chậm. Nên xem cùng số đơn nhận.', 'A fall can come from fewer orders, not slower staff. Read it together with the orders received.')),
    backlog: h(w('Đơn đang nằm ở khâu nào', 'Where orders are waiting'),
      w('Số đơn chưa hoàn tất còn nằm ở từng khâu, tính tới ngày cuối đang xem.', 'Unfinished orders still at each stage on the last day in view.'),
      [w('Chờ đóng là đơn đã nhận nhưng chưa đóng xong. Chờ gửi là đơn đã đóng xong nhưng chưa có vận đơn. Đang giao là đơn đã có vận đơn nhưng chưa kết thúc. Đơn đã hủy và đơn chờ thanh toán không tính.', 'To pack: received, not packed yet. To ship: packed, no shipment yet. Delivering: has a shipment, not finished. Canceled and unpaid orders are left out.'),
        wait !== undefined && w(`Đơn chờ đóng quá ${num(wait.stuckAfterDays)} ngày kể từ lúc nhận được tính là đơn kẹt.`, `Orders not packed ${num(wait.stuckAfterDays)} days after they arrived count as stuck.`),
        missing > 0 && w(`Có ${num(missing)} đơn thiếu mốc giờ nên không tính ở đây.`, `${num(missing)} orders have no timestamps and are left out.`)],
      w('Một khâu trong kho giữ nhiều đơn hơn hẳn hai khâu còn lại, hoặc đơn chờ đóng nằm lại nhiều ngày. Số của từng ngày nằm trong Bảng số đầy đủ.', 'One warehouse stage holds far more orders than the other two, or orders to pack stay for days. Daily figures are in the full tables.')),
    placedToPacked: h(w('Đặt đến đóng xong', 'Order to packed'),
      w('Thời gian từ lúc đặt hàng đến lúc niêm phong xong kiện. Với Lazada và Tiki, tính từ lúc đơn về OptiPack.', 'Time from ordering to sealing the parcel. For Lazada and Tiki it starts when the order reaches OptiPack.'),
      [w(`Trung bình của ${num(model.leadOrders)} đơn đã giao có đủ mốc giờ. Thời gian chờ qua đêm cũng được tính.`, `Average of ${num(model.leadOrders)} delivered orders with every timestamp. Waiting overnight counts too.`)],
      w('Thời gian tăng trong những ngày nhiều đơn. Kho có thể đang thiếu người.', 'It rises on busy days. The warehouse may be short of people.')),
    packedToShipped: h(w('Đóng xong đến gửi', 'Packed to shipped'),
      w('Thời gian kiện hàng nằm chờ tại kho trước khi có vận đơn.', 'Time a parcel waits in the warehouse before it has a shipment.'),
      [w('Từ lúc niêm phong xong đến lúc tạo vận đơn, chưa phải lúc hãng đến lấy.', 'From sealing to creating the shipment, not to the carrier picking it up.')],
      w('Thời gian tăng. Nên tạo vận đơn sớm hơn sau khi đóng xong.', 'It rises. Create shipments sooner after packing.')),
    shippedToDelivered: h(w('Gửi đến giao', 'Shipped to delivered'),
      w('Thời gian từ lúc tạo vận đơn đến lúc khách nhận hàng.', 'Time from creating the shipment to the customer receiving it.'),
      [w('Gồm cả thời gian chờ hãng đến lấy và thời gian vận chuyển.', 'Waiting for pickup and transport are both included.')],
      w('Thời gian tăng. Nên so các hãng ở bảng Phí vận chuyển.', 'It rises. Compare the carriers under Shipping fees.')),
    express: h(w('Hỏa tốc đúng hẹn', 'Express on time'),
      w('Tỷ lệ đơn hỏa tốc giao kịp thời hạn đã hẹn với khách.', 'Share of express orders delivered by the promised time.'),
      [settled > 0 && w(`${num(express.onTime)} đơn đúng hẹn, chia cho ${num(settled)} đơn đã có kết quả.`, `${num(express.onTime)} on time over ${num(settled)} settled orders.`), w('Đơn chưa tới hạn không tính.', 'Orders not due yet are left out.')],
      w('Có bất kỳ đơn nào trễ, vì khách đã chọn giao nhanh.', 'Any order is late, because the customer chose fast delivery.')),
    finished: h(w('Đơn nhận đã giao xong', 'Received orders delivered'),
      w('Trong các đơn nhận ở những ngày đang xem, bao nhiêu phần đã giao xong.', 'Of the orders received on these days, the share delivered so far.'),
      [w('Số đơn đã giao xong tính tới lúc xem, chia cho số đơn đã nhận.', 'Orders delivered so far over the orders received.')],
      w('Khoảng ngày đã qua lâu mà tỷ lệ vẫn thấp. Khoảng ngày gần đây thấp là bình thường vì nhiều đơn còn đang giao.', 'It stays low for days long past. Recent days are low because orders are still on the way.')),
    carrierFirstTry: h(w('Giao lần đầu', 'First attempt'),
      w('Tỷ lệ vận đơn giao được cho khách ngay lần đầu.', 'Share of shipments delivered at the first try.'),
      [w('Số vận đơn giao xong ở lần đầu, chia cho tổng số vận đơn hãng đó đã giao xong.', 'Shipments delivered at the first try over all shipments that carrier delivered.')],
      w('Tỷ lệ của một hãng thấp hơn hẳn các hãng còn lại.', 'One carrier is clearly below the others.')),
    carrierHours: h(w('Thời gian giao', 'Delivery time'),
      w('Thời gian trung bình từng hãng cần để giao hàng đến khách.', 'Average time each carrier needs to reach the customer.'),
      [w('Từ lúc tạo vận đơn đến lúc giao xong, gồm cả thời gian chờ lấy hàng.', 'From creating the shipment to delivery, including the wait for pickup.')],
      w('Hãng giao chậm hơn mà phí không thấp hơn.', 'A carrier is slower without being cheaper.')),
    cameBack: h(w('Kiện quay về kho', 'Parcels back at the warehouse'),
      w('Số kiện không giao được và đã trở lại kho.', 'Parcels that could not be delivered and came back.'),
      [w('Đếm theo ngày kho nhận lại kiện. Không gồm hàng khách đã nhận rồi trả.', 'Counted on the day the warehouse took them back. Goods returned by customers are not included.')],
      w('Số tăng. Nên kiểm tra địa chỉ, số điện thoại và lý do hãng ghi.', 'It rises. Check addresses, phone numbers and the reason the carrier noted.')),
    shipments: h(w('Vận đơn đã gửi', 'Shipments sent'),
      w('Số lần gửi hàng đi qua hãng vận chuyển.', 'Times goods were handed to a carrier.'),
      [w('Đếm theo ngày tạo vận đơn. Nhiều đơn đi chung một chuyến chỉ là một vận đơn, nên có thể ít hơn số đơn.', 'Counted on the day the shipment was created. Orders sent together are one shipment, so it can be lower than the orders.')],
      w('Số vận đơn tăng nhanh hơn số đơn. Có thể đang gửi lại nhiều hàng.', 'Shipments grow faster than orders. Goods may be sent again.')),
    feeByDay: h(w('Phí hãng thu', 'Carrier fees'),
      w('Tổng tiền hãng vận chuyển thu.', 'Total charged by the carriers.'),
      [w('Ghi vào ngày tạo vận đơn, không phải ngày giao xong.', 'Counted on the day the shipment was created, not delivered.')],
      w('Tiền tăng trong khi số vận đơn không tăng.', 'It rises while the shipments do not.')),
    materials: h(w('Vật liệu tốn tiền nhất', 'Costliest materials'),
      w('Tiền đã dùng cho từng loại thùng, túi và vật tư.', 'Money spent on each box, bag and material.'),
      [w('Tính theo ngày đóng xong kiện. Thùng tái sử dụng vẫn tính đủ giá.', 'Counted on the day the parcel was packed. Reused boxes count at full price.')],
      w('Một loại thùng lớn chiếm nhiều tiền trong khi hàng chủ yếu là quần áo gọn nhẹ.', 'A large box takes much of the money while the goods are mostly light clothes.')),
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
    average: h(w('Từng nhân viên so với mức chung', 'Each person against the average'),
      w('Năng suất của từng người so với trung bình cả kho.', 'Each person’s output against the whole warehouse.'),
      [w('Vạch đứng trên mỗi thanh là mức trung bình. Thanh vượt vạch là cao hơn trung bình.', 'The upright mark on each bar is the average. A bar past the mark is above it.')],
      w('So những người làm cùng công việc. Người làm nhiều việc sẽ có số thấp hơn ở từng việc.', 'Compare people doing the same work. Someone doing several jobs scores lower in each.')),
    unitsEach: h(w('Món lấy mỗi ngày làm', 'Units per working day'),
      w('Số món trung bình một người lấy khỏi kệ trong ngày có lấy hàng.', 'Average units one person takes off the shelves on a day they picked.'),
      [w('Tổng số món đã lấy, chia cho số ngày người đó có lấy hàng.', 'Units picked over the days that person picked.'), model.unitsEach.now !== null && w(`Mức trung bình cả kho là ${one(model.unitsEach.now)} món.`, `The warehouse average is ${one(model.unitsEach.now)} units.`)],
      w('Số giảm có thể do ít đơn. Nên xem cùng số đơn nhận.', 'A fall can come from fewer orders. Read it together with the orders received.')),
    weekday: h(w('Kho bận vào thứ mấy', 'Busiest weekdays'),
      w('Số kiện đóng xong trung bình của từng thứ trong tuần.', 'Average parcels packed on each weekday.'),
      [w('Tổng số kiện của các ngày cùng thứ, chia cho số ngày đó. Cần xem từ 14 ngày trở lên.', 'Parcels of the same weekday over the number of those days. Needs 14 days or more.')],
      w('Ngày bận nhất lặp lại qua nhiều tuần. Nên xếp thêm người vào ngày đó.', 'The busiest day repeats over weeks. Put more people on that day.')),
    followed: h(w('Làm theo gợi ý đóng gói', 'Packing suggestions followed'),
      w('Tỷ lệ kế hoạch đóng gói được dùng đúng như hệ thống gợi ý.', 'Share of packing plans used exactly as suggested.'),
      [w(`${num(packing.followed)} kế hoạch làm theo, chia cho ${num(packing.plans)} kế hoạch đã lập.`, `${num(packing.followed)} plans followed over ${num(packing.plans)} plans made.`)],
      w('Tỷ lệ giảm. Nên xem gợi ý có chọn sai cỡ thùng không.', 'It falls. Check whether suggestions pick the wrong box size.')),
    issues: h(w('Sự cố trên 100 kiện', 'Issues per 100 parcels'),
      w('Số lần báo hàng hỏng, thiếu hoặc sai khi đóng gói, quy về 100 kiện.', 'Reports of damaged, missing or wrong goods while packing, per 100 parcels.'),
      [packing.parcels
        ? w(`${num(issueCount(issues))} sự cố, chia cho ${num(packing.parcels)} kiện, nhân 100, bằng ${one(model.issues.now)}.`, `${num(issueCount(issues))} issues over ${num(packing.parcels)} parcels, times 100, is ${one(model.issues.now)}.`)
        : w('Số sự cố, chia cho số kiện, nhân 100.', 'Issues over parcels, times 100.')],
      w('Số tăng. Nên kiểm tra khâu lấy hàng và chất lượng hàng trên kệ.', 'It rises. Check picking and the condition of goods on the shelves.')),
    scan: h(w('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'),
      w('Tỷ lệ nhóm đơn được quét mã đủ mọi món khi đóng gói.', 'Share of groups with every item scanned while packing.'),
      [w('Số nhóm quét đủ, chia cho tổng số nhóm đã đóng.', 'Groups fully scanned over all groups packed.')],
      w('Tỷ lệ giảm. Món không được quét dễ bị bỏ nhầm hoặc thiếu.', 'It falls. Items not scanned are easily mixed up or missed.')),
    photo: h(w('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'),
      w('Tỷ lệ kiện được chụp ảnh khi niêm phong.', 'Share of parcels photographed when sealed.'),
      [w('Số kiện có ảnh, chia cho tổng số kiện đã niêm phong.', 'Parcels with a photo over all parcels sealed.')],
      w('Tỷ lệ thấp. Ảnh là bằng chứng khi khách báo thiếu hàng.', 'It is low. The photo is proof when a customer reports something missing.')),
  }
}
