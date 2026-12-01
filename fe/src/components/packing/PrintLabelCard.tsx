import { useState } from 'react'
import { Printer } from 'lucide-react'
import { openShippingDocument } from '../../api/shipping.api'
import { ApiError, formatApiError } from '../../lib/api'
import { Button } from '../ui/Button'

/** Mã BE trả khi nhóm chưa được tạo vận đơn — nhãn chỉ in được sau bước đó. */
const NO_SHIPMENT_CODE = 'DOC_SHIPMENT_NOT_FOUND'

/** Nhóm đã đóng gói: in nhãn vận đơn để dán lên từng kiện. */
export function PrintLabelCard({ groupId, vi }: { groupId: string; vi: boolean }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function print(): Promise<void> {
    setBusy(true)
    setProblem(null)
    try {
      await openShippingDocument(`/documents/shipping-label/${encodeURIComponent(groupId)}`)
    } catch (err: unknown) {
      setProblem(
        err instanceof ApiError && err.errorCode === NO_SHIPMENT_CODE
          ? vi
            ? 'Nhóm này chưa có vận đơn. Chờ điều phối tạo vận đơn rồi in lại.'
            : 'This group has no shipment yet. Wait for the coordinator to create it, then print again.'
          : formatApiError(err),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{vi ? 'Nhãn vận đơn' : 'Shipping label'}</p>
          <p className="text-xs text-ink-muted">
            {vi ? 'Mỗi kiện một nhãn. In được khi đã có vận đơn.' : 'One label per parcel. Needs a shipment.'}
          </p>
        </div>
        <Button icon={<Printer />} loading={busy} onClick={() => void print()}>
          {vi ? 'In vận đơn' : 'Print label'}
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          {problem}
        </p>
      ) : null}
    </div>
  )
}
