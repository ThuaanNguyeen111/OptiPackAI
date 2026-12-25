import type { ReturnCost, ReturnRequest } from '@optipack/ops-core/returns'

type Text = { vi: string; en: string }

export type ReturnCostKey = 'outbound' | 'return' | 'exchange' | 'packaging' | 'exchangePackaging'

export type ReturnCostLine = {
  key: ReturnCostKey
  label: Text
  /** null = chưa có số, không cộng thành 0. */
  amountVnd: number | null
  estimated: boolean
  note: Text | null
}

/** Phí lấy từ đâu. */
const SOURCE_NOTES: Record<string, Text> = {
  carrier: { vi: 'Hãng tính', en: 'Charged by the carrier' },
  manual: { vi: 'Đã sửa tay', en: 'Entered by hand' },
  outbound: { vi: 'Bằng phí chuyến đi', en: 'Same as the outbound fee' },
  default: { vi: 'Tạm tính 30.000 ₫', en: 'Assumed 30.000 ₫' },
}

const BOX_NOTES: Record<string, Text> = {
  own_reusable: { vi: 'thùng dùng lại được', en: 'box reusable' },
  own_damaged: { vi: 'thùng không dùng lại được', en: 'box not reusable' },
  other_packaging: { vi: 'khách gửi bằng bao bì khác', en: 'sent back in other packaging' },
  unchecked: { vi: 'chưa kiểm thùng, tính như mất', en: 'box not checked, counted as lost' },
  settled: { vi: 'thùng đã tính ở phiếu khác', en: 'box counted on another slip' },
}

const sourceNote = (source: string | null): Text | null => (source ? (SOURCE_NOTES[source] ?? null) : null)

function packagingNote(cost: ReturnCost): Text | null {
  const box = BOX_NOTES[cost.box.state]
  if (!box) return null
  const money = (value: number): string => value.toLocaleString('vi-VN')
  return {
    vi: `Thùng ${money(cost.box.costVnd)}, vật tư ${money(cost.materials.costVnd)}; ${box.vi}`,
    en: `Box ${money(cost.box.costVnd)}, materials ${money(cost.materials.costVnd)}; ${box.en}`,
  }
}

/** Các khoản cộng lại đúng bằng Tổng lỗ. Phiếu không có chuyến nào phải trả thì không có dòng đó. */
export function returnCostLines(slip: Pick<ReturnRequest, 'type' | 'cost'>): ReturnCostLine[] {
  const cost = slip.cost
  if (!cost) return []
  const lines: ReturnCostLine[] = []
  if (slip.type === 'failed_delivery') {
    lines.push({
      key: 'outbound',
      label: { vi: 'Phí vận chuyển chuyến đi', en: 'Outbound shipping fee' },
      amountVnd: cost.outboundShipping.amountVnd,
      estimated: cost.outboundShipping.estimated,
      note: cost.outboundShipping.amountVnd === null ? { vi: 'Hãng chưa báo phí', en: 'Carrier fee not reported' } : sourceNote(cost.outboundShipping.source),
    })
  }
  lines.push({
    key: 'return',
    label: { vi: 'Phí vận chuyển chuyến về', en: 'Return shipping fee' },
    amountVnd: cost.returnShipping.amountVnd,
    estimated: cost.returnShipping.estimated,
    note: sourceNote(cost.returnShipping.source),
  })
  if (slip.type === 'exchange') {
    lines.push({
      key: 'exchange',
      label: { vi: 'Phí vận chuyển gửi hàng đổi', en: 'Exchange shipping fee' },
      amountVnd: cost.exchangeShipping.amountVnd,
      estimated: cost.exchangeShipping.estimated,
      note: cost.exchangeShipping.amountVnd === null ? { vi: 'Hàng đổi chưa gửi hoặc hãng chưa báo phí', en: 'Not sent yet or fee not reported' } : sourceNote(cost.exchangeShipping.source),
    })
  }
  lines.push({
    key: 'packaging',
    label: { vi: 'Bao bì và vật tư đóng gói', en: 'Packaging and materials' },
    amountVnd: cost.box.costVnd + cost.materials.costVnd,
    estimated: false,
    note: packagingNote(cost),
  })
  if (slip.type === 'exchange') {
    lines.push({
      key: 'exchangePackaging',
      label: { vi: 'Bao bì kiện hàng đổi', en: 'Exchange parcel packaging' },
      amountVnd: cost.exchangePackagingVnd,
      estimated: false,
      note: cost.exchangePackagingVnd === null ? { vi: 'Hàng đổi chưa đóng gói', en: 'Not packed yet' } : null,
    })
  }
  return lines
}

/** Chữ thay cho số khi chưa có Tổng lỗ. null = đã có số. */
export function missingLossText(cost: ReturnCost): Text | null {
  if (cost.totalVnd !== null) return null
  if (cost.status === 'not_applicable') return { vi: 'Chưa áp dụng', en: 'Not applicable' }
  if (cost.status === 'missing_fee') return { vi: 'Thiếu phí hãng', en: 'Carrier fee missing' }
  return { vi: 'Chưa tính', en: 'Not calculated' }
}

/** "28.000", "28 000 ₫" → 28000; chữ hoặc số lẻ → null. */
export function parseVnd(text: string): number | null {
  const digits = text.replace(/[.\s₫]/g, '')
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null
}
