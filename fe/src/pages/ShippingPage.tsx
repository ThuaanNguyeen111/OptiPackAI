import { StatusBadge } from '../components/ui/StatusBadge'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Truck,
  CheckCircle2,
  Check,
  RefreshCw,
  Clock3,
  AlertTriangle,
  Users,
  Zap,
  Pencil,
  XCircle,
  X,
  CalendarClock,
  ListChecks,
} from 'lucide-react'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { UserRole } from '../types/auth'
import { getOrderGroupById, listOrderGroups } from '../api/order-groups.api'
import { platformName } from '../lib/platforms'
import { formatEtaDays } from '../lib/eta-days'
import { LostParcelPanel } from '../components/shipping/LostParcelPanel'
import { defaultSimulationStatus, simulationOptions } from '../lib/carrier-simulation'
import { listReturns } from '../api/returns.api'
import { RETURN_STATUS_LABELS } from '../types/returns'
import { getPackingPlan } from '../api/packing-plan.api'
import {
  bookCarrierShipment,
  changePickupShift,
  cancelCarrierShipment,
  deliverShipment,
  failShipment,
  getShipment,
  listCarrierStatuses,
  listFailureReasonCodes,
  listShipmentEvents,
  listShipments,
  receiveReturnedShipment,
  retryShipment,
  answerParcelLoss,
  confirmParcelLost,
  simulateCarrierStatus,
  startShipment,
  syncCarrierShipment,
  updateShipmentLocation,
  createShipmentBatch,
} from '../api/shipments.api'
import {
  getShippingRecipients,
  type RecipientPreview,
  listShippingCarriers,
  openShippingDocument,
  quoteShippingGroup,
  type ShippingCarrier,
  type ShippingServiceQuote,
} from '../api/shipping.api'
import { formatApiError, getApiErrorCode } from '../lib/api'
import type { ProductLine, RecipientProducts } from '@optipack/ops-core/parse'
import { agreedValue, dedupeRecipients } from '@optipack/ops-core/shipping-recipients'
import {
  compactAddress,
  quoteUnavailableText,
} from '../lib/shipping-display'
import { QUEUE_PAGE_SIZE, useLocalQueuePagination } from '../hooks/useLocalQueuePagination'
import { QueuePaginationBar } from '../components/ui/QueuePaginationBar'
import { AddressAreaSelects } from '../components/shipping/AddressAreaSelects'
import { PickupShiftPicker } from '../components/shipping/PickupShiftPicker'
import { BulkShipmentDialog } from '../components/shipping/BulkShipmentDialog'
import { ExpressTripDialog } from '../components/shipping/ExpressTripDialog'
import { ExpressTripPanel } from '../components/shipping/ExpressTripPanel'
import { cancelExpressTrip } from '../api/express-trip.api'
import type { OrderGroup } from '../types/order-groups'
import type { PackingPlan } from '../types/packing-plan'
import { planWeightKg, planWeights } from '../types/packing-plan'
import type {
  DeliveryFailureReason,
  FailureReasonOption,
  PickupShift,
  Shipment,
  ShipmentEvent,
} from '../types/shipments'
import { isShipmentDeliveryOverdue } from '../types/shipments'
import { formatCurrency, formatDateTime } from '../utils/format'
import { displayRef } from '../utils/displayRef'
import { displayOrderNumber } from '@optipack/ops-core/orders'
import { FAILED_DELIVERY_REASONS, type FailedDeliveryReason } from '@optipack/ops-core/returns'
import { vnd } from '../components/dashboard/overview-format'
import { formatKg, formatKgNumber } from '../utils/units'
import { uploadProofPhotos } from '../api/proof-photos.api'
import { useDraft } from '../lib/draft-store'
import { ProofPhotoPicker } from '../components/proof/ProofPhotoPicker'
import { Alert } from '../components/ui/Alert'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Tooltip } from '../components/ui/Tooltip'
import { Checkbox } from '../components/ui/Choice'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Input, Textarea } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import { LoadingSkeleton, Spinner } from '../components/ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { useToast } from '../components/ui/toast-context'
import { cn } from '../lib/cn'
import {
  SHIPMENT_TABS as TABS,
  deliveryCountdown,
  deliverySlaBadge,
  eventLabel,
  allHandedOver,
  pickupMissed,
  shiftExpired,
  tabOfShipmentStatus,
  type ExpressClock,
  type QueueTab,
} from '@optipack/ops-core/shipments'
import { carrierBookingProblems, hasBookingError, hasUnbookedParcels, humanCarrierError } from '../lib/carrier-display'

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

function expressChipClass(tone: ExpressClock['tone'] | 'idle'): string {
  // 23/12/2026 — nhãn hỏa tốc kèm giờ còn lại dài thì xuống dòng trong khung của nó, không tràn khỏi bảng.
  const base = 'inline-block w-fit max-w-full rounded border px-1.5 py-0.5 text-xs font-semibold leading-snug'
  if (tone === 'late') return `${base} border-danger/40 bg-danger-soft text-danger`
  return `${base} border-warning/40 bg-warning-soft text-warning`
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

function boxWeightKg(plan: PackingPlan | null): number {
  return planWeightKg(plan)
}

/** Vận đơn khớp ô tìm: mã vận đơn, mã theo dõi, mã nhóm, mã hãng của từng kiện. `q` đã viết thường. */
function shipmentMatchesQuery(shipment: Shipment, q: string): boolean {
  const has = (value: string | null | undefined) => Boolean(value?.toLowerCase().includes(q))
  return (
    has(shipment.shipmentCode) ||
    has(shipment.trackingCode) ||
    has(shipment.orderGroupCode) ||
    has(shipment.orderGroupId) ||
    (shipment.carrierParcels ?? []).some((parcel) => has(parcel.carrierOrderCode))
  )
}

/** Điểm đến: địa chỉ đã sửa gửi hãng, nếu không có thì địa chỉ người nhận trên đơn. */
/** Các sàn của một dòng hàng đợi: nhóm gộp đa sàn có từ 2 sàn. Nhóm chờ tạo vận đơn lấy từ danh sách nhóm, vận đơn lấy từ API vận đơn. */
function rowPlatforms(row: QueueRow): string[] {
  if (row.kind === 'shipment') return row.shipment.platforms ?? []
  const fromGroup = row.group.consolidation?.platforms ?? []
  if (fromGroup.length > 0) return fromGroup
  return row.group.platform ? [row.group.platform] : []
}

/** 23/12/2026 — tên người nhận của dòng hàng đợi (nhóm gộp nhiều người: nối bằng dấu phẩy) để không lẫn kiện. */
function rowRecipient(row: QueueRow): string {
  if (row.kind === 'packed') return row.group.recipientNames.join(', ')
  const names = (row.shipment.carrierParcels ?? []).flatMap((parcel) => parcel.recipientName?.trim() || [])
  return names.length > 0 ? [...new Set(names)].join(', ') : (row.shipment.recipientName ?? '')
}

function rowProducts(row: QueueRow): ProductLine[] {
  return (row.kind === 'packed' ? row.group.products : row.shipment.products) ?? []
}

/** VD "Áo thun ulzzang (Be / S) × 1". */
function productText(line: ProductLine): string {
  return `${line.name}${line.variation ? ` (${line.variation})` : ''} × ${String(line.quantity)}`
}

/** Sản phẩm của một dòng hàng đợi: món đầu + số món còn lại; rê chuột / bấm Tab vào để xem đủ danh sách. */
function RowProducts({ lines, vi }: { lines: ProductLine[]; vi: boolean }) {
  const first = lines[0]
  if (!first) return <span className="text-ink-subtle">—</span>
  const more = lines.length - 1
  return (
    <Tooltip
      className="block"
      content={
        <span className="block space-y-1 py-0.5 text-left">
          {lines.map((line) => (
            <span key={`${line.name}|${line.variation ?? ''}`} className="block">{productText(line)}</span>
          ))}
        </span>
      }
    >
      <span
        tabIndex={0}
        className="block w-full rounded-sm focus-visible:outline-2 focus-visible:outline-focus"
      >
        <span className="block truncate text-sm font-medium text-ink">{first.name}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-ink-muted">
          <span className="truncate">
            {first.variation ? `${first.variation} ` : ''}× {first.quantity}
          </span>
          {more > 0 ? (
            <span className="shrink-0 rounded-full bg-surface-alt px-1.5 py-px font-semibold text-ink ring-1 ring-line">
              {vi ? `+${String(more)} món` : `+${String(more)}`}
            </span>
          ) : null}
        </span>
      </span>
    </Tooltip>
  )
}

/** Khung chi tiết: mỗi sản phẩm một dòng; nhiều hơn mức này thì bấm "Xem thêm" (không dùng thanh cuộn lồng nhau). */
const PRODUCTS_SHOWN = 4

function rowRecipientProducts(row: QueueRow): RecipientProducts[] {
  return ((row.kind === 'packed' ? row.group.recipientProducts : row.shipment.recipientProducts) ?? []).filter(
    (person) => person.products.length > 0,
  )
}

/** Các dòng sản phẩm; danh sách dài thì thu gọn. */
function ProductLines({ lines, vi }: { lines: ProductLine[]; vi: boolean }) {
  const [open, setOpen] = useState(false)
  const shown = open ? lines : lines.slice(0, PRODUCTS_SHOWN)
  return (
    <>
      <ul className="mt-2 space-y-1.5 text-sm">
        {shown.map((line) => (
          <li key={`${line.name}|${line.variation ?? ''}`} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 text-ink">
              {line.name}
              {line.variation ? <span className="text-ink-muted"> · {line.variation}</span> : null}
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-ink">× {line.quantity}</span>
          </li>
        ))}
      </ul>
      {lines.length > PRODUCTS_SHOWN ? (
        <Button variant="ghost" size="sm" className="mt-1 -ml-2 text-xs" onClick={() => setOpen((value) => !value)}>
          {open
            ? vi ? 'Thu gọn' : 'Show less'
            : vi ? `Xem thêm ${String(lines.length - PRODUCTS_SHOWN)} sản phẩm` : `Show ${String(lines.length - PRODUCTS_SHOWN)} more`}
        </Button>
      ) : null}
    </>
  )
}

/** Cùng người nhận: một danh sách. Khác tên người nhận: mỗi người một phần, ghi tên và sàn đã đặt. */
function ProductList({ lines, people, vi }: { lines: ProductLine[]; people: RecipientProducts[]; vi: boolean }) {
  const units = lines.reduce((sum, line) => sum + line.quantity, 0)
  const split = people.length > 1
  return (
    <div className="border-t border-line pt-4">
      <p className="flex items-baseline justify-between gap-3 text-sm font-semibold text-ink">
        {vi ? 'Sản phẩm' : 'Products'}
        <span className="text-xs font-normal tabular-nums text-ink-muted">
          {vi ? `${String(units)} cái` : `${String(units)} units`}
          {split ? (vi ? ` · ${String(people.length)} người nhận` : ` · ${String(people.length)} recipients`) : ''}
        </span>
      </p>
      {split ? (
        <ul className="mt-2 space-y-2.5">
          {people.map((person, index) => (
            <li key={`${person.name ?? ''}|${String(index)}`} className="rounded-lg border border-line px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 text-sm font-semibold text-ink">
                  {person.name ?? (vi ? 'Chưa có tên người nhận' : 'No recipient name')}
                </span>
                <span className="flex flex-wrap gap-1">
                  {person.platforms.map((code) => (
                    <Badge key={code} tone="neutral">{platformName(code)}</Badge>
                  ))}
                </span>
              </div>
              <ProductLines lines={person.products} vi={vi} />
            </li>
          ))}
        </ul>
      ) : (
        <ProductLines lines={lines} vi={vi} />
      )}
    </div>
  )
}

function rowDestination(row: QueueRow, vi: boolean): string {
  if (row.kind === 'packed') return vi ? 'Chưa tạo vận đơn' : 'No shipment yet'
  const { toLocation, recipientAddress, carrierName, carrierCode } = row.shipment
  const edited = compactAddress(toLocation?.street, toLocation?.wardName, toLocation?.provinceName)
  if (edited) return edited
  if (recipientAddress) return recipientAddress
  if (carrierName || carrierCode) return carrierName ?? carrierCode ?? '—'
  return '—'
}

/** Các nền tảng có đơn còn hiệu lực trong nhóm (nhóm gộp có thể có 2 sàn). Chưa có danh sách đơn thì lấy sàn của nhóm. */
function platformsOfGroup(group: OrderGroup | null): string[] {
  if (!group) return []
  const live = group.orders.filter((order) => order.status !== 'canceled')
  const codes = [...new Set((live.length > 0 ? live : group.orders).map((order) => order.platform))]
  return codes.length > 0 ? codes : group.platform ? [group.platform] : []
}

type RecipientLine = { name: string; platforms: string[] }

/** Mọi đơn có hàng trong kiện; dữ liệu cũ chưa có `orderIds` thì chỉ đơn chủ. */
function orderIdsOfParcel(parcel: { orderId?: string | null; orderIds?: string[] }): string[] {
  if (parcel.orderIds && parcel.orderIds.length > 0) return parcel.orderIds
  return parcel.orderId ? [parcel.orderId] : []
}

/** Tên sàn của các đơn trong kiện, nối bằng " + " (kiện gộp AURELLE + Chợ Phiên). */
function parcelPlatformLabel(
  parcel: { orderId?: string | null; orderIds?: string[] },
  group: OrderGroup | null,
): string | null {
  const codes = [
    ...new Set(
      orderIdsOfParcel(parcel)
        .map((orderId) => group?.orders.find((order) => order.id === orderId)?.platform)
        .filter((code): code is string => Boolean(code)),
    ),
  ]
  return codes.length > 0 ? codes.map(platformName).join(' + ') : null
}

/**
 * Người nhận của vận đơn, mỗi người một dòng (theo kiện), kèm sàn của đơn khi nhóm gộp từ nhiều sàn.
 * Địa chỉ giao chỉ có một cho cả vận đơn.
 */
function shipmentRecipients(
  shipment: Shipment,
  group: OrderGroup | null,
  withPlatform: boolean,
): { lines: RecipientLine[]; phone: string | null } {
  // Cùng một người đặt ở 2 sàn thì chỉ một dòng, ghi cả hai sàn.
  const byName = new Map<string, RecipientLine>()
  for (const parcel of shipment.carrierParcels ?? []) {
    // Kiện gộp có hàng của nhiều đơn: mỗi đơn là một người nhận (có thể cùng tên) trên một sàn.
    for (const orderId of orderIdsOfParcel(parcel)) {
      const order = group?.orders.find((row) => row.id === orderId)
      const name = ((orderId === parcel.orderId ? parcel.recipientName : null) || order?.recipientName)?.trim()
      if (!name) continue
      const line = byName.get(name) ?? { name, platforms: [] }
      if (withPlatform && order?.platform && !line.platforms.includes(order.platform)) line.platforms.push(order.platform)
      byName.set(name, line)
    }
  }
  const lines = [...byName.values()]
  return { lines, phone: shipment.toLocation?.phone?.trim() || null }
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
  'lost',
]

function canJoinTrip(group: OrderGroup): boolean {
  return (
    !group.requiresExpressCarrier &&
    (group.linkedGroupCount > 0 || group.manualLink !== null)
  )
}

/** Lý do nhóm không gộp chuyến được, để hiện ở ô tích bị khoá. */
function tripBlockReason(group: OrderGroup, vi: boolean): string {
  if (group.requiresExpressCarrier) return vi ? 'Đơn hỏa tốc giao qua Ahamove, không gộp chuyến' : 'Express orders go via Ahamove, no shared trip'
  return vi ? 'Không có nhóm nào cùng người nhận để gộp' : 'No other group with the same recipient'
}

function rowGroupId(row: QueueRow): string {
  return row.kind === 'packed' ? row.group.id : row.shipment.orderGroupId
}

const NO_PROOF_FILES: File[] = []
const NO_IDS: string[] = []

export function ShippingPage() {
  const { locale } = usePortal()
  const { session } = useAuth()
  const vi = locale === 'vi'
  const isAdmin = session?.role === UserRole.ADMIN
  const canHandleLost = isAdmin || session?.role === UserRole.SHIPPING_COORDINATOR
  const [searchParams, setSearchParams] = useSearchParams()

  // Mở từ Tổng quan: ?tab= chọn tab, ?issue=booking chỉ hiện vận đơn đặt hãng lỗi (cùng mã với app).
  const [bookingOnly, setBookingOnly] = useState(searchParams.get('issue') === 'booking')
  const [tab, setTab] = useState<QueueTab>(() =>
    searchParams.get('issue') === 'booking'
      ? 'awaiting_pickup'
      : (TABS.find((item) => item.id === searchParams.get('tab'))?.id ?? 'packed'),
  )
  const clearUrlFilter = () => {
    setBookingOnly(false)
    if (!searchParams.has('tab') && !searchParams.has('issue')) return
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.delete('tab')
      next.delete('issue')
      return next
    }, { replace: true })
  }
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
  // AOFP-771 — ca hãng tới lấy: ca đang chọn khi tạo / đặt lại, và lượt tải lại danh sách ca.
  const [pickupShift, setPickupShift] = useState<PickupShift | null>(null)
  const [shiftEditId, setShiftEditId] = useState<string | null>(null)
  const [rebookShift, setRebookShift] = useState<PickupShift | null>(null)
  const [shiftRefresh, setShiftRefresh] = useState(0)
  // Máy chủ báo ca không còn → tải lại danh sách ca để chọn lại.
  const reloadShiftsIfGone = (err: unknown) => {
    if (getApiErrorCode(err) === 'SHP_PICKUP_SHIFT_UNAVAILABLE') setShiftRefresh((n) => n + 1)
  }
  const [addrStreet, setAddrStreet] = useState('')
  const [addrWard, setAddrWard] = useState('')
  const [addrProvince, setAddrProvince] = useState('')
  const [addrPhone, setAddrPhone] = useState('')
  /** Mở bốn ô địa chỉ để sửa tay; mặc định chỉ hiện địa chỉ đã điền sẵn. */
  const [addrEditing, setAddrEditing] = useState(false)
  const [recipientHint, setRecipientHint] = useState<{
    names: string[]
    isDemo: boolean
    demoSeq: number | null
    errorMessage: string | null
    /** Có khi các đơn trong nhóm khác SĐT hoặc địa chỉ: hiện từng người, không gộp một dòng. */
    people?: RecipientPreview[]
  } | null>(null)
  const locationOverrideRef = useRef<Record<string, string>>({})
  const addrEditedRef = useRef(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [ghnStatuses, setGhnStatuses] = useState<{ status: string; label: string }[]>([])
  /** Trạng thái mô phỏng người dùng chọn, gắn với một vận đơn; đổi vận đơn thì quay về bước kế tiếp. */
  const [simReason, setSimReason] = useState<FailedDeliveryReason>('customer_unreachable')
  const [simulatePick, setSimulatePick] = useState<{ shipmentId: string; status: string } | null>(null)
  // Kiện được mô phỏng (mã hãng); rỗng = mọi kiện của vận đơn.
  const [simulateParcel, setSimulateParcel] = useState<{ shipmentId: string; code: string } | null>(null)
  // AOFP-325 — banner sửa địa chỉ đang mở cho vận đơn nào; hộp xác nhận huỷ ở hãng.
  const [fixingShipmentId, setFixingShipmentId] = useState<string | null>(null)
  const [confirmCarrierCancel, setConfirmCarrierCancel] = useState(false)
  const [expressTripOpen, setExpressTripOpen] = useState(false)
  const [batchIds, setBatchIds] = useState<string[]>([])
  /** Chế độ chọn nhiều nhóm để giao chung một chuyến; ngoài chế độ này hàng đợi không có ô tích. */
  const [batchMode, setBatchMode] = useState(false)
  /** Chọn nhiều nhóm để tạo vận đơn một lượt (mỗi nhóm một vận đơn riêng). Không chạy cùng lúc với giao chung chuyến. */
  const [bulkMode, setBulkMode] = useState(false)
  const [bulkIds, setBulkIds] = useState<string[]>([])
  /** Nhóm đã có vận đơn nhưng nhãn chưa mở ra in được (đóng hộp kết quả, trình duyệt chặn cửa sổ…). */
  const [unprinted, setUnprinted] = useDraft<string[]>('shipping-unprinted-labels', NO_IDS)
  const [bulkRun, setBulkRun] = useState<{ key: number; groups: OrderGroup[] } | null>(null)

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
    const timer = window.setTimeout(() => {
      void listShippingCarriers()
        .then(setCarriers)
        .catch(() => setCarriers([]))
      void listCarrierStatuses()
        .then((rows) => {
          setGhnStatuses(rows)
        })
        .catch(() => setGhnStatuses([]))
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
      // Dòng đang chọn giữ lại sau khi sửa xong lỗi, để người dùng còn thấy kết quả.
      .filter((shipment) => !bookingOnly || tab !== 'awaiting_pickup' || hasBookingError(shipment) || selectedKey === `shp:${shipment.id}`)
      .map((shipment) => ({
        key: `shp:${shipment.id}`,
        kind: 'shipment' as const,
        shipment,
      }))
  }, [tab, packedGroups, shipments, bookingOnly, selectedKey])

  const visibleRows = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((row) => {
      if (row.kind === 'packed') {
        return row.group.id.toLowerCase().includes(q) || row.group.groupCode?.toLowerCase().includes(q)
      }
      return shipmentMatchesQuery(row.shipment, q)
    })
  }, [rows, filterQuery])

  const queuePaging = useLocalQueuePagination(visibleRows)
  const setQueuePageForJump = queuePaging.setPage

  const selected = useMemo(
    () => visibleRows.find((row) => row.key === selectedKey) ?? visibleRows[0] ?? null,
    [visibleRows, selectedKey],
  )

  /**
   * (13/11/2026) Ảnh bằng chứng khi giao thành công / thất bại (chưa tải lên).
   * Giữ theo vận đơn + loại thao tác: đổi trang rồi quay lại vẫn còn ảnh đã thêm.
   */
  const [proofFiles, setProofFiles] = useDraft<File[]>(
    `shipping-proof-photos:${selected?.key ?? ''}:${modalMode ?? ''}`,
    NO_PROOF_FILES,
  )

  const packedGroupId = selected?.kind === 'packed' ? selected.group.id : null
  const selectedGroup =
    selected?.kind === 'packed'
      ? selected.group
      : selected
        ? (packedGroups.find((group) => group.id === selected.shipment.orderGroupId) ??
          null)
        : null
  // Danh sách nhóm không kèm các đơn trong nhóm (chỉ API chi tiết mới có `orders`), và vận đơn không mang tên sàn;
  // nhóm đã giao vận cũng không nằm trong danh sách nhóm đã đóng gói. Nên luôn tra riêng theo mã nhóm để biết đủ các sàn.
  const platformGroupId =
    selected?.kind === 'shipment' ? selected.shipment.orderGroupId : selected?.kind === 'packed' ? selected.group.id : null
  const [fetchedGroups, setFetchedGroups] = useState<Record<string, OrderGroup>>({})
  useEffect(() => {
    if (!platformGroupId || fetchedGroups[platformGroupId]) return
    let cancelled = false
    void getOrderGroupById(platformGroupId)
      .then((group) => {
        if (!cancelled) setFetchedGroups((prev) => ({ ...prev, [platformGroupId]: group }))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [platformGroupId, fetchedGroups])
  // Nhóm để HIỂN THỊ (nền tảng, người nhận theo kiện): ưu tiên bản chi tiết (có đủ các đơn), chưa tải xong thì dùng bản trong danh sách.
  const detailGroup = (platformGroupId ? fetchedGroups[platformGroupId] : undefined) ?? selectedGroup ?? null
  const groupPlatforms = platformsOfGroup(detailGroup)
  // Sàn của các kiện trong vận đơn này; nhóm gộp có thể còn đơn của sàn khác đi vận đơn riêng.
  const shipmentPlatforms =
    selected?.kind === 'shipment'
      ? [
          ...new Set(
            (selected.shipment.carrierParcels ?? [])
              .flatMap((parcel) => orderIdsOfParcel(parcel))
              .map((orderId) => detailGroup?.orders.find((order) => order.id === orderId)?.platform)
              .filter((code): code is string => Boolean(code)),
          ),
        ]
      : []
  const shownPlatforms = shipmentPlatforms.length > 0 ? shipmentPlatforms : groupPlatforms
  const otherPlatforms = groupPlatforms.filter((code) => !shownPlatforms.includes(code))
  const mixedPlatforms = shownPlatforms.length > 1
  // Mã đơn của từng sàn trong vận đơn / nhóm đang xem (bỏ đơn đã hủy); vận đơn thì chỉ các đơn có hàng trong kiện.
  const platformOrders = (() => {
    const live = (detailGroup?.orders ?? []).filter((order) => order.status !== 'canceled')
    if (selected?.kind !== 'shipment') return live
    const inParcels = new Set((selected.shipment.carrierParcels ?? []).flatMap((parcel) => orderIdsOfParcel(parcel)))
    return inParcels.size > 0 ? live.filter((order) => inParcels.has(order.id)) : live
  })()
  const namesDiffer = Boolean(detailGroup?.recipientNamesDiffer)
  const expressCarrier =
    selected?.kind === 'packed' && selected.group.requiresExpressCarrier === true
  // 19/12/2026 — Tiki giao như mọi đơn (chọn hãng, báo giá); chỉ hỏa tốc không báo giá ở đây.
  const noQuote = expressCarrier
  const expressDeadline = expressCarrier ? (selectedGroup?.deliveryDeadline ?? null) : null
  const expressClock = deliveryCountdown(expressDeadline, nowMs, vi)
  const addressSummary = compactAddress(addrStreet, addrWard, addrProvince)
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
    if (!packedGroupId || expressCarrier || !carrierChoice) return
    let cancelled = false
    void getShippingRecipients(packedGroupId)
      .then((res) => {
        if (cancelled || addrEditedRef.current) return
        const rows = res.recipients
        const ok = rows.find((row) => !row.errorCode)
        const bad = res.recipients.find((row) => row.errorCode)
        const shown = ok ?? bad
        if (!shown) return
        setRecipientHint({
          names: [...new Set(res.recipients.flatMap((row) => row.name.trim() || []))],
          isDemo: shown.isDemo,
          demoSeq: shown.demoSeq,
          errorMessage: shown.errorCode ? shown.errorMessage : null,
        })
        if (!ok) return
        // Địa chỉ gửi kèm áp cho MỌI kiện: chỉ điền phần mọi người nhận giống nhau, còn lại máy chủ lấy theo từng đơn.
        const street = agreedValue(rows, (row) => row.street)
        const ward = agreedValue(rows, (row) => row.wardName)
        const province = agreedValue(rows, (row) => row.provinceName)
        const phone = agreedValue(rows, (row) => row.phone)
        const people = dedupeRecipients(rows)
        const sameEverywhere = people.every((row) => !row.errorCode && row.phone === ok.phone && row.street === ok.street && row.wardName === ok.wardName && row.provinceName === ok.provinceName)
        if (!sameEverywhere) setRecipientHint((hint) => (hint ? { ...hint, people } : hint))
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
  }, [packedGroupId, carrierChoice, expressCarrier])

  // 20/12/2026 — nhóm hỏa tốc không có form địa chỉ nhưng người điều phối vẫn phải thấy giao tới đâu.
  const [expressTo, setExpressTo] = useState<{ groupId: string; rows: RecipientPreview[] } | null>(null)
  useEffect(() => {
    if (!packedGroupId || !expressCarrier) return
    let cancelled = false
    void getShippingRecipients(packedGroupId)
      .then((res) => {
        if (!cancelled) setExpressTo({ groupId: packedGroupId, rows: res.recipients })
      })
      .catch(() => {
        if (!cancelled) setExpressTo({ groupId: packedGroupId, rows: [] })
      })
    return () => {
      cancelled = true
    }
  }, [packedGroupId, expressCarrier])
  const expressRecipients = expressTo && expressTo.groupId === packedGroupId ? expressTo.rows : null

  useEffect(() => {
    if (noQuote) return
    if (!carrierChoice || !packedGroupId) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      const override = locationOverrideRef.current
      const location = {
        // '' = Điều phối cố ý xoá số nhà (GHN báo "Địa chỉ nhận không hợp lệ" khi số nhà lệch phường) — phải gửi lên.
        ...(override.street !== undefined ? { street: override.street.trim() } : {}),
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
  }, [carrierChoice, packedGroupId, quoteTick, expressCarrier])

  // Mở từ ô tìm của Lịch bàn giao (?q=): điền sẵn từ khoá và chọn đúng tab có mã đó.
  const urlQuery = searchParams.get('q')?.trim() ?? ''
  const [urlQueryApplied, setUrlQueryApplied] = useState<string | null>(null)
  const urlGroupId = searchParams.get('groupId')
  const [urlGroupApplied, setUrlGroupApplied] = useState<string | null>(null)
  // Dòng vừa mở từ link: chuyển tới trang (phân trang 10 dòng) có dòng đó.
  const [jumpKey, setJumpKey] = useState<string | null>(null)
  if (urlGroupId && urlGroupApplied !== urlGroupId && packedGroups.some((group) => group.id === urlGroupId)) {
    setUrlGroupApplied(urlGroupId)
    setTab('packed')
    setSelectedKey(`packed:${urlGroupId}`)
    setJumpKey(`packed:${urlGroupId}`)
  }

  if (urlQuery && !loading && urlQueryApplied !== urlQuery) {
    setUrlQueryApplied(urlQuery)
    setScanInput(urlQuery)
    setFilterQuery(urlQuery)
    const upper = urlQuery.toUpperCase()
    const group = packedGroups.find((item) => item.id.toUpperCase().includes(upper) || item.groupCode?.toUpperCase().includes(upper))
    const shipment = group ? undefined : shipments.find((item) => shipmentMatchesQuery(item, urlQuery.toLowerCase()))
    if (group) {
      setTab('packed')
      setSelectedKey(`packed:${group.id}`)
      setJumpKey(`packed:${group.id}`)
    } else if (shipment) {
      setTab(tabOfShipmentStatus(shipment.status))
      setSelectedKey(`shp:${shipment.id}`)
      setJumpKey(`shp:${shipment.id}`)
    }
  }

  // Mở từ trang Nhóm đơn (?groupId=) khi nhóm đã có vận đơn (đã giao, đang giao, hoàn về…):
  // sang đúng tab theo trạng thái vận đơn mới nhất của nhóm và chọn sẵn vận đơn đó.
  useEffect(() => {
    if (!urlGroupId || loading || urlGroupApplied === urlGroupId) return
    if (packedGroups.some((group) => group.id === urlGroupId)) return
    let cancelled = false
    const loaded = shipments.find((shipment) => shipment.orderGroupId === urlGroupId) ?? null
    void (async () => {
      let hit = loaded
      if (!hit) {
        // Danh sách chỉ tải 100 vận đơn mới nhất: nhóm cũ hơn thì hỏi riêng theo nhóm.
        hit = await listShipments({ order_group_id: urlGroupId, limit: 20 })
          .then((res) => res.items[0] ?? null)
          .catch(() => null)
        if (hit && !cancelled) {
          const found = hit
          setShipments((list) => (list.some((row) => row.id === found.id) ? list : [...list, found]))
        }
      }
      if (cancelled) return
      setUrlGroupApplied(urlGroupId)
      if (!hit) {
        showToast(vi ? 'Nhóm này chưa có vận đơn.' : 'This group has no shipment yet.')
        return
      }
      const shownTab = tabOfShipmentStatus(hit.status)
      if (TABS.some((item) => item.id === shownTab)) setTab(shownTab)
      setSelectedKey(`shp:${hit.id}`)
      setJumpKey(`shp:${hit.id}`)
    })()
    return () => {
      cancelled = true
    }
    // showToast đổi mỗi lần render; chỉ chạy lại khi link, danh sách hoặc trạng thái tải đổi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlGroupId, loading, urlGroupApplied, packedGroups, shipments, vi])

  useEffect(() => {
    if (!jumpKey) return
    const index = visibleRows.findIndex((row) => row.key === jumpKey)
    if (index < 0) return
    const id = window.setTimeout(() => {
      setQueuePageForJump(Math.floor(index / QUEUE_PAGE_SIZE) + 1)
      setJumpKey(null)
    }, 0)
    return () => window.clearTimeout(id)
  }, [jumpKey, visibleRows, setQueuePageForJump])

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

  const sessionWeights = useMemo(() => planWeights(packRec), [packRec])

  const handleScanSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    const query = scanInput.trim()
    if (!query) {
      setFilterQuery('')
      return
    }
    setFilterQuery(query)
    const upper = query.toUpperCase()
    const packedHit = packedGroups.find((group) => group.id.toUpperCase().includes(upper) || group.groupCode?.toUpperCase() === upper)
    if (packedHit) {
      setTab('packed')
      setSelectedKey(`packed:${packedHit.id}`)
      showToast(vi ? `Đã tìm nhóm ${displayRef(packedHit.groupCode)}` : `Found group ${displayRef(packedHit.groupCode)}`)
      return
    }
    const shipmentHit = shipments.find((shipment) => shipmentMatchesQuery(shipment, query.toLowerCase()))
    if (shipmentHit) {
      setTab(tabOfShipmentStatus(shipmentHit.status))
      setSelectedKey(`shp:${shipmentHit.id}`)
      const shown = displayRef(shipmentHit.trackingCode || shipmentHit.shipmentCode)
      showToast(vi ? `Đã tìm vận đơn ${shown}` : `Found shipment ${shown}`)
    } else {
      showToast(vi ? 'Không thấy mã này trong hàng đợi đã tải.' : 'Code not in the loaded queue.')
    }
  }

  const clearSearch = () => {
    setScanInput('')
    setFilterQuery('')
    scanInputRef.current?.focus()
  }

  /** Nhóm đứng sau (hết thì đứng trước) trong hàng đợi, không tính bộ lọc: vừa quét tem thì bộ lọc chỉ còn đúng nhóm đó. */
  const nextPackedAfter = (groupId: string): OrderGroup | null => {
    const index = packedGroups.findIndex((group) => group.id === groupId)
    return packedGroups[index + 1] ?? packedGroups[index - 1] ?? null
  }

  /** AOFP-518 — Điều phối in nhãn vận đơn (mỗi kiện một nhãn) ngay sau khi tạo vận đơn. */
  const printLabels = (groupIds: string[]) => {
    // Máy chủ in tối đa 100 nhóm một file; phần dư vẫn nằm trong danh sách chưa in.
    const ids = groupIds.slice(0, 100)
    const path = ids.length === 1 ? `/documents/shipping-label/${ids[0]}` : `/documents/shipping-labels?group_ids=${ids.join(',')}`
    void openShippingDocument(path)
      .then(() => setUnprinted((current) => current.filter((id) => !ids.includes(id))))
      .catch((err: unknown) => {
        setUnprinted((current) => [...new Set([...current, ...ids])])
        showToast(formatApiError(err), 'error')
      })
  }

  const bulkPicking = bulkMode && tab === 'packed'
  const primaryAction = useMemo((): ModalMode => {
    if (!selected) return null
    // Đang tích nhiều nhóm: nút và Ctrl+Enter ở chân trang không tạo riêng nhóm đang xem.
    if (selected.kind === 'packed') return bulkPicking ? null : 'start'
    if (selected.shipment.carrierManaged) return null
    if (selected.shipment.status === 'out_for_delivery') return 'deliver'
    if (selected.shipment.status === 'delivery_failed') return 'retry'
    return null
  }, [selected, bulkPicking])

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
        const chosen = expressCarrier
          ? undefined
          : carriers.find((carrier) => carrier.code === carrierChoice)
        const created = await startShipment(selected.group.id, actionNote, {
          // Hỏa tốc: không gửi hãng — BE tự chọn Ahamove.
          ...(chosen
            ? {
                carrierCode: chosen.code,
                serviceCode,
                toLocation: locationBody(),
                pickupShiftId: pickupShift?.id,
              }
            : {}),
        })
        showToast(
          vi
            ? `Đã tạo vận đơn ${created.shipmentCode}`
            : `Started shipment ${created.shipmentCode}`,
        )
        // AOFP-518 — tạo xong in nhãn luôn; hãng từ chối thì chưa có mã hãng, chờ "Tạo lại ở hãng".
        if (!created.carrierBookingError) printLabels([created.orderGroupId])
        const nextGroup = nextPackedAfter(created.orderGroupId)
        focusShipment(created)
        if (!hasBookingError(created)) {
          // Làm tiếp nhóm kế ngay tại tab này; vận đơn bị hãng từ chối thì mới mở ra để sửa.
          setTab('packed')
          setSelectedKey(nextGroup ? `packed:${nextGroup.id}` : null)
          setJumpKey(nextGroup ? `packed:${nextGroup.id}` : null)
          clearSearch()
        }
        setPackedGroups((rows) => rows.filter((row) => row.id !== created.orderGroupId))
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
      // Giao thất bại có thể sinh phiếu hoàn.
      if (modalMode === 'fail') await reload()
    } catch (err: unknown) {
      reloadShiftsIfGone(err)
      const reason =
        formatApiError(err)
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
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && primaryAction) {
        e.preventDefault()
        setModalMode(primaryAction)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
    // Gắn lại sau mỗi lần render để phím tắt luôn gọi hàm mới nhất.
  })

  // Hãng (webhook) hoặc shipper trên điện thoại đổi trạng thái: tab này tự thấy, không phải bấm làm mới.
  // shortcut: hỏi lại mỗi 10 s; nhiều Điều phối mở cùng lúc thì chuyển sang đẩy (SSE).
  useEffect(() => {
    if (modalMode || actionBusy || bulkRun) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadData()
    }, 10_000)
    return () => window.clearInterval(timer)
  }, [loadData, modalMode, actionBusy, bulkRun])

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
  // Đã giao / đang hoàn về / về kho / huỷ: không còn đếm hạn giao, kẻo nhãn "Quá hạn giao" đỏ treo mãi.
  const dueStillCounts =
    selected?.kind === 'shipment' &&
    !['delivered', 'returning_to_warehouse', 'returned_to_warehouse', 'cancelled', 'lost'].includes(selected.shipment.status)
  const slaBadge = dueStillCounts ? deliverySlaBadge(selectedDueAt, selectedDueOverdue, vi) : null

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

  const chosenCarrier = carriers.find((carrier) => carrier.code === carrierChoice) ?? null
  const chosenQuote = quotes.find((row) => row.serviceCode === serviceCode) ?? null
  // Mô phỏng: không có lựa chọn trùng trạng thái hãng hiện tại (BE từ chối → 409); mặc định chọn bước kế tiếp.
  const simulateShipmentId = selected?.kind === 'shipment' ? selected.shipment.id : ''
  const simulateParcels =
    selected?.kind === 'shipment'
      ? (selected.shipment.carrierParcels ?? []).filter((parcel) => parcel.carrierOrderCode && !parcel.lostConfirmedAt)
      : []
  const simulateTarget = simulateParcels.find(
    (parcel) => simulateParcel?.shipmentId === simulateShipmentId && parcel.carrierOrderCode === simulateParcel.code,
  )
  const currentCarrierStatus =
    simulateTarget?.carrierStatus ?? (selected?.kind === 'shipment' ? (selected.shipment.carrierStatus ?? '') : '')
  // Chỉ các trạng thái ứng với tab (Đang giao, Đã giao, Giao thất bại, Đang hoàn về), không phải ~20 mã thô của hãng.
  const simulateOptions = simulationOptions(ghnStatuses, currentCarrierStatus, vi)
  // Kiện giao lại chưa rời kho: nhãn của lần trước còn trên thùng.
  const relabelParcels =
    selected?.kind === 'shipment' && !CARRIER_TERMINAL_STATUSES.includes(selected.shipment.status)
      ? (selected.shipment.carrierParcels ?? []).filter(
          (parcel) => (parcel.tripNo ?? 1) > 1 && !parcel.handedOverAt && ['', 'ready_to_pick', 'picking'].includes(parcel.carrierStatus ?? ''),
        )
      : []
  const simulateStatus =
    simulatePick?.shipmentId === simulateShipmentId &&
    simulateOptions.some((row) => row.status === simulatePick.status)
      ? simulatePick.status
      : defaultSimulationStatus(selected?.kind === 'shipment' ? selected.shipment.status : '', simulateOptions)
  // Hỏa tốc (Ahamove) không chọn hãng; còn lại (cả Tiki) bắt buộc có hãng + dịch vụ còn bán được.
  const startBlocked =
    expressCarrier
      ? false
      : chosenCarrier === null || !chosenQuote || Boolean(chosenQuote.unavailableReason)
  // Chỉ nhóm có người nhận trùng / liên kết tay mới gộp chuyến được; có ít nhất 2 nhóm như vậy thì mới có chế độ chọn.
  const tripCandidates = useMemo(
    () => (tab === 'packed' ? packedGroups.filter(canJoinTrip) : []),
    [tab, packedGroups],
  )
  const canBatch = tripCandidates.length >= 2
  // AOFP-769 — từ 2 nhóm hỏa tốc đang chờ thì một tài xế giao chung được.
  const expressWaiting = packedGroups.filter((group) => group.requiresExpressCarrier)
  const batching = batchMode && canBatch && !bulkPicking
  const visiblePacked = visibleRows.flatMap((row) => (row.kind === 'packed' ? [row.group] : []))
  // Nhóm vừa rời hàng đợi (người khác tạo xong) thì không tính nữa.
  const bulkSelected = bulkPicking ? packedGroups.filter((group) => bulkIds.includes(group.id)) : []
  const allPicked = visiblePacked.length > 0 && visiblePacked.every((group) => bulkIds.includes(group.id))
  const picking = batching || bulkPicking
  const toggleAllPicked = () => {
    const shown = visiblePacked.map((group) => group.id)
    setBulkIds((current) => (allPicked ? current.filter((id) => !shown.includes(id)) : [...new Set([...current, ...shown])]))
  }
  function leaveBulkMode(): void {
    setBulkMode(false)
    setBulkIds([])
  }
  const batchableCount = batching
    ? batchIds.filter((id) => tripCandidates.some((group) => group.id === id)).length
    : 0
  function leaveBatchMode(): void {
    setBatchMode(false)
    setBatchIds([])
  }
  const carrierManaged = selected?.kind === 'shipment' && selected.shipment.carrierManaged === true
  // Vận đơn đi chung một tài xế với khách khác: huỷ là huỷ cả chuyến.
  const expressTripCode = selected?.kind === 'shipment' && isAhamoveCode(selected.shipment.carrierCode) ? (selected.shipment.tripCode ?? null) : null
  const documentGroupId =
    selected?.kind === 'packed'
      ? selected.group.id
      : selected?.kind === 'shipment'
        ? selected.shipment.orderGroupId
        : null


  const sideRef = useRef<HTMLElement>(null)
  const selectRow = (key: string) => {
    setSelectedKey(key)
    if (window.matchMedia?.('(max-width: 1023px)').matches) sideRef.current?.scrollIntoView?.({ block: 'start' })
  }

  /** Ô địa chỉ gửi hãng — dùng ở bước chọn hãng và ở banner sửa địa chỉ (AOFP-325). */
  const addressFields = () => (
                    <div className="grid grid-cols-1 gap-2">
                      <AddressAreaSelects
                        province={addrProvince}
                        ward={addrWard}
                        vi={vi}
                        onProvince={(name) => {
                          addrEditedRef.current = true
                          // Đổi tỉnh thì phường cũ không còn thuộc tỉnh mới — bỏ để Điều phối chọn lại.
                          locationOverrideRef.current = {
                            ...locationOverrideRef.current,
                            province_name: name,
                            ward_name: '',
                          }
                          setAddrProvince(name)
                          setAddrWard('')
                        }}
                        onWard={(name) => {
                          addrEditedRef.current = true
                          locationOverrideRef.current = {
                            ...locationOverrideRef.current,
                            ward_name: name,
                          }
                          setAddrWard(name)
                        }}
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
    // '' chỉ gửi khi người dùng tự xoá số nhà.
    ...(addrStreet.trim() || locationOverrideRef.current.street !== undefined ? { street: addrStreet.trim() } : {}),
    ...(addrWard.trim() ? { ward_name: addrWard.trim() } : {}),
    ...(addrProvince.trim() ? { province_name: addrProvince.trim() } : {}),
    ...(addrPhone.trim() ? { phone: addrPhone.trim() } : {}),
  })

  const focusShipment = (response: Shipment) => {
    const packedGroup = packedGroups.find((row) => row.id === response.orderGroupId)
    const known = shipments.find((row) => row.id === response.id)
    // API của các thao tác (tạo, giao, mô phỏng…) không trả người nhận / sản phẩm: giữ số đã có để dòng không bị trống.
    const next: Shipment = {
      ...response,
      recipientName: response.recipientName ?? known?.recipientName ?? packedGroup?.recipientNames.join(', ') ?? null,
      recipientAddress: response.recipientAddress ?? known?.recipientAddress ?? null,
      products: response.products?.length ? response.products : (known?.products ?? packedGroup?.products),
      platforms: response.platforms?.length
        ? response.platforms
        : (known?.platforms ?? (packedGroup ? rowPlatforms({ key: '', kind: 'packed', group: packedGroup }) : [])),
    }
    const groupCode = next.orderGroupCode ?? packedGroup?.groupCode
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
      // Chuyến gồm nhiều nhóm: chỉ gửi địa chỉ khi người dùng tự sửa, không lấy địa chỉ của nhóm đang chọn cho nhóm khác.
      const location = addrEditedRef.current ? currentLocation() : {}
      const result = await createShipmentBatch({
        order_group_ids: ids,
        carrier_code: chosenCarrier.code,
        service_code: serviceCode,
        note: actionNote.trim() || undefined,
        to_location: Object.keys(location).length > 0 ? location : undefined,
        pickup_shift_id: pickupShift?.id,
      })
      leaveBatchMode()
      await reload()
      showToast(
        vi
          ? `Đã tạo chuyến ${result.tripCode || ''}.`
          : `Created trip ${result.tripCode || ''}.`,
      )
    } catch (err: unknown) {
      reloadShiftsIfGone(err)
      showToast(
        formatApiError(err),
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
        formatApiError(err),
      )
    } finally {
      setActionBusy(false)
    }
  }

  /** Xác nhận mất kiện / ghi câu trả lời của khách. Trả true khi máy chủ đã nhận. */
  const runLost = async (call: () => Promise<Shipment>, done: string): Promise<boolean> => {
    setActionBusy(true)
    try {
      focusShipment(await call())
      showToast(done)
      await reload()
      return true
    } catch (err: unknown) {
      showToast(formatApiError(err))
      return false
    } finally {
      setActionBusy(false)
    }
  }

  const runCarrier = async (
    action: 'book' | 'sync' | 'cancel' | 'simulate' | 'location' | 'shift',
  ) => {
    if (selected?.kind !== 'shipment') return
    setActionBusy(true)
    try {
      const id = selected.shipment.id
      if (action === 'location') {
        const next = await updateShipmentLocation(id, locationBody(), rebookShift?.id)
        setFixingShipmentId(null)
        focusShipment(next)
        showToast(vi ? 'Đã gửi lại địa chỉ cho hãng.' : 'Address sent to the carrier.')
      } else if (action === 'book') {
        const next = await bookCarrierShipment(id, rebookShift?.id)
        focusShipment(next)
        showToast(vi ? 'Đã đặt lại vận đơn ở hãng.' : 'Rebooked with the carrier.')
      } else if (action === 'shift') {
        if (!rebookShift) return
        const next = await changePickupShift(id, rebookShift.id)
        setShiftEditId(null)
        focusShipment(next)
        showToast(vi ? `Đã đổi sang ${next.pickupShift?.title ?? 'ca mới'}.` : 'Pickup shift changed.')
      } else if (action === 'sync') {
        const next = await syncCarrierShipment(id)
        focusShipment(next)
        showToast(vi ? 'Đã đồng bộ trạng thái hãng.' : 'Synced carrier status.')
      } else if (action === 'cancel' && expressTripCode) {
        await cancelExpressTrip(expressTripCode)
        focusShipment(await getShipment(id))
        showToast(vi ? 'Đã huỷ cả chuyến.' : 'Cancelled the whole trip.')
      } else if (action === 'cancel') {
        const next = await cancelCarrierShipment(id, actionNote)
        focusShipment(next)
        showToast(vi ? 'Đã huỷ vận đơn ở hãng.' : 'Cancelled the carrier shipment.')
      } else if (simulateStatus) {
        const next = await simulateCarrierStatus(id, simulateStatus, {
          orderCode: simulateTarget?.carrierOrderCode ?? undefined,
          ...(simulateStatus === 'delivery_fail' ? { reasonCode: simReason } : {}),
        })
        focusShipment(next)
        const label = simulateOptions.find((row) => row.status === simulateStatus)?.label ?? simulateStatus
        showToast(vi ? `Đã mô phỏng hãng báo «${label}».` : `Simulated the carrier reporting “${label}”.`)
      }
      await reload()
    } catch (err: unknown) {
      reloadShiftsIfGone(err)
      showToast(
        formatApiError(err),
      )
    } finally {
      setActionBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden bg-transparent">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Vận chuyển' : 'Shipping' },
        ]}
      />

      <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden">
        <div className="min-w-0 shrink-0 portal-gutter pt-5 pb-2">
        <div className="mx-auto flex min-w-0 max-w-7xl flex-col gap-4">
          <PageHeader
            className="min-w-0 items-center"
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
              <Link
                to="/app/shipping/schedule"
                className="inline-flex h-9 items-center gap-2 rounded-md border border-frame bg-surface px-3.5 text-sm font-semibold text-ink hover:bg-surface-alt focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <CalendarClock aria-hidden className="size-4" />
                {vi ? 'Lịch bàn giao' : 'Pickup schedule'}
              </Link>
            }
          />
          <Tabs
            value={tab}
            className="gap-0"
            onValueChange={(next) => {
              clearUrlFilter()
              setTab(next as QueueTab)
              setSelectedKey(null)
            }}
          >
            <TabsList variant="line" className="w-full max-w-none" aria-label={vi ? 'Lọc theo trạng thái' : 'Filter by status'}>
              {TABS.map((item) => {
                const count = counts[item.id] ?? 0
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
                    className={cn(count === 0 && 'data-[state=inactive]:opacity-60')}
                  >
                    {vi ? item.vi : item.en}
                  </TabsTrigger>
                )
              })}
            </TabsList>
          </Tabs>

          <form onSubmit={handleScanSubmit} className="relative">
            <div className="flex h-11 w-full items-center rounded-lg border border-line-strong bg-surface px-4 transition-colors focus-within:border-[var(--ui-primary)] focus-within:ring-2 focus-within:ring-[var(--ui-primary)]/20">
              <BarcodeLineIcon className="text-ink" />
              <Input
                ref={scanInputRef}
                type="text"
                value={scanInput}
                onChange={(e) => {
                  setScanInput(e.target.value)
                  setFilterQuery(e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && scanInput) {
                    e.preventDefault()
                    clearSearch()
                  }
                }}
                placeholder={
                  vi
                    ? 'Quét hoặc nhập SHP-… / mã nhóm kiện …'
                    : 'Scan or enter SHP-… / group id …'
                }
                aria-label={vi ? 'Quét mã vận đơn' : 'Scan shipment code'}
                className="ml-3 min-w-0 flex-1 border-0 bg-transparent px-0 font-mono tabular-nums hover:border-0 focus-visible:outline-0"
                autoComplete="off"
                spellCheck={false}
              />
              {scanInput ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  iconOnly
                  aria-label={vi ? 'Xóa tìm kiếm' : 'Clear search'}
                  icon={<X aria-hidden />}
                  onClick={clearSearch}
                />
              ) : null}
            </div>
          </form>
        </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto portal-gutter pt-1 pb-6 lg:flex lg:flex-col lg:overflow-hidden lg:pb-0">
        <div className="mx-auto w-full max-w-7xl space-y-4 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">

          {loadError && (
            <div className="rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-xs font-semibold text-danger">
              {loadError}
            </div>
          )}

          {unprinted.length > 0 ? (
            <Alert
              tone="warning"
              title={vi ? `${String(unprinted.length)} vận đơn vừa tạo chưa in nhãn` : `${String(unprinted.length)} new shipments without printed labels`}
              actions={
                <>
                  <Button size="sm" onClick={() => printLabels(unprinted)}>
                    {vi ? 'In nhãn' : 'Print labels'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setUnprinted([])}>
                    {vi ? 'Bỏ qua' : 'Dismiss'}
                  </Button>
                </>
              }
            />
          ) : null}

          {bookingOnly && tab === 'awaiting_pickup' ? (
            <Alert
              tone="info"
              title={vi ? 'Đang lọc: Lỗi đặt vận đơn' : 'Filtered: booking errors'}
              actions={
                <Button size="sm" variant="secondary" onClick={clearUrlFilter}>
                  {vi ? 'Bỏ lọc' : 'Clear filter'}
                </Button>
              }
            />
          ) : null}

          <div className="ship-bench grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="ship-bench-main space-y-3 lg:col-span-7">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-bold text-ink">
                    {vi ? 'Hàng đợi' : 'Queue'}
                  </h3>
                  <div className="flex flex-wrap justify-end gap-2">
                    {tab === 'packed' && packedGroups.length >= 2 && !picking ? (
                      <Button size="sm" variant="secondary" icon={<ListChecks aria-hidden />} onClick={() => setBulkMode(true)}>
                        {vi ? 'Tạo hàng loạt' : 'Create in bulk'}
                      </Button>
                    ) : null}
                    {tab === 'packed' && expressWaiting.length >= 2 && !picking ? (
                      <Button size="sm" variant="secondary" icon={<Zap aria-hidden />} onClick={() => setExpressTripOpen(true)}>
                        {vi ? 'Gom chuyến hỏa tốc' : 'Express trip'}
                      </Button>
                    ) : null}
                    {tab === 'packed' && canBatch && !bulkPicking ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Users aria-hidden />}
                        onClick={() => (batching ? leaveBatchMode() : setBatchMode(true))}
                      >
                        {batching ? (vi ? 'Thoát chọn nhiều' : 'Exit multi-select') : vi ? 'Giao chung chuyến' : 'Shared trip'}
                      </Button>
                    ) : null}
                    {bulkPicking ? (
                      // Màn hẹp ẩn tiêu đề bảng nên ô chọn tất cả nằm ở đây.
                      <span className="flex items-center sm:hidden">
                        <Checkbox checked={allPicked} disabled={visiblePacked.length === 0} onChange={toggleAllPicked} label={vi ? 'Chọn tất cả' : 'Select all'} />
                      </span>
                    ) : null}
                    {bulkPicking ? (
                      <Button size="sm" variant="secondary" onClick={leaveBulkMode}>
                        {vi ? 'Thoát chọn nhiều' : 'Exit multi-select'}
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
                  <Table containerClassName="contents" className="min-w-[40rem] table-fixed text-left max-sm:min-w-0">
                    <TableHeader>
                      <TableRow className="border-b border-line bg-surface-alt text-xs uppercase hover:bg-surface-alt">
                        {bulkPicking ? (
                          <TableHead className="w-10 px-3.5 py-3">
                            <Checkbox
                              checked={allPicked}
                              disabled={visiblePacked.length === 0}
                              aria-label={
                                vi
                                  ? `Chọn tất cả ${String(visiblePacked.length)} nhóm`
                                  : `Select all ${String(visiblePacked.length)} groups`
                              }
                              onChange={toggleAllPicked}
                            />
                          </TableHead>
                        ) : null}
                        {batching ? (
                          <TableHead className="w-10 px-3.5 py-3">
                            <span className="sr-only">{vi ? 'Chọn giao chung chuyến' : 'Select for shared trip'}</span>
                          </TableHead>
                        ) : null}
                        <TableHead className="w-[11.5rem] px-3.5 py-3">{vi ? 'KIỆN HÀNG' : 'PARCEL'}</TableHead>
                        <TableHead className="px-3.5 py-3">{vi ? 'NGƯỜI NHẬN' : 'RECIPIENT'}</TableHead>
                        <TableHead className="px-3.5 py-3">{vi ? 'SẢN PHẨM' : 'PRODUCTS'}</TableHead>
                        <TableHead className="w-[5rem] px-3.5 py-3 whitespace-nowrap">{vi ? 'NẶNG' : 'WEIGHT'}</TableHead>
                        <TableHead className="w-[8.5rem] px-3.5 py-3">{vi ? 'TRẠNG THÁI' : 'STATUS'}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="divide-y divide-line text-xs">
                      {loading ? (
                        <TableRow>
                          <TableCell colSpan={picking ? 6 : 5} className="py-8 text-center text-ink-muted">
                            <LoadingSkeleton label={vi ? 'Đang tải hàng đợi…' : 'Loading queue…'} />
                          </TableCell>
                        </TableRow>
                      ) : visibleRows.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={picking ? 6 : 5} className="py-8 text-center text-ink-muted">
                            {filterQuery.trim() ? (
                              <>
                                <p>
                                  {vi
                                    ? `Không có kết quả cho «${filterQuery.trim()}» ở tab này.`
                                    : `No results for “${filterQuery.trim()}” in this tab.`}
                                </p>
                                <p className="mt-1 text-xs">
                                  {vi ? 'Nhấn Enter để tìm ở mọi tab.' : 'Press Enter to search every tab.'}
                                </p>
                                <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={clearSearch}>
                                  {vi ? 'Xóa tìm kiếm' : 'Clear search'}
                                </Button>
                              </>
                            ) : tab === 'packed'
                              ? vi
                                ? 'Chưa có nhóm đã đóng gói. Đóng gói niêm phong đủ kiện và dán tem mã nhóm thì nhóm hiện ở đây.'
                                : 'No packed groups yet. They appear here once packing seals every parcel.'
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
                              onClick={() => selectRow(row.key)}
                              onKeyDown={(event) => {
                                if (event.target !== event.currentTarget) return
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault()
                                  selectRow(row.key)
                                }
                              }}
                              className="cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                              title={vi ? 'Nhấp để chọn kiện này' : 'Click to select this package'}
                            >
                              {bulkPicking && row.kind === 'packed' ? (
                                <TableCell className="w-10 px-3.5 py-3">
                                  <Checkbox
                                    checked={bulkIds.includes(row.group.id)}
                                    aria-label={vi ? `Chọn ${displayRef(row.group.groupCode)}` : `Select ${displayRef(row.group.groupCode)}`}
                                    onClick={(event) => event.stopPropagation()}
                                    onChange={() => {
                                      const id = row.group.id
                                      setBulkIds((current) =>
                                        current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
                                      )
                                    }}
                                  />
                                </TableCell>
                              ) : null}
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
                                {waybill ? (
                                  <span className="block truncate font-mono text-xs font-bold tabular-nums text-ink" title={waybill}>
                                    {waybill}
                                  </span>
                                ) : null}
                                <span
                                  className={cn(
                                    'block truncate font-mono text-xs tabular-nums',
                                    waybill ? 'mt-0.5 text-ink-muted' : 'font-bold text-ink',
                                  )}
                                >
                                  {displayRef(row.kind === 'packed' ? row.group.groupCode : row.shipment.orderGroupCode)}
                                </span>
                                {rowPlatforms(row).length > 0 ? (
                                  <span className="mt-0.5 block truncate text-ink-subtle">
                                    {rowPlatforms(row).map(platformName).join(' + ')}
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell className="py-3 px-3.5">
                                <span className="block truncate text-sm font-semibold text-ink" title={rowRecipient(row) || undefined}>
                                  {rowRecipient(row) || '—'}
                                </span>
                                {row.kind === 'shipment' ? (
                                  <span className="mt-0.5 block truncate text-ink-muted" title={rowDestination(row, vi)}>
                                    {rowDestination(row, vi)}
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell className="py-3 px-3.5">
                                <RowProducts lines={rowProducts(row)} vi={vi} />
                              </TableCell>
                              <TableCell className="py-3 px-3.5 whitespace-nowrap text-sm tabular-nums text-ink">
                                {groupId in packRecByGroupId
                                  ? formatKg(boxWeightKg(packRecByGroupId[groupId] ?? null))
                                  : '…'}
                              </TableCell>
                              <TableCell className="py-3 px-3.5">
                                <div className="flex flex-col items-start gap-1">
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
                                {row.kind === 'shipment' && pickupMissed(row.shipment, nowMs) ? (
                                  <span className="inline-flex rounded border border-danger/40 bg-danger-soft px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-danger">
                                    {vi ? 'Quá ca lấy' : 'Pickup missed'}
                                  </span>
                                ) : null}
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

            <aside ref={sideRef} className="ship-bench-side scroll-mt-4 lg:col-span-5">
              <div className="ship-summary-card rounded-lg border border-line bg-surface p-5">
              <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-mono text-xl font-bold tabular-nums tracking-tight text-ink">
                      {panelCode}
                    </h2>
                    {slaBadge ? (
                      <span
                        className={
                          slaBadge.tone === 'overdue'
                            ? 'inline-flex items-center gap-1 rounded-full border border-danger/40 bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger'
                            : slaBadge.tone === 'soon'
                              ? 'inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning'
                              : 'inline-flex items-center gap-1 rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-xs font-semibold text-success'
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
                  {tab === 'packed' && documentGroupId && !bulkPicking ? (
                    <p className="mt-1 text-xs text-ink-muted">
                      {vi
                        ? 'Đối chiếu tem mã nhóm trên kiện, chọn hãng rồi tạo vận đơn: nhãn mở ra để in và dán.'
                        : 'Check the group label on the parcels, pick a carrier and create the shipment: the label opens for printing.'}
                    </p>
                  ) : null}
                  <dl className="mt-3 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5 text-sm">
                    {platformOrders.length > 0
                      ? platformOrders.map((order) => (
                          <Fragment key={order.id}>
                            <dt className="text-ink-muted">{platformName(order.platform)}</dt>
                            <dd className="min-w-0 break-words text-right font-mono text-ink">{displayOrderNumber(order)}</dd>
                          </Fragment>
                        ))
                      : shownPlatforms.length > 0 ? (
                          <>
                            <dt className="text-ink-muted">{vi ? 'Nền tảng' : 'Platform'}</dt>
                            <dd className="text-right font-medium text-ink">{shownPlatforms.map(platformName).join(' + ')}</dd>
                          </>
                        ) : null}
                    {selectedDueAt ? (
                      <>
                        <dt className="text-ink-muted">{vi ? 'Hạn giao' : 'Deadline'}</dt>
                        <dd className="text-right font-medium tabular-nums text-ink">{formatDateTime(selectedDueAt)}</dd>
                      </>
                    ) : null}
                    {selected?.kind === 'shipment' && (selected.shipment.shipperName || selected.shipment.shipperPhone) ? (
                      <>
                        <dt className="text-ink-muted">{vi ? 'Tài xế' : 'Driver'}</dt>
                        <dd className="text-right font-medium text-ink">
                          {selected.shipment.shipperName ?? '—'}
                          {selected.shipment.shipperPhone ? ` · ${selected.shipment.shipperPhone}` : ''}
                        </dd>
                      </>
                    ) : null}
                  </dl>
                  {!mixedPlatforms && otherPlatforms.length > 0 ? (
                    <p className="mt-1.5 text-xs text-ink-muted">
                      {vi
                        ? `Nhóm gộp thêm đơn ${otherPlatforms.map(platformName).join(', ')} (vận đơn riêng)`
                        : `Group also has ${otherPlatforms.map(platformName).join(', ')} orders (separate shipment)`}
                    </p>
                  ) : null}
              </div>

              <div className="mt-4 flex min-h-0 flex-1 flex-col gap-4">
                {/* Chọn hãng / cài đặt chỉ cần khi TẠO vận đơn mới (tab Chờ tạo vận đơn); vận đơn đã tạo có hãng cố định, thông tin ở cột phải. 19/12/2026: bỏ khung Tiki tới lấy + nút in nhãn Tiki. */}
                {bulkPicking ? (
                  <p className="border-t border-line pt-4 text-sm text-ink-muted">
                    {vi
                      ? 'Hệ thống tự chọn dịch vụ đề xuất và ca lấy sớm nhất cho từng nhóm. Nhóm cần sửa địa chỉ hoặc đổi ca thì tạo riêng.'
                      : 'Each group gets the recommended service and the earliest pickup. Create a group on its own to change its address or pickup.'}
                  </p>
                ) : null}
                {tab === 'packed' && selected?.kind === 'packed' && !bulkPicking ? (
                <>
                {expressCarrier ? (
                  <section className="space-y-2 border-t border-line pt-4">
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
                    {expressRecipients === null ? (
                      <p className="text-xs text-ink-muted">{vi ? 'Đang tải địa chỉ giao…' : 'Loading address…'}</p>
                    ) : expressRecipients.length > 0 ? (
                      <div className="space-y-2 border-t border-line pt-2">
                        <p className="text-xs font-medium text-ink-muted">{vi ? 'Giao tới' : 'Deliver to'}</p>
                        {dedupeRecipients(expressRecipients).map((row) => (
                          <div key={row.orderId} className="text-sm">
                            <p className="text-ink">
                              {compactAddress(row.street, row.wardName, row.provinceName) ||
                                row.address ||
                                (vi ? 'Chưa có địa chỉ' : 'No address yet')}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {[row.name, row.phone].filter(Boolean).join(' · ')}
                              {row.isDemo ? (vi ? ' · Địa chỉ mô phỏng' : ' · Demo address') : ''}
                            </p>
                            {row.errorMessage ? <Alert tone="danger">{row.errorMessage}</Alert> : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <p className="text-xs text-ink-muted">
                      {vi
                        ? 'Bấm Tạo vận đơn & in nhãn: hệ thống tự gọi Ahamove và báo về website. Có từ 2 khách hỏa tốc đang chờ thì bấm «Gom chuyến hỏa tốc» để một tài xế giao chung.'
                        : 'Press Create shipment & print label: the system books Ahamove and updates the website. With 2 or more express customers waiting, use “Express trip” to share one driver.'}
                    </p>
                  </section>
                ) : (
                <>
                <section className="space-y-4 border-t border-line pt-4">
                  {normalCarriers.length !== 1 ? (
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
                  ) : null}

                  {chosenCarrier && selected?.kind === 'packed' ? (
                    <>
                      <div className={cn('space-y-2', normalCarriers.length !== 1 && 'border-t border-line pt-3')}>
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-xs font-medium text-ink-muted">
                            {vi ? 'Dịch vụ và cước' : 'Service and rate'}
                            {normalCarriers.length === 1 ? (
                              <span className="font-semibold text-ink">
                                {' · '}
                                {chosenCarrier.name}
                                {chosenCarrier.isSample ? (vi ? ' · cước mẫu' : ' · sample rate') : ''}
                              </span>
                            ) : null}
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
                                  {quote.unavailableReason ? (
                                    <span className="mt-0.5 block text-xs text-danger">
                                      {quoteUnavailableText(quote.unavailableReason, vi)}
                                    </span>
                                  ) : (
                                    <span className="mt-0.5 block text-xs text-ink-subtle">
                                      {formatEtaDays(quote.etaMinDays, quote.etaMaxDays, vi)}
                                      {quote.isSample ? (vi ? ' · cước mẫu' : ' · sample') : ''}
                                      {quote.isLive ? (vi ? ' · giá hãng' : ' · live') : ''}
                                    </span>
                                  )}
                                  {quote.assumptions.length > 0 ? (
                                    <span className="mt-1 block text-xs text-ink-muted">
                                      {quote.assumptions.join(' · ')}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="shrink-0 font-semibold tabular-nums text-ink">
                                  {quote.unavailableReason
                                    ? vi ? 'Không dùng được' : 'Unavailable'
                                    : formatCurrency(quote.totalCostVnd)}
                                </span>
                              </Button>
                            )
                          })}
                        </div>
                      </div>

                      <PickupShiftPicker
                        key={`${chosenCarrier.code}-${shiftRefresh}`}
                        carrierCode={chosenCarrier.code}
                        vi={vi}
                        onChange={setPickupShift}
                      />

                      <div className="space-y-2 border-t border-line pt-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 text-sm">
                            <p className="text-xs font-medium text-ink-muted">{vi ? 'Giao tới' : 'Deliver to'}</p>
                            {recipientHint?.people && !addrEditing ? (
                              recipientHint.people.map((row) => (
                                <p key={row.orderId} className="mb-1 text-ink">
                                  <span className="font-semibold">{row.name}</span>
                                  {row.phone ? <span className="text-xs tabular-nums text-ink-muted"> · {row.phone}</span> : null}
                                  <span className="block">{compactAddress(row.street, row.wardName, row.provinceName) || row.address}</span>
                                  {row.errorMessage ? <span className="block text-xs text-danger">{row.errorMessage}</span> : null}
                                </p>
                              ))
                            ) : (
                              <>
                                {recipientHint && recipientHint.names.length > 0 ? (
                                  <p className="font-semibold text-ink">{recipientHint.names.join(', ')}</p>
                                ) : null}
                                <p className="text-ink">
                                  {addressSummary || (vi ? 'Chưa có địa chỉ' : 'No address yet')}
                                </p>
                              </>
                            )}
                            {addrPhone && !recipientHint?.people ? <p className="text-xs tabular-nums text-ink-muted">{addrPhone}</p> : null}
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
                              ? `Nhóm gộp nhiều người nhận — vận đơn có kiện của ${String(selectedGroup?.recipientNames.length ?? 0)} người nhận, mỗi người một kiện và một mã hãng riêng. Địa chỉ sửa tay áp dụng mọi kiện.`
                              : `Merged group with ${String(selectedGroup?.recipientNames.length ?? 0)} recipients — each parcel has its own carrier code. A manual address applies to every parcel.`}
                          </Alert>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                </section>
                </>
                )}

                </>
                ) : null}

                {/* AOFP-358: nặng thật · kích thước thùng · tính phí ship theo.
                    Không hiện số "cân quy đổi" vì dễ hiểu nhầm là sức chứa của thùng. */}
                {relabelParcels.map((parcel) => (
                  <Alert key={parcel.parcelNo} tone="warning" title={vi ? `Giao lại lần ${String(parcel.tripNo)}, cần nhãn mới` : `Attempt ${String(parcel.tripNo)}, needs a new label`}>
                    {vi ? 'In nhãn mới rồi dán đè nhãn cũ' : 'Print the new label and stick it over'}{' '}
                    {parcel.previousOrderCode ? <s className="font-mono">{parcel.previousOrderCode}</s> : null}
                    {vi ? '. Kiện đang ở kho, không lấy hàng và đóng gói lại.' : '. The parcel is in the warehouse; do not pick or pack again.'}
                    <br />
                    {vi ? 'Shipper thu của khách' : 'Collect on delivery'} <b className="text-ink">{vnd(parcel.codAmountVnd ?? 0)}</b>.
                  </Alert>
                ))}
                {selected?.kind === 'shipment' ? (
                  <div className="border-t border-line pt-4">
                    <p className="text-sm font-semibold text-ink">{vi ? 'Giao tới' : 'Deliver to'}</p>
                    {(() => {
                      const recipient = shipmentRecipients(selected.shipment, detailGroup, mixedPlatforms)
                      const several = recipient.lines.length > 1
                      const fallbackName = recipient.lines.length === 0 ? rowRecipient(selected) : ''
                      return (
                        <>
                          {fallbackName ? <p className="mt-1 text-sm font-medium text-ink">{fallbackName}</p> : null}
                          {recipient.lines.map((line) => (
                            <p key={line.name} className="mt-1 text-sm font-medium text-ink">
                              {line.name}
                              {several && line.platforms.length > 0 ? (
                                <span className="block text-xs font-normal text-ink-muted">
                                  {vi ? 'Đặt trên ' : 'Ordered on '}
                                  {line.platforms.map(platformName).join(', ')}
                                </span>
                              ) : null}
                            </p>
                          ))}
                          {recipient.phone ? (
                            <p className={recipient.lines.length > 0 ? 'text-sm text-ink' : 'mt-1 text-sm font-medium text-ink'}>
                              {recipient.phone}
                            </p>
                          ) : null}
                          <p className="mt-0.5 text-sm text-ink-muted">{rowDestination(selected, vi)}</p>
                          {several ? (
                            <p className="mt-1 text-xs text-ink-muted">
                              {vi ? 'Một địa chỉ cho mọi kiện của vận đơn này.' : 'One address for every parcel of this shipment.'}
                            </p>
                          ) : null}
                        </>
                      )
                    })()}
                  </div>
                ) : null}

                {selected && rowProducts(selected).length > 0 ? (
                  <ProductList key={selected.key} lines={rowProducts(selected)} people={rowRecipientProducts(selected)} vi={vi} />
                ) : null}

                <div className="border-t border-line pt-4">
                  <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5 text-sm">
                    <dt className="font-semibold text-ink">{vi ? 'Tính phí ship theo' : 'Shipping charged on'}</dt>
                    <dd className="text-right text-lg font-bold tabular-nums text-ink">
                      {formatKgNumber(sessionWeights.billableKg)} kg
                    </dd>
                    <dt className="text-ink-muted">{vi ? 'Nặng thật' : 'Actual weight'}</dt>
                    <dd className="text-right tabular-nums text-ink">
                      {formatKgNumber(sessionWeights.actualKg)} kg
                      {sessionWeights.actualIsEstimate
                        ? vi
                          ? ' · ước tính'
                          : ' · estimated'
                        : ''}
                    </dd>
                    <dt className="text-ink-muted">
                      {vi ? 'Kích thước thùng' : 'Box size'}
                      {sessionWeights.boxSizes.length > 1
                        ? ` · ${String(sessionWeights.boxSizes.length)} ${vi ? 'kiện' : 'parcels'}`
                        : ''}
                    </dt>
                    <dd className="text-right tabular-nums text-ink">
                      {sessionWeights.boxSizes.length === 0 ? '—' : sessionWeights.boxSizes.join(' · ')}
                    </dd>
                  </dl>
                  {sessionWeights.byVolumetric ? (
                    <p className="mt-2 text-xs font-medium text-warning">
                      {vi ? 'Thùng to so với hàng — phí ship tính theo kích thước' : 'Box is large for its contents — charged by size'}
                    </p>
                  ) : null}
                </div>

                {lastReason || selectedReturns.length > 0 ? (
                  <div className="border-t border-line pt-4">
                    {lastReason ? (
                      <p className="text-xs text-ink-muted">
                        {vi ? 'Lý do gần nhất: ' : 'Last reason: '}
                        {lastReason}
                      </p>
                    ) : null}
                    {selectedReturns.length > 0 ? (
                      <div className={lastReason ? 'mt-2 space-y-1' : 'space-y-1'}>
                        <p className="text-sm font-semibold text-ink">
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
                ) : null}

                {selected?.kind === 'shipment' ? (
                <div className="border-t border-line pt-4">
                  <p className="text-sm font-semibold text-ink">
                    {vi ? 'Dòng thời gian' : 'Timeline'}
                  </p>
                  <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {events.length === 0 ? (
                      <p className="text-ink-subtle">
                        {vi ? 'Chưa có sự kiện.' : 'No events yet.'}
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
                ) : null}

                {selected?.kind === 'shipment' ? (
                <div className="space-y-3 border-t border-line pt-4">
                  {carrierManaged && selected?.kind === 'shipment' ? (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-ink">
                        {vi ? 'Hãng vận chuyển' : 'Carrier'}
                      </p>
                      <p className="text-xs text-ink">
                        {selected.shipment.carrierName ?? selected.shipment.carrierCode} ·{' '}
                        {selected.shipment.carrierStatusLabel ?? selected.shipment.carrierStatus ?? '—'}
                        {selected.shipment.estimatedCostVnd != null
                          ? ` · ${formatCurrency(selected.shipment.estimatedCostVnd)}`
                          : ''}
                      </p>
                      {selected.shipment.pickupShift ? (
                        <p className="text-xs text-ink">
                          {vi ? 'Ca lấy hàng: ' : 'Pickup shift: '}
                          <span className="font-semibold">{selected.shipment.pickupShift.title}</span>
                        </p>
                      ) : selected.shipment.pickupAt ? (
                        <p className="text-xs text-ink">
                          {vi ? 'Giờ hẹn (không theo ca): ' : 'Scheduled (no shift): '}
                          {new Date(selected.shipment.pickupAt).toLocaleString(vi ? 'vi-VN' : 'en-US')}
                        </p>
                      ) : null}
                      {pickupMissed(selected.shipment, nowMs) ? (
                        <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
                          {vi
                            ? 'Quá ca lấy hàng mà hãng chưa lấy. Bấm "Cập nhật từ hãng" để kiểm tra, rồi đổi ca.'
                            : 'The shift has passed and the carrier has not picked up. Refresh from carrier, then change the shift.'}
                        </p>
                      ) : null}
                      {selected.shipment.status === 'awaiting_pickup' &&
                      selected.shipment.pickupShift &&
                      !hasUnbookedParcels(selected.shipment) &&
                      !allHandedOver(selected.shipment) ? (
                        shiftEditId === selected.shipment.id ? (
                          <div className="space-y-2">
                            <PickupShiftPicker
                              key={`${selected.shipment.id}-${shiftRefresh}`}
                              carrierCode={selected.shipment.carrierCode ?? ''}
                              vi={vi}
                              onChange={setRebookShift}
                            />
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                className="text-xs"
                                disabled={actionBusy || !rebookShift}
                                onClick={() => void runCarrier('shift')}
                              >
                                {vi ? 'Xác nhận đổi ca' : 'Confirm new shift'}
                              </Button>
                              <Button size="sm" variant="secondary" className="text-xs" onClick={() => setShiftEditId(null)}>
                                {vi ? 'Thôi' : 'Keep current'}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            className="text-xs"
                            disabled={actionBusy}
                            onClick={() => setShiftEditId(selected.shipment.id)}
                          >
                            {vi ? 'Đổi ca' : 'Change shift'}
                          </Button>
                        )
                      ) : null}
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
                      {/* Kiện mất / hỏng đã có khung xử lý riêng ngay bên dưới. */}
                      {selected.shipment.carrierIncident && !(selected.shipment.carrierParcels ?? []).some((parcel) => parcel.canConfirmLost || parcel.lostConfirmedAt) ? (
                        <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
                          {vi
                            ? `Hãng báo sự cố: ${selected.shipment.carrierIncidentLabel ?? humanCarrierError(selected.shipment.carrierIncident)}. Liên hệ ${selected.shipment.carrierName ?? 'hãng'} để xử lý.`
                            : `Carrier reported an incident: ${selected.shipment.carrierIncidentLabel ?? selected.shipment.carrierIncident}. Contact ${selected.shipment.carrierName ?? 'the carrier'}.`}
                        </p>
                      ) : null}
                      <LostParcelPanel
                        key={`lost-${selected.shipment.id}`}
                        shipment={selected.shipment}
                        vi={vi}
                        busy={actionBusy}
                        canAct={canHandleLost}
                        onConfirmLost={(parcelNo, note) => runLost(
                          () => confirmParcelLost(selected.shipment.id, parcelNo, note),
                          vi ? 'Đã xác nhận mất kiện và báo Chủ cửa hàng.' : 'Parcel confirmed lost, store owner notified.',
                        )}
                        onAnswer={(lossId, decision) => runLost(
                          () => answerParcelLoss(lossId, decision),
                          decision === 'resend'
                            ? vi ? 'Đã tạo đơn gửi lại.' : 'Resend order created.'
                            : vi ? 'Đã ghi khách không nhận nữa.' : 'Recorded: not resending.',
                        )}
                      />
                      {namesDiffer ? (
                        <p className="rounded-lg border border-primary/40 bg-primary-soft px-2 py-1.5 text-xs font-medium text-primary">
                          {vi
                            ? `Nhóm gộp nhiều người nhận — địa chỉ sửa áp dụng mọi kiện. Vận đơn có kiện của ${String(detailGroup?.recipientNames.length ?? 0)} người nhận — mỗi người một kiện, một mã hãng riêng.`
                            : `Merged group has multiple recipients — this address override applies to every parcel. This shipment has parcels for ${String(detailGroup?.recipientNames.length ?? 0)} recipients — each parcel has its own carrier code.`}
                        </p>
                      ) : null}
                      {(selected.shipment.carrierParcels ?? []).map((parcel) => {
                        const planParcel = packRec?.parcels.find(
                          (row) => row.parcelNo === parcel.parcelNo,
                        )
                        const groupOrder = detailGroup?.orders.find(
                          (order) => order.id === (parcel.orderId || planParcel?.orderId),
                        )
                        const recipientName =
                          parcel.recipientName ||
                          planParcel?.recipientName ||
                          groupOrder?.recipientName
                        const carrierCode =
                          parcel.carrierOrderCode ?? (vi ? 'chưa có mã' : 'no code')
                        const line = [
                          vi ? `Kiện ${String(parcel.parcelNo)}` : `Parcel ${String(parcel.parcelNo)}`,
                          recipientName,
                          mixedPlatforms ? parcelPlatformLabel(parcel, detailGroup) : null,
                          vi ? `mã hãng ${carrierCode}` : `carrier ${carrierCode}`,
                        ]
                          .filter((part): part is string => Boolean(part))
                          .join(' · ')
                        return (
                          <p key={parcel.parcelNo} className="font-mono text-xs text-ink-subtle">
                            {line}
                            {parcel.sortCode ? ` · ${parcel.sortCode}` : ''}
                            {parcel.carrierStatus === 'cancel' ? (vi ? ' · đã hủy ở hãng — bấm "Tạo lại ở hãng"' : ' · cancelled at carrier — press "Rebook at carrier"') : ''}
                            {parcel.bookingError && humanCarrierError(parcel.bookingError)
                              ? ` · ${humanCarrierError(parcel.bookingError)}`
                              : ''}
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
                        {/* AOFP-771 — cùng điều kiện với nút đặt lại (kiện lỗi hoặc bị hãng huỷ), và ca đã qua. */}
                        {hasUnbookedParcels(selected.shipment) && shiftExpired(selected.shipment, nowMs) ? (
                          <div className="w-full space-y-1">
                            <p className="text-xs font-medium text-ink">
                              {vi ? 'Ca đã hẹn đã qua. Chọn ca mới rồi tạo lại.' : 'The booked shift has passed. Pick a new one, then rebook.'}
                            </p>
                            <PickupShiftPicker
                              key={`${selected.shipment.id}-${shiftRefresh}`}
                              carrierCode={selected.shipment.carrierCode ?? ''}
                              vi={vi}
                              onChange={setRebookShift}
                            />
                          </div>
                        ) : null}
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
                            {expressTripCode ? (vi ? 'Huỷ cả chuyến' : 'Cancel the trip') : vi ? 'Huỷ ở hãng' : 'Cancel at carrier'}
                          </Button>
                        ) : null}
                      </div>
                      {expressTripCode ? <ExpressTripPanel shipment={selected.shipment} vi={vi} onOpen={focusShipment} /> : null}
                      {/* AOFP-325 — chỉ hiện khi BE bật cờ mô phỏng (danh sách không rỗng) và hãng còn đổi được trạng thái. */}
                      {simulateOptions.length > 0 && !CARRIER_TERMINAL_STATUSES.includes(selected.shipment.status) ? (
                        <div className="space-y-2 rounded-lg border border-dashed border-line bg-surface-alt p-3">
                          <div>
                            <p className="text-xs font-semibold text-ink">
                              {vi ? 'Cập nhật trạng thái từ hãng' : 'Carrier status update'}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {vi ? 'Chọn trạng thái hãng báo về cho vận đơn này.' : 'Pick the status the carrier reports for this shipment.'}
                            </p>
                          </div>
                          {simulateParcels.length > 1 ? (
                            <Select
                              aria-label={vi ? 'Kiện cần cập nhật' : 'Parcel to update'}
                              controlSize="sm"
                              className="w-full text-xs"
                              value={simulateTarget?.carrierOrderCode ?? ''}
                              onChange={(code) => setSimulateParcel({ shipmentId: simulateShipmentId, code })}
                              options={[
                                { value: '', label: vi ? 'Mọi kiện' : 'Every parcel' },
                                ...simulateParcels.map((parcel) => ({
                                  value: parcel.carrierOrderCode ?? '',
                                  label: vi ? `Kiện ${String(parcel.parcelNo)} (${parcel.carrierOrderCode ?? ''})` : `Parcel ${String(parcel.parcelNo)} (${parcel.carrierOrderCode ?? ''})`,
                                })),
                              ]}
                            />
                          ) : null}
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
                          {simulateStatus === 'delivery_fail' ? (
                            <Select
                              label={vi ? 'Lý do giao thất bại' : 'Failure reason'}
                              controlSize="sm"
                              className="w-full text-xs"
                              value={simReason}
                              onChange={(next) => setSimReason(next as FailedDeliveryReason)}
                              options={FAILED_DELIVERY_REASONS.map((r) => ({ value: r.code, label: vi ? r.vi : r.en }))}
                            />
                          ) : null}
                        </div>
                      ) : null}
                      {/* Đã hoàn về: hãng không đổi được trạng thái nữa, chỉ còn bước kho nhận hàng. Không để khung mô phỏng biến mất mà không giải thích. */}
                      {selected.shipment.status === 'returning_to_warehouse' ? (
                        <Alert tone="info" title={vi ? 'Hãng đã báo hoàn hàng' : 'The carrier is returning the parcels'}>
                          {vi
                            ? 'Mô phỏng thêm không đổi gì nữa. Bước tiếp theo: khi kiện về tới kho, bấm «Nhận hàng hoàn». Chủ cửa hàng chọn giao lại hoặc nhập kho ở trang Trả hàng.'
                            : 'Further simulation changes nothing. Next: when the parcels reach the warehouse, press “Receive return”. The store owner then redelivers or restocks them on the Returns page.'}
                        </Alert>
                      ) : null}
                      <ConfirmDialog
                        open={confirmCarrierCancel}
                        title={expressTripCode ? (vi ? 'Huỷ cả chuyến hỏa tốc?' : 'Cancel the whole express trip?') : vi ? 'Huỷ vận đơn ở hãng?' : 'Cancel the carrier shipment?'}
                        description={
                          expressTripCode
                            ? vi
                              ? `Một tài xế giao chung nên không huỷ riêng từng khách được. Mọi khách của chuyến ${expressTripCode} quay về "đã đóng gói" để tạo lại.`
                              : `One driver serves the whole trip, so customers cannot be cancelled one by one. Every group of ${expressTripCode} goes back to "packed".`
                            : vi
                            ? `Mọi kiện sẽ bị huỷ ở ${selected.shipment.carrierName ?? 'hãng'}, nhóm đơn quay về "đã đóng gói" để tạo vận đơn mới.`
                            : 'Every parcel is cancelled at the carrier and the group goes back to "packed".'
                        }
                        confirmLabel={expressTripCode ? (vi ? 'Huỷ cả chuyến' : 'Cancel the trip') : vi ? 'Huỷ ở hãng' : 'Cancel at carrier'}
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
                  <p className="text-sm font-semibold text-ink">
                    {vi ? 'Xác nhận trên hệ thống' : 'System confirmation'}
                  </p>
                  <p className="text-xs text-ink-muted">{deliveryNote}</p>
                </div>
                ) : null}
              </div>
              </div>
            </aside>
          </div>
        </div>
        </div>
      </div>

      <footer className="ship-foot relative z-30 flex w-full shrink-0 items-center border-t border-line bg-surface portal-gutter py-3">
        {/* Điện thoại: nút phụ một hàng vuốt ngang, nút chính cả bề ngang bên dưới (không chồng 4 hàng che nội dung). */}
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none]">
            {bulkPicking ? (
              <p className="text-sm text-ink-muted" role="status">
                {vi
                  ? `Đã chọn ${String(bulkSelected.length)}/${String(packedGroups.length)} nhóm`
                  : `${String(bulkSelected.length)}/${String(packedGroups.length)} groups selected`}
              </p>
            ) : null}
            {primaryAction === 'start' && selected?.kind === 'packed' ? (
              <p className="min-w-0 truncate text-sm text-ink-muted">
                <span className="font-mono font-semibold text-ink">{panelCode}</span>
                {expressCarrier ? (
                  <span>{vi ? ' · Hỏa tốc · Ahamove' : ' · Express · Ahamove'}</span>
                ) : chosenQuote && !chosenQuote.unavailableReason ? (
                  <>
                    <span>{' · '}{chosenQuote.serviceName}</span>
                    <span className="font-semibold tabular-nums text-ink">
                      {' · '}
                      {formatCurrency(chosenQuote.totalCostVnd)}
                    </span>
                  </>
                ) : (
                  <span>{vi ? ' · chưa chọn dịch vụ' : ' · no service chosen yet'}</span>
                )}
              </p>
            ) : null}
            {isAdmin &&
            selected?.kind === 'shipment' &&
            selected.shipment.status === 'returning_to_warehouse' ? (
              <Button
                disabled={actionBusy}
                onClick={() => void receiveAtWarehouse()}
                variant="secondary"
                size="sm"
                className="shrink-0"
              >
                {vi ? 'Nhận hàng hoàn' : 'Receive return'}
              </Button>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2 border-l border-line pl-4 max-sm:border-l-0 max-sm:pl-0 max-sm:[&>*]:flex-1">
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
                className="border-danger/40 text-danger hover:bg-danger-soft"
              >
                <AlertTriangle />
                {vi ? 'Giao thất bại' : 'Mark failed'}
              </Button>
            ) : null}
            {bulkPicking ? (
              <Button
                disabled={bulkSelected.length === 0 || actionBusy}
                onClick={() => setBulkRun({ key: Date.now(), groups: bulkSelected })}
                size="lg"
                icon={<ListChecks />}
                className="h-12 min-w-44 px-5 text-base"
              >
                {vi ? `Tạo ${String(bulkSelected.length)} vận đơn` : `Create ${String(bulkSelected.length)} shipments`}
              </Button>
            ) : (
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
                'h-12 min-w-44 px-5 text-base',
                primaryAction === 'deliver' && 'bg-success hover:bg-success hover:opacity-90',
              )}
            >
              {primaryAction === 'start'
                ? vi
                  ? 'Tạo vận đơn & in nhãn'
                  : 'Create shipment & print label'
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
                        ? 'Hãng đang xử lý'
                        : 'Carrier handling'
                      : vi
                        ? 'Không có thao tác'
                        : 'No action'}
              {primaryAction ? <KbdHint onPrimary>Ctrl+Enter</KbdHint> : null}
            </Button>
            )}
          </div>
        </div>
      </footer>

      {expressTripOpen ? (
        <ExpressTripDialog
          groups={expressWaiting}
          vi={vi}
          isAdmin={isAdmin}
          onCreated={(tripCode, groupIds) => {
            setExpressTripOpen(false)
            setUnprinted((current) => [...new Set([...current, ...groupIds])])
            showToast(vi ? `Đã gọi tài xế cho chuyến ${tripCode}.` : `Driver booked for trip ${tripCode}.`)
            void loadData()
          }}
          onClose={() => setExpressTripOpen(false)}
        />
      ) : null}

      {bulkRun ? (
        <BulkShipmentDialog
          key={bulkRun.key}
          groups={bulkRun.groups}
          vi={vi}
          precheck={(group) => {
            const plan = packRecByGroupId[group.id]
            return plan && boxWeightKg(plan) <= 0
              ? vi ? 'Kiện chưa có cân nặng' : 'Parcel has no weight'
              : null
          }}
          onFinished={(printable) => {
            setUnprinted((current) => [...new Set([...current, ...printable])])
            leaveBulkMode()
            void loadData()
          }}
          onPrint={printLabels}
          onOpenShipment={(shipment) => {
            setBulkRun(null)
            focusShipment(shipment)
          }}
          onClose={() => setBulkRun(null)}
        />
      ) : null}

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
                      ? 'Xác nhận tạo vận đơn'
                      : 'Confirm shipment'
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
              ? expressCarrier
                ? vi
                  ? 'Đơn hỏa tốc: giao qua Ahamove, hệ thống tự gọi hãng. Không chọn hãng.'
                  : 'Express order: delivered via Ahamove, booked automatically. No carrier choice.'
                : chosenCarrier
                ? vi
                  ? `Tạo vận đơn qua ${chosenCarrier.name}${chosenQuote ? ` · ${formatCurrency(chosenQuote.totalCostVnd)}` : ''}. Tạo xong nhãn mở ra để in và dán lên từng kiện, rồi chờ hãng tới lấy.`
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
                {expressCarrier ? 'Ahamove' : (chosenCarrier?.name ?? selectedCarrierName ?? '—')}
              </span>
            </div>
            {modalMode === 'start' && !expressCarrier && pickupShift ? (
              <div className="flex justify-between gap-3">
                <span className="text-ink-subtle">{vi ? 'Ca lấy:' : 'Pickup:'}</span>
                <span className="text-right font-bold text-ink">{pickupShift.title}</span>
              </div>
            ) : null}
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
