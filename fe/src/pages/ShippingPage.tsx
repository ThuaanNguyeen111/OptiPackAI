import { StatusBadge } from '../components/ui/StatusBadge'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Truck,
  CheckCircle2,
  Printer,
  Download,
  MapPin,
  Check,
  RefreshCw,
  Clock3,
  AlertTriangle,
  Folder,
  Users,
  Zap,
  Pencil,
  XCircle,
} from 'lucide-react'
import { MarketplaceLabelButtons } from '../components/marketplace/MarketplaceFulfillmentBlock'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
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
import { isShipmentDeliveryOverdue } from '../types/shipments'
import { formatCurrency, formatDateTime } from '../utils/format'
import { displayRef } from '../utils/displayRef'
import { formatKg, formatKgNumber } from '../utils/units'
import { uploadProofPhotos } from '../api/proof-photos.api'
import { ProofPhotoPicker } from '../components/proof/ProofPhotoPicker'
import { Alert } from '../components/ui/Alert'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { Button } from '../components/ui/Button'
import { Checkbox } from '../components/ui/Choice'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Input, Textarea } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import { LoadingSkeleton, Spinner } from '../components/ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { useToast } from '../components/ui/toast-context'
import { cn } from '../lib/cn'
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
  // Nhóm đã đóng gói nhưng chưa có vận đơn: việc kế tiếp là tạo vận đơn, chưa phải "chờ giao".
  { id: 'packed', vi: 'Chờ tạo vận đơn', en: 'No shipment yet' },
  { id: 'awaiting_pickup', vi: 'Chờ hãng lấy', en: 'Awaiting pickup' },
  { id: 'out_for_delivery', vi: 'Đang giao', en: 'Out for delivery' },
  { id: 'delivery_failed', vi: 'Giao thất bại', en: 'Failed' },
  { id: 'returning_to_warehouse', vi: 'Đang hoàn về', en: 'Returning' },
  { id: 'delivered', vi: 'Đã giao', en: 'Delivered' },
  { id: 'returned_to_warehouse', vi: 'Đã về kho', en: 'Back at WH' },
  { id: 'cancelled', vi: 'Đã huỷ', en: 'Cancelled' },
]

/**
 * Tab chứa vận đơn có trạng thái này. "Trung chuyển" (hãng đã lấy hàng, đang đi qua các kho) không có tab riêng:
 * hàng đã nằm trong tay hãng và đang tới người nhận nên xếp chung "Đang giao"; dòng vẫn ghi đúng trạng thái.
 */
function tabOfShipmentStatus(status: string): QueueTab {
  return (status === 'in_transit' ? 'out_for_delivery' : status) as QueueTab
}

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

function BarcodeLineIcon({ className = 'text-ink' }: { className?: string }) {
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
        className="text-primary drop-shadow-[0_0_8px_color-mix(in_srgb,var(--ui-primary)_45%,transparent)]"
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
  // Nhãn hỏa tốc luôn một dòng, có khung riêng; để dài thì cột trạng thái rộng ra chứ không bóp các cột khác.
  const base = 'inline-flex w-fit rounded border px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap'
  if (tone === 'late') return `${base} border-danger/40 bg-danger-soft text-danger`
  return `${base} border-warning/40 bg-warning-soft text-warning`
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
          ? 'hidden sm:inline-flex shrink-0 items-center rounded-md border border-on-primary/35 bg-on-primary/20 px-2 py-0.5 font-mono text-xs font-bold tracking-wide text-on-primary shadow-sm'
          : 'hidden sm:inline-flex shrink-0 items-center rounded-md border border-line-strong bg-surface-alt px-2 py-0.5 font-mono text-xs font-semibold text-ink shadow-sm'
      }
    >
      {children}
    </kbd>
  )
}

const weightCellClass = 'rounded-lg border border-line bg-surface-alt p-3 sm:p-3.5'
const weightLabelClass = 'text-xs font-bold tracking-wider text-ink-muted uppercase'
const weightValueClass = 'mt-1.5 text-2xl font-semibold leading-none tracking-tight tabular-nums text-ink'
const weightUnitClass = 'ml-1 text-sm font-bold text-ink-muted'
const weightNoteClass = 'mt-1 text-xs text-ink-subtle'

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
  return '—'
}

/**
 * Nhóm có thể giao chung chuyến không. BE chỉ gộp các nhóm cùng người nhận hoặc đã liên kết tay,
 * nên nhóm không có nhóm liên kết nào thì không có gì để gộp.
 */
/** Mã hãng hỏa tốc (BE: AHAMOVE_CARRIER_CODE). Ahamove chỉ nhận nhóm hỏa tốc, nhóm thường đi hãng khác. */
const AHAMOVE_CARRIER_CODE = 'AHAMOVE'

const isAhamoveCode = (code: string | null | undefined): boolean => code?.trim().toUpperCase() === AHAMOVE_CARRIER_CODE

/** Trạng thái vận đơn mà hãng không đổi được nữa (BE từ chối mô phỏng → 409). */
const CARRIER_TERMINAL_STATUSES: readonly string[] = [
  'delivered',
  'returned_to_warehouse',
  'cancelled',
  'returning_to_warehouse',
]

function canJoinTrip(group: OrderGroup): boolean {
  return (
    !group.requiresExpressCarrier &&
    group.platform !== 'tiki' &&
    (group.linkedGroupCount > 0 || group.manualLink !== null)
  )
}

/** Lý do nhóm không gộp chuyến được, để hiện ở ô tích bị khoá. */
function tripBlockReason(group: OrderGroup, vi: boolean): string {
  if (group.requiresExpressCarrier) return vi ? 'Đơn hỏa tốc giao qua Ahamove, không gộp chuyến' : 'Express orders go via Ahamove, no shared trip'
  if (group.platform === 'tiki')
    return vi ? 'Đơn Tiki do shipper Tiki tự lấy, không gộp chuyến' : 'Tiki orders are picked up by Tiki, no shared trip'
  return vi ? 'Không có nhóm nào cùng người nhận để gộp' : 'No other group with the same recipient'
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
  const [scanInput, setScanInput] = useState('')
  const scanInputRef = useRef<HTMLInputElement>(null)
  const [filterQuery, setFilterQuery] = useState('')

  const [packedGroups, setPackedGroups] = useState<OrderGroup[]>([])
  const [shipments, setShipments] = useState<Shipment[]>([])
  const [reasonCodes, setReasonCodes] = useState<FailureReasonOption[]>([])
  const [loading, setLoading] = useState(true)
  const [actionBusy, setActionBusy] = useState(false)
  const { toast: pushToast } = useToast()
  const [loadError, setLoadError] = useState<string | null>(null)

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
  const [returnsByGroup, setReturnsByGroup] = useState<
    Record<string, { rmaCode: string; status: string }[]>
  >({})
  const [carriers, setCarriers] = useState<ShippingCarrier[]>([])
  const [carrierPick, setCarrierPick] = useState('')
  const [serviceCode, setServiceCode] = useState('')
  // Mọi vận đơn đều qua hãng: nhóm thường chọn trong các hãng trừ Ahamove, mặc định GHN (hoặc hãng đầu tiên).
  const normalCarriers = carriers.filter((carrier) => !isAhamoveCode(carrier.code))
  const carrierChoice =
    carrierPick && normalCarriers.some((carrier) => carrier.code === carrierPick)
      ? carrierPick
      : (normalCarriers.find((carrier) => carrier.code === 'GHN') ?? normalCarriers[0])?.code ?? ''
  const [fetchedQuotes, setQuotes] = useState<ShippingServiceQuote[]>([])
  const [fetchedQuoteError, setQuoteError] = useState<string | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteTick, setQuoteTick] = useState(0)
  const [addrStreet, setAddrStreet] = useState('')
  const [addrWard, setAddrWard] = useState('')
  const [addrProvince, setAddrProvince] = useState('')
  const [addrPhone, setAddrPhone] = useState('')
  /** Mở bốn ô địa chỉ để sửa tay; mặc định chỉ hiện địa chỉ đã điền sẵn. */
  const [addrEditing, setAddrEditing] = useState(false)
  const [recipientHint, setRecipientHint] = useState<{
    isDemo: boolean
    demoSeq: number | null
    errorMessage: string | null
  } | null>(null)
  const locationOverrideRef = useRef<Record<string, string>>({})
  const addrEditedRef = useRef(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [ghnStatuses, setGhnStatuses] = useState<{ status: string; label: string }[]>([])
  /** Trạng thái mô phỏng người dùng chọn, gắn với một vận đơn; đổi vận đơn thì quay về bước kế tiếp. */
  const [simulatePick, setSimulatePick] = useState<{ shipmentId: string; status: string } | null>(null)
  // AOFP-325 — banner sửa địa chỉ đang mở cho vận đơn nào; hộp xác nhận huỷ ở hãng.
  const [fixingShipmentId, setFixingShipmentId] = useState<string | null>(null)
  const [confirmCarrierCancel, setConfirmCarrierCancel] = useState(false)
  const [batchIds, setBatchIds] = useState<string[]>([])
  /** Chế độ chọn nhiều nhóm để giao chung một chuyến; ngoài chế độ này hàng đợi không có ô tích. */
  const [batchMode, setBatchMode] = useState(false)
  // Thanh trạng thái cuộn ngang khi màn hẹp: mờ mép nào còn tab bị khuất để người dùng biết cuộn.
  const statusScrollRef = useRef<HTMLDivElement>(null)
  const [statusFade, setStatusFade] = useState({ left: false, right: false })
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
    pushToast({ message: msg, tone: tone === 'success' ? 'success' : tone === 'error' ? 'danger' : 'info' })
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
    const el = statusScrollRef.current
    if (!el) return
    const update = () => {
      const left = el.scrollLeft > 4
      const right = el.scrollWidth - el.clientWidth - el.scrollLeft > 4
      setStatusFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
    }
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [])

  // Đổi tab (kể cả do quét mã / tạo vận đơn) thì cuộn thanh để tab đang chọn luôn nhìn thấy.
  useEffect(() => {
    const el = statusScrollRef.current
    const active = el?.querySelector<HTMLElement>('[data-state=active]')
    if (!el || !active) return
    // Chỉ cuộn thanh tab (không cuộn cả trang như scrollIntoView).
    const bar = el.getBoundingClientRect()
    const item = active.getBoundingClientRect()
    if (item.left < bar.left) el.scrollLeft -= bar.left - item.left + 8
    else if (item.right > bar.right) el.scrollLeft += item.right - bar.right + 8
  }, [tab])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void listShippingCarriers()
        .then(setCarriers)
        .catch(() => setCarriers([]))
      void listCarrierStatuses()
        .then((rows) => {
          setGhnStatuses(rows)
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
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  const overdueCount = useMemo(() => shipments.filter(isShipmentDeliveryOverdue).length, [shipments])

  const counts = useMemo(() => {
    const byStatus: Record<string, number> = { packed: packedGroups.length }
    for (const shipment of shipments) {
      const key = tabOfShipmentStatus(shipment.status)
      byStatus[key] = (byStatus[key] ?? 0) + 1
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
      .filter((shipment) => tabOfShipmentStatus(shipment.status) === tab)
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
  const expressCarrier =
    selected?.kind === 'packed' && selected.group.requiresExpressCarrier === true
  // Tiki dropship: shipper Tiki tự tới lấy — không chọn hãng, không báo giá, không hẹn lấy (BE trả 409 SHP_MARKETPLACE_PICKUP).
  const marketplacePickup = selectedGroup?.platform === 'tiki'
  const noQuote = expressCarrier || marketplacePickup
  const expressDeadline = expressCarrier ? (selectedGroup?.deliveryDeadline ?? null) : null
  const expressClock = deliveryCountdown(expressDeadline, nowMs, vi)
  const addressSummary = [addrStreet, addrWard, addrProvince]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ')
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
    setAddrEditing(false)
    setRecipientHint(null)
  }

  useEffect(() => {
    addrEditedRef.current = false
    locationOverrideRef.current = {}
    if (!packedGroupId || expressCarrier || marketplacePickup || !carrierChoice) return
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
  }, [packedGroupId, carrierChoice, expressCarrier, marketplacePickup])

  useEffect(() => {
    if (noQuote) return
    if (!carrierChoice || !packedGroupId) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      const override = locationOverrideRef.current
      const location = {
        ...(override.street ? { street: override.street } : {}),
        ...(override.ward_name ? { ward_name: override.ward_name } : {}),
        ...(override.province_name ? { province_name: override.province_name } : {}),
        ...(override.phone ? { phone: override.phone } : {}),
      }
      setQuoteLoading(true)
      void quoteShippingGroup(packedGroupId, location)
        .then((quote) => {
          if (cancelled) return
          setQuoteLoading(false)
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
          setQuoteLoading(false)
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
  }, [carrierChoice, packedGroupId, quoteTick, expressCarrier, marketplacePickup])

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
      setTab(tabOfShipmentStatus(shipmentHit.status))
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
    if (selected.shipment.status === 'out_for_delivery') return 'deliver'
    if (selected.shipment.status === 'delivery_failed') return 'retry'
    return null
  }, [selected])

  const closeModal = () => {
    setModalMode(null)
    setProofFiles([])
  }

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
  const modalConfirmBlocked = failNoteMissing || retryOverrideMissing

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
    setActionBusy(true)
    try {
      if (modalMode === 'start' && selected.kind === 'packed') {
        const chosen = expressCarrier || marketplacePickup
          ? undefined
          : carriers.find((carrier) => carrier.code === carrierChoice)
        const created = await startShipment(selected.group.id, actionNote, {
          // Hỏa tốc / Tiki: không gửi hãng — BE tự chọn Ahamove / để shipper Tiki tới lấy.
          ...(chosen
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
        const createdTab = tabOfShipmentStatus(created.status)
        const nextTab = TABS.some((item) => item.id === createdTab) ? createdTab : 'out_for_delivery'
        setTab(nextTab)
        setSelectedKey(`shp:${created.id}`)
        setSearchParams({}, { replace: true })
      } else if (selected.kind === 'shipment') {
        const id = selected.shipment.id
        const version = selected.shipment.version
        const photoUrls = await uploadProofPhotos(proofFiles)
        if (modalMode === 'deliver') {
          const next = await deliverShipment(id, version, actionNote, photoUrls)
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
      await reload()
    } catch (err: unknown) {
      const reason =
        getApiErrorCode(err) === 'SHP_MARKETPLACE_PICKUP'
          ? vi
            ? 'Đơn Tiki do shipper Tiki tự tới lấy — không chọn hãng hay hẹn lấy hàng.'
            : 'Tiki orders are picked up by Tiki — no carrier or pickup scheduling.'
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
    // Gắn lại sau mỗi lần render để phím tắt luôn gọi hàm mới nhất.
  })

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
          ? 'Không qua hãng API — không có chữ ký tài xế'
          : 'Not booked through a carrier API — no driver signature'

  const chosenCarrier = marketplacePickup
    ? null
    : (carriers.find((carrier) => carrier.code === carrierChoice) ?? null)
  const chosenQuote = quotes.find((row) => row.serviceCode === serviceCode) ?? null
  // Mô phỏng: không có lựa chọn trùng trạng thái hãng hiện tại (BE từ chối → 409); mặc định chọn bước kế tiếp.
  const simulateShipmentId = selected?.kind === 'shipment' ? selected.shipment.id : ''
  const currentCarrierStatus = selected?.kind === 'shipment' ? (selected.shipment.carrierStatus ?? '') : ''
  const simulateOptions = ghnStatuses.filter((row) => row.status !== currentCarrierStatus)
  const currentStatusIndex = ghnStatuses.findIndex((row) => row.status === currentCarrierStatus)
  // Bước kế tiếp trong luồng thường: bỏ qua các bước thu tiền (hiếm), rơi về lựa chọn đầu nếu hết bước.
  const nextSimulateStatus =
    (currentStatusIndex >= 0
      ? ghnStatuses.slice(currentStatusIndex + 1).find((row) => !row.status.startsWith('money_collect'))
      : undefined) ?? simulateOptions[0]
  const simulateStatus =
    simulatePick?.shipmentId === simulateShipmentId &&
    simulateOptions.some((row) => row.status === simulatePick.status)
      ? simulatePick.status
      : (nextSimulateStatus?.status ?? '')
  // Hỏa tốc (Ahamove) và Tiki không chọn hãng; còn lại bắt buộc có hãng + dịch vụ còn bán được.
  const startBlocked =
    expressCarrier || marketplacePickup
      ? false
      : chosenCarrier === null || !chosenQuote || Boolean(chosenQuote.unavailableReason)
  // Chỉ nhóm có người nhận trùng / liên kết tay mới gộp chuyến được; có ít nhất 2 nhóm như vậy thì mới có chế độ chọn.
  const tripCandidates = useMemo(
    () => (tab === 'packed' ? packedGroups.filter(canJoinTrip) : []),
    [tab, packedGroups],
  )
  const canBatch = tripCandidates.length >= 2
  const batching = batchMode && canBatch
  const batchableCount = batching
    ? batchIds.filter((id) => tripCandidates.some((group) => group.id === id)).length
    : 0
  function leaveBatchMode(): void {
    setBatchMode(false)
    setBatchIds([])
  }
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
                      <Input controlSize="sm" className="text-xs" aria-label={vi ? 'Tỉnh / thành' : 'Province'}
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
                      />
                      <Input controlSize="sm" className="text-xs" aria-label={vi ? 'Phường' : 'Ward'}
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
                      />
                      <Input controlSize="sm" className="text-xs" aria-label={vi ? 'Số nhà, đường' : 'Street'}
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
                      />
                      <Input controlSize="sm" className="text-xs" aria-label={vi ? 'Số điện thoại' : 'Phone'}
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
    const shownTab = tabOfShipmentStatus(next.status)
    const nextTab = TABS.some((item) => item.id === shownTab) ? shownTab : tab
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
    const ids = batchIds.filter((id) => tripCandidates.some((group) => group.id === id))
    if (!chosenCarrier || !serviceCode || ids.length < 2) return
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
      leaveBatchMode()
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
        const label = ghnStatuses.find((row) => row.status === simulateStatus)?.label ?? simulateStatus
        showToast(vi ? `Đã mô phỏng hãng báo «${label}».` : `Simulated the carrier reporting “${label}”.`)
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
          <PageHeader
            className="min-w-0 flex-nowrap items-center"
            actionsClassName="min-w-0 flex-1 flex-nowrap"
            title={vi ? 'Giao hàng' : 'Shipping'}
            titleExtra={
              <Button
                onClick={() => void reload()}
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={vi ? 'Tải lại' : 'Refresh'}
              >
                <RefreshCw />
              </Button>
            }
            actions={
            <div
              ref={statusScrollRef}
              className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]"
              style={{
                maskImage: `linear-gradient(to right, ${statusFade.left ? 'transparent, black 28px' : 'black, black 0'}, ${statusFade.right ? 'black calc(100% - 28px), transparent' : 'black 100%, black 100%'})`,
              }}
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
              <Tabs
                value={tab}
                className="gap-0"
                onValueChange={(next) => {
                  setTab(next as QueueTab)
                  setSelectedKey(null)
                }}
              >
                <TabsList variant="segmented" className="max-w-none gap-0.5" aria-label={vi ? 'Lọc theo trạng thái' : 'Filter by status'}>
                  {TABS.map((item) => {
                    const count = counts[item.id] ?? 0
                    // Tab có việc cần xử lý đổi màu chip: giao thất bại, đang hoàn về, vận đơn quá hạn giao.
                    const overdue = item.id === 'out_for_delivery' ? overdueCount : 0
                    const tone =
                      (item.id === 'delivery_failed' && count > 0) || overdue > 0
                        ? 'danger'
                        : item.id === 'returning_to_warehouse' && count > 0
                          ? 'warning'
                          : 'default'
                    return (
                      <TabsTrigger
                        key={item.id}
                        value={item.id}
                        count={count}
                        countTone={tone}
                        title={overdue > 0 ? (vi ? `${String(overdue)} vận đơn quá hạn giao` : `${String(overdue)} overdue`) : undefined}
                        className={cn(
                          'group-data-[variant=segmented]/tabs:px-2 group-data-[variant=segmented]/tabs:data-[state=active]:font-semibold group-data-[variant=segmented]/tabs:data-[state=active]:text-primary',
                          count === 0 && 'data-[state=inactive]:opacity-60',
                        )}
                      >
                        {vi ? item.vi : item.en}
                      </TabsTrigger>
                    )
                  })}
                </TabsList>
              </Tabs>
            </div>
            }
          />

          <form onSubmit={handleScanSubmit} className="relative">
            <div className="flex h-11 w-full items-center rounded-lg border border-line-strong bg-surface px-4 transition-colors focus-within:border-[var(--ui-primary)] focus-within:ring-2 focus-within:ring-[var(--ui-primary)]/20">
              <BarcodeLineIcon className="text-ink" />
              <Input
                ref={scanInputRef}
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder={
                  vi
                    ? 'Quét hoặc nhập SHP-… / mã nhóm kiện …'
                    : 'Scan or enter SHP-… / group id …'
                }
                wrapperClassName="ml-3 min-w-0 flex-1"
                aria-label={vi ? 'Quét mã vận đơn' : 'Scan shipment code'}
                className="border-0 bg-transparent px-0 font-mono tabular-nums hover:border-0 focus-visible:outline-0"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </form>
        </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto portal-gutter pt-1 pb-6">
        <div className="mx-auto max-w-7xl space-y-4">

          {loadError && (
            <div className="rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-xs font-semibold text-danger">
              {loadError}
            </div>
          )}

          <div className="ship-bench grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="ship-bench-main space-y-3 lg:col-span-8">
                {/* Chọn hãng / cài đặt chỉ cần khi TẠO vận đơn mới (tab Chờ tạo vận đơn); vận đơn đã tạo có hãng cố định, thông tin ở cột phải. Riêng khung Tiki còn nút in nhãn Tiki nên hiện ở mọi tab. */}
                {tab === 'packed' || marketplacePickup ? (
                <>
                {marketplacePickup ? (
                  <div className="max-w-md space-y-2 rounded-lg border border-primary/40 bg-primary-soft p-3 text-xs text-primary">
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
                        <p className="font-mono text-xs">{order.platformOrderId}</p>
                        <MarketplaceLabelButtons orderId={order.id} vi={vi} compact />
                      </div>
                    ))}
                  </div>
                ) : expressCarrier ? (
                  <section className="space-y-2 rounded-lg border border-line bg-surface p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning">
                        <Zap aria-hidden className="size-3" />
                        {vi ? 'Hỏa tốc' : 'Express'}
                      </span>
                      <h3 className="text-sm font-semibold text-ink">
                        {vi ? 'Giao qua Ahamove' : 'Delivered via Ahamove'}
                      </h3>
                    </div>
                    {expressDeadline ? (
                      <p className="text-sm text-ink">
                        {vi ? 'Hẹn giao trước ' : 'Deliver by '}
                        <span className="font-semibold tabular-nums">{formatDateTime(expressDeadline)}</span>
                        {expressClock ? (
                          <span
                            className={cn(
                              'ml-2 text-xs font-medium',
                              expressClock.tone === 'late'
                                ? 'text-danger'
                                : expressClock.tone === 'soon'
                                  ? 'text-warning'
                                  : 'text-ink-muted',
                            )}
                          >
                            {expressClock.label}
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                    <p className="text-xs text-ink-muted">
                      {vi
                        ? 'Bấm Bắt đầu giao: hệ thống tự gọi Ahamove và báo về website. Không chọn hãng, không gộp chuyến.'
                        : 'Press Start delivery: the system books Ahamove and updates the website. No carrier choice, no shared trip.'}
                    </p>
                  </section>
                ) : (
                <>
                <section className="space-y-4 rounded-lg border border-line bg-surface p-4">
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-ink-muted">
                      {vi ? 'Hãng vận chuyển' : 'Carrier'}
                    </p>
                    {normalCarriers.length === 0 ? (
                      <Alert tone="warning">
                        {vi
                          ? 'Chưa có hãng vận chuyển nào đang bật. Nhờ Admin thêm hãng ở phần cài đặt.'
                          : 'No carrier is active. Ask an Admin to add one in settings.'}
                      </Alert>
                    ) : normalCarriers.length === 1 ? (
                      <p className="text-sm font-semibold text-ink">
                        {normalCarriers[0]?.name}
                        {normalCarriers[0]?.isSample ? (vi ? ' · cước mẫu' : ' · sample rate') : ''}
                      </p>
                    ) : (
                      <div className="max-w-xs">
                        <Select
                          aria-label={vi ? 'Hãng vận chuyển' : 'Carrier'}
                          controlSize="lg"
                          className="font-semibold"
                          value={carrierChoice}
                          onChange={(next) => {
                            setCarrierPick(next)
                            setQuotes([])
                            setServiceCode('')
                          }}
                          options={normalCarriers.map((carrier) => ({
                            value: carrier.code,
                            label: `${carrier.name}${carrier.isSample ? (vi ? ' · cước mẫu' : ' · sample rate') : ''}`,
                            hint: carrier.code,
                          }))}
                        />
                      </div>
                    )}
                  </div>

                  {chosenCarrier && selected?.kind === 'packed' ? (
                    <>
                      <div className="space-y-2 border-t border-line pt-3">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-xs font-medium text-ink-muted">
                            {vi ? 'Dịch vụ và cước' : 'Service and rate'}
                          </p>
                          <Button
                            onClick={() => setQuoteTick((n) => n + 1)}
                            variant="ghost"
                            size="sm"
                            icon={<RefreshCw aria-hidden />}
                            className="text-xs"
                          >
                            {vi ? 'Cập nhật báo giá' : 'Refresh quote'}
                          </Button>
                        </div>
                        {quoteError ? <Alert tone="danger">{quoteError}</Alert> : null}
                        {quoteLoading && quotes.length === 0 ? (
                          <p className="flex items-center gap-2 py-2 text-xs text-ink-muted">
                            <Spinner label="" />
                            {vi ? 'Đang lấy báo giá…' : 'Getting the quote…'}
                          </p>
                        ) : null}
                        <div className="space-y-2">
                          {quotes.map((quote) => {
                            const chosen = serviceCode === quote.serviceCode
                            return (
                              <Button
                                key={`${quote.carrierCode}-${quote.serviceCode}`}
                                disabled={Boolean(quote.unavailableReason)}
                                onClick={() => setServiceCode(quote.serviceCode)}
                                variant="secondary"
                                aria-pressed={chosen}
                                className={cn(
                                  'h-auto w-full items-start justify-between gap-3 px-3 py-2.5 text-left text-sm font-normal whitespace-normal',
                                  chosen && 'border-primary bg-primary-soft',
                                  quote.unavailableReason && 'cursor-not-allowed opacity-60',
                                )}
                              >
                                <span className="min-w-0">
                                  <span className="flex items-center gap-1.5 font-semibold text-ink">
                                    {chosen ? <Check aria-hidden className="size-4 shrink-0 text-primary" /> : null}
                                    {quote.serviceName}
                                  </span>
                                  <span className="mt-0.5 block text-xs text-ink-subtle">
                                    {quote.etaMinDays}–{quote.etaMaxDays} {vi ? 'ngày' : 'days'}
                                    {quote.isSample ? (vi ? ' · cước mẫu' : ' · sample') : ''}
                                    {quote.isLive ? (vi ? ' · giá hãng' : ' · live') : ''}
                                  </span>
                                  {quote.unavailableReason ? (
                                    <span className="mt-1 block text-xs text-danger">{quote.unavailableReason}</span>
                                  ) : null}
                                  {quote.assumptions.length > 0 ? (
                                    <span className="mt-1 block text-xs text-ink-muted">
                                      {quote.assumptions.join(' · ')}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="shrink-0 font-semibold tabular-nums text-ink">
                                  {formatCurrency(quote.totalCostVnd)}
                                </span>
                              </Button>
                            )
                          })}
                        </div>
                      </div>

                      <div className="space-y-2 border-t border-line pt-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 text-sm">
                            <p className="text-xs font-medium text-ink-muted">{vi ? 'Giao tới' : 'Deliver to'}</p>
                            <p className="text-ink">
                              {addressSummary || (vi ? 'Chưa có địa chỉ' : 'No address yet')}
                            </p>
                            {addrPhone ? <p className="text-xs tabular-nums text-ink-muted">{addrPhone}</p> : null}
                            {recipientHint?.isDemo ? (
                              <p className="mt-1 inline-flex rounded-full border border-info/40 bg-info-soft px-2 py-0.5 text-xs font-semibold text-info">
                                {vi ? 'Địa chỉ mô phỏng' : 'Demo address'}
                                {recipientHint.demoSeq !== null ? ` #${String(recipientHint.demoSeq)}` : ''}
                              </p>
                            ) : null}
                          </div>
                          {recipientHint?.errorMessage ? null : (
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={addrEditing ? <Check aria-hidden /> : <Pencil aria-hidden />}
                              onClick={() => setAddrEditing((open) => !open)}
                              className="shrink-0 text-xs"
                            >
                              {addrEditing ? (vi ? 'Xong' : 'Done') : vi ? 'Sửa địa chỉ' : 'Edit address'}
                            </Button>
                          )}
                        </div>
                        {recipientHint?.errorMessage ? (
                          <Alert tone="danger">{recipientHint.errorMessage}</Alert>
                        ) : null}
                        {addrEditing || recipientHint?.errorMessage ? (
                          <div className="space-y-2">
                            {addressFields()}
                            <p className="text-xs text-ink-subtle">
                              {vi
                                ? 'Địa chỉ sửa tay áp dụng cho mọi kiện của vận đơn này. Sửa xong bấm Cập nhật báo giá.'
                                : 'A manual address applies to every parcel on this shipment. Refresh the quote after editing.'}
                            </p>
                          </div>
                        ) : null}
                        {namesDiffer ? (
                          <Alert tone="info">
                            {vi
                              ? `Nhóm gộp nhiều người nhận — vận đơn có kiện của ${String(selectedGroup?.recipientNames.length ?? 0)} người nhận, mỗi kiện một mã hãng riêng. Địa chỉ sửa tay áp dụng mọi kiện.`
                              : `Merged group with ${String(selectedGroup?.recipientNames.length ?? 0)} recipients — each parcel has its own carrier code. A manual address applies to every parcel.`}
                          </Alert>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                </section>
                </>
                )}

                {tab === 'packed' ? (
                <details className="rounded-lg border border-line bg-surface-alt px-3 py-2 text-xs">
                    <summary className="cursor-pointer font-semibold text-ink">
                      {vi ? 'Cài đặt hãng và chiến lược' : 'Carrier and strategy settings'}
                    </summary>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-ink-muted">{vi ? 'Chiến lược' : 'Strategy'}</span>
                        <Select
                          aria-label={vi ? 'Chiến lược' : 'Strategy'}
                          wrapperClassName="w-44"
                          className="w-44"
                          value={shipStrategy}
                          onChange={(next) => setShipStrategy(next as 'cheapest' | 'fastest' | 'fixed')}
                          options={[
                            { value: 'cheapest', label: vi ? 'Rẻ nhất' : 'Cheapest' },
                            { value: 'fastest', label: vi ? 'Nhanh nhất' : 'Fastest' },
                            { value: 'fixed', label: vi ? 'Cố định' : 'Fixed' },
                          ]}
                        />
                      </label>
                      {isAdmin ? (
                        <Button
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
                        >
                          {vi ? 'Lưu chiến lược' : 'Save strategy'}
                        </Button>
                      ) : null}
                      <div className="w-full space-y-1 border-t border-line pt-3 text-xs">
                        <p className="font-semibold text-ink">
                          {vi ? 'Người gửi trên nhãn' : 'Sender on label'}
                        </p>
                        <p className="text-ink-muted">
                          {vi ? 'Tên' : 'Name'}: {senderName || '—'}
                        </p>
                        <p className="text-ink-muted">
                          {vi ? 'SĐT' : 'Phone'}: {senderPhone || '—'}
                        </p>
                        <p className="text-ink-muted">
                          {vi ? 'Địa chỉ' : 'Address'}: {senderAddress || '—'}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {vi
                            ? 'Sửa người gửi ở Cài đặt đóng gói & AI (chủ shop / Admin).'
                            : 'Edit sender on Packaging Rules (Store Owner / Admin).'}
                        </p>
                      </div>
                      {isAdmin && chosenCarrier && chosenCarrier.kind !== 'live' ? (
                        <Button
                          disabled={actionBusy}
                          onClick={() => {
                            setActionBusy(true)
                            void updateShippingCarrier(chosenCarrier.id, { is_active: false })
                              .then(() => listShippingCarriers())
                              .then((rows) => {
                                setCarriers(rows)
                                setCarrierPick('')
                                showToast(vi ? 'Đã tắt hãng.' : 'Carrier deactivated.')
                              })
                              .catch((err: unknown) => showToast(formatApiError(err)))
                              .finally(() => setActionBusy(false))
                          }}
                          variant="secondary"
                        >
                          {vi ? 'Tắt hãng đang chọn' : 'Deactivate selected carrier'}
                        </Button>
                      ) : null}
                    </div>
                    {isAdmin ? (
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <Input wrapperClassName="w-36" aria-label={vi ? 'Mã hãng' : 'Carrier code'}
                          className="w-36 font-mono"
                          
                          value={sampleCode}
                          onChange={(event) => setSampleCode(event.target.value.toUpperCase())}
                          placeholder="SAMPLE-CODE"
                        />
                        <Input wrapperClassName="w-40" aria-label={vi ? 'Tên hãng' : 'Carrier name'}
                          className="w-40"
                          
                          value={sampleName}
                          onChange={(event) => setSampleName(event.target.value)}
                          placeholder={vi ? 'Tên hãng' : 'Carrier name'}
                        />
                        <Button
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
                          variant="secondary"
                        >
                          {vi ? 'Thêm hãng mẫu' : 'Add sample carrier'}
                        </Button>
                      </div>
                    ) : null}
                    {compareText ? (
                      <pre className="mt-2 whitespace-pre-wrap text-xs text-ink-muted">
                        {compareText}
                      </pre>
                    ) : null}
                </details>
                ) : null}
                </>
                ) : null}

                <div className={cn('flex items-baseline justify-between gap-3', tab === 'packed' && 'border-t border-line pt-3')}>
                  <h3 className="font-bold text-sm text-ink">
                    {vi ? 'Hàng đợi' : 'Queue'}
                  </h3>
                  <div className="flex items-center gap-3">
                    <p className="text-xs text-ink-muted">
                      {vi ? 'Kiện đang chọn: ' : 'Selected: '}
                      <span className="font-bold text-ink font-mono tabular-nums">
                        {sessionTotalWeight}
                      </span>
                    </p>
                    {tab === 'packed' && canBatch ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Users aria-hidden />}
                        onClick={() => (batching ? leaveBatchMode() : setBatchMode(true))}
                      >
                        {batching ? (vi ? 'Thoát chọn nhiều' : 'Exit multi-select') : vi ? 'Giao chung chuyến' : 'Shared trip'}
                      </Button>
                    ) : null}
                  </div>
                </div>

                {batching ? (
                  <Alert
                    tone="info"
                    title={vi ? 'Chọn các nhóm giao chung một chuyến' : 'Pick the groups for one shared trip'}
                    actions={
                      <>
                        <Button
                          size="sm"
                          disabled={
                            actionBusy || startBlocked || batchableCount < 2 || !chosenCarrier || !serviceCode
                          }
                          onClick={() => void runBatch()}
                        >
                          {vi ? `Tạo chuyến (${String(batchableCount)} nhóm)` : `Create trip (${String(batchableCount)} groups)`}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={leaveBatchMode}>
                          {vi ? 'Bỏ chọn' : 'Cancel'}
                        </Button>
                      </>
                    }
                  >
                    {batchableCount < 2
                      ? vi
                        ? 'Tích ít nhất 2 nhóm cùng người nhận. Nhóm không gộp được bị khoá, rê chuột để xem lý do.'
                        : 'Tick at least 2 groups for the same recipient. Locked groups cannot join; hover to see why.'
                      : !chosenCarrier || !serviceCode
                        ? vi
                          ? 'Chọn hãng và dịch vụ ở cột bên phải, rồi tạo chuyến.'
                          : 'Choose a carrier and service on the right, then create the trip.'
                        : vi
                          ? 'Cả chuyến dùng chung hãng, dịch vụ và giờ lấy hàng đang chọn.'
                          : 'The whole trip uses the carrier, service and pickup time selected.'}
                  </Alert>
                ) : null}

                <div className="overflow-x-auto rounded-lg border border-line bg-surface">
                  <Table containerClassName="contents" className="text-left">
                    <TableHeader>
                      <TableRow className="border-b border-line bg-surface-alt text-xs uppercase hover:bg-surface-alt">
                        {batching ? (
                          <TableHead className="w-10 px-3.5 py-3">
                            <span className="sr-only">{vi ? 'Chọn giao chung chuyến' : 'Select for shared trip'}</span>
                          </TableHead>
                        ) : null}
                        <TableHead className="px-3.5 py-3">{vi ? 'MÃ VẬN ĐƠN' : 'WAYBILL'}</TableHead>
                        <TableHead className="px-3.5 py-3">{vi ? 'MÃ NHÓM KIỆN' : 'GROUP ID'}</TableHead>
                        <TableHead className="px-3.5 py-3">{vi ? 'TRỌNG LƯỢNG' : 'WEIGHT'}</TableHead>
                        <TableHead className="px-3.5 py-3">{vi ? 'ĐIỂM ĐẾN' : 'DESTINATION'}</TableHead>
                        <TableHead className="px-3.5 py-3 text-right sm:text-left">
                          {vi ? 'TRẠNG THÁI' : 'STATUS'}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="divide-y divide-line text-xs">
                      {loading ? (
                        <TableRow>
                          <TableCell colSpan={batching ? 6 : 5} className="py-8 text-center text-ink-muted">
                            <LoadingSkeleton label={vi ? 'Đang tải hàng đợi…' : 'Loading queue…'} />
                          </TableCell>
                        </TableRow>
                      ) : visibleRows.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={batching ? 6 : 5} className="py-8 text-center text-ink-muted">
                            {tab === 'packed'
                              ? vi
                                ? 'Chưa có nhóm packed. Packaging cần niêm phong đủ các kiện trước.'
                                : 'No packed groups. Packaging must confirm packed first.'
                              : vi
                                ? 'Không có vận đơn ở trạng thái này.'
                                : 'No shipments in this status.'}
                          </TableCell>
                        </TableRow>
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
                            <TableRow
                              key={row.key}
                              selected={active}
                              tabIndex={0}
                              onClick={() => setSelectedKey(row.key)}
                              onKeyDown={(event) => {
                                if (event.target !== event.currentTarget) return
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault()
                                  setSelectedKey(row.key)
                                }
                              }}
                              className="cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                              title={vi ? 'Nhấp để chọn kiện này' : 'Click to select this package'}
                            >
                              {batching ? (
                                <TableCell className="w-10 px-3.5 py-3">
                                  {row.kind === 'packed' ? (
                                    <Checkbox
                                      checked={batchIds.includes(row.group.id)}
                                      disabled={!canJoinTrip(row.group)}
                                      aria-label={
                                        vi
                                          ? `Giao chung chuyến: ${displayRef(row.group.groupCode)}`
                                          : `Shared trip: ${displayRef(row.group.groupCode)}`
                                      }
                                      title={canJoinTrip(row.group) ? undefined : tripBlockReason(row.group, vi)}
                                      onClick={(event) => event.stopPropagation()}
                                      onChange={() => {
                                        const id = row.group.id
                                        setBatchIds((current) =>
                                          current.includes(id)
                                            ? current.filter((item) => item !== id)
                                            : [...current, id],
                                        )
                                      }}
                                    />
                                  ) : null}
                                </TableCell>
                              ) : null}
                              <TableCell className="py-3 px-3.5">
                                <div className="flex items-center gap-2">
                                  <BarcodeLineIcon className="text-ink-subtle" />
                                  {waybill ? (
                                    <span className="font-mono tabular-nums font-bold text-ink">
                                      {waybill}
                                    </span>
                                  ) : (
                                    <span className="whitespace-nowrap text-xs text-ink-subtle">
                                      {vi ? 'Chưa có mã' : 'No code yet'}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="py-3 px-3.5 font-mono tabular-nums text-ink-muted">
                                {displayRef(row.kind === 'packed' ? row.group.groupCode : row.shipment.orderGroupCode)}
                              </TableCell>
                              <TableCell className="py-3 px-3.5 whitespace-nowrap tabular-nums font-medium text-ink">
                                {groupId in packRecByGroupId
                                  ? formatKg(boxWeightKg(packRecByGroupId[groupId] ?? null))
                                  : '…'}
                              </TableCell>
                              <TableCell className="py-3 px-3.5">
                                <div className="flex items-center gap-1.5 text-ink-muted">
                                  {row.kind === 'packed' ? null : <MapPin className="h-3.5 w-3.5 text-ink-subtle shrink-0" />}
                                  <span
                                    className={`max-w-[9rem] truncate 2xl:max-w-[14rem] ${row.kind === 'packed' ? 'text-ink-subtle' : ''}`}
                                    title={rowDestination(row, vi)}
                                  >
                                    {rowDestination(row, vi)}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell className="py-3 px-3.5 text-right sm:text-left">
                                <div className="flex flex-col items-end gap-1 sm:items-start">
                                <StatusBadge
                                  domain="shipment"
                                  status={rowStatus}
                                  locale={vi ? 'vi' : 'en'}
                                  className="gap-1 whitespace-nowrap font-semibold"
                                  icon={
                                    isDone && rowStatus === 'delivered' ? (
                                      <Check className="h-3 w-3 stroke-[3]" aria-hidden />
                                    ) : null
                                  }
                                />
                                {row.kind === 'shipment' &&
                                isShipmentDeliveryOverdue(row.shipment) ? (
                                  <span className="inline-flex rounded border border-danger/40 bg-danger-soft px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-danger">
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
                                {row.kind === 'shipment' && isAhamoveCode(row.shipment.carrierCode) ? (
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
                              </TableCell>
                            </TableRow>
                          )
                        })
                      )}
                    </TableBody>
                  </Table>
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
              <div className="ship-summary-card rounded-lg border border-line bg-surface p-5 shadow-sm">
              <div className="pack-bench-head -mx-5 -mt-5 mb-4 rounded-t-lg border-b border-line bg-surface-alt p-3">
                <div className="min-w-0 flex-1">
                  <p className="pack-bench-kicker">
                    {vi ? 'Tổng hợp kiện đang chọn' : 'Selected package'}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <h2 className="font-mono text-base font-bold tabular-nums tracking-tight text-ink sm:text-lg">
                      {panelCode}
                    </h2>
                    {slaBadge ? (
                      <span
                        className={
                          slaBadge.tone === 'overdue'
                            ? 'inline-flex items-center gap-1 rounded-full border border-danger/40 bg-danger-soft px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-danger'
                            : slaBadge.tone === 'soon'
                              ? 'inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning-soft px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-warning'
                              : 'inline-flex items-center gap-1 rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-success'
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
                    <p className="mt-1 text-xs text-ink-subtle">
                      {vi ? 'Hạn giao' : 'Deadline'}:{' '}
                      <span className="font-medium text-ink">
                        {formatDateTime(selectedDueAt)}
                      </span>
                    </p>
                  ) : null}
                  {selected?.kind === 'shipment' && (selected.shipment.shipperName || selected.shipment.shipperPhone) ? (
                    <p className="mt-1 text-xs text-ink-subtle">
                      {vi ? 'Tài xế' : 'Driver'}:{' '}
                      <span className="font-medium text-ink">
                        {selected.shipment.shipperName ?? '—'}
                        {selected.shipment.shipperPhone ? ` · ${selected.shipment.shipperPhone}` : ''}
                      </span>
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-3.5">
                <div className="space-y-1.5 rounded-lg border border-line bg-surface-alt p-3">
                  <div className="flex items-center justify-between text-xs sm:text-sm">
                    <span className="text-ink-muted">
                      {vi ? 'Lượt giao' : 'Delivery attempts'}
                    </span>
                    <span className="font-mono text-sm font-bold tabular-nums text-ink">
                      {attemptText} {vi ? 'lần' : 'tries'}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-line/80">
                    <div
                      className="h-full rounded-full bg-success transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="text-xs leading-tight text-ink-muted">
                    {lastReason
                      ? `${vi ? 'Lý do gần nhất: ' : 'Last reason: '}${lastReason}`
                      : vi
                        ? 'Chưa có lần thất bại. Coordinator bấm nút dưới để đổi trạng thái.'
                        : 'No failure yet. Use the footer actions to update status.'}
                  </p>
                  {selectedReturns.length > 0 ? (
                    <div className="space-y-1 pt-1">
                      <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                        {vi ? 'Phiếu trả hàng' : 'Return slips'}
                      </p>
                      {selectedReturns.map((slip) => {
                        const label = RETURN_STATUS_LABELS[slip.status]
                        return (
                          <p key={`${slip.rmaCode}-${slip.status}`} className="text-xs text-ink">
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
                <div className="grid grid-cols-2 gap-2.5 pt-0.5">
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
                  <div className={`${weightCellClass} order-last col-span-2`}>
                    <span className={weightLabelClass}>
                      {vi ? 'Kích thước thùng' : 'Box size'}
                      {sessionWeights.boxSizes.length > 1 ? ` · ${String(sessionWeights.boxSizes.length)} ${vi ? 'kiện' : 'parcels'}` : ''}
                    </span>
                    {sessionWeights.boxSizes.length === 0 ? (
                      <p className={`${weightValueClass} font-semibold`}>—</p>
                    ) : (
                      sessionWeights.boxSizes.map((size, i) => (
                        <p key={i} className="mt-1.5 text-sm font-semibold tabular-nums text-ink">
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
                      <p className="mt-1 text-xs font-medium text-warning">
                        {vi ? 'Thùng to so với hàng — phí ship tính theo kích thước' : 'Box is large for its contents — charged by size'}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1.5 rounded-lg border border-line bg-surface-alt p-3">
                  <span className="block text-xs font-bold tracking-wider text-primary uppercase sm:text-xs">
                    {vi ? 'Dòng thời gian vận đơn' : 'Shipment timeline'}
                  </span>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {events.length === 0 ? (
                      <p className="text-ink-subtle">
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
                          <span className="min-w-0 text-ink">
                            {eventLabel(event.eventType, vi)}
                            {event.actorId === 'system' ? (vi ? ' · Hệ thống' : ' · System') : ''}
                            {event.reasonLabel ? ` · ${event.reasonLabel}` : ''}
                          </span>
                          <span className="shrink-0 font-mono text-ink-subtle">
                            {event.occurredAt ? formatDateTime(event.occurredAt) : ''}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border border-line bg-surface-alt p-3">
                  {carrierManaged && selected?.kind === 'shipment' ? (
                    <div className="mb-3 space-y-2">
                      <span className="block text-xs font-bold tracking-wider text-primary uppercase">
                        {vi ? 'Hãng vận chuyển' : 'Carrier'}
                      </span>
                      <p className="text-xs text-ink">
                        {selected.shipment.carrierName ?? selected.shipment.carrierCode} ·{' '}
                        {selected.shipment.carrierStatusLabel ?? selected.shipment.carrierStatus ?? '—'}
                        {selected.shipment.estimatedCostVnd != null
                          ? ` · ${formatCurrency(selected.shipment.estimatedCostVnd)}`
                          : ''}
                      </p>
                      {carrierBookingProblems(selected.shipment, vi).length > 0 ? (
                        // AOFP-325 — lỗi đặt hãng: câu cho người đọc + nút chính sửa địa chỉ rồi tạo lại.
                        <div role="alert" className="space-y-2 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
                          {carrierBookingProblems(selected.shipment, vi).map((line) => (
                            <p key={line} className="font-medium">{line}</p>
                          ))}
                          {fixingShipmentId === selected.shipment.id ? (
                            <div className="space-y-2">
                              {addressFields()}
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  disabled={actionBusy}
                                  onClick={() => void runCarrier('location')}
                                  size="sm"
                                  className="text-xs"
                                >
                                  {vi ? 'Gửi địa chỉ và tạo lại ở hãng' : 'Send address and rebook'}
                                </Button>
                                <Button
                                  disabled={actionBusy}
                                  onClick={() => setFixingShipmentId(null)}
                                  variant="secondary"
                                  size="sm"
                                  className="text-xs"
                                >
                                  {vi ? 'Thôi' : 'Cancel'}
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              disabled={actionBusy}
                              onClick={() => {
                                const loc = selected.shipment.toLocation
                                setAddrStreet(loc?.street ?? '')
                                setAddrWard(loc?.wardName ?? '')
                                setAddrProvince(loc?.provinceName ?? '')
                                setAddrPhone(loc?.phone ?? '')
                                setFixingShipmentId(selected.shipment.id)
                              }}
                              size="sm"
                              className="text-xs"
                            >
                              {vi ? 'Sửa địa chỉ và tạo lại' : 'Fix address and rebook'}
                            </Button>
                          )}
                        </div>
                      ) : null}
                      {selected.shipment.carrierIncident ? (
                        <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
                          {vi
                            ? `Hãng báo sự cố: ${selected.shipment.carrierIncidentLabel ?? humanCarrierError(selected.shipment.carrierIncident)}. Liên hệ ${selected.shipment.carrierName ?? 'hãng'} để xử lý.`
                            : `Carrier reported an incident: ${selected.shipment.carrierIncidentLabel ?? selected.shipment.carrierIncident}. Contact ${selected.shipment.carrierName ?? 'the carrier'}.`}
                        </p>
                      ) : null}
                      {namesDiffer ? (
                        <p className="rounded-lg border border-primary/40 bg-primary-soft px-2 py-1.5 text-xs font-medium text-primary">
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
                          <p key={parcel.parcelNo} className="font-mono text-xs text-ink-subtle">
                            {line}
                            {parcel.sortCode ? ` · ${parcel.sortCode}` : ''}
                            {parcel.carrierStatus === 'cancel' ? (vi ? ' · đã hủy ở hãng — bấm "Tạo lại ở hãng"' : ' · cancelled at carrier — press "Rebook at carrier"') : ''}
                            {parcel.bookingError ? ` · ${humanCarrierError(parcel.bookingError)}` : ''}
                          </p>
                        )
                      })}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          disabled={actionBusy}
                          onClick={() => void runCarrier('sync')}
                          title={vi ? 'Hỏi hãng trạng thái mới nhất (dự phòng khi hãng chưa báo về)' : 'Ask the carrier for the latest status (fallback when it has not reported)'}
                          variant="secondary"
                          size="sm"
                          className="text-xs"
                        >
                          {vi ? 'Cập nhật từ hãng' : 'Refresh from carrier'}
                        </Button>
                        <Button
                          disabled={actionBusy}
                          onClick={() => void runCarrier('label')}
                          variant="secondary"
                          size="sm"
                          className="text-xs"
                        >
                          {vi ? 'Nhãn hãng' : 'Carrier label'}
                        </Button>
                        {hasUnbookedParcels(selected.shipment) ? (
                          <Button
                            disabled={actionBusy}
                            onClick={() => void runCarrier('book')}
                            variant="secondary"
                            size="sm"
                            className="text-xs"
                          >
                            {vi ? 'Tạo lại ở hãng' : 'Rebook at carrier'}
                          </Button>
                        ) : null}
                        {selected.shipment.status === 'awaiting_pickup' ? (
                          <Button
                            disabled={actionBusy}
                            onClick={() => setConfirmCarrierCancel(true)}
                            variant="secondary"
                            size="sm"
                            className="border-danger/40 text-xs text-danger"
                          >
                            {vi ? 'Huỷ ở hãng' : 'Cancel at carrier'}
                          </Button>
                        ) : null}
                      </div>
                      {/* AOFP-325 — chỉ hiện khi BE bật cờ mô phỏng (danh sách không rỗng) và hãng còn đổi được trạng thái. */}
                      {simulateOptions.length > 0 && !CARRIER_TERMINAL_STATUSES.includes(selected.shipment.status) ? (
                        <div className="space-y-2 rounded-lg border border-dashed border-line bg-surface-alt p-3">
                          <div>
                            <p className="text-xs font-semibold text-ink">
                              {vi ? 'Mô phỏng hãng báo trạng thái' : 'Simulate a carrier update'}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {vi
                                ? 'Chỉ đổi trạng thái trong OptiPack như thể hãng vừa báo, không gửi gì cho hãng.'
                                : 'Only changes the status in OptiPack as if the carrier had reported it. Nothing is sent to the carrier.'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Select
                              aria-label={vi ? 'Trạng thái hãng báo' : 'Carrier status to simulate'}
                              controlSize="sm"
                              wrapperClassName="min-w-0 flex-1"
                              className="w-full text-xs"
                              value={simulateStatus}
                              onChange={(next) => setSimulatePick({ shipmentId: simulateShipmentId, status: next })}
                              options={simulateOptions.map((row) => ({ value: row.status, label: row.label }))}
                            />
                            <Button
                              disabled={actionBusy || !simulateStatus}
                              onClick={() => void runCarrier('simulate')}
                              variant="secondary"
                              size="sm"
                              className="shrink-0 text-xs"
                            >
                              {vi ? 'Áp dụng' : 'Apply'}
                            </Button>
                          </div>
                        </div>
                      ) : null}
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
                  <span className="block text-xs font-bold tracking-wider text-primary uppercase sm:text-xs">
                    {vi ? 'Xác nhận trên hệ thống' : 'System confirmation'}
                  </span>
                  <div className="flex flex-col items-center justify-center rounded-lg border border-line bg-surface px-3 py-2.5 text-center">
                    <StylusSignatureGraphic />
                    <p className="mt-1 text-xs text-ink-muted">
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

      <footer className="ship-foot relative z-30 flex w-full shrink-0 items-center border-t border-line bg-surface portal-gutter py-3">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button
              onClick={handleExportManifest}
              variant="secondary"
              size="sm"
              className="shrink-0 whitespace-nowrap text-xs"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-snug">
                {vi ? 'Xuất biên bản (CSV)' : 'Export queue (CSV)'}
              </span>
              <KbdHint>Ctrl+E</KbdHint>
            </Button>

            <Button
              onClick={handlePrintHandover}
              variant="secondary"
              size="sm"
              className="shrink-0 whitespace-nowrap text-xs"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-snug">
                {vi ? 'In phiếu bàn giao' : 'Print handover slip'}
              </span>
              <KbdHint>Ctrl+P</KbdHint>
            </Button>

            {canPrintPackingSlip ? (
              <Button
                disabled={!documentGroupId || actionBusy}
                onClick={() => {
                  if (!documentGroupId) return
                  void openShippingDocument(
                    `/documents/packing-slip/${encodeURIComponent(documentGroupId)}`,
                  ).catch((err: unknown) => showToast(formatApiError(err)))
                }}
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap text-xs"
              >
                <Printer className="h-3.5 w-3.5 shrink-0" />
                {vi ? 'Phiếu đóng gói' : 'Packing slip'}
              </Button>
            ) : null}
            <Button
              disabled={!documentGroupId || actionBusy}
              onClick={() => {
                if (!documentGroupId) return
                void openShippingDocument(
                  `/documents/shipping-label/${encodeURIComponent(documentGroupId)}`,
                ).catch((err: unknown) => showToast(formatApiError(err)))
              }}
              variant="secondary"
              size="sm"
              className="shrink-0 whitespace-nowrap text-xs"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              {vi ? 'Nhãn PDF' : 'PDF label'}
            </Button>
            {selected?.kind === 'shipment' && selected.shipment.tripCode ? (
              <Button
                disabled={actionBusy}
                onClick={() => {
                  const trip = selected.kind === 'shipment' ? selected.shipment.tripCode : null
                  if (!trip) return
                  void openShippingDocument(`/documents/manifest/${encodeURIComponent(trip)}`).catch(
                    (err: unknown) => showToast(formatApiError(err)),
                  )
                }}
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap text-xs"
              >
                <Printer className="h-4 w-4 shrink-0" />
                {vi ? 'Bảng kê chuyến' : 'Trip manifest'}
              </Button>
            ) : null}
            {packedGroupId && !expressCarrier && chosenCarrier && serviceCode ? (
              <Button
                disabled={actionBusy}
                onClick={() => void runCompare()}
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap text-xs"
              >
                {vi ? 'So chi phí thùng' : 'Compare box cost'}
              </Button>
            ) : null}
            {documentGroupId ? (
              <Button
                disabled={actionBusy}
                onClick={() => void lookupGroup()}
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap text-xs"
              >
                <Folder className="h-3.5 w-3.5 shrink-0" />
                {vi ? 'Vận đơn của nhóm' : 'Group shipment'}
              </Button>
            ) : null}
            {selected?.kind === 'shipment' && !marketplacePickup ? (
              <label className="inline-flex items-center gap-2 text-xs">
                <span className="shrink-0 font-medium text-ink-muted">{vi ? 'Hẹn lấy hàng' : 'Pickup at'}</span>
                <Input aria-label={vi ? 'Giờ lấy hàng' : 'Pickup time'} wrapperClassName="w-56" className="w-56"
                  
                  type="datetime-local"
                  value={pickupAt}
                  onChange={(event) => setPickupAt(event.target.value)}
                />
                <Button
                  disabled={actionBusy || !pickupAt}
                  onClick={() => void savePickup()}
                  variant="secondary"
                  size="sm"
                  className="shrink-0 whitespace-nowrap text-xs"
                >
                  {vi ? 'Lưu lịch lấy' : 'Save pickup'}
                </Button>
              </label>
            ) : null}
            {isAdmin ? (
              <Button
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
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap text-xs"
              >
                {vi ? 'Quét quá hạn' : 'Scan overdue'}
              </Button>
            ) : null}
            {isAdmin &&
            selected?.kind === 'shipment' &&
            selected.shipment.status === 'returning_to_warehouse' ? (
              <Button
                disabled={actionBusy}
                onClick={() => void receiveAtWarehouse()}
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap text-xs"
              >
                {vi ? 'Nhận hàng hoàn' : 'Receive return'}
              </Button>
            ) : null}

            {selected?.kind === 'shipment' &&
            !selected.shipment.carrierManaged &&
            selected.shipment.status === 'out_for_delivery' ? (
              <Button
                onClick={() => {
                  setFailReason(reasonCodes[0]?.code ?? 'customer_unreachable')
                  setModalMode('fail')
                }}
                variant="secondary"
                size="sm"
                className="shrink-0 border-danger/40 text-xs whitespace-nowrap text-danger hover:bg-danger-soft"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {vi ? 'Giao thất bại' : 'Mark failed'}
              </Button>
            ) : null}
          </div>

          <div className="shrink-0">
            <Button
              disabled={
                !primaryAction ||
                actionBusy ||
                (primaryAction === 'start' && (boxWeightKg(packRec) <= 0 || startBlocked))
              }
              onClick={() => primaryAction && setModalMode(primaryAction)}
              size="lg"
              loading={actionBusy}
              icon={<CheckCircle2 />}
              className={cn(
                'h-auto min-h-11 w-full py-2.5 font-semibold sm:w-auto',
                primaryAction === 'deliver' && 'bg-success hover:bg-success hover:opacity-90',
              )}
            >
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
                      : selected?.kind === 'shipment' && selected.shipment.carrierManaged
                        ? vi
                          ? 'Hãng đang xử lý vận đơn'
                          : 'Carrier is handling this shipment'
                        : vi
                          ? 'Không có thao tác ở trạng thái này'
                          : 'No action for this status'}
              </span>
              {primaryAction ? <KbdHint onPrimary>Ctrl+Enter</KbdHint> : null}
            </Button>
          </div>
        </div>
      </footer>

      <Modal
        open={resultDialog !== null}
        onClose={() => setResultDialog(null)}
        role="alertdialog"
        size="sm"
        title={resultDialog?.title ?? ''}
        closeLabel={vi ? 'Đóng' : 'Close'}
        footer={
          <Button data-autofocus onClick={() => setResultDialog(null)}>
            {vi ? 'Đóng' : 'Close'}
          </Button>
        }
      >
        {resultDialog ? (
          <div className="text-center">
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
                resultDialog.tone === 'success'
                  ? 'bg-success-soft text-success'
                  : resultDialog.tone === 'warning'
                    ? 'bg-warning-soft text-warning'
                    : 'bg-danger-soft text-danger'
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
            <p className="mt-3 text-sm text-ink-muted">{resultDialog.message}</p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={modalMode !== null}
        onClose={closeModal}
        busy={actionBusy}
        dirty={Boolean(actionNote.trim() || proofFiles.length)}
        icon={<Truck className="size-5 text-primary" />}
        title={
          modalMode === 'start'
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
                          : 'Confirm retry'
        }
        closeLabel={vi ? 'Đóng' : 'Close'}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              {vi ? 'Hủy' : 'Cancel'}
            </Button>
            <Button disabled={actionBusy || modalConfirmBlocked} onClick={() => void runAction()}>
              {actionBusy ? (vi ? 'Đang gửi…' : 'Sending…') : vi ? 'Xác nhận' : 'Confirm'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink-muted">
          <p>
            {modalMode === 'start'
              ? marketplacePickup
                ? vi
                  ? 'Đơn Tiki dropship: shipper Tiki tự tới lấy, không chọn hãng.'
                  : 'Tiki dropship: a Tiki courier picks up, no carrier choice.'
              : expressCarrier
                ? vi
                  ? 'Đơn hỏa tốc: giao qua Ahamove, hệ thống tự gọi hãng. Không chọn hãng.'
                  : 'Express order: delivered via Ahamove, booked automatically. No carrier choice.'
                : chosenCarrier
                ? vi
                  ? `Tạo vận đơn qua ${chosenCarrier.name}${chosenQuote ? ` · ${formatCurrency(chosenQuote.totalCostVnd)}` : ''}.`
                  : `Create a shipment with ${chosenCarrier.name}.`
                : vi
                  ? 'Chọn hãng vận chuyển trước khi tạo vận đơn.'
                  : 'Choose a carrier before creating the shipment.'
              : modalMode === 'fail'
                ? vi
                  ? 'Chọn lý do. Khách từ chối nhận hoặc đã giao thất bại 2 lần thì hàng tự chuyển hoàn về kho.'
                  : 'Pick a reason. If the customer refused or this is the 2nd failed attempt, the parcel returns to the warehouse.'
                : vi
                  ? 'Thay đổi sẽ được lưu vào vận đơn.'
                  : 'The shipment will be updated.'}
          </p>

          <div className="rounded-lg bg-surface-alt p-3.5 border border-line space-y-1.5">
            <div className="flex justify-between">
              <span className="text-ink-subtle">{vi ? 'Mã:' : 'Code:'}</span>
              <span className="font-bold text-ink">{panelCode}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-subtle">{vi ? 'Hãng:' : 'Carrier:'}</span>
              <span className="font-bold text-ink">
                {expressCarrier ? 'Ahamove' : (chosenCarrier?.name ?? selectedCarrierName ?? (marketplacePickup ? 'Tiki' : '—'))}
              </span>
            </div>
          </div>

          {modalMode === 'fail' ? (
            <Select
              label={vi ? 'Lý do thất bại' : 'Failure reason'}
              value={failReason}
              onChange={setFailReason}
              options={reasonCodes.map((reason) => ({ value: reason.code, label: reason.label }))}
            />
          ) : null}

          {modalMode === 'retry' && retryTooEarly && selected?.kind === 'shipment' ? (
            <div className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning">
              {vi
                ? `Chưa tới giờ giao lại (${formatDateTime(selected.shipment.nextAttemptNotBefore ?? '')}). Muốn giao sớm phải ghi lý do (tối thiểu 3 ký tự).`
                : `Retry is locked until ${formatDateTime(selected.shipment.nextAttemptNotBefore ?? '')}. Early retry needs a reason (min. 3 characters).`}
            </div>
          ) : null}

          <Textarea
            label={
              vi
                ? failNoteMissing || (modalMode === 'fail' && failReason === 'other')
                  ? 'Ghi chú (bắt buộc với lý do khác)'
                  : retryTooEarly
                    ? 'Lý do giao lại sớm (bắt buộc, ≥ 3 ký tự)'
                    : 'Ghi chú (tuỳ chọn)'
                : failNoteMissing || (modalMode === 'fail' && failReason === 'other')
                  ? 'Note (required for Other)'
                  : retryTooEarly
                    ? 'Early-retry reason (required, ≥ 3 characters)'
                    : 'Note (optional)'
            }
            value={actionNote}
            onChange={(e) => setActionNote(e.target.value)}
            rows={2}
            aria-invalid={Boolean(failNoteMissing || retryOverrideMissing) || undefined}
          />

          {modalMode === 'deliver' || modalMode === 'fail' ? (
            <ProofPhotoPicker
              vi={vi}
              files={proofFiles}
              onChange={setProofFiles}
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
      </Modal>
    </div>
  )
}
