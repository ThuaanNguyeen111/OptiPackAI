import { useMemo } from 'react'
import { getGroupPackingEstimate } from '../../api/packing-estimate.api'
import { getPackingPlan } from '../../api/packing-plan.api'
import { useLoad } from '../../hooks/useLoad'
import { estimateSummary, vnd } from '../../lib/packing-estimate-view'

const loadEstimate = ({ groupId }: { groupId: string }) => getGroupPackingEstimate(groupId)
const loadPlan = ({ groupId }: { groupId: string }) => getPackingPlan(groupId)

/**
 * AOFP-763 — số kiện và tiền bao bì của nhóm ở bước Đóng gói. Chưa có kế hoạch (còn đang lấy hàng): bộ giải chạy thử theo số đặt,
 * ghi rõ "Ước tính". Có kế hoạch rồi: số của kế hoạch thật. Tải lỗi thì không hiện gì, vì đây chỉ là thông tin phụ.
 */
export function GroupPackingEstimate({ groupId, hasPlan, vi }: { groupId: string; hasPlan: boolean; vi: boolean }) {
  const query = useMemo(() => ({ groupId }), [groupId])
  const estimate = useLoad(loadEstimate, hasPlan ? null : query)
  const plan = useLoad(loadPlan, hasPlan ? query : null)

  if (hasPlan) {
    const totals = plan.data?.totals
    if (!totals || totals.parcels === 0) return null
    return (
      <p className="text-ink-muted">
        {vi ? `${String(totals.parcels)} kiện · bao bì ` : `${String(totals.parcels)} parcel${totals.parcels === 1 ? '' : 's'} · packaging `}
        <span className="nt-value">{vnd(totals.packagingCostVnd, vi)}</span>
      </p>
    )
  }

  const data = estimate.data
  if (!data) return null
  if (data.notReady.length > 0) {
    return (
      <p className="text-ink-muted">
        {vi
          ? `Chưa ước tính được bao bì: ${String(data.notReady.length)} SKU chưa đo.`
          : `No packaging estimate yet: ${String(data.notReady.length)} SKU not measured.`}
      </p>
    )
  }
  const summary = estimateSummary(data, vi)
  if (!summary) return null
  return (
    <p className="text-ink-muted">
      {vi ? 'Ước tính ' : 'Estimate '}
      <span className="nt-value">{summary}</span>
    </p>
  )
}
