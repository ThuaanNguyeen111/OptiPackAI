import type { DashboardSummary, OrdersBucket } from '../../api/dashboard.api'
import type { Operations } from '../../api/operations.api'
import { materialTotals, perWorkDay, staffName, timeStages } from '../../lib/operations'
import type { HelpContent } from '../ui/HelpTip'
import { money, num, percent, vnd } from './overview-format'

/* Câu giải thích của các chỉ số thêm 26/12/2026. Ví dụ luôn là số đang hiện; thiếu số thì bỏ ví dụ. */

export type OperationsHelpKey =
  | 'handling' | 'shippingFee' | 'packagingCost' | 'costRate'
  | 'completionRate' | 'journey' | 'completionTime' | 'express' | 'workDone'
  | 'materials' | 'reused' | 'saved'
  | 'staffWork' | 'pickTime' | 'packTime' | 'workDay' | 'scanRate' | 'photoRate' | 'followed' | 'issues'
  | 'shipments' | 'firstAttempt' | 'deliveryTime' | 'cameBack' | 'feePerOrder'
  | 'closedReturns' | 'returnLoss' | 'marketplaces' | 'topProducts' | 'canceledRate'

export function operationsHelp(
  { ops, bucket: x, summary }: { ops: Operations | null; bucket: OrdersBucket | null; summary: DashboardSummary | null },
  vi: boolean,
): Record<OperationsHelpKey, HelpContent> {
  const costs = summary?.costs
  const delivery = summary?.delivery
  const express = summary?.express
  const total = costs ? costs.shippingCostVnd + costs.packagingCostVnd : 0
  const materials = materialTotals(ops?.materials ?? [])
  const time = timeStages(ops?.completion ?? null)
  const day = perWorkDay(ops?.staff ?? [])
  const units = (ops?.staff ?? []).reduce((sum, row) => sum + row.units, 0)
  const pickDays = (ops?.staff ?? []).reduce((sum, row) => sum + row.pickDays, 0)
  const best = (ops?.staff ?? []).filter((row) => row.id).sort((a, b) => b.units + b.parcels - a.units - a.parcels)[0]
  const ex = (has: unknown, text: string): string | undefined => (has ? `${vi ? 'Ví dụ' : 'Example'}: ${text}` : undefined)
  const h = (title: [string, string], text: [string, string], example?: string): HelpContent => ({
    title: title[vi ? 0 : 1], text: text[vi ? 0 : 1], example,
  })
  const hours = (value: number): string => `${num(value, 1)} ${vi ? 'giờ' : 'h'}`
  return {
    handling: h(['Tổng chi phí xử lý đơn', 'Total handling cost'], [
      'Phí vận chuyển hãng thu cho chuyến giao đi cộng tiền bao bì, của mọi sàn đang xem. Phí vận chuyển tính theo ngày gửi, bao bì tính theo ngày đóng xong. Khác Chi phí ở khung tiền phía trên: khung đó chỉ gồm AURELLE và Chợ Phiên, và chỉ tính phần phí vận chuyển chênh lệch với số khách đã trả.',
      'Carrier fees for the trip out plus packaging, for every platform in view. Fees count on the shipping date, packaging on the packing date. The money card above covers AURELLE and Chợ Phiên only, and counts just the shipping difference.',
    ], ex(total, `${money(costs?.shippingCostVnd ?? 0)} + ${money(costs?.packagingCostVnd ?? 0)} = ${vnd(total)}.`)),
    shippingFee: h(['Phí vận chuyển hãng thu', 'Carrier fees'], [
      'Tiền hãng vận chuyển thu của shop cho các đơn gửi đi trong khoảng ngày đang chọn, kể cả đơn chưa giao xong. Mỗi đơn là tổng phí chia cho số đơn đã gửi.',
      'What carriers charged for the orders sent on the selected days, delivered or not. Per order is the total divided by the orders sent.',
    ], ex(costs?.ordersShipped, `${money(costs?.shippingCostVnd ?? 0)} ÷ ${num(costs?.ordersShipped ?? 0)} ${vi ? 'đơn' : 'orders'} = ${vnd(costs?.shippingCostPerOrderVnd ?? 0)}.`)),
    packagingCost: h(['Tiền bao bì', 'Packaging cost'], [
      'Giá thùng, túi niêm phong, túi zip và vật tư của các đơn đóng xong trong khoảng ngày đang chọn. Kiện đóng từ trước khi hệ thống ghi giá túi zip thì chưa có tiền túi zip. Mỗi đơn là tổng tiền chia cho số đơn đã đóng.',
      'Boxes, mailers, zip bags and materials of the orders packed on the selected days. Parcels packed before zip bag prices were recorded have no zip bag cost. Per order is the total divided by the orders packed.',
    ], ex(costs?.ordersPacked, `${money(costs?.packagingCostVnd ?? 0)} ÷ ${num(costs?.ordersPacked ?? 0)} ${vi ? 'đơn' : 'orders'} = ${vnd(costs?.packagingCostPerOrderVnd ?? 0)}.`)),
    costRate: h(['Tỷ lệ chi phí trên doanh thu đặt hàng', 'Costs as a share of revenue placed'], [
      'Tổng chi phí xử lý đơn chia cho doanh thu đặt hàng. Càng thấp thì mỗi đồng bán được tốn càng ít cho gửi và đóng gói.',
      'Total handling cost divided by revenue placed. Lower means less spent on shipping and packing per đồng sold.',
    ], ex(total && x?.receivedVnd, `${money(total)} ÷ ${money(x?.receivedVnd ?? 0)} = ${num((total / Math.max(1, x?.receivedVnd ?? 1)) * 100, 1)}%.`)),
    completionRate: h(['Tỷ lệ hoàn tất đơn', 'Order completion rate'], [
      'Trong tất cả đơn nhận trong khoảng ngày đang chọn, kể cả đơn hủy, bao nhiêu phần đã giao xong. Đơn mới nhận còn đang đi nên tỷ lệ sẽ tăng dần.',
      'Of all orders received on the selected days, canceled ones included, how many have been delivered. It keeps rising while recent orders are on the way.',
    ], ex(x?.ordersReceived, `${num(x?.progress.delivered ?? 0)} ÷ ${num(x?.ordersReceived ?? 0)} = ${percent(x?.progress.delivered ?? 0, x?.ordersReceived ?? 0)}.`)),
    journey: h(['Đơn nhận đã đi tới đâu', 'How far the orders have got'], [
      'Chỉ theo dõi các đơn nhận trong khoảng ngày đang chọn, tính tới lúc xem. Khác Việc đã làm: phần đó gồm cả đơn nhận từ trước.',
      'Follows only the orders received on the selected days, as of now. Work done also covers orders received earlier.',
    ]),
    completionTime: h(['Thời gian hoàn thành đơn', 'Order completion time'], [
      'Trung bình từ lúc khách đặt tới lúc giao thành công, của các đơn giao xong trong khoảng ngày đang chọn. "Gửi" là lúc tạo vận đơn, chưa phải lúc hãng tới lấy, nên thời gian chờ hãng tới lấy nằm ở chặng Gửi đến giao. Đơn Lazada, Tiki tính từ lúc đơn về OptiPack.',
      'Average time from order to delivery, for the orders delivered on the selected days. "Shipped" is when the shipment was created, not when the carrier picked it up, so waiting for pickup counts in the last stage. Lazada and Tiki orders count from the moment they reach OptiPack.',
    ], ex(time, `${time?.stages.map((stage) => num(stage.hours, 1)).join(' + ')} = ${hours(time?.total ?? 0)}, ${vi ? 'của' : 'over'} ${num(ops?.completion?.orders ?? 0)} ${vi ? 'đơn đã giao' : 'orders'}.`)),
    express: h(['Đơn hỏa tốc đúng hạn', 'Express on time'], [
      'Đơn hỏa tốc nhận trong khoảng ngày đang chọn và giao kịp giờ hẹn, chia cho số đơn đã có kết quả. Đơn chưa đến hạn chưa tính.',
      'Express orders received on the selected days and delivered by the promised time, over those already settled. Orders not due yet are left out.',
    ], ex(express && express.onTime + express.late, `${num(express?.onTime ?? 0)} ÷ (${num(express?.onTime ?? 0)} + ${num(express?.late ?? 0)}) = ${num((express?.onTimeRate ?? 0) * 100)}%.`)),
    workDone: h(['Việc đã làm', 'Work done'], [
      'Đếm theo ngày làm việc đó: đóng xong ngày nào tính ngày đó, giao xong ngày nào tính ngày đó, dù đơn nhận từ trước.',
      'Counted on the day the work happened, even for orders received earlier.',
    ]),
    materials: h(['Vật liệu đóng gói đã dùng', 'Packaging materials used'], [
      'Số thùng, túi và vật tư đã trừ kho khi đóng xong kiện trong khoảng ngày đang chọn.',
      'Boxes, bags and materials taken from stock when parcels were packed on the selected days.',
    ], ex(materials.used, `${num(materials.fresh)} ${vi ? 'mới' : 'new'} + ${num(materials.reused)} ${vi ? 'tái sử dụng' : 'reused'} = ${num(materials.used)} ${vi ? 'cái' : 'items'}.`)),
    reused: h(['Tỷ lệ tái sử dụng', 'Reuse rate'], [
      'Số cái lấy lại từ hàng hoàn về và dùng lần nữa, chia cho tổng số cái đã dùng. Túi zip, túi niêm phong và giấy chèn chỉ dùng một lần.',
      'Items recovered from returns and used again, over all items used. Zip bags, mailers and filler are single use.',
    ], ex(materials.used, `${num(materials.reused)} ÷ ${num(materials.used)} = ${percent(materials.reused, materials.used)}.`)),
    saved: h(['Tiết kiệm nhờ tái sử dụng', 'Saved by reusing'], [
      'Số tiền đáng lẽ phải chi nếu mọi thùng tái sử dụng đều là thùng mới cùng loại.',
      'What the reused boxes would have cost if each were a new one of the same kind.',
    ], ex(materials.reused, `${num(materials.reused)} ${vi ? 'cái tái sử dụng, nếu mua mới hết' : 'reused items, new ones would cost'} ${vnd(materials.savedVnd)}.`)),
    staffWork: h(['Năng suất kho', 'Warehouse output'], [
      'Món đã lấy tính cho người lấy hàng, kiện đã đóng tính cho người niêm phong kiện, của các đơn đóng xong trong khoảng ngày đang chọn.',
      'Units picked count for the picker, parcels packed for the person who sealed them, over orders packed on the selected days.',
    ], ex(best, `${best ? staffName(best, vi) : ''} ${vi ? 'lấy' : 'picked'} ${num(best?.units ?? 0)} ${vi ? 'món, đóng' : 'units, packed'} ${num(best?.parcels ?? 0)} ${vi ? 'kiện' : 'parcels'}.`)),
    pickTime: h(['Thời gian lấy trung bình', 'Average picking time'], [
      'Từ lúc bấm Bắt đầu lấy hàng tới lần quét cuối của một nhóm đơn. Lấy lại từ đầu thì tính từ lúc bắt đầu lại.',
      'From pressing Start picking to the last scan of an order group. A restarted group counts from the restart.',
    ], ex(ops?.pickMinutes, `${vi ? 'bắt đầu 9:00, quét món cuối 9:08 thì nhóm đó tính 8 phút. Trung bình đang là' : 'started 9:00, last scan 9:08 counts 8 minutes. The average now is'} ${num(ops?.pickMinutes ?? 0, 1)} ${vi ? 'phút' : 'min'}.`)),
    packTime: h(['Thời gian đóng trung bình', 'Average packing time'], [
      'Từ lúc bắt đầu đóng tới lúc niêm phong xong một nhóm đơn.',
      'From starting to pack an order group to sealing it.',
    ], ex(ops?.packMinutes, `${vi ? 'bắt đầu đóng 9:20, niêm phong 9:26 thì tính 6 phút. Trung bình đang là' : 'started 9:20, sealed 9:26 counts 6 minutes. The average now is'} ${num(ops?.packMinutes ?? 0, 1)} ${vi ? 'phút' : 'min'}.`)),
    workDay: h(['Trung bình mỗi ngày có làm việc', 'Average per working day'], [
      'Chia cho những ngày người đó có lấy hoặc có đóng ít nhất một lần. Hệ thống không lưu giờ làm nên không tính theo giờ.',
      'Divided by the days on which the person picked or packed at least once. Working hours are not recorded.',
    ], ex(day.units, `${num(units)} ${vi ? 'món' : 'units'} ÷ ${num(pickDays)} ${vi ? 'ngày làm việc của mọi người' : 'working days of everyone'} = ${num(day.units ?? 0, 1)} ${vi ? 'món' : 'units'}.`)),
    scanRate: h(['Tỷ lệ quét', 'Scan rate'], ['Số nhóm đơn được quét kiểm từng món lúc đóng, chia cho số nhóm đã đóng.', 'Order groups scanned item by item while packing, over the groups packed.'], ex(ops?.packing.scanRate, `${num((ops?.packing.scanRate ?? 0) * 100, 1)}% ${vi ? 'của' : 'of'} ${num(ops?.packing.groups ?? 0)} ${vi ? 'nhóm' : 'groups'}.`)),
    photoRate: h(['Kiện có ảnh', 'Parcels with a photo'], ['Số kiện có ảnh chụp lúc niêm phong, chia cho tổng số kiện đã đóng.', 'Parcels with a sealing photo, over all parcels packed.'], ex(ops?.packing.sealPhotoRate, `${num((ops?.packing.sealPhotoRate ?? 0) * 100, 1)}% ${vi ? 'của' : 'of'} ${num(ops?.packing.parcels ?? 0)} ${vi ? 'kiện' : 'parcels'}.`)),
    followed: h(['Kế hoạch làm đúng theo gợi ý', 'Plans followed as suggested'], [
      'Kế hoạch đóng gói được duyệt và làm nguyên như hệ thống gợi ý. Đã chỉnh là đổi thùng hoặc chuyển món; đã từ chối là bỏ kế hoạch.',
      'Packing plans approved and followed exactly as suggested. Adjusted means a box or an item was changed; rejected means the plan was dropped.',
    ], ex(ops?.packing.plans, `${num(ops?.packing.followed ?? 0)} ÷ ${num(ops?.packing.plans ?? 0)} = ${num(((ops?.packing.followed ?? 0) / Math.max(1, ops?.packing.plans ?? 1)) * 100, 1)}%.`)),
    issues: h(['Sự cố hàng hóa khi đóng gói', 'Goods issues while packing'], ['Số lần nhân viên báo hàng hỏng, thiếu hoặc sai khi đang đóng gói.', 'Times staff reported damaged, missing or wrong goods while packing.'], ex(ops && ops.issues.damaged + ops.issues.missing + ops.issues.wrongItem, `${num(ops?.issues.damaged ?? 0)} ${vi ? 'hỏng' : 'damaged'} + ${num(ops?.issues.missing ?? 0)} ${vi ? 'thiếu' : 'missing'} + ${num(ops?.issues.wrongItem ?? 0)} ${vi ? 'sai hàng' : 'wrong'} = ${num((ops?.issues.damaged ?? 0) + (ops?.issues.missing ?? 0) + (ops?.issues.wrongItem ?? 0))}.`)),
    shipments: h(['Vận đơn', 'Shipments'], [
      'Mỗi vận đơn là một lần gửi. Nhiều đơn gộp chung thì chỉ một vận đơn, nên số vận đơn có thể ít hơn số đơn.',
      'One shipment per dispatch. Orders sent together share one, so shipments can be fewer than orders.',
    ], ex(delivery?.shipmentsCreated, `${num(delivery?.shipmentsCreated ?? 0)} ${vi ? 'vận đơn cho' : 'shipments for'} ${num(costs?.ordersShipped ?? 0)} ${vi ? 'đơn đã gửi' : 'orders sent'}.`)),
    firstAttempt: h(['Giao thành công lần đầu', 'Delivered on first attempt'], ['Vận đơn giao xong ngay lần đầu, chia cho số vận đơn đã giao trong khoảng ngày đang chọn.', 'Shipments delivered at the first try, over all shipments delivered on the selected days.'], ex(delivery?.shipmentsDelivered, `${num(Math.round((delivery?.firstAttemptSuccessRate ?? 0) * (delivery?.shipmentsDelivered ?? 0)))} ÷ ${num(delivery?.shipmentsDelivered ?? 0)} = ${num((delivery?.firstAttemptSuccessRate ?? 0) * 100, 1)}%.`)),
    deliveryTime: h(['Thời gian giao trung bình', 'Average delivery time'], ['Từ lúc tạo vận đơn tới lúc giao thành công, gồm cả thời gian chờ hãng tới lấy, của các vận đơn giao xong trong khoảng ngày đang chọn.', 'From creating the shipment to delivery, including the wait for pickup, for shipments delivered on the selected days.'], ex(delivery?.avgDeliveryHours, `${num(delivery?.shipmentsDelivered ?? 0)} ${vi ? 'vận đơn đã giao, trung bình' : 'shipments delivered, on average'} ${hours(delivery?.avgDeliveryHours ?? 0)}.`)),
    cameBack: h(['Kiện quay về kho', 'Parcels returned'], ['Vận đơn gửi đi trong khoảng ngày đang chọn mà hãng giao thất bại và trả về kho. Không gồm hàng khách trả.', 'Shipments sent on the selected days that failed and came back. Customer returns are not included.'], ex(delivery?.shipmentsCreated, `${num(delivery?.returnedToWarehouse ?? 0)} ${vi ? 'trong' : 'of'} ${num(delivery?.shipmentsCreated ?? 0)} ${vi ? 'vận đơn đã tạo' : 'shipments created'}.`)),
    feePerOrder: h(['Phí mỗi đơn', 'Fee per order'], ['Tổng phí hãng thu chia cho số đơn đã gửi.', 'Total carrier fees divided by the orders sent.'], ex(costs?.ordersShipped, `${money(costs?.shippingCostVnd ?? 0)} ÷ ${num(costs?.ordersShipped ?? 0)} = ${vnd(costs?.shippingCostPerOrderVnd ?? 0)}.`)),
    closedReturns: h(['Phiếu khách trả đã đóng', 'Closed customer returns'], ['Phiếu trả đã xử lý xong, của các đơn giao trong khoảng ngày đang chọn. Phiếu còn chờ duyệt, chờ nhận hay chờ kiểm chưa tính.', 'Returns fully processed, for orders delivered on the selected days. Open slips are not counted.']),
    returnLoss: h(['Lỗ do trả hàng', 'Loss from returns'], ['Phí vận chuyển và bao bì shop mất vì hàng trả, đổi. Chỉ tính AURELLE và Chợ Phiên, đã nằm trong khung tiền nên không trừ thêm.', 'Shipping and packaging lost to returns and exchanges, AURELLE and Chợ Phiên only. Already part of the money card.']),
    marketplaces: h(['Lazada và Tiki', 'Lazada and Tiki'], ['Tổng tiền các đơn đã giao trên hai sàn này, chưa trừ phí sàn, phí vận chuyển và bao bì.', 'Money of delivered orders on these two, before platform fees, shipping and packaging.']),
    topProducts: h(['10 sản phẩm bán chạy', '10 best sellers'], ['Xếp theo số món trong các đơn hợp lệ. Khách trả hàng sau đó vẫn tính là đã bán.', 'Ranked by units in valid orders. Units returned later still count as sold.']),
    canceledRate: h(['Tỷ lệ hủy', 'Cancel rate'], ['Số đơn hủy chia cho số đơn nhận.', 'Canceled orders over orders received.'], ex(x?.ordersReceived, `${num(x?.whereNow.canceled ?? 0)} ÷ ${num(x?.ordersReceived ?? 0)} = ${percent(x?.whereNow.canceled ?? 0, x?.ordersReceived ?? 0)}.`)),
  }
}
