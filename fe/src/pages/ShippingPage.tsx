import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Truck,
  CheckCircle2,
  ChevronDown,
  Printer,
  Download,
  MapPin,
  Check,
  X,
  Loader2,
  RefreshCw,
  Clock3,
  AlertTriangle,
  Folder,
  XCircle,
} from 'lucide-react'
import { MarketplaceLabelButtons } from '../components/marketplace/MarketplaceFulfillmentBlock'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { UserRole } from '../types/auth'
import { listOrderGroups } from '../api/order-groups.api'
import { listReturns } from '../api/returns.api'
import { RETURN_STATUS_LABELS } from '../types/returns'
import { getPackingPlan } from '../api/packing-plan.api'
import {
  bookCarrierShipment,
  cancelCarrierShipment,
  deliverShipment,
  failShipment,
  getCarrierLabel,
  listCarrierStatuses,
  listFailureReasonCodes,
  listShipmentEvents,
  listShipments,
  listShippers,
  receiveReturnedShipment,
  retryShipment,
  scanOverdueShipments,
  scheduleShipmentPickup,
  simulateCarrierStatus,
  startShipment,
  syncCarrierShipment,
  updateShipmentLocation,
  createShipmentBatch,
  getShipmentByGroup,
  type ShipmentShipper,
} from '../api/shipments.api'
import {
  createShippingCarrier,
  getShippingRecipients,
  getShippingSettings,
  listShippingCarriers,
  openShippingDocument,
  quotePackagingOptions,
  quoteShippingGroup,
  updateShippingCarrier,
  updateShippingSettings,
  type ShippingCarrier,
  type ShippingServiceQuote,
} from '../api/shipping.api'
import { formatApiError, getApiErrorCode } from '../lib/api'
import { Badge } from '../components/ui/Badge'
import { shipmentStatusTone } from '../lib/stage-colors'
import { useLocalQueuePagination } from '../hooks/useLocalQueuePagination'
import { QueuePaginationBar } from '../components/ui/QueuePaginationBar'
import type { OrderGroup } from '../types/order-groups'
import type { PackingPlan } from '../types/packing-plan'
import { planWeightKg, planWeights } from '../types/packing-plan'
import type {
  DeliveryFailureReason,
  FailureReasonOption,
  Shipment,
  ShipmentEvent,
  ShipmentStatus,
} from '../types/shipments'
import { isShipmentDeliveryOverdue, SHIPMENT_STATUS_LABELS } from '../types/shipments'
import { formatCurrency, formatDateTime } from '../utils/format'
import { displayRef } from '../utils/displayRef'
import { formatKg, formatKgNumber } from '../utils/units'
import { sessionUserId } from '../lib/session-user'
import { uploadProofPhotos } from '../api/proof-photos.api'
import { ProofPhotoPicker } from '../components/proof/ProofPhotoPicker'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { carrierBookingProblems, hasUnbookedParcels, humanCarrierError } from '../lib/carrier-display'

type QueueTab = 'packed' | ShipmentStatus
type ModalMode = 'start' | 'deliver' | 'fail' | 'retry' | null

/** Hộp thoại kết quả sau mỗi thao tác: nhân viên thấy rõ thành công hay không rồi bấm Đóng. */
type ResultDialog = {
  tone: 'success' | 'warning' | 'error'
  title: string
  message: string
}

type QueueRow =
  | { key: string; kind: 'packed'; group: OrderGroup }
  | { key: string; kind: 'shipment'; shipment: Shipment }

const TABS: { id: QueueTab; vi: string; en: string }[] = [
  { id: 'packed', vi: 'Chờ giao', en: 'Ready to ship' },
  { id: 'awaiting_pickup', vi: 'Chờ hãng lấy', en: 'Awaiting pickup' },
  { id: 'in_transit', vi: 'Trung chuyển', en: 'In transit' },
  { id: 'out_for_delivery', vi: 'Đang giao', en: 'Out for delivery' },
  { id: 'delivery_failed', vi: 'Giao thất bại', en: 'Failed' },
  { id: 'returning_to_warehouse', vi: 'Đang hoàn về', en: 'Returning' },
  { id: 'delivered', vi: 'Đã giao', en: 'Delivered' },
  { id: 'returned_to_warehouse', vi: 'Đã về kho', en: 'Back at WH' },
  { id: 'cancelled', vi: 'Đã huỷ', en: 'Cancelled' },
]

/** Sự kiện vận đơn (BE `ShipmentEventType`) → câu cho người đọc, không hiện mã máy. */
const SHIPMENT_EVENT_LABELS: Record<string, { vi: string; en: string }> = {
  start_delivery: { vi: 'Bắt đầu giao', en: 'Delivery started' },
  delivered: { vi: 'Giao thành công', en: 'Delivered' },
  delivery_failed: { vi: 'Giao thất bại', en: 'Delivery failed' },
  retry: { vi: 'Giao lại', en: 'Retry delivery' },
  auto_return: { vi: 'Tự chuyển hoàn về kho', en: 'Auto return' },
  return_received: { vi: 'Kho đã nhận hàng hoàn', en: 'Return received' },
  legacy_backfill: { vi: 'Tạo bù vận đơn cũ', en: 'Restored legacy shipment' },
  legacy_return: { vi: 'Hoàn hàng (luồng cũ)', en: 'Legacy return' },
  carrier_booked: { vi: 'Đã tạo vận đơn ở hãng', en: 'Booked with carrier' },
  carrier_status: { vi: 'Hãng cập nhật trạng thái', en: 'Carrier status update' },
  carrier_cancelled: { vi: 'Đã huỷ ở hãng', en: 'Cancelled at carrier' },
  carrier_incident: { vi: 'Hãng báo sự cố', en: 'Carrier incident' },
}

function eventLabel(eventType: string, vi: boolean): string {
  const known = SHIPMENT_EVENT_LABELS[eventType]
  if (!known) return vi ? 'Cập nhật vận đơn' : 'Shipment update'
  return vi ? known.vi : known.en
}

function statusLabel(status: string, vi: boolean): string {
  const known = SHIPMENT_STATUS_LABELS[status]
  if (!known) return status
  return vi ? known.vi : known.en
}

function BarcodeLineIcon({ className = 'text-slate-700 dark:text-slate-300' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[2.5px] shrink-0 ${className}`} aria-hidden="true">
      <span className="h-4 w-[2.5px] rounded-xs bg-current" />
      <span className="h-4 w-[1.5px] rounded-xs bg-current" />
      <span className="h-4 w-[3px] rounded-xs bg-current" />
      <span className="h-4 w-[1.5px] rounded-xs bg-current" />
    </span>
  )
}

function StylusSignatureGraphic() {
  return (
    <div className="relative flex items-center justify-center py-0.5">
      <svg
        width="135"
        height="36"
        viewBox="0 0 150 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="text-[var(--ls-cta)] drop-shadow-[0_0_8px_color-mix(in_srgb,var(--ls-cta)_45%,transparent)]"
      >
        <path
          d="M12 28L42 12L105 18L138 24L105 30L42 36L12 28Z"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M42 12L68 24L42 36"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity="0.8"
        />
        <path d="M68 24H122" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="100" cy="24" r="2.5" fill="currentColor" />
        <path d="M122 24L138 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M26 18L26 34" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.6" />
      </svg>
    </div>
  )
}

type ExpressClock = { label: string; tone: 'ok' | 'soon' | 'late' }

function formatRemain(ms: number, vi: boolean): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  if (minutes < 60) return vi ? `${String(minutes)} phút` : `${String(minutes)} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (rest === 0) return vi ? `${String(hours)} giờ` : `${String(hours)}h`
  return vi ? `${String(hours)} giờ ${String(rest)} phút` : `${String(hours)}h ${String(rest)}m`
}

/** Đếm ngược hạn giao. Còn ≤ 15 phút thì vàng, quá hạn thì đỏ. */
function deliveryCountdown(iso: string | null, nowMs: number, vi: boolean): ExpressClock | null {
  if (!iso) return null
  const remainMs = new Date(iso).getTime() - nowMs
  if (!Number.isFinite(remainMs)) return null
  const late = remainMs <= 0
  const soon = !late && remainMs <= 15 * 60 * 1000
  const amount = formatRemain(Math.abs(remainMs), vi)
  const label = late
    ? vi
      ? `Quá hạn giao ${amount}`
      : `${amount} past delivery`
    : vi
      ? `Còn ${amount} để giao`
      : `${amount} left to deliver`
  return { label, tone: late ? 'late' : soon ? 'soon' : 'ok' }
}

function expressChipClass(tone: ExpressClock['tone'] | 'idle'): string {
  if (tone === 'late') return 'border-rose-300 bg-rose-50 text-rose-700'
  if (tone === 'soon') return 'border-amber-300 bg-amber-50 text-amber-800'
  if (tone === 'ok') return 'border-orange-200 bg-orange-50 text-orange-800'
  return 'border-orange-200 bg-orange-50 text-orange-800'
}

/** Nhãn SLA còn lại / quá hạn cạnh mã kiện (chỉ khi có dueAt). */
function deliverySlaBadge(
  dueAt: string | null,
  overdue: boolean,
  vi: boolean,
): { label: string; tone: 'ok' | 'soon' | 'overdue' } | null {
  if (!dueAt) return null
  if (overdue) {
    return { label: vi ? 'Quá hạn giao' : 'Overdue', tone: 'overdue' }
  }
  const ms = Date.parse(dueAt) - Date.now()
  if (!Number.isFinite(ms) || ms < 0) {
    return { label: vi ? 'Quá hạn giao' : 'Overdue', tone: 'overdue' }
  }
  const hours = Math.ceil(ms / 3_600_000)
  if (hours <= 4) {
    return {
      label: vi ? `Còn ~${String(hours)}h` : `~${String(hours)}h left`,
      tone: 'soon',
    }
  }
  const days = Math.ceil(hours / 24)
  if (hours >= 24) {
    return {
      label: vi ? `Còn ~${String(days)} ngày` : `~${String(days)}d left`,
      tone: 'ok',
    }
  }
  return {
    label: vi ? `Còn ~${String(hours)}h` : `~${String(hours)}h left`,
    tone: 'ok',
  }
}

function KbdHint({
  children,
  onPrimary = false,
}: {
  children: string
  onPrimary?: boolean
}) {
  return (
    <kbd
      className={
        onPrimary
          ? 'hidden sm:inline-flex shrink-0 items-center rounded-md border border-white/35 bg-white/20 px-2 py-0.5 font-mono text-[11px] font-bold tracking-wide text-white shadow-2xs'
          : 'hidden sm:inline-flex shrink-0 items-center rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 shadow-2xs dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
      }
    >
      {children}
    </kbd>
  )
}

const weightCellClass =
  'rounded-xl border border-slate-200/60 bg-slate-50/80 p-3 sm:p-3.5 dark:border-[var(--ls-card-border)] dark:bg-[var(--ls-panel)]'
const weightLabelClass = 'text-[10px] font-bold tracking-wider text-slate-500 uppercase dark:text-[var(--ls-muted)]'
const weightValueClass =
  'mt-1.5 font-mono text-2xl leading-none tracking-tight tabular-nums text-slate-900 dark:text-[var(--ls-ink)]'
const weightUnitClass = 'ml-1 text-sm font-bold text-slate-500 dark:text-[var(--ls-muted)]'
const weightNoteClass = 'mt-1 text-[11px] text-slate-500 dark:text-[var(--ls-muted)]'

function boxWeightKg(plan: PackingPlan | null): number {
  return planWeightKg(plan)
}

/** Điểm đến: địa chỉ đã sửa gửi hãng, nếu không có thì địa chỉ người nhận trên đơn. */
function rowDestination(row: QueueRow, vi: boolean): string {
  if (row.kind === 'packed') return vi ? 'Chưa tạo vận đơn' : 'No shipment yet'
  const { toLocation, recipientAddress, carrierName, carrierCode } = row.shipment
  const edited = [toLocation?.street, toLocation?.wardName, toLocation?.provinceName]
    .filter(Boolean)
    .join(', ')
  if (edited) return edited
  if (recipientAddress) return recipientAddress
  if (carrierName || carrierCode) return carrierName ?? carrierCode ?? '—'
  return vi ? 'Shop tự giao' : 'Own fleet'
}

function rowGroupId(row: QueueRow): string {
  return row.kind === 'packed' ? row.group.id : row.shipment.orderGroupId
}

export function ShippingPage() {
  const { locale } = usePortal()
  const { session } = useAuth()
  const vi = locale === 'vi'
  const isAdmin = session?.role === UserRole.ADMIN
  // Khớp @Roles của GET /documents/packing-slip — Điều phối không có quyền.
  const canPrintPackingSlip =
    session?.role === UserRole.ADMIN ||
    session?.role === UserRole.STORE_OWNER ||
    session?.role === UserRole.WAREHOUSE_STAFF ||
    session?.role === UserRole.PACKAGING_STAFF
  const [searchParams, setSearchParams] = useSearchParams()

  const [tab, setTab] = useState<QueueTab>('packed')
  const [carrierDropdownOpen, setCarrierDropdownOpen] = useState(false)
  const [scanInput, setScanInput] = useState('')
  const scanInputRef = useRef<HTMLInputElement>(null)
  const [filterQuery, setFilterQuery] = useState('')

  const [packedGroups, setPackedGroups] = useState<OrderGroup[]>([])
  const [shipments, setShipments] = useState<Shipment[]>([])
  const [reasonCodes, setReasonCodes] = useState<FailureReasonOption[]>([])
  const [loading, setLoading] = useState(true)
  const [actionBusy, setActionBusy] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [toastTone, setToastTone] = useState<'success' | 'neutral' | 'error'>('neutral')
  const [loadError, setLoadError] = useState<string | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [eventsOf, setEventsOf] = useState<{ shipmentId: string; items: ShipmentEvent[] } | null>(null)
  const [packRecByGroupId, setPackRecByGroupId] = useState<
    Record<string, PackingPlan | null>
  >({})

  const [modalMode, setModalMode] = useState<ModalMode>(null)
  const [failReason, setFailReason] = useState<string>('customer_unreachable')
  const [actionNote, setActionNote] = useState('')
  const [resultDialog, setResultDialog] = useState<ResultDialog | null>(null)
  /** (13/11/2026) Ảnh bằng chứng khi giao thành công / thất bại (chưa tải lên). */
  const [proofFiles, setProofFiles] = useState<File[]>([])
  // AOFP-315 — quét nhãn kiện trước khi "Giao thành công" (shop tự giao).
  const [labelCode, setLabelCode] = useState('')
  const [labelBroken, setLabelBroken] = useState(false)
  const [labelSkipReason, setLabelSkipReason] = useState('')
  const [returnsByGroup, setReturnsByGroup] = useState<
    Record<string, { rmaCode: string; status: string }[]>
  >({})
  const [carriers, setCarriers] = useState<ShippingCarrier[]>([])
  const [carrierChoice, setCarrierChoice] = useState('own')
  const [serviceCode, setServiceCode] = useState('')
  const [fetchedQuotes, setQuotes] = useState<ShippingServiceQuote[]>([])
  const [fetchedQuoteError, setQuoteError] = useState<string | null>(null)
  const [quoteTick, setQuoteTick] = useState(0)
  const [addrStreet, setAddrStreet] = useState('')
  const [addrWard, setAddrWard] = useState('')
  const [addrProvince, setAddrProvince] = useState('')
  const [addrPhone, setAddrPhone] = useState('')
  const [recipientHint, setRecipientHint] = useState<{
    isDemo: boolean
    demoSeq: number | null
    errorMessage: string | null
  } | null>(null)
  const locationOverrideRef = useRef<Record<string, string>>({})
  const addrEditedRef = useRef(false)
  const [shippers, setShippers] = useState<ShipmentShipper[]>([])
  const [shipperId, setShipperId] = useState('')
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [ghnStatuses, setGhnStatuses] = useState<{ status: string; label: string }[]>([])
  const [simulateStatus, setSimulateStatus] = useState('')
  // AOFP-325 — banner sửa địa chỉ đang mở cho vận đơn nào; hộp xác nhận huỷ ở hãng.
  const [fixingShipmentId, setFixingShipmentId] = useState<string | null>(null)
  const [confirmCarrierCancel, setConfirmCarrierCancel] = useState(false)
  const [batchIds, setBatchIds] = useState<string[]>([])
  const [compareText, setCompareText] = useState<string | null>(null)
  const [shipStrategy, setShipStrategy] = useState<'cheapest' | 'fastest' | 'fixed'>('cheapest')
  const [senderName, setSenderName] = useState('')
  const [senderPhone, setSenderPhone] = useState('')
  const [senderAddress, setSenderAddress] = useState('')
  const [pickupAt, setPickupAt] = useState('')
  const [sampleCode, setSampleCode] = useState('')
  const [sampleName, setSampleName] = useState('')

  const showToast = (
    msg: string,
    tone: 'success' | 'neutral' | 'error' = 'neutral',
  ) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    setToastTone(tone)
    setToastMessage(msg)
    toastTimerRef.current = window.setTimeout(
      () => setToastMessage(null),
      tone === 'success' ? 5000 : 3500,
    )
  }

  // Chuỗi .then (không async/await): setState chỉ nằm trong callback, effect tải lần đầu không render dây chuyền.
  const loadData = useCallback(
    (): Promise<void> =>
      Promise.all([
        listOrderGroups({ fulfillment_status: 'packed' }),
        listShipments({ page: 1, limit: 100 }),
        listFailureReasonCodes(),
        listReturns({ limit: 100 }).catch(() => ({
          items: [],
          total: 0,
          page: 1,
          limit: 100,
        })),
      ])
        .then(([groups, shipmentPage, reasons, returnPage]) => {
          setPackedGroups(groups)
          setShipments(shipmentPage.items)
          setReasonCodes(reasons)
          const grouped: Record<string, { rmaCode: string; status: string }[]> = {}
          for (const slip of returnPage.items) {
            const bucket = grouped[slip.orderGroupId] ?? []
            bucket.push({ rmaCode: slip.rmaCode, status: slip.status })
            grouped[slip.orderGroupId] = bucket
          }
          setReturnsByGroup(grouped)
        })
        .catch((err: unknown) => {
          setLoadError(formatApiError(err))
        })
        .finally(() => {
          setLoading(false)
        }),
    [],
  )

  const reload = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    await loadData()
  }, [loadData])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    scanInputRef.current?.focus()
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void listShippingCarriers()
        .then(setCarriers)
        .catch(() => setCarriers([]))
      void listCarrierStatuses()
        .then((rows) => {
          setGhnStatuses(rows)
          setSimulateStatus((current) => current || rows[0]?.status || '')
        })
        .catch(() => setGhnStatuses([]))
      void getShippingSettings()
        .then((settings) => {
          setShipStrategy(settings.strategy)
          setSenderName(settings.sender?.name ?? '')
          setSenderPhone(settings.sender?.phone ?? '')
          setSenderAddress(settings.sender?.address ?? '')
        })
        .catch(() => undefined)
      void listShippers()
        .then(setShippers)
        .catch(() => setShippers([]))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  const counts = useMemo(() => {
    const byStatus: Record<string, number> = { packed: packedGroups.length }
    for (const shipment of shipments) {
      byStatus[shipment.status] = (byStatus[shipment.status] ?? 0) + 1
    }
    return byStatus
  }, [packedGroups, shipments])

  const rows = useMemo<QueueRow[]>(() => {
    if (tab === 'packed') {
      return packedGroups.map((group) => ({
        key: `packed:${group.id}`,
        kind: 'packed' as const,
        group,
      }))
    }
    return shipments
      .filter((shipment) => shipment.status === tab)
      .map((shipment) => ({
        key: `shp:${shipment.id}`,
        kind: 'shipment' as const,
        shipment,
      }))
  }, [tab, packedGroups, shipments])

  const visibleRows = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((row) => {
      if (row.kind === 'packed') {
        return row.group.id.toLowerCase().includes(q) || row.group.groupCode?.toLowerCase().includes(q)
      }
      return (
        row.shipment.shipmentCode.toLowerCase().includes(q) ||
        row.shipment.trackingCode?.toLowerCase().includes(q) ||
        row.shipment.orderGroupCode?.toLowerCase().includes(q) ||
        row.shipment.orderGroupId.toLowerCase().includes(q)
      )
    })
  }, [rows, filterQuery])

  const queuePaging = useLocalQueuePagination(visibleRows)

  const selected = useMemo(
    () => visibleRows.find((row) => row.key === selectedKey) ?? visibleRows[0] ?? null,
    [visibleRows, selectedKey],
  )

  const packedGroupId = selected?.kind === 'packed' ? selected.group.id : null
  const selectedGroup =
    selected?.kind === 'packed'
      ? selected.group
      : selected
        ? (packedGroups.find((group) => group.id === selected.shipment.orderGroupId) ??
          null)
        : null
  const namesDiffer = Boolean(selectedGroup?.recipientNamesDiffer)
  const expressSelf =
    selected?.kind === 'packed' && selected.group.requiresSelfDelivery === true
  // Tiki dropship: shipper Tiki tự tới lấy — không chọn hãng, không báo giá, không hẹn lấy (BE trả 409 SHP_MARKETPLACE_PICKUP).
  const marketplacePickup = selectedGroup?.platform === 'tiki'
  const noQuote = expressSelf || marketplacePickup
  const quotes = noQuote ? [] : fetchedQuotes
  const quoteError = noQuote ? null : fetchedQuoteError

  // Đổi nhóm / hãng → xoá địa chỉ cũ ngay lúc render (không đợi effect, tránh render thừa).
  const addrKey = `${packedGroupId ?? ''}|${carrierChoice}|${String(noQuote)}`
  const [addrKeySeen, setAddrKeySeen] = useState(addrKey)
  if (addrKeySeen !== addrKey) {
    setAddrKeySeen(addrKey)
    setAddrStreet('')
    setAddrWard('')
    setAddrProvince('')
    setAddrPhone('')
    setRecipientHint(null)
  }

  useEffect(() => {
    addrEditedRef.current = false
    locationOverrideRef.current = {}
    if (!packedGroupId || expressSelf || marketplacePickup || carrierChoice === 'own') return
    let cancelled = false
    void getShippingRecipients(packedGroupId)
      .then((res) => {
        if (cancelled || addrEditedRef.current) return
        const ok = res.recipients.find((row) => !row.errorCode)
        const bad = res.recipients.find((row) => row.errorCode)
        const shown = ok ?? bad
        if (!shown) return
        setRecipientHint({
          isDemo: shown.isDemo,
          demoSeq: shown.demoSeq,
          errorMessage: shown.errorCode ? shown.errorMessage : null,
        })
        if (!ok) return
        const street = ok.street ?? ''
        const ward = ok.wardName ?? ''
        const province = ok.provinceName ?? ''
        const phone = ok.phone ?? ''
        setAddrStreet(street)
        setAddrWard(ward)
        setAddrProvince(province)
        setAddrPhone(phone)
        locationOverrideRef.current = {
          ...(street ? { street } : {}),
          ...(ward ? { ward_name: ward } : {}),
          ...(province ? { province_name: province } : {}),
          ...(phone ? { phone } : {}),
        }
        setQuoteTick((tick) => tick + 1)
      })
      .catch(() => {
        if (!cancelled) setRecipientHint(null)
      })
    return () => {
      cancelled = true
    }
  }, [packedGroupId, carrierChoice, expressSelf, marketplacePickup])

  useEffect(() => {
    if (noQuote) return
    if (carrierChoice === 'own' || !packedGroupId) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      const override = locationOverrideRef.current
      const location = {
        ...(override.street ? { street: override.street } : {}),
        ...(override.ward_name ? { ward_name: override.ward_name } : {}),
        ...(override.province_name ? { province_name: override.province_name } : {}),
        ...(override.phone ? { phone: override.phone } : {}),
      }
      void quoteShippingGroup(packedGroupId, location)
        .then((quote) => {
          if (cancelled) return
          const rows = quote.quotes.filter((row) => row.carrierCode === carrierChoice)
          setQuotes(rows)
          setQuoteError(null)
          const recommended = rows.find(
            (row) =>
              row.serviceCode === quote.recommended?.serviceCode && !row.unavailableReason,
          )
          const first = rows.find((row) => !row.unavailableReason)
          setServiceCode(recommended?.serviceCode ?? first?.serviceCode ?? '')
        })
        .catch((err: unknown) => {
          if (cancelled) return
          setQuotes([])
          setQuoteError(formatApiError(err))
        })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // Địa chỉ chỉ gửi khi đổi hãng, đổi nhóm, điền sẵn xong, hoặc bấm "Cập nhật báo giá".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carrierChoice, packedGroupId, quoteTick, expressSelf, marketplacePickup])

  const urlGroupId = searchParams.get('groupId')
  const [urlGroupApplied, setUrlGroupApplied] = useState<string | null>(null)
  if (urlGroupId && urlGroupApplied !== urlGroupId && packedGroups.some((group) => group.id === urlGroupId)) {
    setUrlGroupApplied(urlGroupId)
    setTab('packed')
    setSelectedKey(`packed:${urlGroupId}`)
  }

  useEffect(() => {
    const ids = [...new Set(visibleRows.map(rowGroupId))]
    const missing = ids.filter((id) => !(id in packRecByGroupId))
    if (missing.length === 0) return
    let cancelled = false
    void (async () => {
      const results = await Promise.all(
        missing.map(async (id) => {
          try {
            return [id, await getPackingPlan(id)] as const
          } catch {
            return [id, null] as const
          }
        }),
      )
      if (cancelled) return
      setPackRecByGroupId((prev) => {
        const next = { ...prev }
        for (const [id, rec] of results) next[id] = rec
        return next
      })
    })()
    return () => {
      cancelled = true
    }
  }, [visibleRows, packRecByGroupId])

  useEffect(() => {
    if (!selected || selected.kind !== 'shipment') return
    const shipmentId = selected.shipment.id
    let cancelled = false
    void (async () => {
      try {
        const nextEvents = await listShipmentEvents(shipmentId)
        if (!cancelled) setEventsOf({ shipmentId, items: nextEvents })
      } catch {
        if (!cancelled) setEventsOf({ shipmentId, items: [] })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selected])

  const events =
    selected?.kind === 'shipment' && eventsOf?.shipmentId === selected.shipment.id ? eventsOf.items : []

  const packRec = selected ? (packRecByGroupId[rowGroupId(selected)] ?? null) : null

  const sessionTotalWeight = useMemo(() => formatKg(boxWeightKg(packRec)), [packRec])
  const sessionWeights = useMemo(() => planWeights(packRec), [packRec])

  const handleScanSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    const query = scanInput.trim()
    if (!query) return
    setFilterQuery(query)
    const upper = query.toUpperCase()
    const packedHit = packedGroups.find((group) => group.id.toUpperCase().includes(upper) || group.groupCode?.toUpperCase() === upper)
    if (packedHit) {
      setTab('packed')
      setSelectedKey(`packed:${packedHit.id}`)
      showToast(vi ? `Đã tìm nhóm ${displayRef(packedHit.groupCode)}` : `Found group ${displayRef(packedHit.groupCode)}`)
      setScanInput('')
      return
    }
    const shipmentHit = shipments.find(
      (shipment) =>
        shipment.shipmentCode.toUpperCase() === upper ||
        shipment.shipmentCode.toUpperCase().includes(upper) ||
        shipment.trackingCode?.toUpperCase().includes(upper) ||
        shipment.orderGroupCode?.toUpperCase() === upper ||
        shipment.orderGroupId.toUpperCase().includes(upper),
    )
    if (shipmentHit) {
      setTab(shipmentHit.status as QueueTab)
      setSelectedKey(`shp:${shipmentHit.id}`)
      showToast(
        vi
          ? `Đã tìm vận đơn ${shipmentHit.shipmentCode}`
          : `Found shipment ${shipmentHit.shipmentCode}`,
      )
    } else {
      showToast(vi ? 'Không thấy mã này trong hàng đợi đã tải.' : 'Code not in the loaded queue.')
    }
    setScanInput('')
  }

  const handleExportManifest = () => {
    const lines = [
      ['kind', 'shipment_code', 'order_group_id', 'status', 'attempts'].join(','),
      ...visibleRows.map((row) => {
        if (row.kind === 'packed') {
          return ['packed', '', row.group.id, row.group.fulfillmentStatus, ''].join(',')
        }
        return [
          'shipment',
          row.shipment.shipmentCode,
          row.shipment.orderGroupId,
          row.shipment.status,
          `${String(row.shipment.attemptCount)}/${String(row.shipment.maxAttempts)}`,
        ].join(',')
      }),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `shipping-queue-${tab}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showToast(vi ? 'Đã tải CSV hàng đợi hiện tại.' : 'Downloaded current queue as CSV.')
  }

  const handlePrintHandover = () => {
    window.print()
  }

  const primaryAction = useMemo((): ModalMode => {
    if (!selected) return null
    if (selected.kind === 'packed') return 'start'
    if (selected.shipment.carrierManaged) return null
    const assigned = selected.shipment.shipperId
    if (assigned && !isAdmin && assigned !== sessionUserId(session?.accessToken)) return null
    if (selected.shipment.status === 'out_for_delivery') return 'deliver'
    if (selected.shipment.status === 'delivery_failed') return 'retry'
    return null
  }, [selected, isAdmin, session?.accessToken])

  const resetLabelScan = () => {
    setLabelCode('')
    setLabelBroken(false)
    setLabelSkipReason('')
  }

  const closeModal = () => {
    setModalMode(null)
    setProofFiles([])
    resetLabelScan()
  }

  /** Vận đơn shop tự giao (không qua hãng): BE bắt ảnh khi giao thành công. */
  const proofRequired =
    modalMode === 'deliver' && selected?.kind === 'shipment' && !selected.shipment.carrierCode

  /** Giao lại trước `nextAttemptNotBefore` → BE bắt `override_reason` (≥ 3 ký tự). */
  const retryTooEarly = useMemo(() => {
    if (modalMode !== 'retry' || selected?.kind !== 'shipment') return false
    const notBefore = selected.shipment.nextAttemptNotBefore
    if (!notBefore) return false
    const t = new Date(notBefore).getTime()
    return Number.isFinite(t) && t > nowMs
  }, [modalMode, selected, nowMs])

  const failNoteMissing =
    modalMode === 'fail' && failReason === 'other' && !actionNote.trim()
  const retryOverrideMissing =
    modalMode === 'retry' && retryTooEarly && actionNote.trim().length < 3
  /** AOFP-315 — cùng điều kiện với ảnh: BE bắt scanned_code hoặc scan_skipped_reason (≥ 5 ký tự). */
  const labelScanMissing =
    proofRequired &&
    (labelBroken ? labelSkipReason.trim().length < 5 : !labelCode.trim())
  const modalConfirmBlocked =
    (proofRequired && proofFiles.length === 0) ||
    labelScanMissing ||
    failNoteMissing ||
    retryOverrideMissing

  const runAction = async () => {
    if (!selected || !modalMode) return
    if (failNoteMissing) {
      showToast(
        vi
          ? 'Chọn «Lý do khác» thì bắt buộc ghi chú.'
          : 'A note is required when the reason is “Other”.',
        'error',
      )
      return
    }
    if (retryOverrideMissing) {
      showToast(
        vi
          ? 'Giao lại sớm hơn lịch phải ghi lý do (tối thiểu 3 ký tự).'
          : 'Early retry needs a reason (at least 3 characters).',
        'error',
      )
      return
    }
    if (proofRequired && proofFiles.length === 0) {
      showToast(
        vi
          ? 'Vận đơn shop tự giao cần ít nhất 1 ảnh giao hàng.'
          : 'Self-delivered shipments need at least one delivery photo.',
        'error',
      )
      return
    }
    setActionBusy(true)
    try {
      if (modalMode === 'start' && selected.kind === 'packed') {
        const chosen = expressSelf || marketplacePickup
          ? undefined
          : carriers.find((carrier) => carrier.code === carrierChoice)
        const created = await startShipment(selected.group.id, actionNote, {
          ...(expressSelf
            ? { shipperId }
            : chosen
              ? {
                  carrierCode: chosen.code,
                  serviceCode,
                  toLocation: {
                    ...(addrStreet.trim() ? { street: addrStreet.trim() } : {}),
                    ...(addrWard.trim() ? { ward_name: addrWard.trim() } : {}),
                    ...(addrProvince.trim() ? { province_name: addrProvince.trim() } : {}),
                    ...(addrPhone.trim() ? { phone: addrPhone.trim() } : {}),
                  },
                }
              : {}),
        })
        showToast(
          vi
            ? `Đã tạo vận đơn ${created.shipmentCode}`
            : `Started shipment ${created.shipmentCode}`,
        )
        const nextTab = TABS.some((item) => item.id === created.status)
          ? (created.status as QueueTab)
          : 'out_for_delivery'
        setTab(nextTab)
        setSelectedKey(`shp:${created.id}`)
        setSearchParams({}, { replace: true })
      } else if (selected.kind === 'shipment') {
        const id = selected.shipment.id
        const version = selected.shipment.version
        const photoUrls = await uploadProofPhotos(proofFiles)
        if (modalMode === 'deliver') {
          const next = await deliverShipment(
            id,
            version,
            actionNote,
            photoUrls,
            labelBroken ? { scanSkippedReason: labelSkipReason } : { scannedCode: labelCode },
          )
          focusShipment(next)
          setResultDialog({
            tone: 'success',
            title: vi ? 'Giao hàng thành công' : 'Delivered successfully',
            message: vi
              ? `Vận đơn ${next.shipmentCode} đã được ghi nhận là giao thành công.`
              : `Shipment ${next.shipmentCode} was recorded as delivered.`,
          })
        } else if (modalMode === 'fail') {
          const next = await failShipment(
            id,
            version,
            failReason as DeliveryFailureReason,
            actionNote,
            undefined,
            photoUrls,
          )
          focusShipment(next)
          const returning = next.status === 'returning_to_warehouse'
          setResultDialog({
            tone: 'warning',
            title: vi ? 'Giao hàng thất bại' : 'Delivery failed',
            message: vi
              ? `Vận đơn ${next.shipmentCode} đã ghi nhận giao thất bại. ${
                  returning
                    ? 'Kiện được chuyển về kho.'
                    : 'Có thể giao lại ở tab "Giao thất bại".'
                }`
              : `Shipment ${next.shipmentCode} was recorded as failed. ${
                  returning
                    ? 'The parcel is returning to the warehouse.'
                    : 'You can retry it from the Failed tab.'
                }`,
          })
        } else if (modalMode === 'retry') {
          const next = await retryShipment(
            id,
            version,
            actionNote,
            retryTooEarly ? actionNote.trim() : undefined,
          )
          focusShipment(next)
          setResultDialog({
            tone: 'success',
            title: vi ? 'Đã mở lượt giao lại' : 'Retry started',
            message: vi
              ? `Vận đơn ${next.shipmentCode} đang giao lại.`
              : `Shipment ${next.shipmentCode} is out for delivery again.`,
          })
        }
      }
      setModalMode(null)
      setActionNote('')
      setProofFiles([])
      resetLabelScan()
      await reload()
    } catch (err: unknown) {
      const reason =
        getApiErrorCode(err) === 'SHP_MARKETPLACE_PICKUP'
          ? vi
            ? 'Đơn Tiki do shipper Tiki tự tới lấy — không chọn hãng hay hẹn lấy hàng.'
            : 'Tiki orders are picked up by Tiki — no carrier or pickup scheduling.'
          : getApiErrorCode(err) === 'SHP_PROOF_PHOTO_REQUIRED'
            ? vi
              ? 'Vận đơn shop tự giao cần ít nhất 1 ảnh giao hàng.'
              : 'Self-delivered shipments need at least one delivery photo.'
            : formatApiError(err)
      const actionTitle: Record<string, { vi: string; en: string }> = {
        deliver: { vi: 'Chưa ghi nhận được giao thành công', en: 'Could not mark as delivered' },
        fail: { vi: 'Chưa ghi nhận được giao thất bại', en: 'Could not record the failure' },
        retry: { vi: 'Chưa mở được lượt giao lại', en: 'Could not start the retry' },
        start: { vi: 'Chưa tạo được vận đơn', en: 'Could not create the shipment' },
      }
      const titles = actionTitle[modalMode ?? 'start'] ?? actionTitle.start
      setResultDialog({
        tone: 'error',
        title: vi ? titles.vi : titles.en,
        message: reason,
      })
      // Đóng form xác nhận để hộp thoại kết quả không bị che.
      setModalMode(null)
    } finally {
      setActionBusy(false)
    }
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault()
        handleExportManifest()
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        handlePrintHandover()
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && primaryAction) {
        e.preventDefault()
        setModalMode(primaryAction)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [primaryAction, visibleRows, tab, vi])

  const attemptText =
    selected?.kind === 'shipment'
      ? `${String(selected.shipment.attemptCount)} / ${String(selected.shipment.maxAttempts)}`
      : '0 / 2'
  const lastReason =
    selected?.kind === 'shipment'
      ? reasonCodes.find((r) => r.code === selected.shipment.lastFailureReason)?.label ??
        selected.shipment.lastFailureReason
      : null

  const selectedDueOverdue =
    selected?.kind === 'shipment'
      ? isShipmentDeliveryOverdue(selected.shipment)
      : false
  const selectedDueAt =
    selected?.kind === 'shipment' ? selected.shipment.dueAt : null
  const selectedReturns = selected
    ? returnsByGroup[rowGroupId(selected)] ?? []
    : []
  const slaBadge = deliverySlaBadge(selectedDueAt, selectedDueOverdue, vi)

  const panelCode =
    selected?.kind === 'shipment'
      ? displayRef(selected.shipment.trackingCode || selected.shipment.shipmentCode)
      : selected
        ? displayRef(selected.group.groupCode)
        : '—'

  const selectedCarrierName =
    selected?.kind === 'shipment'
      ? (selected.shipment.carrierName ?? selected.shipment.carrierCode ?? null)
      : null
  const deliveryNote =
    selected?.kind !== 'shipment'
      ? vi
        ? 'Chưa tạo vận đơn'
        : 'No shipment yet'
      : selectedCarrierName
        ? vi
          ? `Giao qua ${selectedCarrierName} — không lưu chữ ký tài xế`
          : `Delivered by ${selectedCarrierName} — no driver signature stored`
        : vi
          ? 'Shop tự giao — không có chữ ký tài xế 3PL'
          : 'Own fleet — no 3PL driver signature'

  const chosenCarrier = marketplacePickup
    ? null
    : (carriers.find((carrier) => carrier.code === carrierChoice) ?? null)
  const chosenQuote = quotes.find((row) => row.serviceCode === serviceCode) ?? null
  const actorId = sessionUserId(session?.accessToken)
  const shipperLocked =
    selected?.kind === 'shipment' &&
    Boolean(selected.shipment.shipperId) &&
    !isAdmin &&
    selected.shipment.shipperId !== actorId
  const startBlocked = expressSelf
    ? shipperId.trim() === ''
    : chosenCarrier !== null && (!chosenQuote || Boolean(chosenQuote.unavailableReason))
  const batchableCount = batchIds.filter((id) => {
    const group = packedGroups.find((item) => item.id === id)
    return Boolean(group) && group?.requiresSelfDelivery !== true && group?.platform !== 'tiki'
  }).length
  const carrierManaged = selected?.kind === 'shipment' && selected.shipment.carrierManaged === true
  const documentGroupId =
    selected?.kind === 'packed'
      ? selected.group.id
      : selected?.kind === 'shipment'
        ? selected.shipment.orderGroupId
        : null

  /** Ô địa chỉ gửi hãng — dùng ở bước chọn hãng và ở banner sửa địa chỉ (AOFP-325). */
  const addressFields = () => (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        value={addrProvince}
                        onChange={(e) => {
                          addrEditedRef.current = true
                          locationOverrideRef.current = {
                            ...locationOverrideRef.current,
                            province_name: e.target.value,
                          }
                          setAddrProvince(e.target.value)
                        }}
                        placeholder={vi ? 'Tỉnh / thành (nếu địa chỉ bị che)' : 'Province if masked'}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-transparent"
                      />
                      <input
                        value={addrWard}
                        onChange={(e) => {
                          addrEditedRef.current = true
                          locationOverrideRef.current = {
                            ...locationOverrideRef.current,
                            ward_name: e.target.value,
                          }
                          setAddrWard(e.target.value)
                        }}
                        placeholder={vi ? 'Phường' : 'Ward'}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-transparent"
                      />
                      <input
                        value={addrStreet}
                        onChange={(e) => {
                          addrEditedRef.current = true
                          locationOverrideRef.current = {
                            ...locationOverrideRef.current,
                            street: e.target.value,
                          }
                          setAddrStreet(e.target.value)
                        }}
                        placeholder={vi ? 'Số nhà, đường' : 'Street'}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-transparent"
                      />
                      <input
                        value={addrPhone}
                        onChange={(e) => {
                          addrEditedRef.current = true
                          locationOverrideRef.current = {
                            ...locationOverrideRef.current,
                            phone: e.target.value,
                          }
                          setAddrPhone(e.target.value)
                        }}
                        placeholder={vi ? 'SĐT 10–11 số, bắt đầu bằng 0' : 'Phone starting with 0'}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-transparent"
                      />
                    </div>
  )

  const locationBody = () => ({
    ...(addrStreet.trim() ? { street: addrStreet.trim() } : {}),
    ...(addrWard.trim() ? { ward_name: addrWard.trim() } : {}),
    ...(addrProvince.trim() ? { province_name: addrProvince.trim() } : {}),
    ...(addrPhone.trim() ? { phone: addrPhone.trim() } : {}),
  })

  const focusShipment = (next: Shipment) => {
    const groupCode = next.orderGroupCode ?? packedGroups.find((row) => row.id === next.orderGroupId)?.groupCode
    const nextTab = TABS.some((item) => item.id === next.status)
      ? (next.status as QueueTab)
      : tab
    // Ghi trạng thái mới vào danh sách ngay: chưa có thì tab mới không thấy dòng này và tự chọn dòng đầu.
    setShipments((list) =>
      list.some((item) => item.id === next.id)
        ? list.map((item) => item.id === next.id ? { ...next, orderGroupCode: groupCode ?? item.orderGroupCode } : item)
        : [{ ...next, orderGroupCode: groupCode }, ...list],
    )
    setTab(nextTab)
    setSelectedKey(`shp:${next.id}`)
  }

  const currentLocation = () => locationBody()

  const runBatch = async () => {
    const ids = batchIds.filter((id) => {
      const group = packedGroups.find((item) => item.id === id)
      return Boolean(group) && group?.requiresSelfDelivery !== true && group?.platform !== 'tiki'
    })
    if (!chosenCarrier || !serviceCode || ids.length === 0) return
    setActionBusy(true)
    try {
      const location = currentLocation()
      const result = await createShipmentBatch({
        order_group_ids: ids,
        carrier_code: chosenCarrier.code,
        service_code: serviceCode,
        note: actionNote.trim() || undefined,
        pickup_at: pickupAt ? new Date(pickupAt).toISOString() : undefined,
        to_location: Object.keys(location).length > 0 ? location : undefined,
      })
      setBatchIds([])
      await reload()
      showToast(
        vi
          ? `Đã tạo chuyến ${result.tripCode || ''}.`
          : `Created trip ${result.tripCode || ''}.`,
      )
    } catch (err: unknown) {
      showToast(
        getApiErrorCode(err) === 'SHP_MARKETPLACE_PICKUP'
          ? vi
            ? 'Đơn Tiki do shipper Tiki tự tới lấy — không chọn hãng hay hẹn lấy hàng.'
            : 'Tiki orders are picked up by Tiki — no carrier or pickup scheduling.'
          : formatApiError(err),
      )
    } finally {
      setActionBusy(false)
    }
  }

  const runCompare = async () => {
    if (!packedGroupId || !chosenCarrier || !serviceCode) return
    setActionBusy(true)
    try {
      const view = await quotePackagingOptions(
        packedGroupId,
        chosenCarrier.code,
        serviceCode,
        currentLocation(),
      )
      setCompareText(
        [
          ...view.lines,
          `Tổng đang dùng ${view.totalCurrentVnd}đ · tốt nhất ${view.totalBestVnd}đ · chênh ${view.totalSavingVnd}đ`,
        ].join('\n'),
      )
    } catch (err: unknown) {
      setCompareText(null)
      showToast(
        getApiErrorCode(err) === 'SHP_MARKETPLACE_PICKUP'
          ? vi
            ? 'Đơn Tiki do shipper Tiki tự tới lấy — không chọn hãng hay hẹn lấy hàng.'
            : 'Tiki orders are picked up by Tiki — no carrier or pickup scheduling.'
          : formatApiError(err),
      )
    } finally {
      setActionBusy(false)
    }
  }

  const savePickup = async () => {
    if (selected?.kind !== 'shipment' || !pickupAt) return
    setActionBusy(true)
    try {
      const next = await scheduleShipmentPickup(
        selected.shipment.id,
        new Date(pickupAt).toISOString(),
      )
      focusShipment(next)
      await reload()
      showToast(vi ? 'Đã lưu lịch lấy hàng.' : 'Pickup time saved.')
    } catch (err: unknown) {
      showToast(
        getApiErrorCode(err) === 'SHP_MARKETPLACE_PICKUP'
          ? vi
            ? 'Đơn Tiki do shipper Tiki tự tới lấy — không chọn hãng hay hẹn lấy hàng.'
            : 'Tiki orders are picked up by Tiki — no carrier or pickup scheduling.'
          : formatApiError(err),
      )
    } finally {
      setActionBusy(false)
    }
  }

  const lookupGroup = async () => {
    const groupId = packedGroupId ?? (selected?.kind === 'shipment' ? selected.shipment.orderGroupId : null)
    if (!groupId) return
    setActionBusy(true)
    try {
      const found = await getShipmentByGroup(groupId)
      if (!found) {
        showToast(vi ? 'Nhóm chưa có vận đơn.' : 'This group has no shipment.')
        return
      }
      focusShipment(found)
    } catch (err: unknown) {
      showToast(
        getApiErrorCode(err) === 'SHP_MARKETPLACE_PICKUP'
          ? vi
            ? 'Đơn Tiki do shipper Tiki tự tới lấy — không chọn hãng hay hẹn lấy hàng.'
            : 'Tiki orders are picked up by Tiki — no carrier or pickup scheduling.'
          : formatApiError(err),
      )
    } finally {
      setActionBusy(false)
    }
  }

  const receiveAtWarehouse = async () => {
    if (selected?.kind !== 'shipment') return
    setActionBusy(true)
    try {
      const next = await receiveReturnedShipment(
        selected.shipment.id,
        selected.shipment.version,
        actionNote.trim() || undefined,
      )
      focusShipment(next)
      await reload()
      showToast(vi ? 'Kho đã nhận hàng hoàn.' : 'Warehouse received the return.')
    } catch (err: unknown) {
      showToast(
        getApiErrorCode(err) === 'SHP_MARKETPLACE_PICKUP'
          ? vi
            ? 'Đơn Tiki do shipper Tiki tự tới lấy — không chọn hãng hay hẹn lấy hàng.'
            : 'Tiki orders are picked up by Tiki — no carrier or pickup scheduling.'
          : formatApiError(err),
      )
    } finally {
      setActionBusy(false)
    }
  }

  const runCarrier = async (
    action: 'book' | 'sync' | 'cancel' | 'simulate' | 'label' | 'location',
  ) => {
    if (selected?.kind !== 'shipment') return
    setActionBusy(true)
    try {
      const id = selected.shipment.id
      if (action === 'label') {
        const label = await getCarrierLabel(id)
        if (label.url) window.open(label.url, '_blank', 'noopener')
        showToast(vi ? 'Đã mở nhãn hãng.' : 'Opened carrier label.')
      } else if (action === 'location') {
        const next = await updateShipmentLocation(id, locationBody())
        setFixingShipmentId(null)
        focusShipment(next)
        showToast(vi ? 'Đã gửi lại địa chỉ cho hãng.' : 'Address sent to the carrier.')
      } else if (action === 'book') {
        const next = await bookCarrierShipment(id)
        focusShipment(next)
        showToast(vi ? 'Đã đặt lại vận đơn ở hãng.' : 'Rebooked with the carrier.')
      } else if (action === 'sync') {
        const next = await syncCarrierShipment(id)
        focusShipment(next)
        showToast(vi ? 'Đã đồng bộ trạng thái hãng.' : 'Synced carrier status.')
      } else if (action === 'cancel') {
        const next = await cancelCarrierShipment(id, actionNote)
        focusShipment(next)
        showToast(vi ? 'Đã huỷ vận đơn ở hãng.' : 'Cancelled the carrier shipment.')
      } else if (simulateStatus) {
        const next = await simulateCarrierStatus(id, simulateStatus)
        focusShipment(next)
        showToast(vi ? 'Đã mô phỏng trạng thái GHN trên OptiPack.' : 'Simulated a GHN status in OptiPack.')
      }
      await reload()
    } catch (err: unknown) {
      showToast(
        getApiErrorCode(err) === 'SHP_MARKETPLACE_PICKUP'
          ? vi
            ? 'Đơn Tiki do shipper Tiki tự tới lấy — không chọn hãng hay hẹn lấy hàng.'
            : 'Tiki orders are picked up by Tiki — no carrier or pickup scheduling.'
          : formatApiError(err),
      )
    } finally {
      setActionBusy(false)
    }
  }

  // Thanh "Lượt giao" = số lần đã giao / số lần tối đa (trước đây luôn 100% khi chọn kiện).
  const progressPct =
    selected?.kind === 'shipment' && selected.shipment.maxAttempts > 0
      ? Math.min(100, (selected.shipment.attemptCount / selected.shipment.maxAttempts) * 100)
      : 0

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Vận chuyển' : 'Shipping' },
        ]}
      />

      <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden">
        <div className="min-w-0 shrink-0 portal-gutter pt-6 pb-3">
        <div className="mx-auto flex min-w-0 max-w-7xl flex-col gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex shrink-0 items-center gap-2">
              <h1 className="shrink-0 text-xl font-semibold tracking-tight text-[var(--ls-ink)]">
                {vi ? 'Giao hàng' : 'Shipping'}
              </h1>
              <button
                type="button"
                onClick={() => void reload()}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-[var(--ls-ink)]"
                aria-label={vi ? 'Tải lại' : 'Refresh'}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            <nav
              className="ship-status-bar ship-status-bar--seg min-w-0 flex-1 overflow-x-auto pr-2 [scrollbar-width:none]"
              aria-label={vi ? 'Lọc theo trạng thái' : 'Filter by status'}
              onWheel={(event) => {
                const nav = event.currentTarget
                if (nav.scrollWidth <= nav.clientWidth) return
                if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
                nav.scrollLeft += event.deltaY
              }}
              onPointerDown={(event) => {
                if (event.button !== 0) return
                const nav = event.currentTarget
                if (nav.scrollWidth <= nav.clientWidth) return
                const startX = event.clientX
                const startScroll = nav.scrollLeft
                let dragged = false
                const move = (ev: PointerEvent) => {
                  const dx = ev.clientX - startX
                  if (Math.abs(dx) > 3) dragged = true
                  nav.scrollLeft = startScroll - dx
                }
                const up = () => {
                  window.removeEventListener('pointermove', move)
                  window.removeEventListener('pointerup', up)
                  if (!dragged) return
                  const swallow = (ev: Event) => {
                    ev.preventDefault()
                    ev.stopPropagation()
                    nav.removeEventListener('click', swallow, true)
                  }
                  nav.addEventListener('click', swallow, true)
                }
                window.addEventListener('pointermove', move)
                window.addEventListener('pointerup', up)
              }}
            >
            {TABS.map((item) => {
              const count = counts[item.id] ?? 0
              return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id)
                  setSelectedKey(null)
                }}
                aria-current={tab === item.id ? 'true' : undefined}
                className={count === 0 ? 'px-2 py-1 text-xs' : undefined}
              >
                {vi ? item.vi : item.en}
                <span>{String(count)}</span>
              </button>
              )
            })}
            </nav>
          </div>

          <form onSubmit={handleScanSubmit} className="relative">
            <div className="flex h-11 w-full items-center rounded-lg border border-slate-300 bg-white px-4 transition-colors focus-within:border-[var(--app-teal-dark,#152d35)] focus-within:ring-2 focus-within:ring-[var(--app-teal-dark,#152d35)]/20 dark:border-slate-600 dark:bg-[var(--ls-panel)]">
              <BarcodeLineIcon className="text-slate-700 dark:text-slate-300" />
              <input
                ref={scanInputRef}
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder={
                  vi
                    ? 'Quét hoặc nhập SHP-… / mã nhóm kiện …'
                    : 'Scan or enter SHP-… / group id …'
                }
                className="ml-3 min-w-0 flex-1 bg-transparent font-mono text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-hidden dark:text-[var(--ls-ink)] dark:placeholder:text-[var(--ls-muted)]"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </form>
        </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto portal-gutter pt-1 pb-6">
        <div className="mx-auto max-w-7xl space-y-4">
          {toastMessage && (
            <div
              role="status"
              aria-live="polite"
              className={`fixed right-4 top-20 z-[60] flex w-[min(26rem,calc(100vw-2rem))] items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-semibold shadow-xl sm:text-sm ${
                toastTone === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
                  : toastTone === 'error'
                    ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
                    : 'owner-panel text-[var(--ls-ink)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${
                    toastTone === 'success'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : toastTone === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-[var(--ls-cta)]'
                  }`}
                />
                <span>{toastMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                className="rounded p-1 opacity-70 hover:opacity-100 cursor-pointer"
                aria-label="Dismiss toast"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {loadError && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              {loadError}
            </div>
          )}

          <div className="ship-bench grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="ship-bench-main space-y-3 lg:col-span-8">
                {marketplacePickup ? (
                  <div className="max-w-md space-y-2 rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-950 dark:border-teal-900 dark:bg-teal-950/30 dark:text-teal-100">
                    <p className="font-semibold">
                      {vi ? 'Đơn Tiki dropship — shipper Tiki tự tới lấy hàng' : 'Tiki dropship — a Tiki courier picks up'}
                    </p>
                    <p>
                      {vi
                        ? 'Không chọn hãng, không báo giá, không hẹn lấy hàng. Bấm tạo vận đơn để ghi nhận, rồi in nhãn Tiki dán ngoài kiện.'
                        : 'No carrier choice, quote or pickup scheduling. Create the shipment to record it, then print the Tiki label.'}
                    </p>
                    {selectedGroup?.orders.map((order) => (
                      <div key={order.id} className="space-y-1">
                        <p className="font-mono text-[11px]">{order.platformOrderId}</p>
                        <MarketplaceLabelButtons orderId={order.id} vi={vi} compact />
                      </div>
                    ))}
                  </div>
                ) : expressSelf ? (
                  <div className="max-w-sm space-y-2 rounded-xl border border-orange-200 bg-orange-50 p-3 dark:border-orange-900 dark:bg-orange-950/30">
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      {vi ? 'Shipper tự giao' : 'Self-delivery shipper'}
                    </label>
                    {shippers.length === 0 ? (
                      <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                        {vi
                          ? 'Chưa có Shipping Coordinator nào đang làm'
                          : 'No Shipping Coordinator is on duty'}
                      </p>
                    ) : (
                      <select
                        value={shipperId}
                        onChange={(event) => setShipperId(event.target.value)}
                        className="h-12 w-full rounded-xl border border-black/10 bg-white px-3 text-sm font-semibold dark:border-[var(--ls-card-border)] dark:bg-[var(--ls-panel)]"
                      >
                        <option value="">{vi ? 'Chọn shipper' : 'Choose a shipper'}</option>
                        {shippers.map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.name}
                            {person.phone ? ` · ${person.phone}` : ''}
                          </option>
                        ))}
                      </select>
                    )}
                    <p className="text-[11px] text-orange-900 dark:text-orange-100">
                      {vi
                        ? 'Đơn hỏa tốc do shop tự giao — không chọn hãng, không gộp chuyến.'
                        : 'Express orders are delivered by the shop — no carrier, no shared trip.'}
                    </p>
                  </div>
                ) : (
                <>
                <div className="max-w-xs">
                  <div className="flex min-w-0 flex-col">
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      {vi ? 'Hình thức giao hàng' : 'Delivery model'}
                    </label>
                    <div className="relative flex-1">
                      <button
                        type="button"
                        onClick={() => setCarrierDropdownOpen((o) => !o)}
                        className="flex h-12 w-full cursor-pointer items-center justify-between rounded-xl border border-black/[0.08] bg-white px-3.5 text-left text-sm font-semibold text-[var(--ls-ink)] shadow-sm shadow-black/5 transition-colors hover:border-slate-400 dark:border-[var(--ls-card-border)] dark:bg-[var(--ls-panel)] dark:shadow-none dark:hover:border-[var(--ls-cta)]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5 pr-2">
                          <Truck className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
                          <span className="truncate">
                            {chosenCarrier?.name ?? (vi ? 'Giao của shop' : 'Shop fleet')}
                          </span>
                          <span className="hidden sm:inline shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {chosenCarrier ? chosenCarrier.code : 'SOF'}
                          </span>
                        </div>
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      </button>

                      {carrierDropdownOpen && (
                        <div className="absolute left-0 top-full mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl z-30 dark:border-slate-800 dark:bg-surface-1">
                          <button
                            type="button"
                            onClick={() => {
                              setCarrierChoice('own')
                              setQuotes([])
                              setServiceCode('')
                              setCarrierDropdownOpen(false)
                            }}
                            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-bold text-[var(--ls-ink)] transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <span>
                              {vi ? 'Giao của shop' : 'Shop fleet'}
                            </span>
                            {carrierChoice === 'own' ? (
                              <Check className="h-3.5 w-3.5 text-[var(--ls-cta)]" />
                            ) : null}
                          </button>
                          {carriers.map((carrier) => (
                            <button
                              key={carrier.code}
                              type="button"
                              onClick={() => {
                                setCarrierChoice(carrier.code)
                                setQuotes([])
                                setServiceCode('')
                                setCarrierDropdownOpen(false)
                              }}
                              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold text-[var(--ls-ink)] transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <span>
                                {carrier.name}
                                {carrier.isSample ? (vi ? ' · cước mẫu' : ' · sample rate') : ''}
                              </span>
                              {carrierChoice === carrier.code ? (
                                <Check className="h-3.5 w-3.5 text-[var(--ls-cta)]" />
                              ) : null}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {chosenCarrier && selected?.kind === 'packed' ? (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-[var(--ls-card-border)] dark:bg-[var(--ls-panel)]">
                    {addressFields()}
                    {recipientHint?.errorMessage ? (
                      <p className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-800">
                        {recipientHint.errorMessage}
                      </p>
                    ) : null}
                    {recipientHint?.isDemo ? (
                      <p className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                        {vi ? 'Địa chỉ mô phỏng' : 'Demo address'}
                        {recipientHint.demoSeq !== null
                          ? ` #${String(recipientHint.demoSeq)}`
                          : ''}
                      </p>
                    ) : null}
                    <p className="text-[11px] text-amber-800 dark:text-amber-200">
                      {vi
                        ? 'Địa chỉ sửa tay áp dụng cho mọi kiện của vận đơn này.'
                        : 'This address override applies to every parcel on this shipment.'}
                    </p>
                    {namesDiffer ? (
                      <p className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1.5 text-[11px] font-medium text-teal-900 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-100">
                        {vi
                          ? `Nhóm gộp nhiều người nhận — địa chỉ sửa áp dụng mọi kiện. Vận đơn có kiện của ${String(selectedGroup?.recipientNames.length ?? 0)} người nhận — mỗi kiện một mã hãng riêng.`
                          : `Merged group has multiple recipients — this address override applies to every parcel. This shipment has parcels for ${String(selectedGroup?.recipientNames.length ?? 0)} recipients — each parcel has its own carrier code.`}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setQuoteTick((n) => n + 1)}
                      className="text-xs font-semibold text-[var(--ls-cta)]"
                    >
                      {vi ? 'Cập nhật báo giá' : 'Refresh quote'}
                    </button>
                    {quoteError ? (
                      <p className="text-xs text-red-600">{quoteError}</p>
                    ) : null}
                    <div className="space-y-2">
                      {quotes.map((quote) => (
                        <button
                          key={`${quote.carrierCode}-${quote.serviceCode}`}
                          type="button"
                          disabled={Boolean(quote.unavailableReason)}
                          onClick={() => setServiceCode(quote.serviceCode)}
                          className={`w-full rounded-lg border px-3 py-2 text-left text-xs ${
                            quote.unavailableReason
                              ? 'cursor-not-allowed border-slate-200 opacity-60'
                              : serviceCode === quote.serviceCode
                                ? 'border-[var(--ls-cta)]'
                                : 'border-slate-200'
                          }`}
                        >
                          <span className="font-semibold">
                            {quote.serviceName} · {formatCurrency(quote.totalCostVnd)}
                          </span>
                          <span className="mt-1 block text-[var(--ls-muted)]">
                            {quote.etaMinDays}–{quote.etaMaxDays} {vi ? 'ngày' : 'days'}
                            {quote.isSample ? (vi ? ' · cước mẫu' : ' · sample') : ''}
                            {quote.isLive ? (vi ? ' · giá hãng' : ' · live') : ''}
                          </span>
                          {quote.unavailableReason ? (
                            <span className="mt-1 block text-red-600">{quote.unavailableReason}</span>
                          ) : null}
                          {quote.assumptions.length > 0 ? (
                            <span className="mt-1 block text-amber-700">
                              {quote.assumptions.join(' · ')}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                </>
                )}

                <details className="rounded-xl border border-black/[0.08] bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-transparent">
                    <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-100">
                      {vi ? 'Cài đặt hãng và chiến lược' : 'Carrier and strategy settings'}
                    </summary>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-slate-500">{vi ? 'Chiến lược' : 'Strategy'}</span>
                        <select
                          value={shipStrategy}
                          onChange={(event) =>
                            setShipStrategy(event.target.value as 'cheapest' | 'fastest' | 'fixed')
                          }
                          className="h-9 rounded-lg border border-slate-200 px-2 dark:border-slate-700 dark:bg-surface-2"
                        >
                          <option value="cheapest">{vi ? 'Rẻ nhất' : 'Cheapest'}</option>
                          <option value="fastest">{vi ? 'Nhanh nhất' : 'Fastest'}</option>
                          <option value="fixed">{vi ? 'Cố định' : 'Fixed'}</option>
                        </select>
                      </label>
                      {isAdmin ? (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => {
                            setActionBusy(true)
                            void updateShippingSettings({ strategy: shipStrategy })
                              .then((next) => {
                                setShipStrategy(next.strategy)
                                showToast(vi ? 'Đã lưu chiến lược.' : 'Strategy saved.')
                              })
                              .catch((err: unknown) => showToast(formatApiError(err)))
                              .finally(() => setActionBusy(false))
                          }}
                          className="h-9 rounded-lg bg-slate-900 px-3 font-semibold text-white dark:bg-white dark:text-slate-900"
                        >
                          {vi ? 'Lưu chiến lược' : 'Save strategy'}
                        </button>
                      ) : null}
                      <div className="w-full space-y-1 border-t border-slate-200 pt-3 text-xs dark:border-slate-700">
                        <p className="font-semibold text-slate-700 dark:text-slate-200">
                          {vi ? 'Người gửi trên nhãn' : 'Sender on label'}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300">
                          {vi ? 'Tên' : 'Name'}: {senderName || '—'}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300">
                          {vi ? 'SĐT' : 'Phone'}: {senderPhone || '—'}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300">
                          {vi ? 'Địa chỉ' : 'Address'}: {senderAddress || '—'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {vi
                            ? 'Sửa người gửi ở Cài đặt đóng gói & AI (chủ shop / Admin).'
                            : 'Edit sender on Packaging Rules (Store Owner / Admin).'}
                        </p>
                      </div>
                      {isAdmin && chosenCarrier && chosenCarrier.kind !== 'live' ? (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => {
                            setActionBusy(true)
                            void updateShippingCarrier(chosenCarrier.id, { is_active: false })
                              .then(() => listShippingCarriers())
                              .then((rows) => {
                                setCarriers(rows)
                                setCarrierChoice('own')
                                showToast(vi ? 'Đã tắt hãng.' : 'Carrier deactivated.')
                              })
                              .catch((err: unknown) => showToast(formatApiError(err)))
                              .finally(() => setActionBusy(false))
                          }}
                          className="h-9 rounded-lg border border-slate-300 px-3 font-semibold dark:border-slate-600"
                        >
                          {vi ? 'Tắt hãng đang chọn' : 'Deactivate selected carrier'}
                        </button>
                      ) : null}
                    </div>
                    {isAdmin ? (
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <input
                          value={sampleCode}
                          onChange={(event) => setSampleCode(event.target.value.toUpperCase())}
                          placeholder="SAMPLE-CODE"
                          className="h-9 w-36 rounded-lg border border-slate-200 px-2 font-mono dark:border-slate-700 dark:bg-surface-2"
                        />
                        <input
                          value={sampleName}
                          onChange={(event) => setSampleName(event.target.value)}
                          placeholder={vi ? 'Tên hãng' : 'Carrier name'}
                          className="h-9 w-40 rounded-lg border border-slate-200 px-2 dark:border-slate-700 dark:bg-surface-2"
                        />
                        <button
                          type="button"
                          disabled={actionBusy || sampleCode.trim().length < 2 || sampleName.trim().length < 2}
                          onClick={() => {
                            setActionBusy(true)
                            void createShippingCarrier({
                              code: sampleCode.trim(),
                              name: sampleName.trim(),
                              is_sample: true,
                              services: [
                                {
                                  code: 'STANDARD',
                                  name: 'Standard',
                                  eta_min_days: 2,
                                  eta_max_days: 4,
                                  bands: [{ up_to_g: 1000, price_vnd: 20000 }],
                                },
                              ],
                            })
                              .then(() => listShippingCarriers())
                              .then((rows) => {
                                setCarriers(rows)
                                setSampleCode('')
                                setSampleName('')
                                showToast(vi ? 'Đã thêm hãng mẫu.' : 'Sample carrier added.')
                              })
                              .catch((err: unknown) => showToast(formatApiError(err)))
                              .finally(() => setActionBusy(false))
                          }}
                          className="h-9 rounded-lg border border-slate-300 px-3 font-semibold dark:border-slate-600"
                        >
                          {vi ? 'Thêm hãng mẫu' : 'Add sample carrier'}
                        </button>
                      </div>
                    ) : null}
                    {compareText ? (
                      <pre className="mt-2 whitespace-pre-wrap text-[11px] text-slate-600 dark:text-slate-300">
                        {compareText}
                      </pre>
                    ) : null}
                </details>

                <div className="flex items-baseline justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                    {vi ? 'Hàng đợi' : 'Queue'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {vi ? 'Kiện đang chọn: ' : 'Selected: '}
                    <span className="font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {sessionTotalWeight}
                    </span>
                  </p>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50 text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:bg-surface-2/50 dark:text-slate-400">
                        <th className="px-3.5 py-3">{vi ? 'MÃ VẬN ĐƠN' : 'WAYBILL'}</th>
                        <th className="px-3.5 py-3">{vi ? 'MÃ NHÓM KIỆN' : 'GROUP ID'}</th>
                        <th className="px-3.5 py-3">{vi ? 'TRỌNG LƯỢNG' : 'WEIGHT'}</th>
                        <th className="px-3.5 py-3">{vi ? 'ĐIỂM ĐẾN' : 'DESTINATION'}</th>
                        <th className="px-3.5 py-3 text-right sm:text-left">
                          {vi ? 'TRẠNG THÁI' : 'STATUS'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                      {loading ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-500">
                            <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                            {vi ? 'Đang tải hàng đợi…' : 'Loading queue…'}
                          </td>
                        </tr>
                      ) : visibleRows.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-500">
                            {tab === 'packed'
                              ? vi
                                ? 'Chưa có nhóm packed. Packaging cần bấm «Xác nhận đã đóng gói» trước.'
                                : 'No packed groups. Packaging must confirm packed first.'
                              : vi
                                ? 'Không có vận đơn ở trạng thái này.'
                                : 'No shipments in this status.'}
                          </td>
                        </tr>
                      ) : (
                        queuePaging.pagedItems.map((row) => {
                          const active = selected?.key === row.key
                          const waybill =
                            row.kind === 'shipment' ? displayRef(row.shipment.trackingCode || row.shipment.shipmentCode, '') : ''
                          const groupId = row.kind === 'packed' ? row.group.id : row.shipment.orderGroupId
                          const rowStatus =
                            row.kind === 'packed' ? 'packed' : row.shipment.status
                          const isDone =
                            rowStatus === 'delivered' || rowStatus === 'out_for_delivery'
                          return (
                            <tr
                              key={row.key}
                              onClick={() => setSelectedKey(row.key)}
                              className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-[color-mix(in_srgb,var(--ls-cta)_7%,transparent)] ${
                                active
                                  ? 'border-l-4 border-emerald-600 bg-emerald-50/60 dark:border-[var(--ls-cta)] dark:bg-[color-mix(in_srgb,var(--ls-cta)_12%,transparent)]'
                                  : 'border-l-4 border-transparent'
                              }`}
                              title={vi ? 'Nhấp để chọn kiện này' : 'Click to select this package'}
                            >
                              <td className="py-3 px-3.5">
                                <div className="flex items-center gap-2">
                                  {row.kind === 'packed' ? (
                                    <input
                                      type="checkbox"
                                      checked={batchIds.includes(row.group.id)}
                                      disabled={row.group.requiresSelfDelivery || row.group.platform === 'tiki'}
                                      aria-label={vi ? 'Chọn giao chung chuyến' : 'Select for shared trip'}
                                      title={
                                        row.group.requiresSelfDelivery
                                          ? vi
                                            ? 'Đơn hỏa tốc không gộp chuyến'
                                            : 'Express orders cannot join a shared trip'
                                          : row.group.platform === 'tiki'
                                            ? vi
                                              ? 'Đơn Tiki do shipper Tiki tự lấy, không gộp chuyến'
                                              : 'Tiki orders are picked up by Tiki, no shared trip'
                                            : undefined
                                      }
                                      onClick={(event) => event.stopPropagation()}
                                      onChange={() => {
                                        if (row.group.requiresSelfDelivery || row.group.platform === 'tiki') return
                                        const id = row.group.id
                                        setBatchIds((current) =>
                                          current.includes(id)
                                            ? current.filter((item) => item !== id)
                                            : [...current, id],
                                        )
                                      }}
                                    />
                                  ) : null}
                                  <BarcodeLineIcon className="text-slate-400" />
                                  {waybill ? (
                                    <span className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200">
                                      {waybill}
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-medium text-amber-600 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                      {vi ? 'Chờ gán mã' : 'Awaiting code'}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {displayRef(row.kind === 'packed' ? row.group.groupCode : row.shipment.orderGroupCode)}
                              </td>
                              <td className="py-3 px-3.5 font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                                {groupId in packRecByGroupId
                                  ? formatKg(boxWeightKg(packRecByGroupId[groupId] ?? null))
                                  : '…'}
                              </td>
                              <td className="py-3 px-3.5">
                                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                                  <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                  <span
                                    className="max-w-[14rem] truncate"
                                    title={rowDestination(row, vi)}
                                  >
                                    {rowDestination(row, vi)}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3 px-3.5 text-right sm:text-left">
                                <div className="flex flex-col items-end gap-1 sm:items-start">
                                <Badge tone={shipmentStatusTone(rowStatus)} className="gap-1 font-semibold">
                                  {isDone && rowStatus === 'delivered' ? (
                                    <Check className="h-3 w-3 stroke-[3]" aria-hidden />
                                  ) : null}
                                  {statusLabel(rowStatus, vi)}
                                </Badge>
                                {row.kind === 'shipment' &&
                                isShipmentDeliveryOverdue(row.shipment) ? (
                                  <span className="inline-flex rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                                    {vi ? 'Quá hạn' : 'Overdue'}
                                  </span>
                                ) : null}
                                {row.kind === 'packed' && row.group.orderPriority === 'express' ? (
                                  <span
                                    className={expressChipClass(
                                      deliveryCountdown(
                                        row.group.deliveryDeadline ?? row.group.packagingDeadline,
                                        nowMs,
                                        vi,
                                      )?.tone ?? 'ok',
                                    )}
                                  >
                                    {vi ? 'Hỏa tốc' : 'Express'}
                                    {(() => {
                                      const clock = deliveryCountdown(
                                        row.group.deliveryDeadline ?? row.group.packagingDeadline,
                                        nowMs,
                                        vi,
                                      )
                                      return clock ? ` · ${clock.label}` : ''
                                    })()}
                                  </span>
                                ) : null}
                                {row.kind === 'shipment' && row.shipment.shipperId ? (
                                  <span
                                    className={expressChipClass(
                                      deliveryCountdown(row.shipment.dueAt, nowMs, vi)?.tone ?? 'ok',
                                    )}
                                  >
                                    {vi ? 'Hỏa tốc' : 'Express'}
                                    {(() => {
                                      const clock = deliveryCountdown(row.shipment.dueAt, nowMs, vi)
                                      return clock ? ` · ${clock.label}` : ''
                                    })()}
                                  </span>
                                ) : null}
                                </div>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {!loading && visibleRows.length > 0 ? (
                  <QueuePaginationBar
                    vi={vi}
                    variant="ops"
                    className="border-0 px-3.5 pt-3"
                    rangeStart={queuePaging.rangeStart}
                    rangeEnd={queuePaging.rangeEnd}
                    total={queuePaging.total}
                    page={queuePaging.page}
                    totalPages={queuePaging.totalPages}
                    onPrev={() =>
                      queuePaging.setPage((p) => Math.max(1, p - 1))
                    }
                    onNext={() =>
                      queuePaging.setPage((p) =>
                        Math.min(queuePaging.totalPages, p + 1),
                      )
                    }
                  />
                ) : null}
            </div>

            <aside className="ship-bench-side select-none lg:col-span-4">
              <div className="ship-summary-card rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-[var(--ls-card-border)] dark:bg-[var(--ls-panel)]">
              <div className="pack-bench-head -mx-5 -mt-5 mb-4 rounded-t-xl border-b border-slate-200/60 bg-slate-50/80 p-3">
                <div className="min-w-0 flex-1">
                  <p className="pack-bench-kicker">
                    {vi ? 'Tổng hợp kiện đang chọn' : 'Selected package'}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <h2 className="font-mono text-base font-bold tabular-nums tracking-tight text-[var(--ls-ink)] sm:text-lg">
                      {panelCode}
                    </h2>
                    {slaBadge ? (
                      <span
                        className={
                          slaBadge.tone === 'overdue'
                            ? 'inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                            : slaBadge.tone === 'soon'
                              ? 'inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                              : 'inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        }
                      >
                        {slaBadge.tone === 'overdue' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <Clock3 className="h-3 w-3" />
                        )}
                        {slaBadge.label}
                      </span>
                    ) : null}
                  </div>
                  {selectedDueAt ? (
                    <p className="mt-1 text-[11px] text-[var(--ls-muted)]">
                      {vi ? 'Hạn giao' : 'Deadline'}:{' '}
                      <span className="font-medium text-[var(--ls-ink)]">
                        {formatDateTime(selectedDueAt)}
                      </span>
                    </p>
                  ) : null}
                  {selected?.kind === 'shipment' && selected.shipment.shipperId ? (
                    <p className="mt-1 text-[11px] text-[var(--ls-muted)]">
                      {vi ? 'Shipper' : 'Shipper'}:{' '}
                      <span className="font-medium text-[var(--ls-ink)]">
                        {selected.shipment.shipperName ?? (vi ? 'shipper' : 'shipper')}
                        {selected.shipment.shipperPhone
                          ? ` · ${selected.shipment.shipperPhone}`
                          : ''}
                      </span>
                    </p>
                  ) : null}
                  {shipperLocked && selected?.kind === 'shipment' ? (
                    <p className="mt-1 text-[11px] font-semibold text-amber-800">
                      {vi
                        ? `Đơn do ${selected.shipment.shipperName ?? 'shipper'} giao`
                        : `Assigned to ${selected.shipment.shipperName ?? 'the shipper'}`}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-3.5">
                <div className="space-y-1.5 rounded-xl border border-slate-200/60 bg-slate-50/80 p-3 dark:border-[var(--ls-card-border)] dark:bg-transparent dark:p-0">
                  <div className="flex items-center justify-between text-xs sm:text-sm">
                    <span className="text-slate-500 dark:text-[var(--ls-muted)]">
                      {vi ? 'Lượt giao' : 'Delivery attempts'}
                    </span>
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-[var(--ls-ink)]">
                      {attemptText} {vi ? 'lần' : 'tries'}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-[color-mix(in_srgb,var(--ls-cta)_14%,transparent)]">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all duration-300 dark:bg-[var(--ls-cta)]"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] leading-tight text-slate-500 dark:text-[var(--ls-muted)]">
                    {lastReason
                      ? `${vi ? 'Lý do gần nhất: ' : 'Last reason: '}${lastReason}`
                      : vi
                        ? 'Chưa có lần thất bại. Coordinator bấm nút dưới để đổi trạng thái.'
                        : 'No failure yet. Use the footer actions to update status.'}
                  </p>
                  {selectedReturns.length > 0 ? (
                    <div className="space-y-1 pt-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {vi ? 'Phiếu trả hàng' : 'Return slips'}
                      </p>
                      {selectedReturns.map((slip) => {
                        const label = RETURN_STATUS_LABELS[slip.status]
                        return (
                          <p key={`${slip.rmaCode}-${slip.status}`} className="text-[11px] text-slate-700 dark:text-slate-200">
                            <span className="font-mono font-semibold">{slip.rmaCode}</span>
                            {' · '}
                            {label ? (vi ? label.vi : label.en) : slip.status}
                          </p>
                        )
                      })}
                    </div>
                  ) : null}
                </div>

                {/* AOFP-358: nặng thật · kích thước thùng · tính phí ship theo (thay ô "Thể tích ước tính (CBM)").
                    Không hiện số "cân quy đổi" (kg tính từ thể tích) vì dễ hiểu nhầm là sức chứa của thùng. */}
                <div className="grid grid-cols-3 gap-2.5 pt-0.5">
                  <div className={weightCellClass}>
                    <span className={weightLabelClass}>{vi ? 'Nặng thật' : 'Actual weight'}</span>
                    <p className={`${weightValueClass} font-semibold`}>
                      {formatKgNumber(sessionWeights.actualKg)}
                      <span className={weightUnitClass}>kg</span>
                    </p>
                    {sessionWeights.actualIsEstimate ? (
                      <p className={weightNoteClass}>{vi ? 'ước tính, chưa cân hết' : 'estimated, not all weighed'}</p>
                    ) : null}
                  </div>
                  <div className={weightCellClass}>
                    <span className={weightLabelClass}>
                      {vi ? 'Kích thước thùng' : 'Box size'}
                      {sessionWeights.boxSizes.length > 1 ? ` · ${String(sessionWeights.boxSizes.length)} ${vi ? 'kiện' : 'parcels'}` : ''}
                    </span>
                    {sessionWeights.boxSizes.length === 0 ? (
                      <p className={`${weightValueClass} font-semibold`}>—</p>
                    ) : (
                      sessionWeights.boxSizes.map((size, i) => (
                        <p key={i} className="mt-1.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-[var(--ls-ink)]">
                          {size}
                        </p>
                      ))
                    )}
                  </div>
                  <div className={weightCellClass}>
                    <span className={weightLabelClass}>{vi ? 'Tính phí ship theo' : 'Shipping charged on'}</span>
                    <p className={`${weightValueClass} font-extrabold`}>
                      {formatKgNumber(sessionWeights.billableKg)}
                      <span className={weightUnitClass}>kg</span>
                    </p>
                    {sessionWeights.byVolumetric ? (
                      <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        {vi ? 'Thùng to so với hàng — phí ship tính theo kích thước' : 'Box is large for its contents — charged by size'}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1.5 rounded-xl border border-slate-200/60 bg-slate-50/80 p-3 dark:border-[var(--ls-card-border)] dark:bg-transparent dark:p-0">
                  <span className="block text-[10px] font-bold tracking-wider text-[var(--ls-cta)] uppercase sm:text-[11px]">
                    {vi ? 'Dòng thời gian vận đơn' : 'Shipment timeline'}
                  </span>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {events.length === 0 ? (
                      <p className="text-[var(--ls-muted)]">
                        {selected?.kind === 'packed'
                          ? vi
                            ? 'Chưa có vận đơn — bấm bắt đầu giao.'
                            : 'No shipment yet — start delivery.'
                          : vi
                            ? 'Chưa có sự kiện.'
                            : 'No events yet.'}
                      </p>
                    ) : (
                      events.map((event) => (
                        <div key={event.id} className="flex items-start justify-between gap-2">
                          <span className="min-w-0 text-[var(--ls-ink)]">
                            {eventLabel(event.eventType, vi)}
                            {event.actorId === 'system' ? (vi ? ' · Hệ thống' : ' · System') : ''}
                            {event.reasonLabel ? ` · ${event.reasonLabel}` : ''}
                          </span>
                          <span className="shrink-0 font-mono text-[var(--ls-muted)]">
                            {event.occurredAt ? formatDateTime(event.occurredAt) : ''}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200/60 bg-slate-50/80 p-3 dark:border-[var(--ls-card-border)] dark:bg-transparent dark:p-0">
                  {carrierManaged && selected?.kind === 'shipment' ? (
                    <div className="mb-3 space-y-2">
                      <span className="block text-[10px] font-bold tracking-wider text-[var(--ls-cta)] uppercase">
                        {vi ? 'Hãng vận chuyển' : 'Carrier'}
                      </span>
                      <p className="text-xs text-[var(--ls-ink)]">
                        {selected.shipment.carrierName ?? selected.shipment.carrierCode} ·{' '}
                        {selected.shipment.carrierStatusLabel ?? selected.shipment.carrierStatus ?? '—'}
                        {selected.shipment.estimatedCostVnd != null
                          ? ` · ${formatCurrency(selected.shipment.estimatedCostVnd)}`
                          : ''}
                      </p>
                      {carrierBookingProblems(selected.shipment, vi).length > 0 ? (
                        // AOFP-325 — lỗi đặt hãng: câu cho người đọc + nút chính sửa địa chỉ rồi tạo lại.
                        <div role="alert" className="space-y-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                          {carrierBookingProblems(selected.shipment, vi).map((line) => (
                            <p key={line} className="font-medium">{line}</p>
                          ))}
                          {fixingShipmentId === selected.shipment.id ? (
                            <div className="space-y-2">
                              {addressFields()}
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => void runCarrier('location')}
                                  className="rounded-lg bg-[var(--ls-cta)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                                >
                                  {vi ? 'Gửi địa chỉ và tạo lại ở hãng' : 'Send address and rebook'}
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => setFixingShipmentId(null)}
                                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                                >
                                  {vi ? 'Thôi' : 'Cancel'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => {
                                const loc = selected.shipment.toLocation
                                setAddrStreet(loc?.street ?? '')
                                setAddrWard(loc?.wardName ?? '')
                                setAddrProvince(loc?.provinceName ?? '')
                                setAddrPhone(loc?.phone ?? '')
                                setFixingShipmentId(selected.shipment.id)
                              }}
                              className="rounded-lg bg-[var(--ls-cta)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {vi ? 'Sửa địa chỉ và tạo lại' : 'Fix address and rebook'}
                            </button>
                          )}
                        </div>
                      ) : null}
                      {selected.shipment.carrierIncident ? (
                        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                          {vi
                            ? `Hãng báo sự cố: ${selected.shipment.carrierIncidentLabel ?? humanCarrierError(selected.shipment.carrierIncident)}. Liên hệ ${selected.shipment.carrierName ?? 'hãng'} để xử lý.`
                            : `Carrier reported an incident: ${selected.shipment.carrierIncidentLabel ?? selected.shipment.carrierIncident}. Contact ${selected.shipment.carrierName ?? 'the carrier'}.`}
                        </p>
                      ) : null}
                      {namesDiffer ? (
                        <p className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1.5 text-[11px] font-medium text-teal-900 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-100">
                          {vi
                            ? `Nhóm gộp nhiều người nhận — địa chỉ sửa áp dụng mọi kiện. Vận đơn có kiện của ${String(selectedGroup?.recipientNames.length ?? 0)} người nhận — mỗi kiện một mã hãng riêng.`
                            : `Merged group has multiple recipients — this address override applies to every parcel. This shipment has parcels for ${String(selectedGroup?.recipientNames.length ?? 0)} recipients — each parcel has its own carrier code.`}
                        </p>
                      ) : null}
                      {(selected.shipment.carrierParcels ?? []).map((parcel) => {
                        const planParcel = packRec?.parcels.find(
                          (row) => row.parcelNo === parcel.parcelNo,
                        )
                        const groupOrder = selectedGroup?.orders.find(
                          (order) => order.id === (parcel.orderId || planParcel?.orderId),
                        )
                        const platformOrderId =
                          groupOrder?.platformOrderId || planParcel?.platformOrderId
                        const recipientName =
                          parcel.recipientName ||
                          planParcel?.recipientName ||
                          groupOrder?.recipientName
                        const carrierCode =
                          parcel.carrierOrderCode ?? (vi ? 'chưa có mã' : 'no code')
                        const orderLabel = platformOrderId
                          ? vi
                            ? `Đơn ${platformOrderId}`
                            : `Order ${platformOrderId}`
                          : null
                        const line = [
                          vi ? `Kiện ${String(parcel.parcelNo)}` : `Parcel ${String(parcel.parcelNo)}`,
                          orderLabel,
                          recipientName,
                          vi ? `mã hãng ${carrierCode}` : `carrier ${carrierCode}`,
                        ]
                          .filter((part): part is string => Boolean(part))
                          .join(' · ')
                        return (
                          <p key={parcel.parcelNo} className="font-mono text-[11px] text-[var(--ls-muted)]">
                            {line}
                            {parcel.sortCode ? ` · ${parcel.sortCode}` : ''}
                            {parcel.carrierStatus === 'cancel' ? (vi ? ' · đã hủy ở hãng — bấm "Tạo lại ở hãng"' : ' · cancelled at carrier — press "Rebook at carrier"') : ''}
                            {parcel.bookingError ? ` · ${humanCarrierError(parcel.bookingError)}` : ''}
                          </p>
                        )
                      })}
                      <div className="flex flex-wrap gap-2 pt-1">
                        {/* AOFP-325 — chỉ hiện "Mô phỏng GHN" khi BE bật cờ (danh sách trạng thái không rỗng). */}
                        {ghnStatuses.length > 0 ? (
                          <>
                            <select
                              value={simulateStatus}
                              onChange={(e) => setSimulateStatus(e.target.value)}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-transparent"
                            >
                              {ghnStatuses.map((row) => (
                                <option key={row.status} value={row.status}>
                                  {vi ? `Mô phỏng GHN: ${row.label}` : row.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={actionBusy || !simulateStatus}
                              onClick={() => void runCarrier('simulate')}
                              className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold"
                            >
                              {vi ? 'Mô phỏng' : 'Simulate'}
                            </button>
                          </>
                        ) : null}
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void runCarrier('sync')}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold"
                        >
                          {vi ? 'Đồng bộ' : 'Sync'}
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void runCarrier('label')}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold"
                        >
                          {vi ? 'Nhãn hãng' : 'Carrier label'}
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy || !hasUnbookedParcels(selected.shipment)}
                          title={hasUnbookedParcels(selected.shipment) ? undefined : vi ? 'Mọi kiện đã có mã hãng' : 'Every parcel already has a carrier code'}
                          onClick={() => void runCarrier('book')}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold disabled:opacity-50"
                        >
                          {vi ? 'Tạo lại ở hãng' : 'Rebook at carrier'}
                        </button>
                        {selected.shipment.status === 'awaiting_pickup' ? (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => setConfirmCarrierCancel(true)}
                            className="rounded-lg border border-red-300 px-2 py-1 text-xs font-semibold text-red-600"
                          >
                            {vi ? 'Huỷ ở hãng' : 'Cancel at carrier'}
                          </button>
                        ) : null}
                      </div>
                      <ConfirmDialog
                        open={confirmCarrierCancel}
                        title={vi ? 'Huỷ vận đơn ở hãng?' : 'Cancel the carrier shipment?'}
                        description={
                          vi
                            ? `Mọi kiện sẽ bị huỷ ở ${selected.shipment.carrierName ?? 'hãng'}, nhóm đơn quay về "đã đóng gói" để tạo vận đơn mới.`
                            : 'Every parcel is cancelled at the carrier and the group goes back to "packed".'
                        }
                        confirmLabel={vi ? 'Huỷ ở hãng' : 'Cancel at carrier'}
                        cancelLabel={vi ? 'Giữ vận đơn' : 'Keep shipment'}
                        loading={actionBusy}
                        onCancel={() => setConfirmCarrierCancel(false)}
                        onConfirm={() => {
                          setConfirmCarrierCancel(false)
                          void runCarrier('cancel')
                        }}
                      />
                    </div>
                  ) : null}
                  <span className="block text-[10px] font-bold tracking-wider text-[var(--ls-cta)] uppercase sm:text-[11px]">
                    {vi ? 'Xác nhận trên hệ thống' : 'System confirmation'}
                  </span>
                  <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200/60 bg-white px-3 py-2.5 text-center dark:border-[var(--ls-card-border)] dark:bg-[var(--ls-panel)]">
                    <StylusSignatureGraphic />
                    <p className="mt-1 text-[10.5px] text-slate-500 dark:text-[var(--ls-muted)]">
                      {deliveryNote}
                    </p>
                  </div>
                </div>
              </div>
              </div>
            </aside>
          </div>
        </div>
        </div>
      </div>

      <footer className="ship-foot relative z-30 flex w-full shrink-0 items-center border-t border-slate-200 bg-white portal-gutter py-3">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportManifest}
              className="ship-foot-btn"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-snug">
                {vi ? 'Xuất biên bản (CSV)' : 'Export queue (CSV)'}
              </span>
              <KbdHint>Ctrl+E</KbdHint>
            </button>

            <button
              type="button"
              onClick={handlePrintHandover}
              className="ship-foot-btn"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-snug">
                {vi ? 'In phiếu bàn giao' : 'Print handover slip'}
              </span>
              <KbdHint>Ctrl+P</KbdHint>
            </button>

            {canPrintPackingSlip ? (
              <button
                type="button"
                disabled={!documentGroupId || actionBusy}
                onClick={() => {
                  if (!documentGroupId) return
                  void openShippingDocument(
                    `/documents/packing-slip/${encodeURIComponent(documentGroupId)}`,
                  ).catch((err: unknown) => showToast(formatApiError(err)))
                }}
                className="ship-foot-btn"
              >
                <Printer className="h-3.5 w-3.5 shrink-0" />
                {vi ? 'Phiếu đóng gói' : 'Packing slip'}
              </button>
            ) : null}
            <button
              type="button"
              disabled={!documentGroupId || actionBusy}
              onClick={() => {
                if (!documentGroupId) return
                void openShippingDocument(
                  `/documents/shipping-label/${encodeURIComponent(documentGroupId)}`,
                ).catch((err: unknown) => showToast(formatApiError(err)))
              }}
              className="ship-foot-btn"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              {vi ? 'Nhãn PDF' : 'PDF label'}
            </button>
            {selected?.kind === 'shipment' && selected.shipment.tripCode ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  const trip = selected.kind === 'shipment' ? selected.shipment.tripCode : null
                  if (!trip) return
                  void openShippingDocument(`/documents/manifest/${encodeURIComponent(trip)}`).catch(
                    (err: unknown) => showToast(formatApiError(err)),
                  )
                }}
                className="ship-foot-btn"
              >
                <Printer className="h-4 w-4 shrink-0" />
                {vi ? 'Bảng kê chuyến' : 'Trip manifest'}
              </button>
            ) : null}
            {tab === 'packed' && batchableCount > 0 && chosenCarrier && serviceCode ? (
              <button
                type="button"
                disabled={actionBusy || startBlocked}
                onClick={() => void runBatch()}
                className="ship-foot-btn"
              >
                {vi ? `Giao chung chuyến (${String(batchableCount)})` : `Shared trip (${String(batchableCount)})`}
              </button>
            ) : null}
            {packedGroupId && !expressSelf && chosenCarrier && serviceCode ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void runCompare()}
                className="ship-foot-btn"
              >
                {vi ? 'So chi phí thùng' : 'Compare box cost'}
              </button>
            ) : null}
            {documentGroupId ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void lookupGroup()}
                className="ship-foot-btn"
              >
                <Folder className="h-3.5 w-3.5 shrink-0" />
                {vi ? 'Vận đơn của nhóm' : 'Group shipment'}
              </button>
            ) : null}
            {selected?.kind === 'shipment' && !selected.shipment.shipperId && !marketplacePickup ? (
              <label className="inline-flex items-center gap-2 text-xs">
                <input
                  type="datetime-local"
                  value={pickupAt}
                  onChange={(event) => setPickupAt(event.target.value)}
                  className="h-10 rounded-xl border border-slate-300 px-2 dark:border-slate-600 dark:bg-[var(--ls-panel)]"
                />
                <button
                  type="button"
                  disabled={actionBusy || !pickupAt}
                  onClick={() => void savePickup()}
                  className="ship-foot-btn"
                >
                  {vi ? 'Lưu lịch lấy' : 'Save pickup'}
                </button>
              </label>
            ) : null}
            {isAdmin ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setActionBusy(true)
                  void scanOverdueShipments()
                    .then(async (flagged) => {
                      await reload()
                      showToast(
                        vi ? `Đã gắn quá hạn: ${flagged}.` : `Flagged overdue: ${flagged}.`,
                      )
                    })
                    .catch((err: unknown) => showToast(formatApiError(err)))
                    .finally(() => setActionBusy(false))
                }}
                className="ship-foot-btn"
              >
                {vi ? 'Quét quá hạn' : 'Scan overdue'}
              </button>
            ) : null}
            {isAdmin &&
            selected?.kind === 'shipment' &&
            selected.shipment.status === 'returning_to_warehouse' ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void receiveAtWarehouse()}
                className="ship-foot-btn"
              >
                {vi ? 'Nhận hàng hoàn' : 'Receive return'}
              </button>
            ) : null}

            {selected?.kind === 'shipment' &&
            !selected.shipment.carrierManaged &&
            !shipperLocked &&
            selected.shipment.status === 'out_for_delivery' ? (
              <button
                type="button"
                onClick={() => {
                  setFailReason(reasonCodes[0]?.code ?? 'customer_unreachable')
                  setModalMode('fail')
                }}
                className="ship-foot-btn ship-foot-btn--danger"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {vi ? 'Giao thất bại' : 'Mark failed'}
              </button>
            ) : null}
          </div>

          <div className="shrink-0">
            <button
              type="button"
              disabled={
                !primaryAction ||
                actionBusy ||
                (primaryAction === 'start' && (boxWeightKg(packRec) <= 0 || startBlocked))
              }
              onClick={() => primaryAction && setModalMode(primaryAction)}
              className={`flex h-auto min-h-11 w-full items-center justify-center gap-2.5 rounded-xl px-5 py-2.5 text-sm font-bold transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 sm:w-auto ${
                !selected ||
                !primaryAction ||
                (primaryAction === 'start' && (boxWeightKg(packRec) <= 0 || startBlocked))
                  ? 'cursor-not-allowed bg-slate-200 text-slate-400 shadow-none dark:bg-slate-800 dark:text-slate-500'
                  : primaryAction === 'deliver'
                    ? 'cursor-pointer bg-emerald-600 text-white shadow-md hover:bg-emerald-700 active:scale-[0.98] focus-visible:ring-emerald-500'
                    : 'owner-btn-primary cursor-pointer shadow-md active:scale-[0.98] focus-visible:ring-primary/40'
              }`}
            >
              {actionBusy ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              )}
              <span className="leading-snug">
                {primaryAction === 'start'
                  ? vi
                    ? 'Bắt đầu giao'
                    : 'Start delivery'
                  : primaryAction === 'deliver'
                    ? vi
                      ? 'Giao thành công'
                      : 'Mark delivered'
                    : primaryAction === 'retry'
                      ? vi
                        ? 'Giao lại'
                        : 'Retry delivery'
                      : vi
                        ? 'Không có thao tác ở trạng thái này'
                        : 'No action for this status'}
              </span>
              {primaryAction ? <KbdHint onPrimary>Ctrl+Enter</KbdHint> : null}
            </button>
          </div>
        </div>
      </footer>

      {resultDialog && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="shipping-result-title"
          onClick={() => setResultDialog(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xl dark:border-slate-800 dark:bg-surface-1"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
                resultDialog.tone === 'success'
                  ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400'
                  : resultDialog.tone === 'warning'
                    ? 'bg-amber-100 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400'
                    : 'bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400'
              }`}
            >
              {resultDialog.tone === 'success' ? (
                <CheckCircle2 className="h-8 w-8" />
              ) : resultDialog.tone === 'warning' ? (
                <AlertTriangle className="h-8 w-8" />
              ) : (
                <XCircle className="h-8 w-8" />
              )}
            </div>
            <h3
              id="shipping-result-title"
              className="mt-4 text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {resultDialog.title}
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {resultDialog.message}
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => setResultDialog(null)}
              className="owner-btn-primary mt-5 w-full cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              {vi ? 'Đóng' : 'Close'}
            </button>
          </div>
        </div>
      )}

      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shipping-action-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-surface-1">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Truck className="h-5 w-5 text-[var(--ls-cta)]" />
                <h3 id="shipping-action-title" className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  {modalMode === 'start'
                    ? vi
                      ? 'Xác nhận bắt đầu giao'
                      : 'Confirm start delivery'
                    : modalMode === 'deliver'
                      ? vi
                        ? 'Xác nhận đã giao'
                        : 'Confirm delivered'
                      : modalMode === 'fail'
                        ? vi
                          ? 'Ghi nhận giao thất bại'
                          : 'Record delivery failure'
                        : vi
                          ? 'Xác nhận giao lại'
                          : 'Confirm retry'}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              <p>
                {modalMode === 'start'
                  ? marketplacePickup
                    ? vi
                      ? 'Đơn Tiki dropship: shipper Tiki tự tới lấy, không chọn hãng.'
                      : 'Tiki dropship: a Tiki courier picks up, no carrier choice.'
                  : expressSelf
                    ? vi
                      ? `Shop tự giao. Shipper: ${shippers.find((person) => person.id === shipperId)?.name ?? '—'}. Không chọn hãng.`
                      : 'Shop self-delivery. No carrier.'
                    : chosenCarrier
                    ? vi
                      ? `Tạo vận đơn qua ${chosenCarrier.name}${chosenQuote ? ` · ${formatCurrency(chosenQuote.totalCostVnd)}` : ''}.`
                      : `Create a shipment with ${chosenCarrier.name}.`
                    : vi
                      ? 'Tạo vận đơn cho nhóm đã đóng gói. Shop tự giao — không gọi hãng 3PL.'
                      : 'Create a shipment for this packed group. Own fleet — no 3PL.'
                  : modalMode === 'fail'
                    ? vi
                      ? 'Chọn lý do. Khách từ chối nhận hoặc đã giao thất bại 2 lần thì hàng tự chuyển hoàn về kho.'
                      : 'Pick a reason. If the customer refused or this is the 2nd failed attempt, the parcel returns to the warehouse.'
                    : vi
                      ? 'Thay đổi sẽ được lưu vào vận đơn.'
                      : 'The shipment will be updated.'}
              </p>

              <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200/80 space-y-1.5 dark:bg-surface-2 dark:border-slate-800">
                <div className="flex justify-between">
                  <span className="text-slate-400">{vi ? 'Mã:' : 'Code:'}</span>
                  <span className="font-bold text-slate-800 dark:text-slate-100">{panelCode}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">{vi ? 'Hình thức:' : 'Model:'}</span>
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    {expressSelf
                      ? shippers.find((person) => person.id === shipperId)?.name ??
                        (vi ? 'Shipper' : 'Shipper')
                      : chosenCarrier?.name ?? (vi ? 'Giao của shop' : 'Shop fleet')}
                  </span>
                </div>
              </div>

              {modalMode === 'fail' ? (
                <label className="block space-y-1.5">
                  <span className="text-slate-500">{vi ? 'Lý do thất bại' : 'Failure reason'}</span>
                  <select
                    value={failReason}
                    onChange={(e) => setFailReason(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-surface-1"
                  >
                    {reasonCodes.map((reason) => (
                      <option key={reason.code} value={reason.code}>
                        {reason.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {modalMode === 'retry' && retryTooEarly && selected?.kind === 'shipment' ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                  {vi
                    ? `Chưa tới giờ giao lại (${formatDateTime(selected.shipment.nextAttemptNotBefore ?? '')}). Muốn giao sớm phải ghi lý do (tối thiểu 3 ký tự).`
                    : `Retry is locked until ${formatDateTime(selected.shipment.nextAttemptNotBefore ?? '')}. Early retry needs a reason (min. 3 characters).`}
                </div>
              ) : null}

              <label className="block space-y-1.5">
                <span className="text-slate-500">
                  {vi
                    ? failNoteMissing || (modalMode === 'fail' && failReason === 'other')
                      ? 'Ghi chú (bắt buộc với lý do khác)'
                      : retryTooEarly
                        ? 'Lý do giao lại sớm (bắt buộc, ≥ 3 ký tự)'
                        : 'Ghi chú (tuỳ chọn)'
                    : failNoteMissing || (modalMode === 'fail' && failReason === 'other')
                      ? 'Note (required for Other)'
                      : retryTooEarly
                        ? 'Early-retry reason (required, ≥ 3 characters)'
                        : 'Note (optional)'}
                </span>
                <textarea
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  rows={2}
                  className={`w-full rounded-xl border bg-white px-3 py-2 text-sm dark:bg-surface-1 ${
                    failNoteMissing || retryOverrideMissing
                      ? 'border-red-300 dark:border-red-700'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                />
              </label>

              {proofRequired ? (
                <div className="space-y-2">
                  {labelBroken ? (
                    <label className="block space-y-1.5">
                      <span className="text-slate-500">
                        {vi ? 'Lý do bỏ quét (bắt buộc, ≥ 5 ký tự)' : 'Reason for skipping the scan (required, ≥ 5 characters)'}
                      </span>
                      <input
                        value={labelSkipReason}
                        onChange={(e) => setLabelSkipReason(e.target.value)}
                        placeholder={vi ? 'VD: Tem rách, không quét được' : 'e.g. Label torn, unreadable'}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-surface-1"
                      />
                    </label>
                  ) : (
                    <label className="block space-y-1.5">
                      <span className="text-slate-500">
                        {vi ? 'Quét QR / mã vạch trên nhãn kiện' : 'Scan the parcel label QR / barcode'}
                      </span>
                      <input
                        autoFocus
                        value={labelCode}
                        onChange={(e) => setLabelCode(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-surface-1"
                      />
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={labelBroken}
                      onChange={(e) => setLabelBroken(e.target.checked)}
                    />
                    {vi ? 'Nhãn hỏng, không quét được' : 'Label damaged, cannot scan'}
                  </label>
                </div>
              ) : null}

              {modalMode === 'deliver' || modalMode === 'fail' ? (
                <ProofPhotoPicker
                  vi={vi}
                  files={proofFiles}
                  onChange={setProofFiles}
                  required={proofRequired}
                  disabled={actionBusy}
                  label={
                    modalMode === 'deliver'
                      ? vi
                        ? 'Ảnh giao hàng'
                        : 'Delivery photo'
                      : vi
                        ? 'Ảnh hiện trường'
                        : 'Site photo'
                  }
                />
              ) : null}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={closeModal}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                {vi ? 'Hủy' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={actionBusy || modalConfirmBlocked}
                onClick={() => void runAction()}
                className="owner-btn-primary cursor-pointer rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {actionBusy
                  ? vi
                    ? 'Đang gửi…'
                    : 'Sending…'
                  : vi
                    ? 'Xác nhận'
                    : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
