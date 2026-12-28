import type { Operations } from '../../api/operations.api'
import type { DashboardSummary } from '../../api/dashboard.api'
import type { ReportModel } from '../../lib/report-model'
import { issueCount, type Contribution } from '../../lib/report-operations'
import type { HelpContent } from '../ui/HelpTip'
import { money, num, signed, vnd } from './overview-format'

/* Mọi dấu "?" của trang Báo cáo vận hành. Tối đa 3 câu: số này là gì, tính thế nào, một ví dụ. Ví dụ lấy số đang hiện; thiếu số thì dùng ví dụ cố định hoặc bỏ. */

export type ReportHelpKey =
  | 'lead' | 'firstTry' | 'feeEach' | 'packagingEach' | 'parcelsEach' | 'highlights'
  | 'flow' | 'placedToPacked' | 'packedToShipped' | 'shippedToDelivered' | 'express' | 'finished'
  | 'why' | 'what' | 'share'
  | 'feeByDay' | 'cameBack' | 'carrierFirstTry' | 'carrierHours' | 'shipments' | 'feePerOrder'
  | 'reuse' | 'saved' | 'category' | 'mailer' | 'packagingByDay'
  | 'average' | 'unitsEach' | 'pickMinutes' | 'packMinutes' | 'weekday' | 'followed' | 'issues' | 'scan' | 'photo'

export type ReportHelp = Record<ReportHelpKey, HelpContent>

export function reportHelp(model: ReportModel, ops: Operations, summary: DashboardSummary, vi: boolean): ReportHelp {
  const h = (title: [string, string], text: [string, string], example?: string | false | null): HelpContent => ({
    title: title[vi ? 0 : 1], text: text[vi ? 0 : 1], ...(example ? { example: `${vi ? 'Ví dụ' : 'Example'}: ${example}` } : {}),
  })
  const w = (viText: string, enText: string): string => (vi ? viText : enText)
  const rate = (value: number | null): string => `${num((value ?? 0) * 100, 1)}%`
  const { express, delivery, costs } = summary
  const { packing, issues } = ops
  const settled = express.onTime + express.late
  const firstTries = Math.round((delivery.firstAttemptSuccessRate ?? 0) * delivery.shipmentsDelivered)
  const rows: Contribution[] = model.compareFee ? model.feeRows : model.comparePackaging ? model.packagingRows : []
  const picked = rows.find((row) => row.amount !== 0 && row.key !== 'rest')
  const stageHours = model.stages.map((stage) => num(stage.hours.now ?? 0, 1))
  return {
    lead: h(['Từ lúc đặt đến lúc giao', 'From order to delivery'], [
      'Thời gian trung bình của các đơn đã giao xong. AURELLE, Chợ Phiên tính từ lúc khách đặt; Lazada, Tiki tính từ lúc đơn về OptiPack.',
      'Average time of the orders delivered. AURELLE and Chợ Phiên count from the moment the customer ordered; Lazada and Tiki from the moment the order reached OptiPack.',
    ], stageHours.length > 0 && `${stageHours.join(' + ')} = ${num(model.lead.now ?? 0, 1)} ${w('giờ', 'h')}.`),
    firstTry: h(['Giao được ngay lần đầu', 'Delivered on first attempt'], [
      'Số vận đơn giao xong ngay lần đầu, chia cho số vận đơn đã giao xong.',
      'Shipments delivered at the first try, over all shipments delivered.',
    ], delivery.shipmentsDelivered
      ? `${num(firstTries)} ÷ ${num(delivery.shipmentsDelivered)} = ${rate(delivery.firstAttemptSuccessRate)}.`
      : w('100 vận đơn, 93 vận đơn giao được ngay là 93%.', '93 of 100 shipments at the first try is 93%.')),
    feeEach: h(['Phí mỗi vận đơn', 'Fee per shipment'], [
      'Tiền hãng thu chia cho số vận đơn đã gửi, của mọi sàn đang xem. Khác "Chi phí vận hành mỗi đơn" ở Tổng quan, vì số đó chỉ tính đơn AURELLE, Chợ Phiên đã giao.',
      'Carrier fees over the shipments sent, for every platform in view. It differs from the operating cost per order in the Overview, which covers delivered AURELLE and Chợ Phiên orders only.',
    ], Boolean(delivery.shipmentsCreated) && `${money(costs.shippingCostVnd)} ÷ ${num(delivery.shipmentsCreated)} = ${vnd(model.feeEach.now ?? 0)}.`),
    packagingEach: h(['Bao bì mỗi đơn đã đóng', 'Packaging per order packed'], [
      'Tiền thùng, túi và vật tư chia cho số đơn đã đóng, của mọi sàn đang xem. Khác "Chi phí vận hành mỗi đơn" ở Tổng quan, vì số đó chỉ tính đơn AURELLE, Chợ Phiên đã giao.',
      'Boxes, bags and materials over the orders packed, for every platform in view. It differs from the operating cost per order in the Overview, which covers delivered AURELLE and Chợ Phiên orders only.',
    ], Boolean(costs.ordersPacked) && `${money(costs.packagingCostVnd)} ÷ ${num(costs.ordersPacked)} = ${vnd(model.packagingEach.now ?? 0)}.`),
    parcelsEach: h(['Kiện mỗi người mỗi ngày', 'Parcels per person per day'], [
      'Số kiện chia cho số ngày có đóng hàng, cộng của mọi nhân viên. Ngày nghỉ không tính.',
      'Parcels over the days on which someone packed, added up for all staff. Days off are not counted.',
    ], model.packDays > 0 && `${num(model.namedParcels)} ${w('kiện', 'parcels')} ÷ ${num(model.packDays)} ${w('ngày', 'days')} = ${num(model.parcelsEach.now ?? 0, 1)}.`),
    highlights: h(['Điểm đáng chú ý', 'Worth noting'], [
      'Các câu này tự rút từ số đang hiện theo luật cố định, không phải AI đoán. Bấm một câu để tới đúng mục.',
      'These lines are worked out from the figures on this page by fixed rules, not guessed by AI. Press one to go to its section.',
    ]),
    flow: h(['Đơn qua 4 khâu', 'Orders through 4 stages'], [
      'Mỗi khâu đếm theo ngày làm xong khâu đó, nên 4 số không bằng nhau. Nhận đơn gồm cả đơn sau đó bị hủy.',
      'Each stage counts on the day it was finished, so the 4 figures differ. Received includes orders canceled later.',
    ], w('đơn nhận 20/12, giao 22/12 nằm ở cột 20/12 của Nhận đơn và cột 22/12 của Giao xong.', 'an order received 20/12 and delivered 22/12 sits in column 20/12 of Received and 22/12 of Delivered.')),
    placedToPacked: h(['Đặt đến đóng xong', 'Order to packed'], [
      'Từ lúc khách đặt (Lazada, Tiki: lúc đơn về OptiPack) tới lúc niêm phong xong. Thời gian đơn nằm chờ qua đêm cũng tính.',
      'From the order (Lazada, Tiki: reaching OptiPack) to sealing. Waiting overnight counts too.',
    ], w('đặt 20:00, đóng xong 9:00 hôm sau là 13 giờ.', 'ordered 20:00, sealed 9:00 the next day is 13 h.')),
    packedToShipped: h(['Đóng xong đến gửi', 'Packed to shipped'], [
      'Từ lúc niêm phong xong tới lúc tạo vận đơn. "Gửi" là lúc tạo vận đơn, chưa phải lúc hãng tới lấy.',
      'From sealing to creating the shipment. "Shipped" is when the shipment was created, not when the carrier picked it up.',
    ], w('đóng xong 9:00, tạo vận đơn 14:00 là 5 giờ.', 'sealed 9:00, shipment created 14:00 is 5 h.')),
    shippedToDelivered: h(['Gửi đến giao', 'Shipped to delivered'], [
      'Từ lúc tạo vận đơn tới lúc khách nhận hàng. Gồm cả thời gian chờ hãng tới lấy.',
      'From creating the shipment to the customer receiving it. Waiting for pickup is included.',
    ], w('tạo vận đơn 14:00, khách nhận 16:00 hôm sau là 26 giờ.', 'created 14:00, received 16:00 the next day is 26 h.')),
    express: h(['Hỏa tốc đúng hẹn', 'Express on time'], [
      'Đơn hỏa tốc có hạn trong các ngày này: số đơn kịp hạn chia cho số đơn đã có kết quả. Đơn chưa tới hạn chưa tính.',
      'Express orders due on these days: those on time over those already settled. Orders not due yet are left out.',
    ], settled ? `${num(express.onTime)} ÷ (${num(express.onTime)} + ${num(express.late)}) = ${rate(model.express.now)}.` : null),
    finished: h(['Đơn nhận đã giao xong', 'Received orders delivered'], [
      'Trong các đơn nhận ở các ngày này, bao nhiêu phần đã giao xong tính tới lúc xem. Đơn mới còn đang đi nên tỷ lệ sẽ tăng dần.',
      'Of the orders received on these days, the share delivered so far. It keeps rising while recent orders are on the way.',
    ], w('nhận 100 đơn, 80 đơn đã giao là 80%.', '80 of 100 received orders delivered is 80%.')),
    why: h(['Chi phí mỗi đơn thay đổi vì đâu', 'What changed the cost per order'], [
      'Mỗi dòng là phần của một hãng hoặc vật liệu trong mức tăng giảm; cộng các dòng lại bằng đúng mức thay đổi chung. Đây là phép cộng, không phải nguyên nhân.',
      'Each row is one carrier or material’s part of the rise or fall; the rows add up to the overall change. This is arithmetic, not a cause.',
    ], picked
      ? `${picked.name} ${signed(picked.amount)} ₫ ${w(`nghĩa là phần này làm chi phí mỗi đơn ${picked.amount > 0 ? 'tăng' : 'giảm'} ${vnd(Math.abs(picked.amount))}`, `means it ${picked.amount > 0 ? 'added' : 'cut'} ${vnd(Math.abs(picked.amount))} per order`)}.`
      : w('+35 ₫ là phần này làm chi phí mỗi đơn tăng 35 ₫, −16 ₫ là làm giảm 16 ₫.', '+35 ₫ means it added 35 ₫ per order, −16 ₫ means it cut 16 ₫.')),
    what: h(['Chi phí mỗi đơn gồm những gì', 'What the cost per order is made of'], [
      'Mỗi dòng là tiền của một hãng hoặc vật liệu, chia cho cùng một số đơn. Cộng các dòng lại bằng đúng số lớn ở trên.',
      'Each row is one carrier or material’s money over the same number of orders. The rows add up to the large figure above.',
    ], model.feeRows.length > 1 && `${model.feeRows.map((row) => num(row.value)).join(' + ')} ≈ ${vnd(model.feeEach.now ?? 0)}.`),
    share: h(['Tỷ lệ vận đơn từng hãng', 'Share of shipments by carrier'], [
      'Trong tất cả vận đơn đã gửi, mỗi hãng chở bao nhiêu phần. Hãng đắt được dùng nhiều hơn thì phí chung tăng, dù giá từng hãng không đổi.',
      'The part each carrier took of all shipments sent. Using the dear carrier more raises the overall fee even when prices stay the same.',
    ], w('hãng 20.000 ₫ và hãng 40.000 ₫, chia đôi thì phí chung là 30.000 ₫.', 'a 20,000 ₫ and a 40,000 ₫ carrier split evenly make 30,000 ₫.')),
    feeByDay: h(['Phí hãng thu', 'Carrier fees'], [
      'Tiền hãng thu cho chuyến giao đi, tính vào ngày tạo vận đơn. Vận đơn chưa giao xong cũng tính, vận đơn đã hủy thì không.',
      'What carriers charged for the trip out, on the day the shipment was created. Undelivered shipments count, canceled ones do not.',
    ], w('tạo vận đơn 20/12, giao 22/12 thì phí nằm ở cột 20/12.', 'created 20/12, delivered 22/12: the fee sits in column 20/12.')),
    cameBack: h(['Kiện quay về kho', 'Parcels back at the warehouse'], [
      'Kiện giao không được nên hãng trả lại, đếm theo ngày kho nhận lại. Khác với khách trả hàng, là khách đã nhận rồi mới gửi về.',
      'Parcels that could not be delivered and came back, counted on the day the warehouse received them. Customer returns are different: those were delivered first.',
    ], w('khách không nghe máy, hãng giao hết số lần rồi trả về là 1 kiện.', 'the customer never answered and the carrier brought it back: 1 parcel.')),
    carrierFirstTry: h(['Giao lần đầu của từng hãng', 'First attempt by carrier'], [
      'Vận đơn hãng đó giao xong ngay lần đầu, chia cho vận đơn hãng đó đã giao xong.',
      'Shipments the carrier delivered at the first try, over all it delivered.',
    ], w('đã giao 40, giao ngay lần đầu 38 là 95%.', '38 of 40 at the first try is 95%.')),
    carrierHours: h(['Thời gian giao', 'Delivery time'], [
      'Trung bình từ lúc tạo vận đơn tới lúc giao xong. Gồm cả thời gian chờ hãng tới lấy.',
      'Average from creating the shipment to delivery. Waiting for pickup is included.',
    ], w('tạo 14:00, giao xong 16:00 hôm sau là 26 giờ.', 'created 14:00, delivered 16:00 the next day is 26 h.')),
    shipments: h(['Vận đơn', 'Shipments'], [
      'Mỗi vận đơn là một lần gửi cho hãng. Nhiều đơn gộp chung thì chỉ có một vận đơn, nên số vận đơn có thể ít hơn số đơn.',
      'One shipment per dispatch. Orders sent together share one, so shipments can be fewer than orders.',
    ], Boolean(delivery.shipmentsCreated) && `${num(delivery.shipmentsCreated)} ${w('vận đơn chở', 'shipments carried')} ${num(costs.ordersShipped)} ${w('đơn', 'orders')}.`),
    feePerOrder: h(['Phí mỗi đơn', 'Fee per order'], [
      'Tiền hãng thu chia cho số đơn đã gửi. Nhiều đơn gộp chung một vận đơn thì phí mỗi đơn thấp hơn phí mỗi vận đơn.',
      'Carrier fees over the orders sent. When orders share a shipment, the fee per order is lower than per shipment.',
    ], Boolean(costs.ordersShipped) && `${money(costs.shippingCostVnd)} ÷ ${num(costs.ordersShipped)} = ${vnd(costs.shippingCostPerOrderVnd ?? 0)}.`),
    reuse: h(['Tái sử dụng', 'Reused'], [
      'Thùng, túi lấy lại từ hàng hoàn về và dùng thêm lần nữa. Khi tính chi phí, thùng dùng lại vẫn tính đủ giá như thùng mới.',
      'Boxes and bags recovered from returns and used again. In the cost they still count at full price, like new ones.',
    ], model.materials.used > 0 && `${num(model.materials.reused)} ÷ ${num(model.materials.used)} ${w('cái', 'items')} = ${rate(model.reuse.now)}.`),
    saved: h(['Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'], [
      'Số tiền đáng lẽ phải chi nếu mua thùng mới thay cho thùng dùng lại. Số này chỉ để xem, không trừ vào chi phí bao bì.',
      'What new boxes would have cost instead of the reused ones. For information only; it is not taken off the packaging cost.',
    ], w('dùng lại 2 thùng giá 4.200 ₫ là tiết kiệm 8.400 ₫.', 'reusing two 4,200 ₫ boxes saves 8,400 ₫.')),
    category: h(['Bao bì theo loại hàng', 'Packaging by product type'], [
      'Tiền bao bì của từng loại hàng, chia cho số đơn có loại đó. Kiện có nhiều loại hàng thì tiền bao bì chia theo thể tích từng món.',
      'Packaging money of each product type over the orders containing it. A mixed parcel is split by the volume of its items.',
    ], w('kiện 6.000 ₫ có áo chiếm 1/3 thể tích thì áo chịu 2.000 ₫.', 'a 6,000 ₫ parcel where shirts take a third of the volume puts 2,000 ₫ on shirts.')),
    mailer: h(['Đi túi', 'In a mailer'], [
      'Phần kiện của loại hàng này đi bằng túi niêm phong thay vì thùng carton. Túi rẻ và nhẹ hơn thùng nên tỷ lệ cao thường kéo chi phí xuống.',
      'The part of this type’s parcels sent in a mailer instead of a box. Mailers are cheaper and lighter, so a high share usually lowers the cost.',
    ], w('20 kiện áo thun, 15 kiện đi túi là 75%.', '15 of 20 T-shirt parcels in mailers is 75%.')),
    packagingByDay: h(['Tiền bao bì', 'Packaging cost'], [
      'Giá thùng, túi và vật tư, tính vào ngày đóng xong kiện.',
      'Boxes, bags and materials, on the day the parcel was sealed.',
    ], w('đóng xong 20/12, gửi 21/12 thì tiền nằm ở ngày 20/12.', 'sealed 20/12, shipped 21/12: the money counts on 20/12.')),
    average: h(['Mức chung của kho', 'Warehouse average'], [
      'Vạch đứng trên mỗi thanh là mức chung của cả kho. Thanh dài qua vạch là hơn mức chung; riêng số phút thì ngắn hơn là nhanh hơn.',
      'The upright mark on each bar is the average of the whole warehouse. A bar past the mark is above average; for minutes, shorter is faster.',
    ], model.parcelsEach.now !== null && w(`mức chung là ${num(model.parcelsEach.now, 1)} kiện mỗi ngày làm.`, `the average is ${num(model.parcelsEach.now, 1)} parcels per working day.`)),
    unitsEach: h(['Món lấy mỗi ngày làm', 'Units picked per working day'], [
      'Số món người đó lấy khỏi kệ, chia cho số ngày người đó có lấy hàng. Ngày nghỉ không tính.',
      'Units the person took off the shelves over the days they picked. Days off are not counted.',
    ], w('lấy 90 món trong 6 ngày là 15 món mỗi ngày.', '90 units in 6 days is 15 per day.')),
    pickMinutes: h(['Phút lấy mỗi nhóm đơn', 'Picking minutes per group'], [
      'Từ lúc bấm Bắt đầu lấy hàng tới lần quét cuối của một nhóm đơn. Số nhỏ hơn là nhanh hơn.',
      'From Start picking to the last scan of an order group. Lower is faster.',
    ], w('bắt đầu 9:00, quét món cuối 9:08 là 8 phút.', 'started 9:00, last scan 9:08 is 8 minutes.')),
    packMinutes: h(['Phút đóng mỗi nhóm đơn', 'Packing minutes per group'], [
      'Từ lúc bắt đầu đóng tới lúc niêm phong xong một nhóm đơn. Số nhỏ hơn là nhanh hơn.',
      'From starting to pack an order group to sealing it. Lower is faster.',
    ], w('bắt đầu 9:20, niêm phong 9:26 là 6 phút.', 'started 9:20, sealed 9:26 is 6 minutes.')),
    weekday: h(['Kho bận vào thứ mấy', 'Busiest weekdays'], [
      'Trung bình số kiện đóng xong của từng thứ trong tuần, để xếp ca. Chỉ hiện khi xem từ 14 ngày trở lên.',
      'Average parcels sealed on each weekday, to help plan shifts. Shown from 14 days up.',
    ], w('4 thứ Ba đóng tổng 48 kiện thì thứ Ba là 12.', '48 parcels over 4 Tuesdays makes 12 for Tuesday.')),
    followed: h(['Làm theo gợi ý đóng gói', 'Packing suggestions followed'], [
      'Làm theo là duyệt nguyên gợi ý, đã chỉnh là đổi thùng hoặc chuyển món, từ chối là bỏ gợi ý. Ba số cộng lại bằng số kế hoạch đóng gói lập trong các ngày này.',
      'Followed means approved as suggested, adjusted means a box or item was changed, rejected means it was dropped. The three add up to the packing plans made on these days.',
    ], packing.plans > 0 && `${num(packing.followed)} + ${num(packing.adjusted)} + ${num(packing.rejected)} = ${num(packing.plans)}.`),
    issues: h(['Sự cố trên 100 kiện', 'Issues per 100 parcels'], [
      'Số lần nhân viên báo hàng hỏng, thiếu hoặc sai lúc đóng gói, quy về 100 kiện để so được giữa các khoảng ngày.',
      'Times staff reported damaged, missing or wrong goods while packing, per 100 parcels so that periods can be compared.',
    ], packing.parcels ? `${num(issueCount(issues))} ${w('sự cố', 'issues')} ÷ ${num(packing.parcels)} ${w('kiện', 'parcels')} × 100 = ${num(model.issues.now ?? 0, 1)}.` : w('6 sự cố trên 264 kiện là 2,3.', '6 issues over 264 parcels is 2.3.')),
    scan: h(['Nhóm đơn quét đủ từng món', 'Groups scanned item by item'], [
      'Nhóm đơn mà mọi món đều được quét mã lúc đóng, chia cho số nhóm đã đóng. Gần 100% thì ít bỏ nhầm hoặc thiếu món.',
      'Order groups where every item was scanned while packing, over the groups packed. Near 100% means fewer wrong or missing items.',
    ], w('50 nhóm, 48 nhóm quét đủ là 96%.', '48 of 50 groups is 96%.')),
    photo: h(['Kiện có ảnh niêm phong', 'Parcels with a sealing photo'], [
      'Kiện có ảnh chụp lúc niêm phong, chia cho tổng số kiện đã niêm phong. Nên gần 100% vì ảnh là bằng chứng khi khách báo thiếu hàng.',
      'Parcels photographed when sealed, over all parcels sealed. Aim near 100%: the photo is proof when a customer reports missing goods.',
    ], w('100 kiện, 97 kiện có ảnh là 97%.', '97 of 100 parcels is 97%.')),
  }
}
