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
export function ReceiptFlags({ receipt, vi }: { receipt: StockReceiptRecord; vi: boolean }) {
  if (receipt.status === 'cancelled') {
    return (
      <span className="mt-1 flex flex-wrap gap-1">
        <Badge tone="danger">{vi ? 'Đã huỷ' : 'Cancelled'}</Badge>
      </span>
    )
  }
  const codes = new Set(receipt.warnings ?? [])
  if (receipt.aiUnverified) codes.add('AI_UNVERIFIED')
  const bins = (receipt.overCapacityBins ?? []).join(', ')
  if (codes.size === 0 && !receipt.reviewedAt) return null
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {[...codes].map((code) => {
        const label = LABELS[code]
        const text = label ? (vi ? label[0] : label[1]) : code
        return (
          <Badge key={code} tone="warning">
            {code === 'OVER_CAPACITY' && bins ? `${text} ${bins}` : text}
          </Badge>
        )
      })}
      {receipt.reviewedAt ? <Badge tone="success">{vi ? 'Đã kiểm' : 'Reviewed'}</Badge> : null}
    </span>
  )
}
