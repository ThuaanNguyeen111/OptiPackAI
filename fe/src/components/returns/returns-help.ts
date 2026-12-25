import type { HelpContent } from '../ui/HelpTip'
import type { ReturnRequest } from '@optipack/ops-core/returns'
import { returnCostLines } from '../../lib/return-cost'
import { money, vnd } from '../dashboard/overview-format'

/* Quy tắc theo GUIDE_DOC/API_LIST.md mục 55. Ví dụ lấy số của chính phiếu đang mở; thiếu số thì bỏ ví dụ. */

type ReturnHelpKey = 'totalLoss' | 'estimated' | 'notCalculated' | 'returnFee' | 'packaging'

export function returnsHelp(vi: boolean, slip?: ReturnRequest): Record<ReturnHelpKey, HelpContent> {
  const cost = slip?.cost
  const lines = slip ? returnCostLines(slip) : []
  const amounts = lines.map((line) => line.amountVnd).filter((value): value is number => value !== null)
  const word = vi ? 'Ví dụ phiếu này' : 'This slip'
  const sum = cost && cost.totalVnd !== null && amounts.length > 1 ? `${word}: ${amounts.map(money).join(' + ')} = ${vnd(cost.totalVnd)}.` : undefined
  const fee = cost?.returnShipping
  const feeExample =
    fee && fee.amountVnd !== null && fee.source && fee.source !== 'none'
      ? `${word}: ${vnd(fee.amountVnd)}, ${
          { carrier: vi ? 'hãng tính' : 'charged by the carrier', manual: vi ? 'đã nhập tay' : 'entered by hand', outbound: vi ? 'bằng phí chuyến đi' : 'same as the outbound fee', default: vi ? 'tạm tính' : 'assumed' }[fee.source] ?? fee.source
        }.`
      : undefined
  const packaging =
    cost && amounts.length ? `${word}: ${vi ? 'thùng' : 'box'} ${money(cost.box.costVnd)} + ${vi ? 'vật tư' : 'materials'} ${money(cost.materials.costVnd)} = ${vnd(cost.box.costVnd + cost.materials.costVnd)}.` : undefined
  if (!vi) {
    return {
      totalLoss: { title: 'Total loss', text: 'What the shop pays for this return: shipping fees plus packaging that cannot be reused. The customer refund is not included, it is already deducted from revenue.', example: sum },
      estimated: { title: 'Estimate', text: 'The carrier has not reported the real fee, so the outbound fee is used, or 30.000 ₫ when that is unknown. Enter the real fee and the mark goes away.', example: feeExample },
      notCalculated: { title: 'Not calculated', text: 'Figures are still missing: the warehouse has not inspected the goods, or the exchange has not been sent. It does not mean 0 ₫ and is left out of the total.' },
      returnFee: { title: 'Return shipping fee', text: 'The shop always pays for the trip back. Until the real fee is known it equals the outbound fee.', example: feeExample },
      packaging: { title: 'Packaging and materials', text: 'A box the warehouse can reuse costs nothing. Bags and materials opened by the customer are lost. When delivery failed, staff opened them, so they are not counted.', example: packaging },
    }
  }
  return {
    totalLoss: { title: 'Tổng lỗ', text: 'Tiền shop mất cho lần trả này: phí vận chuyển cộng bao bì không dùng lại được. Không gồm tiền hoàn khách, vì khoản đó đã trừ ở doanh thu.', example: sum },
    estimated: { title: 'Ước tính', text: 'Hãng chưa báo phí thật nên lấy bằng phí chuyến đi, không biết phí chuyến đi thì lấy 30.000 ₫. Nhập phí thật thì hết chữ này.', example: feeExample },
    notCalculated: { title: 'Chưa tính', text: 'Còn thiếu số: kho chưa kiểm xong hoặc hàng đổi chưa gửi đi. Không có nghĩa là 0 ₫ và không cộng vào dòng tổng.' },
    returnFee: { title: 'Phí vận chuyển chuyến về', text: 'Shop luôn trả phí chuyến về. Chưa có số thật thì tính bằng phí chuyến đi của chính kiện đó.', example: feeExample },
    packaging: { title: 'Bao bì và vật tư đóng gói', text: 'Thùng kho nhập lại dùng tiếp được thì không mất. Bịch và vật tư khách đã mở thì mất. Giao thất bại do nhân viên kho mở nên không tính.', example: packaging },
  }
}
