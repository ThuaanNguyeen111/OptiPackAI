import { useState } from 'react'
import { Printer } from 'lucide-react'
import { getCarrierLabel, getShipmentByGroup } from '../../api/shipments.api'
import { openCarrierLabelUrl, openShippingDocument } from '../../api/shipping.api'
import { ApiError, formatApiError } from '../../lib/api'
import { Button } from '../ui/Button'

/** Mã BE trả khi nhóm chưa được tạo vận đơn — nhãn chỉ in được sau bước đó. */
const NO_SHIPMENT_CODE = 'DOC_SHIPMENT_NOT_FOUND'

/** Nhóm đã đóng gói: in nhãn vận đơn để dán lên từng kiện. */
export function PrintLabelCard({
  groupId,
  vi,
  ready,
  carrierLabel = false,
}: {
  groupId: string
  vi: boolean
  /** Đã có vận đơn (nhóm ở trạng thái shipped). */
  ready: boolean
  /** Nhãn của hãng: cần tra vận đơn của nhóm, BE hiện chỉ cho Admin gọi cả hai bước. */
  carrierLabel?: boolean
}) {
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

  async function printCarrier(): Promise<void> {
    setBusy(true)
    setProblem(null)
    try {
      const shipment = await getShipmentByGroup(groupId)
      if (!shipment) {
        setProblem(vi ? 'Nhóm này chưa có vận đơn. Chờ điều phối tạo vận đơn rồi in lại.' : 'This group has no shipment yet.')
        return
      }
      const label = await getCarrierLabel(shipment.id)
      if (label.url) openCarrierLabelUrl(label.url)
      else setProblem(vi ? 'Hãng chưa trả nhãn cho vận đơn này.' : 'The carrier returned no label.')
    } catch (err: unknown) {
      setProblem(formatApiError(err))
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
            {ready
              ? (vi ? 'Mã vận đơn có trên mã vạch và QR của từng nhãn kiện.' : 'Find the tracking code on the barcode and QR of each parcel label.')
              : (vi ? 'Chờ điều phối tạo vận đơn để in nhãn.' : 'The coordinator must create the shipment before the labels can be printed.')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {carrierLabel ? (
            <Button variant="secondary" disabled={busy || !ready} onClick={() => void printCarrier()}>
              {vi ? 'Nhãn hãng' : 'Carrier label'}
            </Button>
          ) : null}
          <Button icon={<Printer />} disabled={!ready} loading={busy} onClick={() => void print()}>
            {vi ? 'In vận đơn' : 'Print label'}
          </Button>
        </div>
      </div>
      {problem ? (
        <p role="alert" className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          {problem}
        </p>
      ) : null}
    </div>
  )
}
