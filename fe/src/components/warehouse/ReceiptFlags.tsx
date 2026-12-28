import type { StockReceiptRecord } from '../../types/warehouse-admin'
import { Badge } from '../ui/Badge'

const LABELS: Record<string, [string, string]> = {
  DOCUMENT_NO_MISSING: ['Thiếu số phiếu', 'No document number'],
  DOCUMENT_NO_MISMATCH: ['Số phiếu khác ảnh', 'Number differs'],
  OVER_CAPACITY: ['Vượt sức chứa', 'Over capacity'],
  AI_UNVERIFIED: ['Chưa xác minh ảnh', 'Photo not verified'],
  RETAKE_REQUESTED: ['Chờ chụp lại ảnh', 'Awaiting retake'],
}

/** Điểm cần chủ shop xem lại trên một phiếu nhập. */
/** `inline`: các nhãn nằm chung hàng với nhãn đối chiếu (danh sách phiếu), mã ô vượt sức chứa chuyển vào chú thích. */
export function ReceiptFlags({
  receipt,
  vi,
  inline = false,
}: {
  receipt: StockReceiptRecord
  vi: boolean
  inline?: boolean
}) {
  const wrap = inline ? 'contents' : 'mt-1 flex flex-wrap gap-1'
  if (receipt.status === 'cancelled') {
    return (
      <span className={wrap}>
        <Badge tone="danger">{vi ? 'Đã huỷ' : 'Cancelled'}</Badge>
      </span>
    )
  }
  if (receipt.status === 'rejected') {
    return (
      <span className={wrap}>
        <Badge tone="danger">{vi ? 'Đã từ chối' : 'Rejected'}</Badge>
      </span>
    )
  }
  const codes = new Set(receipt.warnings ?? [])
  if (receipt.aiUnverified) codes.add('AI_UNVERIFIED')
  const bins = (receipt.overCapacityBins ?? []).join(', ')
  if (codes.size === 0 && !receipt.reviewedAt) return null
  return (
    <span className={wrap}>
      {[...codes].map((code) => {
        const label = LABELS[code]
        const text = label ? (vi ? label[0] : label[1]) : code
        return (
          <span key={code} title={code === 'OVER_CAPACITY' && bins ? `${text} ${bins}` : undefined}>
            <Badge tone="warning">{code === 'OVER_CAPACITY' && bins && !inline ? `${text} ${bins}` : text}</Badge>
          </span>
        )
      })}
      {receipt.reviewedAt ? <Badge tone="success">{vi ? 'Đã kiểm' : 'Reviewed'}</Badge> : null}
    </span>
  )
}
