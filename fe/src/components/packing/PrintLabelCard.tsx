import { useEffect, useState } from 'react'
import { Printer, Truck } from 'lucide-react'
import { getCarrierLabel, getShipmentByGroup, startShipment } from '../../api/shipments.api'
import {
  openCarrierLabelUrl,
  openShippingDocument,
  quoteShippingGroup,
  type ShippingServiceQuote,
} from '../../api/shipping.api'
import { ApiError, formatApiError } from '../../lib/api'
import { quoteUnavailableText } from '../../lib/shipping-display'
import { formatCurrency } from '../../utils/format'
import { SHIPMENT_STATUS_LABELS, type Shipment } from '../../types/shipments'
import { Button } from '../ui/Button'
import { Select } from '../ui/Select'

/** Mã BE trả khi nhóm chưa được tạo vận đơn — nhãn chỉ in được sau bước đó. */
const NO_SHIPMENT_CODE = 'DOC_SHIPMENT_NOT_FOUND'
/** Ahamove chỉ nhận nhóm hỏa tốc (BE: AHAMOVE_CARRIER_CODE). */
const AHAMOVE = 'AHAMOVE'

const keyOf = (q: { carrierCode: string; serviceCode: string }) => `${q.carrierCode}|${q.serviceCode}`

/**
 * Nhóm đã đóng gói: tạo vận đơn (chọn sẵn hãng theo tùy chọn vận chuyển) rồi in nhãn dán lên từng kiện.
 * AOFP-518 — bên đóng gói tự làm, không chờ Điều phối.
 */
export function PrintLabelCard({
  groupId,
  vi,
  ready,
  carrierLabel = false,
  marketplacePickup = false,
  express = false,
  onShipped,
}: {
  groupId: string
  vi: boolean
  /** Đã có vận đơn (nhóm ở trạng thái shipped). */
  ready: boolean
  /** Nhãn của hãng: cần tra vận đơn của nhóm, BE hiện chỉ cho Admin gọi cả hai bước. */
  carrierLabel?: boolean
  /** Đơn Tiki: shipper sàn tới lấy, không chọn hãng. */
  marketplacePickup?: boolean
  /** Nhóm hỏa tốc: BE tự đi Ahamove. */
  express?: boolean
  /** Tạo vận đơn xong — màn cha tải lại nhóm (chuyển sang shipped). */
  onShipped?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [quotes, setQuotes] = useState<ShippingServiceQuote[] | null>(null)
  const [choice, setChoice] = useState('')
  const [shipment, setShipment] = useState<Shipment | null>(null)
  /** Vận đơn tạo ngay tại ô này — BE đã báo Điều phối (AOFP-518). */
  const [justCreated, setJustCreated] = useState(false)
  const noQuote = marketplacePickup || express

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

  useEffect(() => {
    if (ready || noQuote) return
    let cancelled = false
    quoteShippingGroup(groupId)
      .then((res) => {
        if (cancelled) return
        const rows = res.quotes.filter((q) => q.carrierCode.toUpperCase() !== AHAMOVE)
        setQuotes(rows)
        const usable = rows.filter((q) => !q.unavailableReason)
        const recommended = usable.find(
          (q) => q.carrierCode === res.recommended?.carrierCode && q.serviceCode === res.recommended.serviceCode,
        )
        const pick = recommended ?? usable[0]
        setChoice(pick ? keyOf(pick) : '')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setQuotes([])
        setProblem(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [groupId, ready, noQuote])

  async function print(): Promise<void> {
    setBusy(true)
    setProblem(null)
    try {
      await openShippingDocument(`/documents/shipping-label/${encodeURIComponent(groupId)}`)
    } catch (err: unknown) {
      setProblem(
        err instanceof ApiError && err.errorCode === NO_SHIPMENT_CODE
          ? vi
            ? 'Nhóm này chưa có vận đơn. Bấm "Tạo vận đơn & in nhãn" trước.'
            : 'This group has no shipment yet. Create it first.'
          : formatApiError(err),
      )
    } finally {
      setBusy(false)
    }
  }

  async function createAndPrint(): Promise<void> {
    const chosen = quotes?.find((q) => keyOf(q) === choice)
    if (!noQuote && !chosen) return
    setBusy(true)
    setProblem(null)
    try {
      const created = await startShipment(
        groupId,
        undefined,
        chosen ? { carrierCode: chosen.carrierCode, serviceCode: chosen.serviceCode } : undefined,
      )
      setShipment(created)
      setJustCreated(true)
      onShipped?.()
      if (created.carrierBookingError) {
        // Vận đơn đã tạo nhưng hãng chưa nhận — nhãn chưa có mã hãng, Điều phối đặt lại ở trang Vận chuyển.
        setProblem(
          vi
            ? `Đã tạo vận đơn ${created.shipmentCode} nhưng hãng báo lỗi: ${created.carrierBookingError}. Chưa in nhãn: Điều phối bấm "Tạo lại ở hãng" ở trang Vận chuyển (tab Chờ hãng lấy).`
            : `Shipment ${created.shipmentCode} created but the carrier rejected it: ${created.carrierBookingError}. The coordinator will rebook it.`,
        )
        return
      }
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

  const hintText = ready
    ? vi
      ? 'Mã vận đơn có trên mã vạch và QR của từng nhãn kiện.'
      : 'Find the tracking code on the barcode and QR of each parcel label.'
    : marketplacePickup
      ? vi
        ? 'Đơn Tiki: shipper Tiki tới lấy, không chọn hãng.'
        : 'Tiki order: Tiki picks it up, no carrier to choose.'
      : express
        ? vi
          ? 'Nhóm hỏa tốc: tự giao qua Ahamove.'
          : 'Express group: goes by Ahamove.'
        : vi
          ? 'Hãng chọn sẵn theo tùy chọn vận chuyển, đổi được trước khi tạo.'
          : 'Carrier is preselected from the shipping settings; change it if needed.'

  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{vi ? 'Nhãn vận đơn' : 'Shipping label'}</p>
          <p className="text-xs text-ink-muted">{hintText}</p>
        </div>
        {ready ? (
          <div className="flex flex-wrap gap-2">
            {carrierLabel ? (
              <Button variant="secondary" disabled={busy} onClick={() => void printCarrier()}>
                {vi ? 'Nhãn hãng' : 'Carrier label'}
              </Button>
            ) : null}
            <Button icon={<Printer />} loading={busy} onClick={() => void print()}>
              {vi ? 'In vận đơn' : 'Print label'}
            </Button>
          </div>
        ) : null}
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
          <p className="text-xs">
            {justCreated
              ? vi
                ? 'Đã báo Điều phối để bàn giao cho hãng. Dán nhãn lên từng kiện rồi để ở khu chờ giao.'
                : 'The coordinator has been notified. Stick the labels and leave the parcels at the handover area.'
              : vi
                ? 'Điều phối lo bàn giao cho hãng ở trang Vận chuyển.'
                : 'The coordinator hands it to the carrier on the Shipping page.'}
          </p>
        </div>
      ) : null}

      {!ready ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {noQuote ? null : quotes === null ? (
            <p className="text-sm text-ink-muted">{vi ? 'Đang lấy báo giá…' : 'Getting quotes…'}</p>
          ) : quotes.length === 0 ? (
            <p className="text-sm text-ink-muted">{vi ? 'Không có hãng nào báo giá.' : 'No carrier quoted.'}</p>
          ) : (
            <div className="min-w-[16rem] flex-1">
              <Select
                aria-label={vi ? 'Hãng vận chuyển' : 'Carrier'}
                value={choice}
                onChange={setChoice}
                options={quotes.map((q) => ({
                  value: keyOf(q),
                  // Giá nằm trong nhãn để thấy cả khi menu đóng.
                  label: q.unavailableReason
                    ? `${q.carrierName} · ${q.serviceName}`
                    : `${q.carrierName} · ${q.serviceName} — ${formatCurrency(q.totalCostVnd)}, ${String(q.etaMinDays)}–${String(q.etaMaxDays)} ${vi ? 'ngày' : 'd'}`,
                  hint: q.unavailableReason ? quoteUnavailableText(q.unavailableReason, vi) : undefined,
                  disabled: Boolean(q.unavailableReason),
                }))}
              />
            </div>
          )}
          <Button
            icon={<Truck />}
            loading={busy}
            disabled={!noQuote && !choice}
            onClick={() => void createAndPrint()}
          >
            {vi ? 'Tạo vận đơn & in nhãn' : 'Create shipment & print'}
          </Button>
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
