import { useEffect, useState } from 'react'
import { Printer, Tag } from 'lucide-react'
import { groupLabelPath } from '../../api/packing-plan.api'
import { getCarrierLabel, getShipmentByGroup } from '../../api/shipments.api'
import { openCarrierLabelUrl, openShippingDocument } from '../../api/shipping.api'
import { formatApiError } from '../../lib/api'
import { SHIPMENT_STATUS_LABELS, type Shipment } from '../../types/shipments'
import { Button } from '../ui/Button'

/**
 * AOFP-518 — nhóm đã có vận đơn: báo đã chuyển sang Vận chuyển + in lại nhãn. Nhóm mới đóng xong (chưa có
 * vận đơn) không có ô riêng: tem mã nhóm in ở bước niêm phong, in lại bằng `GroupLabelReprint` cạnh từng kiện.
 */
export function PrintLabelCard({
  groupId,
  vi,
  carrierLabel = false,
}: {
  groupId: string
  vi: boolean
  /** Nút nhãn gốc của hãng (chỉ Admin). */
  carrierLabel?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [shipment, setShipment] = useState<Shipment | null>(null)

  useEffect(() => {
    let cancelled = false
    getShipmentByGroup(groupId)
      .then((row) => {
        if (!cancelled) setShipment(row)
      })
      .catch(() => undefined) // chỉ để hiển thị; in nhãn vẫn dùng được
    return () => {
      cancelled = true
    }
  }, [groupId])

  async function printShippingLabel(): Promise<void> {
    setBusy(true)
    setProblem(null)
    try {
      await openShippingDocument(`/documents/shipping-label/${encodeURIComponent(groupId)}`)
    } catch (err: unknown) {
      setProblem(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function printCarrier(): Promise<void> {
    setBusy(true)
    setProblem(null)
    try {
      const row = shipment ?? (await getShipmentByGroup(groupId))
      if (!row) {
        setProblem(vi ? 'Nhóm này chưa có vận đơn.' : 'This group has no shipment yet.')
        return
      }
      const label = await getCarrierLabel(row.id)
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
            {vi
              ? 'Mã vận đơn có trên mã vạch và QR của từng nhãn kiện.'
              : 'Find the tracking code on the barcode and QR of each parcel label.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {carrierLabel ? (
            <Button variant="secondary" disabled={busy} onClick={() => void printCarrier()}>
              {vi ? 'Nhãn hãng' : 'Carrier label'}
            </Button>
          ) : null}
          <Button variant="secondary" icon={<Printer />} loading={busy} onClick={() => void printShippingLabel()}>
            {vi ? 'In lại vận đơn' : 'Reprint label'}
          </Button>
        </div>
      </div>

      {shipment ? (
        <div className="mt-3 rounded-md bg-success-soft px-3 py-2 text-sm text-success">
          <p className="font-semibold">{vi ? 'Đã chuyển sang Vận chuyển' : 'Handed to shipping'}</p>
          <p className="text-xs">
            {[
              `${vi ? 'Vận đơn' : 'Shipment'} ${shipment.shipmentCode}`,
              [shipment.carrierName, shipment.serviceName].filter(Boolean).join(' · '),
              shipment.carrierParcels?.length
                ? `${String(shipment.carrierParcels.length)} ${vi ? 'kiện' : 'parcels'}`
                : '',
              SHIPMENT_STATUS_LABELS[shipment.status]?.[vi ? 'vi' : 'en'] ?? shipment.status,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      ) : null}

      {problem ? (
        <p role="alert" className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          {problem}
        </p>
      ) : null}
    </div>
  )
}

/** Nút nhỏ in lại tem mã nhóm của một kiện (tem mất/rách khi nhóm còn chờ Điều phối tạo vận đơn). */
export function GroupLabelReprint({ groupId, parcelNo, vi }: { groupId: string; parcelNo: number; vi: boolean }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function print(): Promise<void> {
    setBusy(true)
    setProblem(null)
    try {
      await openShippingDocument(groupLabelPath(groupId, parcelNo))
    } catch (err: unknown) {
      setProblem(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="link"
        icon={<Tag aria-hidden />}
        loading={busy}
        aria-label={vi ? `In lại tem mã nhóm kiện ${String(parcelNo)}` : `Reprint group label for parcel ${String(parcelNo)}`}
        onClick={() => void print()}
      >
        {vi ? 'In lại tem' : 'Reprint label'}
      </Button>
      {problem ? (
        <span role="alert" className="block text-xs font-medium text-warning">
          {problem}
        </span>
      ) : null}
    </>
  )
}
