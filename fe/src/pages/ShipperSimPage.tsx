import { useEffect, useState, type FormEvent } from 'react'
import { ScanLine } from 'lucide-react'
import { findShipmentByCarrierCode, listCarrierStatuses, simulateCarrierStatus } from '../api/shipments.api'
import { useBarcodeCamera } from '../components/proof/use-barcode-camera'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { formatApiError } from '../lib/api'
import { isEmbedMode, requestAppScan } from '../lib/embed-session'
import { shipperActions, type ShipperAction } from '../lib/shipper-sim'
import type { Shipment } from '../types/shipments'

/**
 * Shipper hãng giả lập (GHN staging không có shipper thật): điện thoại quét nhãn vận đơn đã dán trên
 * kiện rồi bấm Đã lấy / Đang giao / Giao thành công… BE dựng đúng payload webhook GHN cho riêng kiện đó.
 * Chỉ chạy khi BE bật CARRIER_MANUAL_STATUS_ENABLED — không gửi gì cho GHN.
 */
export function ShipperSimPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [code, setCode] = useState('')
  const [manual, setManual] = useState('')
  const [shipment, setShipment] = useState<Shipment | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    void listCarrierStatuses()
      .then((rows) => setEnabled(rows.length > 0))
      .catch(() => setEnabled(false))
  }, [])

  function lookup(raw: string): void {
    const value = raw.trim()
    if (!value || busy) return
    navigator.vibrate?.(60)
    setBusy(true)
    setProblem(null)
    setDone(null)
    void findShipmentByCarrierCode(value)
      .then((found) => {
        setShipment(found)
        setCode(value.toUpperCase())
      })
      .catch((err: unknown) => {
        setShipment(null)
        setProblem(formatApiError(err))
      })
      .finally(() => setBusy(false))
  }
  const inApp = isEmbedMode()

  function scanWithApp(): void {
    void requestAppScan('Quét nhãn vận đơn trên kiện').then((value) => {
      if (value) lookup(value)
    })
  }

  const parcels = shipment?.carrierParcels ?? []
  const parcel = parcels.find((p) => p.carrierOrderCode?.toUpperCase() === code)
  const actions = parcel ? shipperActions(parcel.carrierStatus ?? 'ready_to_pick') : []

  function act(action: ShipperAction): void {
    if (!shipment || !parcel?.carrierOrderCode) return
    setBusy(true)
    setProblem(null)
    void simulateCarrierStatus(shipment.id, action.status, {
      orderCode: parcel.carrierOrderCode,
      reasonCode: action.reasonCode,
      reason: action.reasonCode ? action.label : undefined,
    })
      .then((next) => {
        setShipment(next)
        setDone(`${parcel.carrierOrderCode ?? ''}: ${action.label}`)
      })
      .catch((err: unknown) => setProblem(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  function submitManual(event: FormEvent) {
    event.preventDefault()
    lookup(manual)
    setManual('')
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-3 bg-surface p-4">
      <PageHeader
        eyebrow="OptiPack · Shipper giả lập"
        title="Quét nhãn vận đơn"
        description="Đóng vai shipper của hãng: quét mã trên nhãn đã dán lên kiện rồi báo lấy hàng, giao hàng. Chỉ đổi trạng thái trong OptiPack, không gửi gì cho hãng."
      />
      {enabled === false ? (
        <Alert tone="warning" title="Môi trường này tắt mô phỏng">
          Bật CARRIER_MANUAL_STATUS_ENABLED=true ở BE thì trang này mới đổi được trạng thái. Môi trường thật dùng webhook của hãng.
        </Alert>
      ) : null}

      {inApp ? (
        <Button size="lg" icon={<ScanLine />} disabled={busy} onClick={scanWithApp}>
          Quét nhãn bằng camera
        </Button>
      ) : (
        <WebScanCamera onCode={lookup} />
      )}

      <form className="flex gap-2" onSubmit={submitManual}>
        <Input
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder="Gõ mã vận đơn trên nhãn"
          aria-label="Mã vận đơn của hãng"
          wrapperClassName="flex-1"
        />
        <Button type="submit" variant="secondary" disabled={!manual.trim() || busy}>
          Tìm
        </Button>
      </form>

      {problem ? <Alert tone="danger">{problem}</Alert> : null}
      {done ? (
        <p role="status" className="rounded-md border-2 border-success bg-success-soft px-3 py-2.5 text-base font-semibold text-success">
          Đã báo: {done}
        </p>
      ) : null}

      {shipment && parcel ? (
        <section className="space-y-3 rounded-lg border border-line bg-surface-alt p-3" aria-label="Kiện vừa quét">
          <div>
            <p className="font-mono text-lg font-bold text-ink">{parcel.carrierOrderCode}</p>
            <p className="text-sm text-ink-muted">
              {shipment.carrierName ?? 'Hãng'} · Kiện {String(parcel.parcelNo)}/{String(parcels.length)} · {shipment.shipmentCode}
            </p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-ink-muted">Người nhận</dt>
            <dd className="text-ink">{parcel.recipientName ?? '—'}</dd>
            <dt className="text-ink-muted">Địa chỉ</dt>
            <dd className="text-ink">{shipment.recipientAddress ?? '—'}</dd>
            <dt className="text-ink-muted">Trạng thái hãng</dt>
            <dd className="font-semibold text-ink">{parcel.carrierStatusLabel ?? parcel.carrierStatus ?? 'Chờ lấy hàng'}</dd>
          </dl>
          {actions.length > 0 ? (
            <div className="grid gap-2">
              {actions.map((action) => (
                <Button
                  key={`${action.status}-${action.reasonCode ?? ''}`}
                  size="lg"
                  variant={action.tone === 'primary' ? 'primary' : 'secondary'}
                  disabled={busy || enabled === false}
                  onClick={() => act(action)}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-muted">Kiện này đã xong phần của shipper. Quét kiện khác.</p>
          )}
        </section>
      ) : null}
    </main>
  )
}

/** Ngoài app: camera của trình duyệt (Chrome Android, cần https). Trong app dùng camera gốc của app. */
function WebScanCamera({ onCode }: { onCode: (code: string) => void }) {
  const { videoRef, camera } = useBarcodeCamera(onCode)
  return (
    <div className="relative overflow-hidden rounded-lg bg-black">
      <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full object-cover" />
      {camera === 'on' ? (
        <div aria-hidden className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-md border-2 border-white/80" />
      ) : (
        <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">
          {camera === 'starting'
            ? 'Đang mở camera…'
            : camera === 'blocked'
              ? 'Trình duyệt chặn camera (cần https hoặc localhost). Gõ mã vận đơn bên dưới.'
              : 'Máy này chưa đọc được mã vạch qua camera (Chrome trên Windows chưa hỗ trợ). Dùng app OptiPack hoặc Chrome trên điện thoại Android, hoặc gõ mã in dưới mã vạch trên nhãn.'}
        </p>
      )}
    </div>
  )
}
