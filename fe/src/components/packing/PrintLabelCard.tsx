import { useEffect, useState } from 'react'
import { Printer, Tag } from 'lucide-react'
import { groupLabelPath } from '../../api/packing-plan.api'
import { getCarrierLabel, getShipmentByGroup } from '../../api/shipments.api'
import { openCarrierLabelUrl, openShippingDocument } from '../../api/shipping.api'
import { formatApiError } from '../../lib/api'
import { SHIPMENT_STATUS_LABELS, type Shipment } from '../../types/shipments'
import { Button } from '../ui/Button'

/**
 * Nhóm đã đóng gói (AOFP-518). Tem mã nhóm in lúc niêm phong từng kiện (phiên đóng gói); ở đây chỉ báo
 * đang chờ Điều phối + in lại tem. Có vận đơn rồi thì hiện trạng thái + in lại nhãn.
 */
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
  /** Nút nhãn gốc của hãng (chỉ Admin). */
  carrierLabel?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [shipment, setShipment] = useState<Shipment | null>(null)

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    getShipmentByGroup(groupId)
      .then((row) => {
        if (!cancelled) setShipment(row)
      })
      .catch(() => undefined) // chỉ để hiển thị; in nhãn vẫn dùng được
    return () => {
      cancelled = true
    }
  }, [groupId, ready])

  async function open(path: string): Promise<void> {
    setBusy(true)
    setProblem(null)
    try {
      await openShippingDocument(path)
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

  const id = encodeURIComponent(groupId)

  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            {ready ? (vi ? 'Nhãn vận đơn' : 'Shipping label') : vi ? 'Chờ điều phối tạo vận đơn' : 'Waiting for the shipping coordinator'}
          </p>
          <p className="text-xs text-ink-muted">
            {ready
              ? vi
                ? 'Mã vận đơn có trên mã vạch và QR của từng nhãn kiện.'
                : 'Find the tracking code on the barcode and QR of each parcel label.'
              : vi
                ? 'Kiện đã dán tem mã nhóm ở khu chờ giao. Điều phối quét tem ở trang Vận chuyển để chọn hãng và in nhãn.'
                : 'Parcels carry the group label at the handover area. The coordinator scans it to pick a carrier and print labels.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ready && carrierLabel ? (
            <Button variant="secondary" disabled={busy} onClick={() => void printCarrier()}>
              {vi ? 'Nhãn hãng' : 'Carrier label'}
            </Button>
          ) : null}
          {ready ? (
            <Button
              variant="secondary"
              icon={<Printer />}
              loading={busy}
              onClick={() => void open(`/documents/shipping-label/${id}`)}
            >
              {vi ? 'In lại vận đơn' : 'Reprint label'}
            </Button>
          ) : (
            <Button variant="secondary" size="sm" icon={<Tag />} loading={busy} onClick={() => void open(groupLabelPath(groupId))}>
              {vi ? 'In lại tem mã nhóm' : 'Reprint group label'}
            </Button>
          )}
        </div>
      </div>

      {ready && shipment ? (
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
