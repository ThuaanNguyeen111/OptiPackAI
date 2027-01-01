import type { Operations } from '../../api/operations.api'
import type { DashboardSummary } from '../../api/dashboard.api'
import type { Figure, ReportModel } from '../../lib/report-model'
import { staffName } from '../../lib/operations'
import { issueCount, parcelsByWeekday, topChanges } from '../../lib/report-operations'
import { changeText, hoursText, rateText, type ChangeStyle } from '../../lib/report-change'
import { rankStaff, reviewItems, type ReviewKind } from '../../lib/report-staff'
import { categoryLabel } from '../packing/product-models'
import type { HelpContent } from '../ui/HelpTip'
import { dayMonth, num, vnd, weekday } from './overview-format'

/* Mọi dấu "?" của trang Báo cáo vận hành. Mỗi dấu: Ý nghĩa, Cách tính, Ví dụ bằng đúng số đang hiện, Cần lưu ý.
   Mỗi câu trong Cách tính và Ví dụ là một dòng riêng. Thiếu số thì bỏ câu đó; không còn câu nào thì bỏ cả phần Ví dụ. */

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

type Lines = readonly (string | false | null | undefined)[]

export function reportHelp(model: ReportModel, ops: Operations, summary: DashboardSummary, vi: boolean, before: { summary: DashboardSummary; ops: Operations; name: string } | null): ReportHelp {
  const w = (viText: string, enText: string): string => (vi ? viText : enText)
  const lines = (rows: Lines): string => rows.filter(Boolean).join('\n')
  const h = (title: string, meaning: string, how: Lines, example: Lines, watch: string): HelpContent => ({
    title, text: meaning,
    parts: [
      { name: w('Ý nghĩa', 'What it is'), text: meaning },
      { name: w('Cách tính', 'How it is worked out'), text: lines(how) },
      { name: w('Ví dụ với số đang xem', 'Example with the figures shown'), text: lines(example) },
      { name: w('Cần lưu ý', 'Keep in mind'), text: watch },
    ].filter((part) => part.text),
  })
  const one = (value: number | null): string => num(value ?? 0, 1)
  const { express, delivery, costs } = summary
  const { packing, issues } = ops
  const settled = express.onTime + express.late
  const missing = ops.backlog?.ordersWithoutTime ?? 0
  const wait = ops.backlog?.toPack
  const today = ops.backlog?.days.at(-1)
  const hours = model.stages.map((stage) => one(stage.hours.now))
  const sum = model.materials
  const share = (part: number, whole: number): string => `${num(whole ? (part / whole) * 100 : 0, 1)}%`
  const most = <T>(rows: readonly T[] | undefined, read: (row: T) => number): T | undefined => {
    const top = [...(rows ?? [])].sort((a, b) => read(b) - read(a))[0]
    return top && read(top) > 0 ? top : undefined
  }
  // Hãng giao nhiều nhất làm ví dụ, để người đọc đối chiếu được với bảng.
  const main = most(model.carriers ?? [], (row) => row.delivered)
  const { groups: reviews } = reviewItems(packing)
  const reported = reviews[0]?.codes[0]
  const sizeWrong = reviews.some((group) => group.kind === 'size')
  /** "7 ÷ 10 = 70%"; số lẻ không khớp tỷ lệ máy chủ trả thì bỏ câu. */
  const ratio = (rate: number | null, whole: number, name: (part: string, whole: string) => string): string | false => {
    const part = Math.round((rate ?? 0) * whole)
    return rate !== null && whole > 0 && Math.abs(part / whole - rate) < 0.0006 && `${name(num(part), num(whole))}: ${num(part)} ÷ ${num(whole)} = ${share(part, whole)}.`
  }
  const hoursOf = hoursText(vi)
  const old = before ? { orders: before.ops.completion?.orders ?? 0, settled: before.summary.express.onTime + before.summary.express.late, packing: before.ops.packing } : null
  /** "So với 7 ngày trước: khi đó 3,9 giờ (tính trên 21 đơn), nay lâu hơn 8,8 giờ." */
  const was = (figure: Figure | undefined, style: ChangeStyle, on: number | undefined, viUnit: string, enUnit: string): string | false => {
    const change = figure && changeText(figure, style, vi)
    if (!before || !figure || figure.before === null || !change || !on) return false
    const value = `${style.show(figure.before)}${style.unit ? ` ${style.unit}` : ''}`
    return w(`So với ${before.name}: khi đó là ${value} (tính trên ${num(on)} ${viUnit}), nay ${change.text}.`, `Against ${before.name}: it was ${value} (over ${num(on)} ${enUnit}), now ${change.text}.`)
  }
  const stage = (key: string): string | false => was(model.stages.find((item) => item.key === key)?.hours, { show: hoursOf, kind: 'time' }, old?.orders, 'đơn', 'orders')
  const stageNow = (key: string): string | false => {
    const now = model.stages.find((item) => item.key === key)?.hours.now
    return now !== undefined && now !== null && w(`Cộng thời gian của ${num(model.leadOrders)} đơn đã giao rồi chia đều, mỗi đơn mất ${hoursOf(now)} ở chặng này.`, `The time of ${num(model.leadOrders)} delivered orders, averaged, is ${hoursOf(now)} per order at this stage.`)
  }
  const oneOf = (value: number): string => num(value, 1)
  const rate: ChangeStyle = { show: rateText, points: true }

  /** Lấy một người làm từ 2 ngày trở lên để phép chia có nghĩa, rồi so người đó với trung bình kho đúng như cột trong bảng. */
  const person = (job: 'pick' | 'pack', average: number | null): Lines => {
    const ranked = rankStaff(ops.staff, job)
    const row = ranked.find((item) => item.days > 1) ?? ranked[0]
    if (!row) return []
    const unit = job === 'pick' ? w('món', 'units') : w('kiện', 'parcels')
    const gap = average === null ? null : (Math.round(row.average * 10) - Math.round(average * 10)) / 10
    const name = staffName(row.row, vi)
    return [
      w(`${name}: ${num(row.total)} ${unit} ÷ ${num(row.days)} ngày = ${one(row.average)} ${unit} mỗi ngày.`, `${name}: ${num(row.total)} ${unit} ÷ ${num(row.days)} days = ${one(row.average)} ${unit} a day.`),
      gap !== null && (gap
        ? w(`Trung bình kho là ${one(average)}, nên người này ${gap > 0 ? 'hơn' : 'kém'} ${num(Math.abs(gap), 1)} ${unit} mỗi ngày.`, `The warehouse average is ${one(average)}, so this person is ${num(Math.abs(gap), 1)} ${unit} a day ${gap > 0 ? 'above' : 'below'} it.`)
        : w(`Trung bình kho cũng là ${one(average)}, nên người này bằng mức chung.`, `The warehouse average is also ${one(average)}, so this person matches it.`)),
    ]
  }
  const rankRules = (viUnit: string, enUnit: string): Lines => [
    w(`Trung bình kho = tổng số ${viUnit} của mọi người ÷ tổng số ngày làm của mọi người, gồm cả tài khoản Quản trị.`, `Warehouse average = everyone’s ${enUnit} ÷ everyone’s working days, admin accounts included.`),
    w('So với trung bình = số mỗi ngày của người đó trừ trung bình kho.', 'Against average = that person’s daily figure minus the warehouse average.'),
    w('Chỉ tính các đơn đã đóng xong trong khoảng ngày đang xem. Hai người bằng số thì cùng hạng. Quản trị xếp cuối và không có hạng.', 'Only orders fully packed on the days in view count. Equal figures share a rank. Admins come last without a rank.'),
  ]
  const topMaterial = most(ops.materials, (row) => row.costVnd ?? 0)
  const topFeeDay = most(ops.shipping?.trend, (day) => day.feeVnd)
  const topPackDay = most(ops.trend, (day) => day.costVnd)
  const topCategory = most(ops.byCategory, (row) => row.packagingCostVnd)
  const busiest = most(parcelsByWeekday(ops.trend) ?? [], (day) => day.average)
  const change = topChanges(model.packagingRows, 1)[0]
  const received = model.flow.received.now
  const personDays = before?.ops.staff.reduce((days, row) => days + (row.id ? row.packDays : 0), 0)
  const pickDays = ops.staff.reduce((days, row) => days + (row.id ? row.pickDays : 0), 0)
  const namedUnits = ops.staff.reduce((total, row) => total + (row.id ? row.units : 0), 0)

  return {
    lead: h(w('Thời gian hoàn tất đơn', 'Time to complete an order'),
      w('Trung bình một đơn mất bao lâu từ lúc khách đặt hàng đến lúc khách nhận được hàng.', 'How long an order takes on average, from the customer ordering to the customer receiving it.'),
      [
        w('Cộng 3 chặng: đặt đến đóng xong, đóng xong đến gửi, gửi đến giao.', 'Three stages added up: order to packed, packed to shipped, shipped to delivered.'),
        w('Chỉ tính đơn đã giao xong trong khoảng ngày đang xem. Tính cả ban đêm và ngày nghỉ.', 'Only orders delivered on the days in view count. Nights and days off are included.'),
        w('Đơn Lazada và Tiki bắt đầu tính từ lúc đơn về OptiPack, vì hai sàn này không gửi giờ khách đặt.', 'Lazada and Tiki orders start counting when they reach OptiPack, because those platforms do not send the ordering time.'),
      ],
      [
        hours.length === 3 && w(`${hours[0]} + ${hours[1]} + ${hours[2]} = ${one(model.lead.now)} giờ, trung bình của ${num(model.leadOrders)} đơn đã giao.`, `${hours[0]} + ${hours[1]} + ${hours[2]} = ${one(model.lead.now)} h, the average of ${num(model.leadOrders)} delivered orders.`),
        was(model.lead, { show: hoursOf, kind: 'time' }, old?.orders, 'đơn', 'orders'),
      ],
      w('Thời gian tăng: xem chặng nào tăng nhiều nhất rồi xử lý chặng đó trước. Thời gian giảm nhưng còn nhiều đơn quá hạn thì chưa phải tin tốt, vì các đơn đó chưa giao nên chưa được tính vào đây.', 'It rises: find the stage that rose most and deal with that first. A fall is not good news while many orders are overdue, because those are not delivered and so not counted here.')),
    feeEach: h(w('Phí mỗi vận đơn', 'Fee per shipment'),
      w('Trung bình mỗi lần gửi hàng, shop phải trả hãng vận chuyển bao nhiêu tiền. Một vận đơn là một lần gửi; nhiều đơn đi chung chỉ tạo một vận đơn.', 'What the shop pays the carrier on average each time it sends goods. One shipment is one dispatch; orders sent together share one.'),
      [w('Tổng phí hãng thu ÷ số vận đơn đã tạo trong khoảng ngày đang xem.', 'Total carrier fees ÷ shipments created on the days in view.'), w('Vận đơn đã hủy không tính.', 'Canceled shipments are left out.')],
      [
        Boolean(delivery.shipmentsCreated) && w(`${vnd(costs.shippingCostVnd)} ÷ ${num(delivery.shipmentsCreated)} vận đơn = ${vnd(model.feeEach.now ?? 0)}.`, `${vnd(costs.shippingCostVnd)} ÷ ${num(delivery.shipmentsCreated)} shipments = ${vnd(model.feeEach.now ?? 0)}.`),
        was(model.feeEach, { show: vnd, kind: 'price' }, before?.summary.delivery.shipmentsCreated, 'vận đơn', 'shipments'),
      ],
      w('Số này tăng dù phí của từng hãng trong bảng bên dưới không đổi: shop đang gửi nhiều hơn qua hãng có giá cao, thường là đơn hỏa tốc.', 'It rises while each carrier’s own fee in the table below stays the same: more goods are going through the expensive carrier, usually express orders.')),
    packagingEach: h(w('Bao bì mỗi đơn', 'Packaging per order'),
      w('Trung bình mỗi đơn tốn bao nhiêu tiền thùng, túi và vật liệu chèn.', 'What one order costs on average in boxes, bags and filler.'),
      [w('Tổng tiền bao bì ÷ số đơn đã đóng xong trong khoảng ngày đang xem.', 'Total packaging cost ÷ orders packed on the days in view.')],
      [
        Boolean(costs.ordersPacked) && w(`${vnd(costs.packagingCostVnd)} ÷ ${num(costs.ordersPacked)} đơn = ${vnd(model.packagingEach.now ?? 0)}.`, `${vnd(costs.packagingCostVnd)} ÷ ${num(costs.ordersPacked)} orders = ${vnd(model.packagingEach.now ?? 0)}.`),
        was(model.packagingEach, { show: vnd, kind: 'price' }, before?.summary.costs.ordersPacked, 'đơn', 'orders'),
      ],
      w('Số này tăng trong khi hàng bán ra vẫn như cũ: kiểm tra xem kho có đang dùng thùng lớn hơn mức cần thiết không.', 'It rises while the goods sold stay the same: check whether larger boxes than needed are being used.')),
    parcelsEach: h(w('Kiện mỗi người mỗi ngày', 'Parcels per person per day'),
      w('Trung bình một nhân viên đóng xong bao nhiêu kiện trong một ngày có đóng gói.', 'How many parcels one person packs on average on a day they packed.'),
      [
        w('Tổng số kiện ÷ tổng số ngày công.', 'Total parcels ÷ total person-days.'),
        w('Một người đóng gói trong một ngày là 1 ngày công. Hai người cùng làm một ngày là 2 ngày công. Ngày không đóng kiện nào thì không tính.', 'One person packing on one day is 1 person-day. Two people on the same day make 2. Days without packing do not count.'),
      ],
      [
        Boolean(model.packDays) && w(`${num(model.namedParcels)} kiện ÷ ${num(model.packDays)} ngày công = ${one(model.parcelsEach.now)} kiện.`, `${num(model.namedParcels)} parcels ÷ ${num(model.packDays)} person-days = ${one(model.parcelsEach.now)} parcels.`),
        was(model.parcelsEach, { show: oneOf, unit: w('kiện', 'parcels') }, personDays, 'ngày công', 'person-days'),
      ],
      w('Số này giảm: xem số đơn nhận cùng khoảng ngày trước khi kết luận. Ít đơn thì mỗi người cũng đóng được ít kiện, không có nghĩa là làm chậm.', 'It falls: look at the orders received on the same days first. Fewer orders mean fewer parcels each, not slower work.')),
    backlog: h(w('Đơn đang xử lý', 'Orders in progress'),
      w('Còn bao nhiêu đơn chưa xong và đang dừng ở khâu nào, tính đến ngày cuối của khoảng đang xem.', 'How many orders are unfinished and at which stage, as of the last day in view.'),
      [
        w('Chờ đóng: đã nhận đơn, chưa đóng gói xong. Gồm cả đơn đang lấy hàng.', 'To pack: received, not fully packed. Orders still being picked are included.'),
        w('Chờ gửi: đã đóng gói xong, chưa tạo vận đơn.', 'To ship: packed, no shipment created yet.'),
        w('Đang giao: đã có vận đơn, khách chưa nhận và hàng chưa quay về kho.', 'Delivering: has a shipment, not received by the customer and not back at the warehouse.'),
        w('Không tính đơn đã hủy và đơn chờ thanh toán.', 'Canceled and unpaid orders are left out.'),
        wait !== undefined && w(`Đơn quá hạn là đơn đã nhận hơn ${num(wait.stuckAfterDays)} ngày mà chưa đóng xong.`, `An overdue order arrived more than ${num(wait.stuckAfterDays)} days ago and is still not packed.`),
        missing > 0 && w(`Có ${num(missing)} đơn không đủ thông tin thời gian nên không nằm trong số này.`, `${num(missing)} orders lack time records and are left out.`),
      ],
      [
        today && w(`${num(today.toPack)} chờ đóng + ${num(today.toShip)} chờ gửi + ${num(today.delivering)} đang giao = ${num(today.toPack + today.toShip + today.delivering)} đơn.`, `${num(today.toPack)} to pack + ${num(today.toShip)} to ship + ${num(today.delivering)} delivering = ${num(today.toPack + today.toShip + today.delivering)} orders.`),
        Boolean(wait?.steps?.approve) && w(`Trong số chờ đóng có ${num(wait?.steps?.approve ?? 0)} đơn chờ chấp nhận kế hoạch: hàng đã lấy xong, còn chờ kế hoạch đóng gói.`, `Of those to pack, ${num(wait?.steps?.approve ?? 0)} wait for plan approval: the goods are picked and a packing plan is pending.`),
      ],
      w('Một khâu giữ nhiều đơn hơn hẳn hai khâu còn lại, hoặc số đơn quá hạn tăng. Nên xử lý khâu đó trước.', 'One stage holds far more orders than the other two, or overdue orders increase. Deal with that stage first.')),
    placedToPacked: h(w('Đặt đến đóng xong', 'Order to packed'),
      w('Từ lúc khách đặt hàng đến lúc kho đóng gói và niêm phong xong. Đây là phần thời gian kho chủ động được.', 'From the customer ordering to the warehouse sealing the parcel. This is the part the warehouse controls.'),
      [
        w('Lấy giờ niêm phong xong trừ giờ đặt hàng của từng đơn, rồi chia trung bình.', 'Sealing time minus ordering time of each order, then averaged.'),
        w('Tính cả thời gian chờ qua đêm và ngày nghỉ. Đơn Lazada và Tiki tính từ lúc đơn về OptiPack.', 'Nights and days off are included. Lazada and Tiki orders count from when they reach OptiPack.'),
      ],
      [stageNow('placedToPacked'), stage('placedToPacked')],
      w('Thời gian tăng cùng với số đơn: kho có thể đang thiếu người. Thời gian tăng mà số đơn không đổi: xem đơn đang dừng ở bước nào trong phần Chờ đóng.', 'It rises with the orders: the warehouse may be short of people. It rises with the same orders: see which step under To pack is holding them.')),
    packedToShipped: h(w('Đóng xong đến gửi', 'Packed to shipped'),
      w('Kiện đã đóng xong phải nằm chờ ở kho bao lâu trước khi có vận đơn.', 'How long a packed parcel waits in the warehouse before it has a shipment.'),
      [
        w('Lấy giờ tạo vận đơn trừ giờ niêm phong của từng đơn, rồi chia trung bình.', 'Shipment creation time minus sealing time of each order, then averaged.'),
        w('Dừng ở lúc tạo vận đơn. Thời gian chờ hãng đến lấy hàng nằm ở chặng Gửi đến giao.', 'It stops when the shipment is created. Waiting for the carrier to collect belongs to Shipped to delivered.'),
      ],
      [stageNow('packedToShipped'), stage('packedToShipped')],
      w('Thời gian tăng: đơn đóng xong đang chờ người tạo vận đơn. Nên tạo vận đơn ngay sau khi đóng.', 'It rises: packed orders are waiting for someone to create the shipment. Create it right after packing.')),
    shippedToDelivered: h(w('Gửi đến giao', 'Shipped to delivered'),
      w('Từ lúc tạo vận đơn đến lúc khách nhận được hàng. Phần này phụ thuộc chủ yếu vào hãng vận chuyển.', 'From creating the shipment to the customer receiving the goods. This mostly depends on the carrier.'),
      [
        w('Lấy giờ giao thành công trừ giờ tạo vận đơn của từng đơn, rồi chia trung bình.', 'Delivery time minus shipment creation time of each order, then averaged.'),
        w('Gồm cả thời gian chờ hãng đến kho lấy hàng.', 'Waiting for the carrier to collect is included.'),
      ],
      [stageNow('shippedToDelivered'), stage('shippedToDelivered')],
      w('Thời gian tăng: xem cột Thời gian giao trong bảng So sánh hãng vận chuyển để biết hãng nào đang chậm.', 'It rises: check the Delivery time column in the carrier comparison to see who is slow.')),
    express: h(w('Hỏa tốc đúng hẹn', 'Express on time'),
      w('Trong các đơn hỏa tốc đã có kết quả, bao nhiêu phần được giao kịp giờ đã hẹn với khách.', 'Of the express orders already settled, the share delivered by the promised time.'),
      [
        w('Số đơn đúng hẹn ÷ (số đơn đúng hẹn + số đơn trễ).', 'On time ÷ (on time + late).'),
        w('Đơn đã quá giờ hẹn mà chưa giao cũng tính là trễ. Đơn chưa tới giờ hẹn thì chưa tính.', 'An order past its time and still not delivered counts as late. Orders not due yet are left out.'),
        w('Đơn Lazada đánh dấu hỏa tốc không có giờ hẹn giao, nên so với hạn đóng gói.', 'Lazada orders marked express have no promised time, so the packing deadline is used.'),
      ],
      [
        settled > 0 && w(`${num(express.onTime)} đúng hẹn ÷ (${num(express.onTime)} đúng hẹn + ${num(express.late)} trễ) = ${share(express.onTime, settled)}.`, `${num(express.onTime)} on time ÷ (${num(express.onTime)} on time + ${num(express.late)} late) = ${share(express.onTime, settled)}.`),
        was(model.express, rate, old?.settled, 'đơn đã có kết quả', 'settled orders'),
      ],
      w('Có dù chỉ một đơn trễ, vì khách đã trả thêm tiền để nhận hàng nhanh.', 'Even one order is late, because the customer paid more for fast delivery.')),
    finished: h(w('Đơn nhận đã giao xong', 'Received orders delivered'),
      w('Trong số đơn nhận ở những ngày đang xem, đến nay đã giao xong bao nhiêu phần.', 'Of the orders received on these days, the share delivered so far.'),
      [
        w('Số đơn đã giao xong ÷ tổng số đơn nhận, gồm cả đơn hủy.', 'Delivered orders ÷ all orders received, canceled ones included.'),
        w('Đơn nhận trong kỳ nhưng giao sau kỳ vẫn được tính.', 'Orders received on these days but delivered later still count.'),
      ],
      [received !== null && ratio(model.finished.now, received, (part, whole) => w(`${part} đơn đã giao trong ${whole} đơn nhận`, `${part} delivered of ${whole} received`))],
      w('Những ngày đã qua lâu mà tỷ lệ vẫn thấp: còn đơn bị hủy hoặc bị dừng. Những ngày gần đây tỷ lệ thấp là bình thường vì hàng còn đang giao.', 'It stays low for days long past: orders were canceled or are stuck. Recent days are naturally low because goods are still on the way.')),
    carrierFirstTry: h(w('Giao lần đầu', 'First attempt'),
      w('Trong các vận đơn hãng đã giao xong, bao nhiêu phần giao được ngay lần đầu, không phải quay lại giao lần hai.', 'Of the shipments a carrier delivered, the share that succeeded at the first visit without a second try.'),
      [w('Số vận đơn giao được ở lần đầu ÷ tổng số vận đơn hãng đã giao xong.', 'Delivered at the first try ÷ all shipments the carrier delivered.'), w('Vận đơn đang giao hoặc giao không được thì chưa tính.', 'Shipments on the way or never delivered are left out.')],
      [main && w(`${main.name}: ${num(main.firstAttempts)} ÷ ${num(main.delivered)} vận đơn = ${share(main.firstAttempts, main.delivered)}.`, `${main.name}: ${num(main.firstAttempts)} ÷ ${num(main.delivered)} shipments = ${share(main.firstAttempts, main.delivered)}.`)],
      w('Một hãng thấp hơn hẳn các hãng còn lại. Mỗi lần giao lại khiến khách chờ lâu hơn và dễ hủy đơn.', 'One carrier is clearly below the others. Every retry keeps the customer waiting and makes a cancellation more likely.')),
    carrierHours: h(w('Thời gian giao', 'Delivery time'),
      w('Trung bình hãng mất bao lâu để đưa hàng đến tay khách.', 'How long the carrier takes on average to reach the customer.'),
      [w('Lấy giờ giao thành công trừ giờ tạo vận đơn, rồi chia trung bình theo từng hãng.', 'Delivery time minus shipment creation time, averaged per carrier.'), w('Gồm cả thời gian chờ hãng đến kho lấy hàng.', 'Waiting for the carrier to collect is included.')],
      [main !== undefined && main.avgDeliveryHours !== null && w(`${main.name} giao xong ${num(main.delivered)} vận đơn, trung bình ${hoursOf(main.avgDeliveryHours)} mỗi vận đơn.`, `${main.name} delivered ${num(main.delivered)} shipments, ${hoursOf(main.avgDeliveryHours)} each on average.`)],
      w('Một hãng giao chậm hơn mà phí mỗi vận đơn không rẻ hơn. Riêng đơn hỏa tốc luôn nhanh hơn nhiều, không nên đem so với đơn thường.', 'A carrier is slower without being cheaper. Express orders are always far faster and should not be compared with standard ones.')),
    cameBack: h(w('Kiện quay về kho', 'Parcels back at the warehouse'),
      w('Số kiện hãng giao không được và đã trả về kho.', 'Parcels the carrier could not deliver and brought back.'),
      [w('Đếm theo ngày kho nhận lại kiện, không theo ngày gửi đi.', 'Counted on the day the warehouse took them back, not the day they left.'), w('Không gồm hàng khách đã nhận rồi mới trả.', 'Goods the customer received and then returned are not included.')],
      [w(`Trong khoảng ngày đang xem có ${num(delivery.returnedToWarehouse)} kiện quay về.`, `${num(delivery.returnedToWarehouse)} parcels came back on the days in view.`)],
      w('Số này tăng: kiểm tra địa chỉ, số điện thoại người nhận và lý do hãng ghi lại.', 'It rises: check addresses, phone numbers and the reason the carrier noted.')),
    shipments: h(w('Vận đơn đã gửi', 'Shipments sent'),
      w('Số lần kho gửi hàng qua hãng vận chuyển.', 'How many times goods were sent through a carrier.'),
      [w('Đếm theo ngày tạo vận đơn, không tính vận đơn đã hủy.', 'Counted on the day the shipment was created, canceled ones left out.'), w('Nhiều đơn đi chung chỉ tạo một vận đơn, nên số này có thể ít hơn số đơn.', 'Orders sent together share one shipment, so this can be lower than the number of orders.')],
      [Boolean(delivery.shipmentsCreated && costs.ordersShipped) && w(`${num(costs.ordersShipped)} đơn đã gửi đi bằng ${num(delivery.shipmentsCreated)} vận đơn.`, `${num(costs.ordersShipped)} orders went out in ${num(delivery.shipmentsCreated)} shipments.`)],
      w('Số vận đơn tăng nhanh hơn số đơn: có thể nhiều hàng đang phải gửi lại.', 'Shipments grow faster than orders: goods may be sent again often.')),
    feeByDay: h(w('Phí vận chuyển theo ngày', 'Shipping fees by day'),
      w('Mỗi ngày shop phát sinh bao nhiêu tiền phí vận chuyển.', 'How much carrier fees the shop ran up each day.'),
      [w('Cộng phí của các vận đơn tạo trong ngày đó, không theo ngày giao xong.', 'Fees of the shipments created that day, not the day they were delivered.'), w('Ngày không có cột là ngày không gửi hàng.', 'A day without a column had no shipments.')],
      [topFeeDay && w(`Ngày ${dayMonth(topFeeDay.date)} cao nhất: ${num(topFeeDay.shipments)} vận đơn, tổng phí ${vnd(topFeeDay.feeVnd)}.`, `${dayMonth(topFeeDay.date)} is the highest: ${num(topFeeDay.shipments)} shipments, ${vnd(topFeeDay.feeVnd)} in total.`)],
      w('Một ngày phí cao mà số vận đơn không nhiều: có thể có đơn hỏa tốc, kiện nặng hoặc đi xa.', 'A day costs much with few shipments: there may be express orders, heavy parcels or long distances.')),
    materials: h(w('Chi phí theo vật liệu', 'Cost by material'),
      w('Tiền bao bì đang chi cho loại thùng, túi và vật liệu chèn nào. Xếp từ tốn nhiều đến tốn ít.', 'Which boxes, bags and filler the packaging money goes to, from the most expensive down.'),
      [
        w('Số đã dùng × giá của từng loại, ghi vào ngày đóng xong kiện.', 'Quantity used × price of each kind, on the day the parcel was packed.'),
        w('Thùng tái sử dụng vẫn tính đủ giá. Phần tiết kiệm được ghi riêng trong Bảng số đầy đủ.', 'Reused boxes count at full price. What they save is shown separately in Full tables.'),
      ],
      [topMaterial && costs.packagingCostVnd > 0 && w(`${topMaterial.name}: dùng ${num(topMaterial.used)} cái, hết ${vnd(topMaterial.costVnd ?? 0)}, chiếm ${share(topMaterial.costVnd ?? 0, costs.packagingCostVnd)} tiền bao bì.`, `${topMaterial.name}: ${num(topMaterial.used)} used, ${vnd(topMaterial.costVnd ?? 0)}, ${share(topMaterial.costVnd ?? 0, costs.packagingCostVnd)} of the packaging cost.`)],
      w('Thùng lớn chiếm phần lớn chi phí trong khi hàng bán ra chủ yếu nhỏ gọn.', 'Large boxes take most of the cost while the goods sold are mostly small.')),
    packagingChange: h(w('Vì sao bao bì thay đổi', 'Why packaging changed'),
      w('Loại vật liệu nào làm tiền bao bì mỗi đơn tăng hoặc giảm so với khoảng ngày trước.', 'Which materials raised or cut the packaging cost per order against the days before.'),
      [
        w('Lấy tiền từng loại vật liệu ÷ số đơn đã đóng, rồi trừ đi số tương ứng của khoảng trước.', 'Cost of each material ÷ orders packed, minus the same figure of the days before.'),
        w('Dấu cộng là làm mỗi đơn tốn thêm, dấu trừ là làm mỗi đơn rẻ đi. Chỉ hiện các loại ảnh hưởng nhiều nhất.', 'A plus makes each order dearer, a minus makes it cheaper. Only the largest effects are shown.'),
      ],
      [model.comparePackaging && change && w(`${change.name} làm mỗi đơn ${change.amount > 0 ? 'tốn thêm' : 'bớt'} ${vnd(Math.abs(change.amount))}.`, `${change.name} makes each order ${vnd(Math.abs(change.amount))} ${change.amount > 0 ? 'dearer' : 'cheaper'}.`)],
      w('Một loại thùng tăng mạnh: xem thêm loại hàng bán ra trong kỳ. Bán nhiều hàng cồng kềnh hơn thì dùng nhiều thùng lớn hơn là hợp lý.', 'One box rises sharply: look at the products sold. Selling bulkier goods naturally needs more large boxes.')),
    category: h(w('Bao bì theo loại hàng', 'Packaging by product type'),
      w('Trung bình một đơn có loại hàng này tốn bao nhiêu tiền bao bì.', 'What packaging costs on average for an order with this product type.'),
      [
        w('Tiền bao bì của loại hàng ÷ số đơn có loại hàng đó.', 'Packaging cost of the type ÷ orders containing it.'),
        w('Kiện có nhiều loại hàng thì tiền được chia theo thể tích: món chiếm nhiều chỗ hơn chịu phần nhiều hơn.', 'In mixed parcels the cost is split by volume: items taking more space carry more of it.'),
      ],
      [topCategory !== undefined && topCategory.avgPerOrderVnd !== null && w(`${categoryLabel(topCategory.category, vi)}: ${vnd(topCategory.packagingCostVnd)} ÷ ${num(topCategory.orders)} đơn = ${vnd(topCategory.avgPerOrderVnd)}.`, `${categoryLabel(topCategory.category, vi)}: ${vnd(topCategory.packagingCostVnd)} ÷ ${num(topCategory.orders)} orders = ${vnd(topCategory.avgPerOrderVnd)}.`)],
      w('Loại hàng nhỏ gọn mà chi phí cao hơn hàng cồng kềnh: kiểm tra kích thước đã khai của các sản phẩm đó.', 'A small type costs more than a bulky one: check the dimensions recorded for those products.')),
    packagingByDay: h(w('Tiền bao bì theo ngày', 'Packaging cost by day'),
      w('Mỗi ngày kho dùng hết bao nhiêu tiền thùng, túi và vật liệu chèn.', 'What the warehouse spent each day on boxes, bags and filler.'),
      [w('Cộng tiền bao bì của các kiện đóng xong trong ngày đó, không theo ngày gửi.', 'Packaging of the parcels packed that day, not the day they were sent.')],
      [topPackDay && w(`Ngày ${dayMonth(topPackDay.date)} cao nhất: ${vnd(topPackDay.costVnd)} cho ${num(topPackDay.orders)} đơn.`, `${dayMonth(topPackDay.date)} is the highest: ${vnd(topPackDay.costVnd)} for ${num(topPackDay.orders)} orders.`)],
      w('Ngày chi phí cao nhưng số đơn đóng xong không nhiều.', 'A day costs much without many orders packed.')),
    reuse: h(w('Tái sử dụng', 'Reused'),
      w('Trong số thùng, túi và vật liệu đã dùng, bao nhiêu phần là đồ dùng lại thay vì lấy mới.', 'Of the boxes, bags and materials used, the share that was used again instead of new.'),
      [w('Số cái dùng lại ÷ tổng số cái đã dùng.', 'Items reused ÷ all items used.'), w('Đồ dùng lại lấy từ các kiện trả về hoặc kiện đã tháo ra, còn tốt.', 'Reused items come from returned or unpacked parcels in good condition.')],
      [sum.used > 0 && w(`${num(sum.reused)} cái dùng lại ÷ ${num(sum.used)} cái đã dùng = ${share(sum.reused, sum.used)}.`, `${num(sum.reused)} reused ÷ ${num(sum.used)} used = ${share(sum.reused, sum.used)}.`)],
      w('Tỷ lệ giảm trong khi hàng trả về vẫn nhiều: kho có thể đang bỏ đi những thùng còn dùng được.', 'It falls while many goods still come back: usable boxes may be thrown away.')),
    saved: h(w('Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'),
      w('Số tiền không phải bỏ ra mua mới vì đã dùng lại thùng và túi cũ.', 'Money not spent on new boxes and bags because old ones were used again.'),
      [w('Số cái dùng lại × giá mua mới của từng loại.', 'Items reused × the price of a new one of each kind.'), w('Số này chỉ để tham khảo, không trừ vào tiền bao bì ở trên.', 'For reference only. It is not taken off the packaging cost above.')],
      [sum.reused > 0 && w(`Dùng lại ${num(sum.reused)} cái, tiết kiệm được ${vnd(sum.savedVnd)}.`, `${num(sum.reused)} items reused, ${vnd(sum.savedVnd)} saved.`)],
      w('Số này giảm trong khi hàng trả về vẫn nhiều.', 'It falls while many goods still come back.')),
    rankPick: h(w('Năng suất lấy hàng', 'Picking output'),
      w('Trung bình mỗi ngày đi lấy hàng, từng người lấy được bao nhiêu món. Món là từng cái sản phẩm: 3 áo cùng mẫu là 3 món.', 'How many units each person picks on a day they picked. A unit is one item: 3 identical shirts are 3 units.'),
      [w('Mỗi ngày = tổng số món người đó đã lấy ÷ số ngày người đó có lấy hàng. Ngày không lấy món nào thì không tính.', 'Per day = units that person picked ÷ days they picked. Days without picking do not count.'), ...rankRules('món', 'units')],
      person('pick', model.unitsEach.now),
      w('Chỉ nên so những người có số ngày làm gần bằng nhau. Người mới làm 1 ngày có thể đứng đầu nhưng chưa phản ánh năng suất lâu dài.', 'Compare people with a similar number of days. Someone with a single day can lead without that being their usual output.')),
    rankPack: h(w('Năng suất đóng gói', 'Packing output'),
      w('Trung bình mỗi ngày đóng gói, từng người đóng xong bao nhiêu kiện. Kiện được tính cho người niêm phong.', 'How many parcels each person packs on a day they packed. A parcel counts for whoever sealed it.'),
      [w('Mỗi ngày = tổng số kiện người đó đã đóng ÷ số ngày người đó có đóng gói. Ngày không đóng kiện nào thì không tính.', 'Per day = parcels that person packed ÷ days they packed. Days without packing do not count.'), ...rankRules('kiện', 'parcels')],
      person('pack', model.parcelsEach.now),
      w('Kiện nhiều món mất nhiều thời gian hơn kiện một món, nên ít kiện hơn chưa chắc là chậm hơn. Xem thêm số nhóm đã đóng trong Bảng số đầy đủ.', 'Parcels with many items take longer, so fewer parcels is not always slower. See the groups packed in Full tables.')),
    review: h(w('Mục cần xem lại', 'Items to review'),
      w('Những mã sản phẩm hoặc mã thùng bị nhân viên đóng gói báo cùng một vấn đề nhiều lần.', 'Product or box codes that packers reported several times for the same problem.'),
      [w('Đếm số lần báo trong khoảng ngày đang xem, chỉ hiện mã bị báo từ 3 lần trở lên và tối đa 5 mục.', 'Reports on the days in view. Only codes reported 3 times or more, at most 5 items.')],
      [reported && w(`${reported.code} được báo ${num(reported.count)} lần.`, `${reported.code} was reported ${num(reported.count)} times.`)],
      w('Một mã có trong danh sách này: nên đo, cân lại sản phẩm và cập nhật hồ sơ, để lần sau hệ thống gợi ý thùng chính xác hơn.', 'A code is on this list: measure and weigh the product again and update its profile, so the next box suggestion is more accurate.')),
    unitsEach: h(w('Món lấy mỗi ngày làm', 'Units per working day'),
      w('Trung bình một người lấy bao nhiêu món trong một ngày có lấy hàng.', 'How many units one person picks on a day they picked.'),
      [w('Tổng số món đã lấy ÷ tổng số ngày có lấy hàng, gồm cả tài khoản Quản trị.', 'Units picked ÷ days with picking, admin accounts included.'), w('Món không ghi được ai lấy thì không tính.', 'Units without a known picker are left out.')],
      [pickDays > 0 && w(`Cả kho: ${num(namedUnits)} món ÷ ${num(pickDays)} ngày làm = ${one(model.unitsEach.now)} món.`, `Whole warehouse: ${num(namedUnits)} units ÷ ${num(pickDays)} working days = ${one(model.unitsEach.now)} units.`)],
      w('Số này giảm: xem số đơn nhận cùng khoảng ngày trước. Ít đơn thì mỗi người cũng lấy được ít món.', 'It falls: look at the orders received on the same days first. Fewer orders mean fewer units each.')),
    weekday: h(w('Kho bận vào thứ mấy', 'Busiest weekdays'),
      w('Trung bình mỗi thứ trong tuần kho đóng xong bao nhiêu kiện, để biết ngày nào cần nhiều người hơn.', 'Parcels packed on average on each weekday, to see which days need more people.'),
      [w('Cộng số kiện của các ngày cùng thứ ÷ số ngày cùng thứ trong khoảng đang xem.', 'Parcels of the same weekday ÷ how many of that weekday are in view.'), w('Cần xem từ 14 ngày trở lên, để mỗi thứ có ít nhất 2 ngày.', 'Needs 14 days or more, so every weekday appears at least twice.')],
      [busiest && w(`${weekday(busiest.date, vi)} bận nhất, trung bình ${one(busiest.average)} kiện.`, `${weekday(busiest.date, vi)} is the busiest, ${one(busiest.average)} parcels on average.`)],
      w('Một thứ luôn bận nhất qua nhiều tuần: nên xếp thêm người vào ngày đó.', 'The same weekday stays the busiest over weeks: put more people on it.')),
    followed: h(w('Làm theo gợi ý đóng gói', 'Packing suggestions followed'),
      w('Trong các kế hoạch đóng gói hệ thống gợi ý, bao nhiêu phần được nhân viên làm đúng, không sửa gì.', 'Of the packing plans the system suggested, the share staff carried out without changing anything.'),
      [
        w('Số kế hoạch làm theo ÷ tổng số kế hoạch đã lập.', 'Plans followed ÷ plans made.'),
        w('Kế hoạch bị đổi thùng, chuyển món hoặc bị từ chối thì không tính là làm theo.', 'Plans with a changed box, a moved item or a rejection do not count as followed.'),
      ],
      [
        packing.plans > 0 && w(`${num(packing.followed)} ÷ ${num(packing.plans)} kế hoạch = ${share(packing.followed, packing.plans)}. Còn lại ${num(packing.adjusted)} kế hoạch đã sửa và ${num(packing.rejected)} bị từ chối.`, `${num(packing.followed)} ÷ ${num(packing.plans)} plans = ${share(packing.followed, packing.plans)}. The rest: ${num(packing.adjusted)} adjusted and ${num(packing.rejected)} rejected.`),
        was(model.followed, rate, old?.packing.plans, 'kế hoạch', 'plans'),
      ],
      lines([w('Tỷ lệ giảm: xem lý do nhân viên sửa kế hoạch.', 'It falls: check why staff change the plans.'),
        sizeWrong && w('Nguyên nhân thường gặp là kích thước sản phẩm khai chưa đúng, nên hệ thống chọn thùng chưa vừa.', 'A common cause is wrong product dimensions, which make the suggested box a poor fit.')]).replace('\n', ' ')),
    issues: h(w('Sự cố trên 100 kiện', 'Issues per 100 parcels'),
      w('Cứ 100 kiện đóng gói thì có bao nhiêu lần nhân viên báo hàng hỏng, thiếu hoặc sai. Quy về 100 kiện để so được những khoảng ngày có số kiện khác nhau.', 'How many times staff report damaged, missing or wrong goods for every 100 parcels packed. Using 100 parcels makes periods of different volume comparable.'),
      [w('Số sự cố ÷ số kiện đã đóng × 100.', 'Issues ÷ parcels packed × 100.'), w('Sự cố tính theo ngày báo.', 'An issue counts on the day it was reported.')],
      [
        packing.parcels > 0 && w(`${num(issues.damaged)} hỏng + ${num(issues.missing)} thiếu + ${num(issues.wrongItem)} sai hàng = ${num(issueCount(issues))} sự cố.`, `${num(issues.damaged)} damaged + ${num(issues.missing)} missing + ${num(issues.wrongItem)} wrong = ${num(issueCount(issues))} issues.`),
        packing.parcels > 0 && w(`${num(issueCount(issues))} ÷ ${num(packing.parcels)} kiện × 100 = ${one(model.issues.now)}.`, `${num(issueCount(issues))} ÷ ${num(packing.parcels)} parcels × 100 = ${one(model.issues.now)}.`),
        was(model.issues, { show: oneOf, unit: w('sự cố', 'issues') }, old?.packing.parcels, 'kiện', 'parcels'),
      ],
      w('Số này tăng: kiểm tra khâu lấy hàng và tình trạng hàng trên kệ. Khi số kiện còn ít, chỉ một sự cố cũng làm số này tăng mạnh.', 'It rises: check picking and the goods on the shelves. With few parcels a single issue moves it a lot.')),
    scan: h(w('Nhóm đơn quét đủ từng món', 'Groups scanned item by item'),
      w('Trong các nhóm đơn đã đóng, bao nhiêu phần được quét mã từng món trước khi cho vào thùng. Nhóm đơn là các đơn của cùng một người nhận được xử lý chung.', 'Of the order groups packed, the share with every item scanned before it went into the box. A group is the orders of one recipient handled together.'),
      [w('Số nhóm quét đủ từng món ÷ tổng số nhóm đã đóng.', 'Groups fully scanned ÷ groups packed.')],
      [ratio(packing.scanRate, packing.groups, (part, whole) => w(`${part} nhóm quét đủ trong ${whole} nhóm`, `${part} of ${whole} groups fully scanned`)), was(model.scan, rate, old?.packing.groups, 'nhóm', 'groups')],
      w('Tỷ lệ thấp: món không được quét dễ bị bỏ nhầm hoặc bỏ sót mà không ai phát hiện cho đến khi khách báo.', 'It is low: items not scanned are easily mixed up or left out, and nobody notices until the customer reports it.')),
    photo: h(w('Kiện có ảnh niêm phong', 'Parcels with a sealing photo'),
      w('Trong các kiện đã đóng, bao nhiêu phần được chụp ảnh lúc niêm phong.', 'Of the parcels packed, the share photographed when sealed.'),
      [w('Số kiện có ít nhất một ảnh niêm phong ÷ tổng số kiện đã đóng.', 'Parcels with at least one sealing photo ÷ parcels packed.')],
      [ratio(packing.sealPhotoRate, packing.parcels, (part, whole) => w(`${part} kiện có ảnh trong ${whole} kiện`, `${part} of ${whole} parcels with a photo`)), was(model.photo, rate, old?.packing.parcels, 'kiện', 'parcels')],
      w('Tỷ lệ thấp: khi khách báo thiếu hàng hoặc hàng hỏng, kiện không có ảnh thì shop không có bằng chứng để đối chiếu.', 'It is low: when a customer reports missing or damaged goods, the shop has no proof for parcels without a photo.')),
  }
}
