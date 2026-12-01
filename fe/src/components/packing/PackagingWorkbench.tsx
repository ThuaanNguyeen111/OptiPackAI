import { StatusBadge } from '../ui/StatusBadge'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/use-auth'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  Package,
  RefreshCw,
  Search,
  Shuffle,
  X,
  XCircle,
} from 'lucide-react'
import {
  approvePackingPlan,
  undoApprovePackingPlan,
  assignPacker,
  changeParcelBox,
  getPackingPlan,
  getPackingSettings,
  listPackingPlanSummaries,
  listPackingStaff,
  packPlan,
  rejectPackingPlan,
  requestParcelGuide,
  recomputePackingPlan,
  getPackingBoxSources,
} from '../../api/packing-plan.api'
import {
  decidePartialOrderGroup,
  getOrderGroupById,
  listOrderGroups,
} from '../../api/order-groups.api'
import { fetchMyProfile } from '../../api/users.api'
import {
  listPackagingMaterials,
  type PackagingMaterialStock,
} from '../../api/packaging-materials.api'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Input, Textarea } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { Spinner, LoadingSkeleton } from '../ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { Tabs, TabsList, TabsTrigger } from '../ui/Tabs'
import { useToast } from '../ui/toast-context'
import { useConfirm } from '../ui/use-confirm'
import { usePortal } from '../../context/use-portal'
import { UserRole } from '../../types/auth'
import { ApiError, formatApiError, getApiErrorCode, isUncertainWrite } from '../../lib/api'
import {
  groupParcelsByOrder,
  parcelBorderClass,
  parcelOrderCaption,
  parcelOrderHeading,
} from '../../lib/parcel-order-display'
import { MailerBadge, SharedParcelOrders } from './SharedParcelOrders'
import { RejectedPlanPanel } from './RejectedPlanPanel'
import { missingReportLine } from '../../utils/missing-report'
import {
  hasPackableOrders,
  isPartiallyCanceledGroup,
  type GroupOrderView,
  type OrderGroup,
} from '../../types/order-groups'
import {
  ADJUSTMENT_REASONS,
  boxCutNote,
  outerCm,
  PACKING_REASON_LABELS,
  REJECT_REASONS,
  boxSourceBody,
  type AdjustmentReason,
  type BoxSourceInput,
  type PackingBoxSources,
  type PackingPlan,
  type PackingPlanSummary,
  type PackingStaffMember,
  type RejectReason,
} from '../../types/packing-plan'
import { formatCurrency, formatDateTime } from '../../utils/format'
import { displayRef } from '../../utils/displayRef'
import { formatDimsCm, formatGAsKg, parseDecimal } from '../../utils/units'
import { useLocalQueuePagination } from '../../hooks/useLocalQueuePagination'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'
import { QueuePaginationBar } from '../ui/QueuePaginationBar'
import { Packing3DBoxViewer } from './Packing3DBoxViewer'
import { selectParcel } from '../../utils/packing-layout'
import { PackingSessionPanel } from './PackingSessionPanel'
import { PrintLabelCard } from './PrintLabelCard'
import { BoxSourceFields } from './BoxSourceFields'
import { boxSourceError } from './box-source-error'
import { SealPhotoPicker } from './SealPhotoPicker'
import { BoxComparisonTable } from './BoxComparisonTable'
import { GuideRating, GuideTraceButton } from './GuideFeedback'
import { GuideSteps } from './GuideSteps'
import { MaterialTags } from './MaterialTags'
import { setVisibleInterval } from '../../utils/visible-interval'

/**
 * Bàn đóng gói (Packaging Staff + Admin) — chấp nhận / điều chỉnh / từ chối / đóng kiện.
 * BE tự tính và gán kế hoạch sau lấy hàng (không còn bước Admin chốt riêng).
 * Khung 3D dựng từ kế hoạch thật (placements + itemProfiles); chỉ xem, không ghi trạng thái lên BE.
 */

const AFTER_PACK_STATUSES = new Set([
  'packed',
  'shipped',
  'delivered',
  'returning',
  'returned',
])

type ExpressClock = {
  label: string
  tone: 'ok' | 'soon' | 'late'
}

function formatRemain(ms: number, vi: boolean): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  if (minutes < 60) return vi ? `${String(minutes)} phút` : `${String(minutes)} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (rest === 0) return vi ? `${String(hours)} giờ` : `${String(hours)}h`
  return vi
    ? `${String(hours)} giờ ${String(rest)} phút`
    : `${String(hours)}h ${String(rest)}m`
}

/** Trước khi đóng xong đếm tới hạn đóng; sau đó đếm tới hạn giao khách. */
function expressClock(
  group: OrderGroup,
  nowMs: number,
  vi: boolean,
): ExpressClock | null {
  if (group.orderPriority !== 'express') return null
  if (group.fulfillmentStatus === 'canceled') return null
  const afterPack = AFTER_PACK_STATUSES.has(group.fulfillmentStatus)
  const iso = afterPack ? group.deliveryDeadline : group.packagingDeadline
  if (!iso) return null
  const remainMs = new Date(iso).getTime() - nowMs
  if (!Number.isFinite(remainMs)) return null
  const late = remainMs <= 0
  const soon = !late && remainMs <= 15 * 60 * 1000
  const amount = formatRemain(Math.abs(remainMs), vi)
  const what = afterPack
    ? vi
      ? 'giao khách'
      : 'deliver'
    : vi
      ? 'đóng gói'
      : 'pack'
  const label = late
    ? vi
      ? `Quá hạn ${what} ${amount}`
      : `${amount} past the ${what} deadline`
    : vi
      ? `Còn ${amount} để ${what}`
      : `${amount} left to ${what}`
  return { label, tone: late ? 'late' : soon ? 'soon' : 'ok' }
}

function expressRemainClass(tone: ExpressClock['tone']): string {
  if (tone === 'late') return 'text-danger'
  if (tone === 'soon') return 'text-warning'
  return 'text-ink-muted'
}

function ExpressRemain({
  group,
  nowMs,
  vi,
  className = 'text-xs',
}: {
  group: OrderGroup
  nowMs: number
  vi: boolean
  className?: string
}): ReactNode {
  const clock = expressClock(group, nowMs, vi)
  if (!clock) return null
  return (
    <span className={`font-medium leading-tight ${className} ${expressRemainClass(clock.tone)}`}>
      {clock.label}
    </span>
  )
}

function quickPackBlockedCopy(group: OrderGroup, vi: boolean): string {
  if (group.recipientNamesDiffer) {
    return vi
      ? 'Nhóm gộp nhiều người nhận — phải quét từng món, không đóng nhanh.'
      : 'This group has different recipient names — scan each item, do not quick-pack.'
  }
  const count = group.activeOrderCount > 0 ? group.activeOrderCount : 2
  return vi
    ? `Nhóm gộp ${String(count)} đơn — mỗi đơn 1 vận đơn, quét từng món vào đúng kiện rồi niêm phong.`
    : `Consolidated group of ${String(count)} orders — one shipment per order. Scan each item into the right parcel, then seal.`
}

type QueueTab =
  | 'picked'
  | 'partial_needs_review'
  | 'approved_for_packing'
  | 'awaiting_packaging'
  | 'pending_approval'
  | 'blocked'
  | 'packed'

function groupMatchesSearch(group: OrderGroup, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const parts = [
    group.id,
    group.groupCode ?? '',
    group.platform,
    ...group.orders.flatMap((order) => [
      order.id,
      order.platformOrderId,
      order.recipientName,
      order.recipientPhone,
      ...order.items.flatMap((item) => [item.sku, item.name]),
    ]),
  ]
  return parts.some((part) => part.toLowerCase().includes(q))
}

const PLAN_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  computing: { vi: 'Đang tính', en: 'Computing' },
  ready: { vi: 'Chờ chấp nhận', en: 'Awaiting acceptance' },
  approved: { vi: 'Đã chấp nhận', en: 'Accepted' },
  packing: { vi: 'Đang đóng', en: 'Packing' },
  packed: { vi: 'Đã đóng', en: 'Packed' },
  rejected: { vi: 'Bị từ chối', en: 'Rejected' },
  failed: { vi: 'Tính lỗi', en: 'Failed' },
  superseded: { vi: 'Đã thay', en: 'Superseded' },
}

function planStatusLabel(status: string | undefined, vi: boolean): string {
  const known = status ? PLAN_STATUS_LABELS[status] : undefined
  return known ? (vi ? known.vi : known.en) : (status ?? '—')
}

/** Các bước chưa có người đóng gói được giao — vẫn hiện ở phạm vi "Việc của tôi". */
const UNASSIGNED_QUEUE_STATUSES = [
  'awaiting_packaging',
  'picked',
  'partial_needs_review',
] as const

function emptyCopy(
  tab: QueueTab,
  vi: boolean,
  counts: { awaiting: number; picked: number },
): { title: string; body: string } {
  if (tab === 'pending_approval') {
    if (counts.awaiting > 0 || counts.picked > 0) {
      return vi
        ? {
            title: 'Chưa có kế hoạch chờ chấp nhận',
            body:
              counts.picked > 0
                ? `Có ${String(counts.picked)} nhóm đã lấy xong, hệ thống đang tính kế hoạch. Có kế hoạch là nhóm hiện tại đây để bạn chấp nhận.`
                : `Kho đang lấy ${String(counts.awaiting)} nhóm. Lấy xong, hệ thống tự tính kế hoạch rồi nhóm sẽ hiện tại đây để chấp nhận.`,
          }
        : {
            title: 'Nothing to approve yet',
            body:
              counts.picked > 0
                ? `${String(counts.picked)} group(s) picked, plans are being computed. They appear here once a plan is ready.`
                : `Warehouse is picking ${String(counts.awaiting)} group(s). A plan is computed automatically after picking.`,
          }
    }
    return vi
      ? {
          title: 'Chưa có kế hoạch chờ chấp nhận',
          body: 'Đây là việc chính của bạn: chấp nhận / điều chỉnh / từ chối kế hoạch đóng gói. Hiện chưa có nhóm nào chờ chấp nhận.',
        }
      : {
          title: 'No packing plans pending',
          body: 'Your main job: accept, adjust, or reject packing plans. No groups waiting yet.',
        }
  }
  if (tab === 'partial_needs_review') {
    return vi
      ? {
          title: 'Không có đơn thiếu hàng',
          body: 'Kho đã báo thiếu hàng — quyết định tiếp tục với phần còn lại hoặc hủy làm lại.',
        }
      : {
          title: 'No partial-review groups',
          body: 'Only groups where warehouse reported missing items.',
        }
  }
  if (tab === 'approved_for_packing') {
    return vi
      ? {
          title: 'Không có nhóm đang đóng gói',
          body: 'Sau khi bạn chấp nhận kế hoạch, nhóm hiện ở đây — bấm «Xác nhận đã đóng gói» khi gói xong.',
        }
      : {
          title: 'No approved plans waiting',
          body: 'After you accept a plan, groups appear here — tap «Confirm packed» when packing is done.',
        }
  }
  if (tab === 'packed') {
    return vi
      ? {
          title: 'Chưa có nhóm đã đóng gói',
          body: 'Nhóm đóng xong hiện ở đây để in vận đơn dán lên kiện.',
        }
      : {
          title: 'No packed groups',
          body: 'Packed groups appear here so you can print their shipping labels.',
        }
  }
  if (tab === 'blocked') {
    return vi
      ? {
          title: 'Không có nhóm kẹt',
          body: 'Nhóm đã lấy xong nhưng SKU chưa có hồ sơ đóng gói sẽ hiện ở đây. Đo SKU xong, hệ thống tự tính lại kế hoạch.',
        }
      : {
          title: 'No blocked groups',
          body: 'Picked groups whose SKUs have no packing profile appear here. Once SKUs are measured, the plan is recomputed automatically.',
        }
  }
  return vi
    ? {
        title: 'Không có đơn đang lấy',
        body: 'Tab chỉ xem: nhóm awaiting_packaging thuộc việc Warehouse. Packaging không thao tác tại đây.',
      }
    : {
        title: 'No groups in warehouse pick',
        body: 'View-only: awaiting_packaging is Warehouse work. Packaging cannot act here.',
      }
}

/** Route ghi trả profileStale=false. Giữ cờ từ lần GET khi kế hoạch vẫn chờ chấp nhận hoặc đã chấp nhận. */
function retainProfileStale(
  previous: PackingPlan | null,
  next: PackingPlan,
): PackingPlan {
  if (next.status !== 'ready' && next.status !== 'approved') return next
  if (next.profileStale === true) return next
  if (previous?.profileStale === true && previous.id === next.id) {
    return { ...next, profileStale: true }
  }
  return next
}

function boxViewerLabel(plan: PackingPlan | null, parcelNo: number | null, vi: boolean): string {
  const parcel = selectParcel(plan, parcelNo)
  if (!plan || !parcel) {
    return vi ? 'Chưa có kế hoạch đóng gói' : 'No packing plan yet'
  }
  const { lengthCm, widthCm, heightCm } = outerCm(parcel.box)
  const extra =
    plan.parcels.length > 1
      ? vi
        ? ` · kiện ${String(parcel.parcelNo)}/${String(plan.parcels.length)}`
        : ` · parcel ${String(parcel.parcelNo)}/${String(plan.parcels.length)}`
      : ''
  return `${parcel.box.name}: ${String(lengthCm)} × ${String(widthCm)} × ${String(heightCm)} cm${extra}`
}

function boxViewerSub(plan: PackingPlan | null, parcelNo: number | null, vi: boolean): string {
  const parcel = selectParcel(plan, parcelNo)
  if (!plan || !parcel) {
    return vi
      ? 'Hướng dẫn 3D hiện khi kế hoạch đã tính xong'
      : 'The 3D guide appears once the plan is computed'
  }
  const count = parcel.placements?.length ?? parcel.itemCount ?? 0
  return vi
    ? `${String(count)} món · làm theo từng bước trong khung 3D`
    : `${String(count)} items · follow the steps in the 3D view`
}

/** Giá trị ô cân giữ đúng kiểu cũ ("1,2"). */
function kgInputValue(kg: number): string {
  return String(Math.round(kg * 1000) / 1000).replace('.', ',')
}

/**
 * AOFP-331 — chỉ điền cân THẬT đã có (kiện đã cân). Không điền ước tính: bấm luôn thì
 * "cân thật = ước tính" và kiện không bao giờ bị giữ vì lệch cân.
 */
function weightPrefill(plan: PackingPlan): Record<number, string> {
  const next: Record<number, string> = {}
  for (const parcel of plan.parcels) {
    const kg = parcel.actualWeightKg ?? 0
    next[parcel.parcelNo] = kg > 0 ? kgInputValue(kg) : ''
  }
  return next
}

/** AOFP-331 — đã quét món hoặc đã niêm phong/tháo kiện nào → phiên đã bắt đầu, không đóng nhanh nữa. */
function quickPackStarted(plan: PackingPlan | null): boolean {
  if (!plan) return false
  return plan.parcels.some(
    (p) => p.status !== 'pending' || (p.scannedCount ?? p.scans?.length ?? 0) > 0,
  )
}

function readParcelWeights(
  plan: PackingPlan,
  weights: Record<number, string>,
): { parcel_no: number; weight_kg: number }[] | null {
  const rows: { parcel_no: number; weight_kg: number }[] = []
  // BE chỉ nhận cân của kiện đang chờ đóng (kiện đã niêm phong/tháo gửi kèm → 400 PACK_WEIGHTS_MISMATCH).
  for (const parcel of plan.parcels.filter((p) => p.status === 'pending')) {
    const weight = parseDecimal(weights[parcel.parcelNo] ?? '') ?? Number.NaN
    if (!Number.isFinite(weight) || weight < 0.001 || weight > 100) return null
    rows.push({ parcel_no: parcel.parcelNo, weight_kg: weight })
  }
  return rows
}

const noSubscribe = (): (() => void) => () => {}

export function PackagingWorkbench() {
  const { locale } = usePortal()
  const { session } = useAuth()
  const vi = locale === 'vi'
  const canAssign =
    session?.role === UserRole.PACKAGING_STAFF || session?.role === UserRole.ADMIN
  // Khớp vai trò được phép ở `GET /documents/shipping-label/:groupId`.
  const canPrintLabel = canAssign || session?.role === UserRole.WAREHOUSE_STAFF

  const [tab, setTab] = useState<QueueTab>('picked')
  const [queueQuery, setQueueQuery] = useState('')
  const [tabBootstrapped, setTabBootstrapped] = useState(false)
  const [allGroups, setAllGroups] = useState<OrderGroup[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [group, setGroup] = useState<OrderGroup | null>(null)
  const [plan, setPlan] = useState<PackingPlan | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [boxConfirm, setBoxConfirm] = useState<{
    code: string
    name: string
    action: 'approve' | 'adjust'
  } | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const { toast: pushToast } = useToast()
  const { confirm, confirmDialog } = useConfirm()

  const [parcelWeights, setParcelWeights] = useState<Record<number, string>>({})
  const [planDialog, setPlanDialog] = useState<'approve' | 'adjust' | null>(null)
  const [parcelNo, setParcelNo] = useState<number | null>(null)
  const [boxCode, setBoxCode] = useState('')
  const [adjustReason, setAdjustReason] = useState<AdjustmentReason>(
    'RECOMMENDED_BOX_NOT_IN_STOCK',
  )
  const [adjustNote, setAdjustNote] = useState('')
  const [rejectCode, setRejectCode] = useState<RejectReason>('BOX_TOO_LOOSE')
  const [rejectNote, setRejectNote] = useState('')
  const [rejectOpen, setRejectOpen] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [guide3dActive, setGuide3dActive] = useState(false)
  const [asideTab, setAsideTab] = useState<'guide' | 'compare'>('guide')
  const [guideDetailOpen, setGuideDetailOpen] = useState(false)
  /** Khung nội dung app (chừa sidebar) — chi tiết 3D phủ full vùng này. */
  // Khung trang đã nằm trong DOM sau lần vẽ đầu; React tự đọc lại sau khi gắn.
  const stageEl = useSyncExternalStore(
    noSubscribe,
    () => document.querySelector<HTMLElement>('.owner-stage'),
    () => null,
  )
  const [boxStock, setBoxStock] = useState<PackagingMaterialStock[]>([])
  const [boxStockError, setBoxStockError] = useState<string | null>(null)
  const [summaries, setSummaries] = useState<Record<string, PackingPlanSummary>>({})
  const [staff, setStaff] = useState<PackingStaffMember[]>([])
  // Packaging Staff: "Việc của tôi" (mặc định — kế hoạch giao cho mình) hoặc "Tất cả" hàng chờ.
  const isPackagingStaff = session?.role === UserRole.PACKAGING_STAFF
  const [queueScope, setQueueScope] = useState<'mine' | 'all'>('mine')
  const [myUserId, setMyUserId] = useState<string | null>(null)
  const [requireScan, setRequireScan] = useState(false)
  const [requireSealPhoto, setRequireSealPhoto] = useState(false)
  /** Ảnh niêm phong của lối đóng nhanh, khoá `${planId}:${parcelNo}`. */
  const [quickSealPhotos, setQuickSealPhotos] = useState<Record<string, string[]>>({})
  const [blockedGroups, setBlockedGroups] = useState<OrderGroup[]>([])
  // Tải riêng theo trạng thái: nhóm đã đóng dễ rơi khỏi 100 nhóm mới nhất.
  const [packedGroups, setPackedGroups] = useState<OrderGroup[]>([])
  const [remoteGroups, setRemoteGroups] = useState<OrderGroup[] | null>(null)
  const [remoteSearching, setRemoteSearching] = useState(false)
  const [boxSources, setBoxSources] = useState<PackingBoxSources | null>(null)
  const [boxSourceInputs, setBoxSourceInputs] = useState<
    Record<number, BoxSourceInput>
  >({})
  const [recomputing, setRecomputing] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])


  useEffect(() => {
    if (!guideDetailOpen) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setGuideDetailOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [guideDetailOpen])

  // Kế hoạch đang tính: tải lại mỗi 3 giây tới khi có kết quả (khung 3D hiện "Đang tính").
  const computingGroupId = plan?.status === 'computing' ? plan.orderGroupId : null
  useEffect(() => {
    if (!computingGroupId) return
    return setVisibleInterval(() => {
      void getPackingPlan(computingGroupId)
        .then((next) => {
          if (!next) return
          setPlan((current) =>
            current && current.orderGroupId === next.orderGroupId ? next : current,
          )
        })
        .catch(() => undefined)
    }, 3000)
  }, [computingGroupId])

  // Mở kiện chưa có câu hướng dẫn: xin 1 lần (AI hoặc câu mẫu). Kiện xếp tay thì không gọi (BE trả 409).
  const guideRequestedRef = useRef<Set<string>>(new Set())
  const guideParcel = selectParcel(plan, parcelNo)
  // Bước hoạt ảnh 3D đang xem, dùng chung với danh sách bước chữ; đổi kiện / kế hoạch thì về bước 1.
  const guideStepKey = `${plan?.id ?? ''}:${String(plan?.version ?? '')}:${String(guideParcel?.parcelNo ?? '')}`
  const [guideStepState, setGuideStepState] = useState({ key: '', index: 0 })
  const guideStepIndex = guideStepState.key === guideStepKey ? guideStepState.index : 0
  const setGuideStepIndex = useCallback(
    (index: number) => setGuideStepState({ key: guideStepKey, index }),
    [guideStepKey],
  )
  const autoGuideKey =
    plan &&
    guideParcel &&
    !guideParcel.guide &&
    guideParcel.manualLayout !== true &&
    (guideParcel.placements?.length ?? 0) > 0 &&
    ['ready', 'approved', 'packing'].includes(plan.status)
      ? `${plan.orderGroupId}:${plan.id}:${String(guideParcel.parcelNo)}`
      : null
  useEffect(() => {
    if (!autoGuideKey || guideRequestedRef.current.has(autoGuideKey)) return
    guideRequestedRef.current.add(autoGuideKey)
    const [groupId, , no] = autoGuideKey.split(':')
    if (!groupId || !no) return
    void requestParcelGuide(groupId, Number(no))
      .then((next) => {
        setPlan((current) =>
          current && current.id === next.id ? retainProfileStale(current, next) : current,
        )
      })
      .catch(() => undefined)
  }, [autoGuideKey])

  const loadBlocked = useCallback(async () => {
    try {
      setBlockedGroups(await listOrderGroups({ packing_blocked: true }))
    } catch {
      setBlockedGroups([])
    }
  }, [])

  useEffect(() => {
    const first = window.setTimeout(() => void loadBlocked(), 0)
    const stopPolling = setVisibleInterval(() => void loadBlocked(), 15000)
    return () => {
      window.clearTimeout(first)
      stopPolling()
    }
  }, [loadBlocked])

  const loadList = useCallback(async () => {
    setListLoading(true)
    setListError(null)
    try {
      const packerId =
        session?.role === UserRole.PACKAGING_STAFF
          ? (await fetchMyProfile()).id
          : ''
      if (packerId) setMyUserId(packerId)
      const mineOnly =
        packerId && queueScope === 'mine' ? { assigned_packer_id: packerId } : {}
      // Tạo vận đơn xong BE chuyển nhóm sang shipped — nhãn chỉ in được từ lúc đó.
      const packedRequest = Promise.all(
        (['packed', 'shipped'] as const).map((status) =>
          listOrderGroups({ ...mineOnly, fulfillment_status: status }),
        ),
      )
        .then((lists) =>
          lists.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        )
        .catch((): OrderGroup[] => [])
      let rows: OrderGroup[]
      if (packerId && queueScope === 'mine') {
        // Nhóm chưa có kế hoạch thì chưa có người đóng: lọc theo người sẽ làm các tab này luôn trống.
        const lists = await Promise.all([
          listOrderGroups({ assigned_packer_id: packerId }),
          ...UNASSIGNED_QUEUE_STATUSES.map((status) =>
            listOrderGroups({ fulfillment_status: status }),
          ),
        ])
        const byId = new Map(lists.flat().map((row) => [row.id, row]))
        rows = [...byId.values()]
      } else {
        rows = await listOrderGroups({})
      }
      setAllGroups(rows)
      setPackedGroups(await packedRequest)
      const ids = rows.map((row) => row.id)
      if (ids.length > 0) {
        const listed = await listPackingPlanSummaries(ids).catch(() => [])
        const next: Record<string, PackingPlanSummary> = {}
        for (const item of listed) next[item.orderGroupId] = item
        setSummaries(next)
      } else {
        setSummaries({})
      }
    } catch (err: unknown) {
      setListError(formatApiError(err))
      setAllGroups([])
      setPackedGroups([])
    } finally {
      setListLoading(false)
    }
  }, [session, queueScope])

  const loadBoxStock = useCallback(async () => {
    try {
      const rows = await listPackagingMaterials()
      setBoxStock(rows.filter((row) => row.kind === 'box' && row.isActive))
      setBoxStockError(null)
    } catch (err: unknown) {
      setBoxStockError(formatApiError(err))
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadList()
      void loadBoxStock()
    }, 150)
    return () => window.clearTimeout(timer)
  }, [loadList, loadBoxStock])

  useEffect(() => {
    if (!canAssign) return
    const timer = window.setTimeout(() => {
      void listPackingStaff()
        .then(setStaff)
        .catch(() => setStaff([]))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [canAssign])

  // Nhân viên đóng gói cũng đọc được cài đặt — cần biết bắt buộc quét / bắt buộc ảnh.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void getPackingSettings()
        .then((settings) => {
          setRequireScan(settings.requireScan)
          setRequireSealPhoto(settings.requireSealPhoto ?? false)
        })
        .catch(() => {
          setRequireScan(false)
          setRequireSealPhoto(false)
        })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  const counts = useMemo(() => {
    let pending = 0
    let partial = 0
    let awaiting = 0
    let picked = 0
    let approved = 0
    for (const g of allGroups) {
      // Nhóm không còn đơn packable không vào hàng đợi đóng gói.
      if (!hasPackableOrders(g)) continue
      if (g.fulfillmentStatus === 'pending_approval') pending += 1
      else if (g.fulfillmentStatus === 'partial_needs_review') partial += 1
      else if (g.fulfillmentStatus === 'awaiting_packaging') awaiting += 1
      else if (g.fulfillmentStatus === 'picked') picked += 1
      else if (g.fulfillmentStatus === 'approved_for_packing') approved += 1
    }
    return {
      pending,
      partial,
      awaiting,
      picked,
      approved,
      blocked: blockedGroups.length,
      packed: packedGroups.filter(hasPackableOrders).length,
    }
  }, [allGroups, blockedGroups, packedGroups])

  const groups = useMemo(() => {
    if (tab === 'blocked') return blockedGroups
    if (tab === 'packed') return packedGroups.filter(hasPackableOrders)
    return allGroups.filter(
      (g) => g.fulfillmentStatus === tab && hasPackableOrders(g),
    )
  }, [allGroups, blockedGroups, packedGroups, tab])
  const localVisibleGroups = useMemo(() => {
    if (!queueQuery.trim()) return groups
    return groups.filter((group) => groupMatchesSearch(group, queueQuery))
  }, [groups, queueQuery])
  const visibleGroups =
    remoteGroups && localVisibleGroups.length === 0
      ? remoteGroups
      : localVisibleGroups

  // Tìm trên BE khi lọc tại chỗ không ra kết quả (mã đơn sàn / đuôi mã nhóm).
  useEffect(() => {
    const query = queueQuery.trim()
    if (query.length < 4 || localVisibleGroups.length > 0) {
      const clear = window.setTimeout(() => setRemoteGroups(null), 0)
      return () => window.clearTimeout(clear)
    }
    let cancelled = false
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setRemoteSearching(true)
      void listOrderGroups({ q: query }, { signal: controller.signal })
        .then((rows) => {
          if (!cancelled) setRemoteGroups(rows)
        })
        .catch(() => {
          if (!cancelled) setRemoteGroups([])
        })
        .finally(() => {
          if (!cancelled) setRemoteSearching(false)
        })
    }, 400)
    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [queueQuery, localVisibleGroups.length])

  // Chỉ nhảy tới tab thao tác được.
  useEffect(() => {
    if (listLoading || tabBootstrapped) return
    const id = window.setTimeout(() => {
      if (counts.pending > 0) {
        setTab('pending_approval')
      } else if (counts.partial > 0) {
        setTab('partial_needs_review')
      } else if (counts.approved > 0) {
        setTab('approved_for_packing')
      } else {
        setTab('pending_approval')
      }
      setTabBootstrapped(true)
    }, 0)
    return () => window.clearTimeout(id)
  }, [
    listLoading,
    tabBootstrapped,
    counts.pending,
    counts.partial,
    counts.approved,
  ])

  // Danh sách hoặc tab đổi thì chỉnh lại nhóm đang chọn ngay trong lúc render.
  const [seenQueue, setSeenQueue] = useState<{
    groups: OrderGroup[]
    remote: OrderGroup[] | null
    tab: typeof tab
  } | null>(null)
  if (
    !seenQueue ||
    seenQueue.groups !== groups ||
    seenQueue.remote !== remoteGroups ||
    seenQueue.tab !== tab
  ) {
    setSeenQueue({ groups, remote: remoteGroups, tab })
    setSelectedId((prev) => {
      if (prev && groups.some((g) => g.id === prev)) return prev
      if (prev && remoteGroups?.some((g) => g.id === prev)) return prev
      // Tab chỉ xem: không tự chọn group — tránh màn «đầy việc» nhưng không làm gì được.
      if (tab === 'awaiting_packaging' || tab === 'blocked') return null
      return groups[0]?.id ?? null
    })
  }

  const lastPackagingKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!selectedId) {
      lastPackagingKeyRef.current = null
      const clearId = window.setTimeout(() => {
        setGroup(null)
        setPlan(null)
      }, 0)
      return () => window.clearTimeout(clearId)
    }

    const fromList =
      groups.find((g) => g.id === selectedId) ??
      remoteGroups?.find((g) => g.id === selectedId) ??
      null
    const syncId = window.setTimeout(() => {
      setGroup(fromList)
      setDetailError(null)
      setActionError(null)
    }, 0)

    // Partial / awaiting: không cần recommendation để thao tác.
    if (
      !fromList ||
      tab === 'partial_needs_review' ||
      tab === 'awaiting_packaging' ||
      tab === 'blocked'
    ) {
      lastPackagingKeyRef.current = null
      const clearRec = window.setTimeout(() => setPlan(null), 0)
      return () => {
        window.clearTimeout(syncId)
        window.clearTimeout(clearRec)
      }
    }

    const fetchKey = `${selectedId}:${String(fromList.version)}:${tab}`
    if (lastPackagingKeyRef.current === fetchKey) {
      return () => window.clearTimeout(syncId)
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      setDetailLoading(true)
      void getPackingPlan(selectedId)
        .then((next) => {
          if (cancelled) return
          lastPackagingKeyRef.current = fetchKey
          setPlan(next)
          if (next) {
            setParcelWeights(weightPrefill(next))
            setParcelNo(next.parcels[0]?.parcelNo ?? null)
            setBoxCode(next.parcels[0]?.box.code ?? '')
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setDetailError(formatApiError(err))
            setPlan(null)
          }
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false)
        })
    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(syncId)
      window.clearTimeout(timer)
    }
  }, [selectedId, groups, remoteGroups, tab])

  // Danh sách hàng chỉ có ở chi tiết nhóm (list API không trả orders[].items).
  const [groupOrders, setGroupOrders] = useState<{ id: string; orders: GroupOrderView[] } | null>(null)
  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    void getOrderGroupById(selectedId)
      .then((detail) => {
        if (!cancelled) setGroupOrders({ id: selectedId, orders: detail.orders })
      })
      .catch(() => {
        if (!cancelled) setGroupOrders(null)
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, group?.version])
  const packOrders = (groupOrders?.id === selectedId ? groupOrders.orders : []).filter(
    (o) => o.status !== 'canceled',
  )

  const planIdForSources = plan?.id ?? null
  const planVersionForSources = plan?.version ?? null
  const groupIdForSources = group?.id ?? null
  useEffect(() => {
    if (!groupIdForSources || !planIdForSources) {
      const clearId = window.setTimeout(() => {
        setBoxSources(null)
        setBoxSourceInputs({})
      }, 0)
      return () => window.clearTimeout(clearId)
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      setBoxSourceInputs({})
      void getPackingBoxSources(groupIdForSources)
        .then((next) => {
          if (!cancelled) setBoxSources(next)
        })
        .catch(() => {
          if (!cancelled) setBoxSources(null)
        })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [groupIdForSources, planIdForSources, planVersionForSources])

  function showToast(msg: string) {
    pushToast({ message: msg })
  }

  async function refreshAfterAction(): Promise<void> {
    await loadList()
  }

  function reloadPlanAfterConflict(err: unknown): void {
    // AOFP-323 — mất mạng / hết giờ sau khi bấm: không biết đã lưu chưa → tải lại kế hoạch.
    const uncertain = isUncertainWrite(err)
    setActionError(uncertain ? (vi ? 'Chưa chắc đã lưu, đang tải lại…' : 'Not sure it was saved, reloading…') : formatApiError(err))
    if (!group || !(uncertain || (err instanceof ApiError && err.status === 409))) return
    lastPackagingKeyRef.current = null
    void getPackingPlan(group.id)
      .then((next) => {
        setPlan(next)
        if (next) {
          setParcelWeights(weightPrefill(next))
          setParcelNo(next.parcels[0]?.parcelNo ?? null)
          setBoxCode(next.parcels[0]?.box.code ?? '')
        }
      })
      .catch(() => undefined)
  }

  async function onApprove(): Promise<void> {
    if (!group || !plan) {
      setActionError(
        vi
          ? 'Chưa có kế hoạch. Hệ thống tự tính sau khi lấy hàng xong, bấm Tải lại để cập nhật.'
          : 'No plan yet. It is computed after picking finishes. Refresh to update.',
      )
      return
    }
    const needsOverride = plan.orders.some((order) => order.overParcelLimit)
    if (needsOverride && overrideReason.trim().length < 3) {
      setActionError(
        vi
          ? 'Kế hoạch vượt số kiện cho phép — nhập lý do chấp nhận (ít nhất 3 ký tự).'
          : 'Plan exceeds the parcel limit — enter an override reason (min 3 chars).',
      )
      return
    }
    const first = plan.parcels[0]
    if (first) {
      setBoxConfirm({ code: first.box.code, name: first.box.name, action: 'approve' })
      return
    }
    await submitApprove()
  }

  async function submitApprove(): Promise<void> {
    if (!group || !plan) return
    const needsOverride = plan.orders.some((order) => order.overParcelLimit)
    setActionBusy(true)
    setActionError(null)
    try {
      await approvePackingPlan(
        group.id,
        plan.version,
        needsOverride ? overrideReason.trim() : undefined,
      )
      showToast(
        vi
          ? 'Đã chấp nhận — xem hướng dẫn 3D, rồi bấm «Xác nhận đã đóng gói» khi gói xong.'
          : 'Accepted — see 3D guide, then tap «Confirm packed» when done.',
      )
      setGuide3dActive(true)
      setPlanDialog(null)
      await refreshAfterAction()
      setTab('approved_for_packing')
    } catch (err: unknown) {
      reloadPlanAfterConflict(err)
    } finally {
      setActionBusy(false)
    }
  }

  async function onUndoApprove(): Promise<void> {
    if (!group || !plan) return
    if (plan.status !== 'packing' && plan.status !== 'approved') return
    setActionBusy(true)
    setActionError(null)
    try {
      await undoApprovePackingPlan(group.id, plan.version)
      showToast(
        vi
          ? 'Đã quay lại chờ chấp nhận. Có thể chấp nhận hoặc từ chối lại.'
          : 'Returned to pending acceptance. You can accept or reject again.',
      )
      setGuide3dActive(false)
      setPlanDialog(null)
      await refreshAfterAction()
      setTab('pending_approval')
    } catch (err: unknown) {
      reloadPlanAfterConflict(err)
    } finally {
      setActionBusy(false)
    }
  }

  async function onAdjust(): Promise<void> {
    if (!group || !plan || parcelNo == null) {
      setActionError(
        vi ? 'Chọn kiện cần đổi thùng.' : 'Choose a parcel to change box.',
      )
      return
    }
    const chosen = boxStock.find((row) => row.code === boxCode)
    if (!chosen) {
      setActionError(
        vi ? 'Chọn thùng trong danh mục.' : 'Choose a box from the catalog.',
      )
      return
    }
    if (adjustReason === 'OTHER' && !adjustNote.trim()) {
      setActionError(
        vi ? 'Nhập ghi chú khi chọn lý do Khác.' : 'Note required for Other.',
      )
      return
    }
    setBoxConfirm({ code: chosen.code, name: chosen.name, action: 'adjust' })
  }

  async function submitAdjust(): Promise<void> {
    if (!group || !plan || parcelNo == null) return
    const chosen = boxStock.find((row) => row.code === boxCode)
    if (!chosen) return
    setActionBusy(true)
    setActionError(null)
    try {
      const next = await changeParcelBox(group.id, parcelNo, {
        expectedVersion: plan.version,
        boxCode: chosen.code,
        reason: adjustReason,
        ...(adjustReason === 'OTHER' ? { note: adjustNote.trim() } : {}),
      })
      setPlan((current) => retainProfileStale(current, next))
      setParcelWeights(weightPrefill(next))
      showToast(vi ? 'Đã đổi thùng.' : 'Box changed.')
      setPlanDialog(null)
    } catch (err: unknown) {
      reloadPlanAfterConflict(err)
    } finally {
      setActionBusy(false)
    }
  }

  async function onReject(): Promise<void> {
    if (!group || !plan) return
    if (rejectCode === 'OTHER' && rejectNote.trim().length < 3) {
      setActionError(
        vi
          ? 'Nhập ghi chú (ít nhất 3 ký tự) khi lý do là Khác.'
          : 'Enter a note (min 3 chars) when the reason is Other.',
      )
      return
    }
    if (
      !(await confirm({
        title: vi ? 'Từ chối kế hoạch' : 'Reject plan',
        message: vi
          ? 'Từ chối kế hoạch này? Lý do sẽ gửi Admin — nhóm quay về đã lấy hàng.'
          : 'Reject this plan? Reason goes to Admin — group returns to picked.',
        confirmLabel: vi ? 'Từ chối kế hoạch' : 'Reject plan',
        cancelLabel: vi ? 'Huỷ' : 'Cancel',
        danger: true,
      }))
    ) {
      return
    }
    setActionBusy(true)
    setActionError(null)
    try {
      await rejectPackingPlan(group.id, {
        expectedVersion: plan.version,
        reason: rejectCode,
        ...(rejectNote.trim() ? { note: rejectNote.trim() } : {}),
      })
      showToast(
        vi
          ? 'Đã từ chối — Admin đã được thông báo.'
          : 'Rejected — Admin notified.',
      )
      setRejectNote('')
      setRejectOpen(false)
      setGuide3dActive(false)
      await refreshAfterAction()
      setTab('pending_approval')
    } catch (err: unknown) {
      reloadPlanAfterConflict(err)
    } finally {
      setActionBusy(false)
    }
  }

  async function submitPack(): Promise<void> {
    if (!group || !plan) {
      setActionError(
        vi ? 'Chưa có kế hoạch để đóng.' : 'No plan to pack.',
      )
      return
    }
    const parcels = readParcelWeights(plan, parcelWeights)
    if (!parcels) {
      setActionError(
        vi
          ? 'Nhập cân từng kiện từ 0,001 đến 100 kg.'
          : 'Enter each parcel weight from 0.001 to 100 kg.',
      )
      return
    }
    for (const parcel of plan.parcels) {
      const info = boxSources?.parcels.find((row) => row.parcelNo === parcel.parcelNo)
      const value = boxSourceInputs[parcel.parcelNo] ?? { source: 'auto' as const }
      const message = boxSourceError(value, info, vi)
      if (message) {
        setActionError(`#${String(parcel.parcelNo)}: ${message}`)
        return
      }
    }
    const photoOf = (no: number): string[] => quickSealPhotos[`${plan.id}:${String(no)}`] ?? []
    if (requireSealPhoto) {
      const missing = parcels.filter((row) => photoOf(row.parcel_no).length === 0).map((row) => `#${String(row.parcel_no)}`)
      if (missing.length > 0) {
        setActionError(vi ? `Chụp ít nhất 1 ảnh cho kiện ${missing.join(', ')}.` : `Take a photo of parcel ${missing.join(', ')}.`)
        return
      }
    }
    const parcelsWithSource = parcels.map((row) => ({
      ...row,
      ...(photoOf(row.parcel_no).length > 0 ? { photo_urls: photoOf(row.parcel_no) } : {}),
      ...(boxSourceBody(boxSourceInputs[row.parcel_no]) as {
        box_source?: string
        box_source_reason?: string
        box_source_note?: string
      }),
    }))
    if (group.packScanRequired) {
      setActionError(quickPackBlockedCopy(group, vi))
      return
    }
    setActionBusy(true)
    setActionError(null)
    try {
      const result = await packPlan(group.id, plan.version, parcelsWithSource)
      showToast(
        result.completed
          ? vi
            ? 'Đã xác nhận đóng gói xong — nhóm chuyển sang packed.'
            : 'Confirmed packed — group is now packed.'
          : vi
            ? 'Đã gửi cân. Còn kiện lệch cân, nhóm chưa packed.'
            : 'Weights saved. A parcel is held, so the group is not packed yet.',
      )
      setGuide3dActive(false)
      await refreshAfterAction()
      await loadBoxStock()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 403) {
        setActionError(
          vi
            ? 'Không có quyền pack. Kiểm tra role PACKAGING_STAFF trên BE.'
            : 'No pack permission. Check PACKAGING_STAFF role on BE.',
        )
      } else if (getApiErrorCode(err) === 'ORD_GROUP_ALL_ORDERS_CANCELED') {
        setActionError(
          vi
            ? 'Nhóm không còn đơn để đóng gói (đã hủy / sự cố).'
            : 'No active orders left to pack (canceled / exception).',
        )
      } else if (getApiErrorCode(err) === 'PACKING_SCAN_REQUIRED') {
        setActionError(formatApiError(err))
      } else {
        reloadPlanAfterConflict(err)
      }
    } finally {
      setActionBusy(false)
    }
  }

  async function onConfirmPacked(): Promise<void> {
    if (!group || group.fulfillmentStatus !== 'approved_for_packing') return
    await submitPack()
  }

  async function onRecompute(): Promise<void> {
    if (!group || !plan) return
    setRecomputing(true)
    setActionError(null)
    try {
      const next = await recomputePackingPlan(group.id, plan.version)
      setPlan((current) => retainProfileStale(current, next))
      showToast(vi ? 'Đã gửi tính lại kế hoạch.' : 'Recompute requested.')
      await refreshAfterAction()
    } catch (err: unknown) {
      reloadPlanAfterConflict(err)
    } finally {
      setRecomputing(false)
    }
  }

  async function onAssign(mode: 'auto' | 'manual', staffId?: string): Promise<void> {
    if (!group) return
    setActionBusy(true)
    setActionError(null)
    try {
      const next = await assignPacker(group.id, mode, staffId)
      setPlan((current) => retainProfileStale(current, next))
      showToast(vi ? 'Đã gán người đóng gói.' : 'Packer assigned.')
      // Cột "Người đóng" ở hàng chờ + số việc trong dropdown lấy từ danh sách — tải lại.
      void loadList()
      void listPackingStaff()
        .then(setStaff)
        .catch(() => undefined)
    } catch (err: unknown) {
      setActionError(formatApiError(err))
    } finally {
      setActionBusy(false)
    }
  }

  /** Packaging Staff tự nhận kế hoạch đang giao cho người khác / chưa giao. */
  async function onClaim(): Promise<void> {
    if (!group || !myUserId) return
    setActionBusy(true)
    setActionError(null)
    try {
      const next = await assignPacker(group.id, 'manual', myUserId)
      setPlan((current) => retainProfileStale(current, next))
      showToast(vi ? 'Đã nhận việc đóng gói nhóm này.' : 'You now own this packing job.')
      void loadList()
    } catch (err: unknown) {
      setActionError(formatApiError(err))
    } finally {
      setActionBusy(false)
    }
  }

  async function onWriteGuide(): Promise<void> {
    if (!group || !plan || plan.parcels.length === 0) return
    const no = parcelNo ?? plan.parcels[0]?.parcelNo
    if (no == null) return
    setActionBusy(true)
    setActionError(null)
    try {
      const next = await requestParcelGuide(group.id, no, true)
      setPlan((current) => retainProfileStale(current, next))
      showToast(vi ? 'Đã lấy hướng dẫn.' : 'Guide ready.')
    } catch (err: unknown) {
      setActionError(formatApiError(err))
    } finally {
      setActionBusy(false)
    }
  }

  async function onDecidePartial(approve: boolean): Promise<void> {
    if (!group) return
    setActionBusy(true)
    setActionError(null)
    try {
      await decidePartialOrderGroup(group.id, {
        approve,
        expected_version: group.version,
      })
      showToast(
        approve
          ? vi
            ? 'Đã giao phần có sẵn.'
            : 'Shipped available items.'
          : vi
            ? 'Đã hủy — nhóm về awaiting_packaging.'
            : 'Cancelled — group back to awaiting_packaging.',
      )
      await refreshAfterAction()
    } catch (err: unknown) {
      setActionError(formatApiError(err))
    } finally {
      setActionBusy(false)
    }
  }

  const empty = emptyCopy(tab, vi, {
    awaiting: counts.awaiting,
    picked: counts.picked,
  })
  const canApprove =
    tab === 'pending_approval' &&
    Boolean(plan) &&
    group?.fulfillmentStatus === 'pending_approval'
  const isViewOnlyTab = tab === 'awaiting_packaging' || tab === 'blocked'
  const scanLocked = requireScan || Boolean(group?.packScanRequired)
  const queueTabs = useMemo(
    () =>
      [
        [
          'picked',
          vi ? 'Đã lấy hàng' : 'Picked',
          counts.picked,
          false,
        ],
        [
          'pending_approval',
          vi ? 'Chờ chấp nhận kế hoạch' : 'Pending plan',
          counts.pending,
          false,
        ],
        [
          'blocked',
          vi ? 'Kẹt — SKU chưa đo' : 'Blocked — unmeasured SKU',
          counts.blocked,
          true,
        ],
        [
          'partial_needs_review',
          vi ? 'Thiếu hàng' : 'Shortage',
          counts.partial,
          false,
        ],
        [
          'approved_for_packing',
          vi ? 'Đang đóng gói' : 'Packing',
          counts.approved,
          false,
        ],
        [
          'packed',
          vi ? 'Đã đóng gói' : 'Packed',
          counts.packed,
          false,
        ],
        [
          'awaiting_packaging',
          vi ? 'Kho đang lấy' : 'In warehouse',
          counts.awaiting,
          true,
        ],
      ] as const,
    [
      vi,
      counts.picked,
      counts.pending,
      counts.blocked,
      counts.partial,
      counts.approved,
      counts.packed,
      counts.awaiting,
    ],
  )

  const queuePaging = useLocalQueuePagination(visibleGroups)

  const overParcelLimit = plan?.orders.some((order) => order.overParcelLimit) ?? false

  function parcelWeightFields(): ReactNode {
    if (!plan || plan.parcels.length === 0) return null
    const layout = groupParcelsByOrder(plan.parcels)
    return (
      <div className="mt-3 space-y-2">
        <p className="text-xs font-medium text-ink-muted">
          {vi ? 'Cân từng kiện (kg)' : 'Weight per parcel (kg)'}
        </p>
        {layout.groups.map((bucket) => (
          <div key={bucket.key} className="space-y-2">
            {layout.multi ? (
              <p className="text-xs font-semibold text-ink">
                {parcelOrderHeading(bucket, vi)}
              </p>
            ) : null}
            {bucket.parcels.map((parcel) => {
              const caption = parcelOrderCaption(parcel, vi)
              return (
          <div
            key={parcel.parcelNo}
            className={`space-y-1.5 ${parcelBorderClass(parcel.recipientName, layout.multi)} pl-2`}
          >
            <label className="flex items-center gap-2 text-sm text-ink">
              <span className="w-28 font-mono text-xs">
                #{String(parcel.parcelNo)} {parcel.box.code}
              </span>
              <Input
                controlSize="sm"
                aria-label={vi ? `Cân kiện ${String(parcel.parcelNo)} (kg)` : `Parcel ${String(parcel.parcelNo)} weight (kg)`}
                wrapperClassName="w-28"
                type="number"
                min={0.001}
                max={100}
                step="0.001"
                value={parcelWeights[parcel.parcelNo] ?? ''}
                placeholder={vi ? 'Cân thật' : 'Scale reading'}
                onChange={(event) =>
                  setParcelWeights((prev) => ({
                    ...prev,
                    [parcel.parcelNo]: event.target.value,
                  }))
                }
                className="w-28"
              />
              <span className="text-xs text-ink-muted">kg</span>
              {parcel.estimatedWeightG > 0 ? (
                <span className="text-xs text-ink-muted">
                  {vi ? 'Ước tính' : 'Estimated'} {formatGAsKg(parcel.estimatedWeightG)}
                </span>
              ) : null}
            </label>
            {caption ? (
              <p className="pl-1 text-xs text-ink-muted">{caption}</p>
            ) : null}
            <SharedParcelOrders parcel={parcel} orders={plan.orders} vi={vi} />
            <BoxSourceFields
              vi={vi}
              info={boxSources?.parcels.find((row) => row.parcelNo === parcel.parcelNo)}
              value={boxSourceInputs[parcel.parcelNo] ?? { source: 'auto' }}
              onChange={(next) =>
                setBoxSourceInputs((prev) => ({ ...prev, [parcel.parcelNo]: next }))
              }
            />
            <SealPhotoPicker
              vi={vi}
              required={requireSealPhoto}
              value={quickSealPhotos[`${plan.id}:${String(parcel.parcelNo)}`] ?? []}
              onChange={(urls) =>
                setQuickSealPhotos((prev) => ({ ...prev, [`${plan.id}:${String(parcel.parcelNo)}`]: urls }))
              }
            />
          </div>
              )
            })}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-[112rem] flex-col gap-4">
      {/* Breadcrumb đã ghi "Đóng gói" — tiêu đề chỉ giữ cho trình đọc màn hình. */}
      {/* eslint-disable-next-line no-restricted-syntax -- tiêu đề ẩn cho trình đọc màn hình, trang này không có đầu trang */}
      <h1 className="sr-only">{vi ? 'Đóng gói' : 'Packing'}</h1>
      <div className="flex items-end gap-3 shadow-[inset_0_-1px_0_var(--ui-line)]">
        <Tabs value={tab} onValueChange={(next) => setTab(next as typeof tab)} className="min-w-0 flex-1 gap-0">
          <TabsList className="gap-3 shadow-none *:text-xs 2xl:gap-5 2xl:*:text-sm" aria-label={vi ? 'Hàng đợi đóng gói' : 'Packing queues'}>
            {queueTabs.map(([key, label, count, viewOnly]) => (
              <TabsTrigger key={key} value={key} count={count}>
                {viewOnly ? <Eye className="size-3.5 shrink-0" aria-hidden /> : null}
                {label}
                {viewOnly ? <span className="sr-only">{vi ? ' (chỉ xem)' : ' (view only)'}</span> : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Button variant="ghost" size="sm" className="mb-1 shrink-0" icon={<RefreshCw aria-hidden />} onClick={() => void loadList()}>
          {vi ? 'Tải lại' : 'Refresh'}
        </Button>
      </div>

      <div className="pack-bench">
        <section className="pack-bench-col">
          <div className="pack-bench-head">
            <div className="min-w-0 flex-1">
              <h2>{vi ? 'Hàng đợi' : 'Queue'}</h2>
              {isViewOnlyTab ? (
                <p className="pack-bench-viewonly">
                  {vi ? 'Chỉ xem' : 'View only'}
                </p>
              ) : null}
              <Input
                  type="search"
                  controlSize="sm"
                  wrapperClassName="mt-2"
                  className="text-xs"
                  prefix={<Search aria-hidden />}
                  suffix={remoteSearching ? <Spinner label="" /> : undefined}
                  value={queueQuery}
                  onChange={(event) => setQueueQuery(event.target.value)}
                  placeholder={vi ? 'Tìm mã đơn…' : 'Search order…'}
                  aria-label={vi ? 'Tìm mã đơn' : 'Search order'}
                />
              {isPackagingStaff ? (
                <div
                  role="group"
                  aria-label={vi ? 'Phạm vi hàng chờ' : 'Queue scope'}
                  className="mt-2 inline-flex rounded-lg border border-line bg-surface p-0.5 text-xs"
                >
                  {(['mine', 'all'] as const).map((scope) => (
                    <Button
                      key={scope}
                      onClick={() => setQueueScope(scope)}
                      aria-pressed={queueScope === scope}
                      variant={queueScope === scope ? 'primary' : 'ghost'}
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                    >
                      {scope === 'mine'
                        ? vi
                          ? 'Việc của tôi'
                          : 'My jobs'
                        : vi
                          ? 'Tất cả'
                          : 'All'}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
            <span className="pack-bench-count">{String(visibleGroups.length)}</span>
          </div>
          <div className="pack-bench-scroll">
            {listLoading ? (
              <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={5} className="p-3" />
            ) : listError ? (
              <p className="p-3 text-sm text-danger">{listError}</p>
            ) : groups.length === 0 ? (
              <div className="space-y-1 p-3">
                <p className="text-sm font-medium text-ink">{empty.title}</p>
                <p className="text-xs leading-relaxed text-ink-subtle">
                  {empty.body}
                </p>
              </div>
            ) : visibleGroups.length === 0 ? (
              <p className="p-3 text-sm text-ink-muted">
                {vi
                  ? `Không có đơn khớp «${queueQuery.trim()}».`
                  : `No order matches “${queueQuery.trim()}”.`}
              </p>
            ) : (
              <ul>
                {queuePaging.pagedItems.map((g) => (
                  <li key={g.id}>
                    <Button
                      onClick={() => setSelectedId(g.id)}
                      variant="ghost"
                      className="pack-queue-item block h-auto w-full rounded-none text-left font-normal whitespace-normal text-ink [&_svg]:size-auto"
                      aria-current={selectedId === g.id ? 'true' : undefined}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-ink">
                          {displayRef(g.groupCode)}
                        </span>
                        {g.orderPriority === 'express' ? (
                          <span className="rounded bg-warning-soft px-1.5 py-px text-xs font-semibold text-warning">
                            {vi ? 'Hỏa tốc' : 'Express'}
                          </span>
                        ) : (
                          <span className="text-xs capitalize text-ink-subtle">{g.platform}</span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 text-xs">
                        <span
                          aria-hidden
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                            g.assignedPackerName
                              ? 'bg-primary/12 text-primary'
                              : 'border border-dashed border-ink-subtle/50 text-ink-subtle'
                          }`}
                        >
                          {g.assignedPackerName ? g.assignedPackerName.trim().charAt(0).toUpperCase() : ''}
                        </span>
                        <span
                          className={`min-w-0 flex-1 truncate ${g.assignedPackerName ? 'text-ink-muted' : 'italic text-ink-subtle'}`}
                        >
                          {g.assignedPackerName ?? (vi ? 'Chưa giao' : 'Unassigned')}
                          {myUserId && g.assignedPackerId === myUserId ? (
                            <span className="font-semibold not-italic text-primary">{vi ? ' (bạn)' : ' (you)'}</span>
                          ) : null}
                        </span>
                        <span className="shrink-0 tabular-nums text-ink-subtle">
                          {g.activeOrderCount === g.orderCount
                            ? String(g.orderCount)
                            : `${String(g.activeOrderCount)}/${String(g.orderCount)}`}{' '}
                          {vi ? 'đơn' : 'ord'}
                          {summaries[g.id] ? ` · ${String(summaries[g.id]?.parcels ?? 0)} ${vi ? 'kiện' : 'pcl'}` : null}
                        </span>
                      </div>
                      {g.orderPriority === 'express' ? (
                        <p className="mt-1 text-xs">
                          <span className="capitalize text-ink-subtle">{g.platform} · </span>
                          <ExpressRemain group={g} nowMs={nowMs} vi={vi} />
                        </p>
                      ) : null}
                      {tab === 'packed' ? (
                        <p
                          className={`mt-1 text-xs font-medium ${g.fulfillmentStatus === 'shipped' ? 'text-success' : 'text-ink-subtle'}`}
                        >
                          {g.fulfillmentStatus === 'shipped'
                            ? vi
                              ? 'Đã có vận đơn'
                              : 'Shipment created'
                            : vi
                              ? 'Chờ vận đơn'
                              : 'Waiting for shipment'}
                        </p>
                      ) : null}
                      {isPartiallyCanceledGroup(g) ? (
                        <p className="mt-1 text-xs font-semibold text-warning">
                          {vi ? 'Một phần đơn đã hủy' : 'Partially canceled'}
                        </p>
                      ) : null}
                      {g.packingBlocked?.skus.length ? (
                        <p className="mt-1 truncate text-xs font-medium text-danger">
                          {vi ? 'Chưa đo: ' : 'Unmeasured: '}
                          {g.packingBlocked.skus.join(', ')}
                        </p>
                      ) : null}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!listLoading && !listError && visibleGroups.length > 0 ? (
            <QueuePaginationBar
              vi={vi}
              variant="pack"
              rangeStart={queuePaging.rangeStart}
              rangeEnd={queuePaging.rangeEnd}
              total={queuePaging.total}
              page={queuePaging.page}
              totalPages={queuePaging.totalPages}
              onPrev={() => queuePaging.setPage((p) => Math.max(1, p - 1))}
              onNext={() =>
                queuePaging.setPage((p) =>
                  Math.min(queuePaging.totalPages, p + 1),
                )
              }
            />
          ) : null}
        </section>

        <section className="pack-bench-col pack-bench-detail">
          <div className="pack-bench-head">
            <div className="min-w-0">
              <h2 className="flex flex-wrap items-center gap-2">
                {group && group.id === selectedId ? (
                  <>
                    <span>
                      <span className="capitalize">{group.platform}</span>{' '}
                      <span className="font-mono">
                        {displayRef(group.groupCode)}
                      </span>
                    </span>
                    {group.orderPriority === 'express' ? (
                      <span className="rounded bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning">
                        {vi ? 'Hỏa tốc' : 'Express'}
                      </span>
                    ) : null}
                    {expressClock(group, nowMs, vi) ? (
                      <ExpressRemain group={group} nowMs={nowMs} vi={vi} className="text-xs" />
                    ) : group.isOverdue ? (
                      <span className="inline-flex items-center gap-1 rounded bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">
                        <AlertTriangle className="h-3 w-3" />
                        {vi ? 'Quá hạn' : 'Overdue'}
                      </span>
                    ) : null}
                  </>
                ) : selectedId ? (
                  <span className="font-mono">{displayRef(visibleGroups.find((row) => row.id === selectedId)?.groupCode)}</span>
                ) : vi ? (
                  'Chưa chọn nhóm'
                ) : (
                  'No group selected'
                )}
              </h2>
            </div>
          </div>
          <div className="pack-bench-scroll pb-12">
          {!selectedId ? (
            <div className="space-y-2">
              {isViewOnlyTab ? (
                <>
                  <p className="text-sm font-medium text-ink">
                    {tab === 'blocked'
                      ? vi
                        ? 'Chỉ xem — chờ kho đo hồ sơ SKU'
                        : 'View-only — waiting for SKU measurements'
                      : vi
                        ? 'Chỉ xem — kho đang lấy hàng'
                        : 'View-only — warehouse is picking'}
                  </p>
                  <p className="text-sm text-ink-subtle">
                    {groups.length === 0
                      ? empty.body
                      : vi
                        ? tab === 'blocked'
                          ? `${String(groups.length)} nhóm kẹt vì SKU chưa đo. Chọn một dòng để xem SKU nào cần đo.`
                          : `${String(groups.length)} nhóm kho đang lấy. Chọn một dòng nếu cần xem — bạn không thao tác được tại đây.`
                        : tab === 'blocked'
                          ? `${String(groups.length)} group(s) blocked by unmeasured SKUs. Select a row to see which.`
                          : `${String(groups.length)} group(s) in pick. Select a row to inspect — you cannot act here.`}
                  </p>
                </>
              ) : (
                <p className="text-sm text-ink-subtle">
                  {groups.length === 0
                    ? empty.body
                    : vi
                      ? 'Chọn một nhóm đơn bên trái.'
                      : 'Select a group on the left.'}
                </p>
              )}
            </div>
          ) : detailLoading ? (
            <LoadingSkeleton label={vi ? 'Đang tải chi tiết…' : 'Loading detail…'} rows={5} />
          ) : detailError ? (
            <p className="text-sm text-danger">{detailError}</p>
          ) : group ? (
            <div className="space-y-5">
              {/* Trạng thái trùng tên tab thì bỏ; chỉ hiện khi khác (vd nhóm đang đóng trong tab Đang đóng gói). */}
              {group.fulfillmentStatus !== tab ||
              group.packagingDeadline ||
              group.deliveryDeadline ||
              group.requiresSelfDelivery ? (
              <div>
                <dl className="pack-facts">
                  {group.fulfillmentStatus !== tab ? (
                    <div>
                      <dt className="text-ink-subtle">
                        {vi ? 'Trạng thái' : 'Status'}
                      </dt>
                      <dd>
                        <StatusBadge domain="group" status={group.fulfillmentStatus} locale={vi ? 'vi' : 'en'} />
                      </dd>
                    </div>
                  ) : null}
                  {group.packagingDeadline ? (
                    <div>
                      <dt className="text-ink-subtle">
                        {vi ? 'Hạn đóng gói' : 'Deadline'}
                      </dt>
                      <dd className="text-ink">{formatDateTime(group.packagingDeadline)}</dd>
                    </div>
                  ) : null}
                  {group.deliveryDeadline ? (
                    <div>
                      <dt className="text-ink-subtle">
                        {vi ? 'Hạn giao khách' : 'Delivery deadline'}
                      </dt>
                      <dd className="text-ink">
                        {formatDateTime(group.deliveryDeadline)}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {group.requiresSelfDelivery ? (
                  <p className="mt-2 text-xs text-ink-muted">
                    {vi
                      ? 'Shop tự giao — không tạo vận đơn hãng ở bước đóng gói.'
                      : 'Shop delivers this order itself — no carrier booking at pack time.'}
                  </p>
                ) : null}
              </div>
              ) : null}

              {canAssign &&
              plan &&
              ['ready', 'approved', 'packing'].includes(plan.status) &&
              (group.fulfillmentStatus === 'pending_approval' ||
                group.fulfillmentStatus === 'approved_for_packing') ? (
                <div className="flex items-end justify-between gap-3 border-b border-line pb-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-ink-subtle">{vi ? 'Người đóng gói' : 'Packer'}</p>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        disabled={actionBusy}
                        className="-ml-2 mt-0.5 inline-flex max-w-full items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-ink hover:bg-surface-alt focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 data-[state=open]:bg-surface-alt"
                      >
                        <span
                          aria-hidden
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                            plan.session?.assignedPackerId
                              ? 'bg-primary/15 text-primary'
                              : 'border border-dashed border-line text-ink-subtle'
                          }`}
                        >
                          {(plan.session?.assignedPackerName ?? '?').trim().charAt(0).toUpperCase() || '?'}
                        </span>
                        <span className="truncate">
                          {plan.session?.assignedPackerName ??
                            (plan.session?.assignedPackerId
                              ? displayRef(staff.find((person) => person.staffId === plan.session?.assignedPackerId)?.email)
                              : vi
                                ? 'Chưa giao'
                                : 'Unassigned')}
                          {myUserId && plan.session?.assignedPackerId === myUserId ? (
                            <span className="font-normal text-primary">{vi ? ' (bạn)' : ' (you)'}</span>
                          ) : null}
                        </span>
                        {actionBusy ? (
                          <Spinner label="" className="shrink-0 text-ink-muted" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
                        )}
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-64 rounded-lg p-1.5">
                        <DropdownMenuItem
                          onSelect={() => void onAssign('auto')}
                          className="cursor-pointer gap-2.5 rounded-lg py-2"
                        >
                          <Shuffle className="h-4 w-4 text-primary" />
                          <span className="flex flex-col">
                            <span className="font-medium">{vi ? 'Tự gán' : 'Auto-assign'}</span>
                            <span className="text-xs text-ink-muted">
                              {vi ? 'Giao cho người ít việc nhất' : 'Least busy packer'}
                            </span>
                          </span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-xs font-medium text-ink-muted">
                          {vi ? 'Nhân viên đóng gói' : 'Packing staff'}
                        </DropdownMenuLabel>
                        {staff.length === 0 ? (
                          <p className="px-2 py-1.5 text-xs text-ink-muted">
                            {vi ? 'Chưa có nhân viên đóng gói.' : 'No packing staff.'}
                          </p>
                        ) : null}
                        {staff.map((person) => {
                          const current = person.staffId === plan.session?.assignedPackerId
                          return (
                            <DropdownMenuItem
                              key={person.staffId}
                              disabled={Boolean(person.onLeave) || current}
                              onSelect={() => void onAssign('manual', person.staffId)}
                              className="cursor-pointer gap-2.5 rounded-lg py-2 data-[disabled]:opacity-100"
                            >
                              <span
                                aria-hidden
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                                  person.onLeave ? 'bg-surface-alt text-ink-subtle' : 'bg-primary/10 text-primary'
                                }`}
                              >
                                {person.fullName.trim().charAt(0).toUpperCase()}
                              </span>
                              <span className={`min-w-0 flex-1 truncate ${person.onLeave ? 'text-ink-subtle' : ''}`}>
                                {person.fullName}
                              </span>
                              {current ? (
                                <Check className="h-4 w-4 text-primary" aria-label={vi ? 'Đang giao' : 'Assigned'} />
                              ) : (
                                <span className="text-xs tabular-nums text-ink-muted">
                                  {person.onLeave
                                    ? vi
                                      ? 'nghỉ phép'
                                      : 'on leave'
                                    : vi
                                      ? `${String(person.activeWorkload)} việc`
                                      : `${String(person.activeWorkload)} jobs`}
                                </span>
                              )}
                            </DropdownMenuItem>
                          )
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  {isPackagingStaff && myUserId && plan.session?.assignedPackerId !== myUserId ? (
                    <Button
                      disabled={actionBusy}
                      onClick={() => void onClaim()}
                      variant="secondary"
                      size="sm"
                      className="shrink-0 text-xs text-primary"
                    >
                      {vi ? 'Giao cho tôi' : 'Assign to me'}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {(group.fulfillmentStatus === 'packed' || group.fulfillmentStatus === 'shipped') &&
              canPrintLabel ? (
                <PrintLabelCard key={group.id} groupId={group.id} vi={vi} />
              ) : null}

              {tab === 'awaiting_packaging' ? (
                <div className="rounded-lg border border-warning/40 bg-warning-soft p-4 text-sm text-warning">
                  <p className="font-medium">
                    {vi
                      ? 'Kho đang lấy đơn này. Packaging Staff chỉ xem — không thao tác.'
                      : 'Warehouse is picking this group. Packaging Staff view-only.'}
                  </p>
                </div>
              ) : null}

              {tab === 'blocked' ? (
                <div className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-sm text-danger">
                  <p className="font-medium">
                    {group?.packingBlocked?.reason === 'missing_product_master'
                      ? vi
                        ? 'Không tính được kế hoạch vì SKU chưa có trên Product Master.'
                        : 'Plan cannot be computed because the SKU is missing from Product Master.'
                      : vi
                        ? 'Không tính được kế hoạch vì SKU chưa đo hồ sơ đóng gói.'
                        : 'Plan cannot be computed because SKU packaging profiles are missing.'}
                  </p>
                  {(group?.packingBlocked?.skus ?? []).length > 0 ? (
                    <p className="mt-2 font-mono text-xs">
                      {(group?.packingBlocked?.skus ?? []).join(', ')}
                    </p>
                  ) : null}
                  {session?.role === UserRole.ADMIN ? (
                    <Link
                      to="/app/admin/warehouse"
                      className="mt-3 inline-block text-sm font-medium underline"
                    >
                      {vi ? 'Mở hồ sơ kho / SKU' : 'Open warehouse / SKU profiles'}
                    </Link>
                  ) : (
                    <p className="mt-2 text-xs">
                      {vi
                        ? 'Nhờ Admin hoặc kho đo hồ sơ SKU rồi tính lại kế hoạch.'
                        : 'Ask Admin or warehouse to measure the SKU profile, then recompute.'}
                    </p>
                  )}
                </div>
              ) : null}

              {tab === 'approved_for_packing' ? (
                <div className="rounded-lg border border-success/40 bg-success-soft p-4 text-sm text-success">
                  <p className="font-medium">
                    {vi
                      ? 'Đã chấp nhận kế hoạch. Xem hướng dẫn 3D bên cạnh, đóng gói xong rồi bấm xác nhận.'
                      : 'Plan accepted. Follow the 3D guide, then confirm when packing is done.'}
                  </p>
                  {canAssign &&
                  plan &&
                  (plan.status === 'packing' || plan.status === 'approved') ? (
                    <Button
                      disabled={actionBusy}
                      onClick={() => void onUndoApprove()}
                      variant="secondary"
                      className="mt-3 border-success/40 text-success"
                    >
                      {vi ? 'Quay lại chờ chấp nhận' : 'Return to pending acceptance'}
                    </Button>
                  ) : null}
                  {group?.fulfillmentStatus === 'approved_for_packing' ? (
                    <>
                      {plan &&
                      (plan.status === 'approved' || plan.status === 'packing') ? (
                        <PackingSessionPanel
                          groupId={group.id}
                          plan={plan}
                          boxes={boxStock.map((row) => ({ code: row.code, name: row.name }))}
                          vi={vi}
                          requireSealPhoto={requireSealPhoto}
                          onPlan={(next) => {
                            setPlan((current) => retainProfileStale(current, next))
                            setParcelWeights(weightPrefill(next))
                            // Niêm phong kiện cuối → BE tự chuyển nhóm sang packed; làm mới hàng đợi như nút xác nhận đóng gói.
                            if (next.status === 'packed') {
                              showToast(vi ? 'Đã đóng gói xong — nhóm chuyển sang packed.' : 'Packing done — group is now packed.')
                              setGuide3dActive(false)
                              void refreshAfterAction().then(() => loadBoxStock())
                            }
                          }}
                          onError={(err) => reloadPlanAfterConflict(err)}
                        />
                      ) : null}
                      {quickPackStarted(plan) ? (
                        <p className="mt-3 text-xs text-ink-muted">
                          {vi
                            ? 'Đã quét hoặc niêm phong kiện trong phiên — đóng tiếp bằng phiên đóng gói phía trên.'
                            : 'Items were scanned or parcels sealed — finish with the packing session above.'}
                        </p>
                      ) : scanLocked ? (
                        <p className="mt-3 text-xs text-ink-muted">
                          {group?.packScanRequired
                            ? quickPackBlockedCopy(group, vi)
                            : vi
                              ? 'Cài đặt đang bắt buộc quét từng món. Dùng phiên đóng gói phía trên, không bấm đóng nhanh.'
                              : 'Scan is required. Use the packing session above.'}
                        </p>
                      ) : (
                        <>
                          {parcelWeightFields()}
                          <Button
                            className="mt-3"
                            disabled={Boolean(group?.packScanRequired)}
                            loading={actionBusy}
                            icon={<Package />}
                            onClick={() => void onConfirmPacked()}
                          >
                            {vi ? 'Xác nhận đã đóng gói' : 'Confirm packed'}
                          </Button>
                        </>
                      )}
                    </>
                  ) : null}
                  {actionError && tab === 'approved_for_packing' ? (
                    <p className="mt-2 text-sm text-danger">
                      {actionError}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {tab === 'partial_needs_review' ? (
                <div className="rounded-lg border border-warning/40 bg-warning-soft p-4">
                  <p className="text-sm font-medium text-warning">
                    {vi
                      ? 'Kho đã báo thiếu hàng. Chọn giao phần có sẵn hoặc lấy lại.'
                      : 'Warehouse reported missing items. Ship what is available or pick again.'}
                  </p>
                  {group?.missingReport ? (
                    <p className="mt-1 text-sm text-warning">
                      {missingReportLine(group.missingReport, vi, formatDateTime)}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button disabled={actionBusy} icon={<CheckCircle2 />} onClick={() => void onDecidePartial(true)}>
                      {vi ? 'Giao phần có sẵn' : 'Ship available items'}
                    </Button>
                    <Button variant="secondary" disabled={actionBusy} icon={<XCircle />} onClick={() => void onDecidePartial(false)}>
                      {vi ? 'Lấy lại (trả hàng đã lấy về kệ)' : 'Pick again (return picked items)'}
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-warning">
                    {vi
                      ? 'Đơn AURELLE thiếu hàng sẽ được báo giao thiếu (short_shipped) về website.'
                      : 'Short AURELLE orders are reported as short_shipped to the website.'}
                  </p>
                </div>
              ) : null}

              {packOrders.length > 0 ? (
                <section aria-labelledby="pack-items-head">
                  <h3 id="pack-items-head" className="text-sm font-semibold text-ink">
                    {tab === 'packed' ? (vi ? 'Hàng đã đóng' : 'Packed items') : vi ? 'Hàng cần đóng' : 'Items to pack'}{' '}
                    <span className="font-normal text-ink-subtle">
                      ({String(packOrders.reduce((n, o) => n + o.items.reduce((m, it) => m + it.quantity, 0), 0))})
                    </span>
                  </h3>
                  <div className="mt-2 divide-y divide-line rounded-lg border border-line">
                    {packOrders.map((order) => (
                      <div key={order.id} className="px-3 py-2">
                        {packOrders.length > 1 ? (
                          <p className="mb-1 text-xs text-ink-subtle">
                            {displayRef(order.platformOrderId)} · {order.recipientName}
                          </p>
                        ) : null}
                        <ul className="space-y-1">
                          {order.items.map((item, idx) => (
                            <li key={`${item.sku}-${String(idx)}`} className="flex items-baseline gap-3 text-sm">
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-ink" title={item.name}>
                                  {item.name}
                                </span>
                                <span className="font-mono text-xs text-ink-muted">{item.sku}</span>
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums text-ink">
                                ×{String(item.quantity)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {tab !== 'partial_needs_review' && tab !== 'awaiting_packaging' ? (
                <>
                  <section>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-ink">
                        {vi ? 'Kế hoạch đóng gói' : 'Packing plan'}
                        {plan ? (
                          <span className="ml-2 text-xs font-normal text-ink-subtle">
                            {planStatusLabel(plan.status, vi)} · {String(plan.totals.parcels)}{' '}
                            {vi ? 'kiện' : 'parcels'}
                          </span>
                        ) : null}
                      </h3>
                      {canApprove ? (
                        <div className="flex items-center gap-2">
                        {/* Thiếu số đo/danh mục cũ đã có nút riêng trong cảnh báo bên dưới. */}
                        {plan && !plan.profileStale && !plan.catalogStale ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs"
                            disabled={actionBusy}
                            loading={recomputing}
                            icon={<RefreshCw aria-hidden />}
                            title={vi ? 'Tính lại với danh mục thùng và tồn kho hiện tại' : 'Recompute with the current box catalog and stock'}
                            onClick={() => void onRecompute()}
                          >
                            {recomputing ? (vi ? 'Đang tính…' : 'Computing…') : vi ? 'Tính lại' : 'Recompute'}
                          </Button>
                        ) : null}
                        {plan ? (
                          <Button
                            disabled={actionBusy}
                            onClick={() => {
                              setActionError(null)
                              setPlanDialog('adjust')
                            }}
                            variant="secondary"
                            size="sm"
                            className="text-xs"
                          >
                            {vi ? 'Đổi thùng' : 'Change box'}
                          </Button>
                        ) : null}
                        </div>
                      ) : null}
                    </div>
                    {!plan ? (
                      <p className="mt-2 text-sm text-ink-subtle">
                        {vi
                          ? 'Chưa có kế hoạch. Hệ thống tự tính sau khi lấy hàng xong, có kế hoạch mới chấp nhận được.'
                          : 'No plan yet. It is computed after picking finishes. Cannot approve without one.'}
                      </p>
                    ) : (
                      <div className="mt-2 space-y-3 text-sm">
                        {plan.failureReason ? (
                          <p className="text-xs text-danger">
                            {plan.failureReason}
                          </p>
                        ) : null}
                        {plan.profileStale ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs text-warning">
                              {vi
                                ? 'Hồ sơ SKU đã được đo lại sau khi tính kế hoạch. Số đo trên kế hoạch này có thể cũ.'
                                : 'A SKU profile was remeasured after this plan was calculated. Sizes on this plan may be out of date.'}
                            </p>
                            <Button
                              variant="secondary"
                              size="sm"
                              className="border-warning/40 text-xs text-warning"
                              disabled={recomputing || actionBusy}
                              onClick={() => void onRecompute()}
                            >
                              {recomputing
                                ? vi
                                  ? 'Đang tính lại…'
                                  : 'Recomputing…'
                                : vi
                                  ? 'Tính lại kế hoạch'
                                  : 'Recompute plan'}
                            </Button>
                          </div>
                        ) : null}
                        {plan.catalogStale ? (
                          <div className="space-y-1.5 rounded-lg border border-warning/40 bg-warning-soft p-2">
                            <p className="text-xs font-medium text-warning">
                              {vi
                                ? 'Danh mục thùng/vật tư đã đổi sau khi tính kế hoạch.'
                                : 'The box/material catalog changed after this plan was calculated.'}
                            </p>
                            {(plan.catalogChanges ?? []).length > 0 ? (
                              <ul className="list-disc space-y-0.5 pl-4 text-xs text-warning">
                                {(plan.catalogChanges ?? []).map((change) => (
                                  <li key={change}>{change}</li>
                                ))}
                              </ul>
                            ) : null}
                            <Button
                              variant="secondary"
                              size="sm"
                              className="border-warning/40 text-xs text-warning"
                              disabled={recomputing || actionBusy}
                              onClick={() => void onRecompute()}
                            >
                              {recomputing
                                ? vi
                                  ? 'Đang tính lại…'
                                  : 'Recomputing…'
                                : vi
                                  ? 'Tính lại kế hoạch'
                                  : 'Recompute plan'}
                            </Button>
                          </div>
                        ) : null}
                        <ul className="space-y-2">
                          {groupParcelsByOrder(plan.parcels).groups.flatMap((bucket) => {
                            const layout = groupParcelsByOrder(plan.parcels)
                            const heading = layout.multi ? (
                              <li
                                key={`head-${bucket.key}`}
                                className="px-1 text-xs font-semibold text-ink"
                              >
                                {parcelOrderHeading(bucket, vi)}
                              </li>
                            ) : null
                            const rows = bucket.parcels.map((parcel) => {
                            const size = outerCm(parcel.box)
                            const caption = parcelOrderCaption(parcel, vi)
                            return (
                              <li
                                key={parcel.parcelNo}
                                className={`rounded-lg border border-line px-3 py-2 ${parcelBorderClass(parcel.recipientName, layout.multi)}`}
                              >
                                <p className="font-medium text-ink">
                                  #{String(parcel.parcelNo)} {parcel.box.name}{' '}
                                  <span className="font-mono text-xs text-ink-muted">
                                    {parcel.box.code}
                                  </span>
                                  <MailerBadge parcel={parcel} vi={vi} />
                                </p>
                                {caption ? (
                                  <p className="text-xs text-ink-muted">{caption}</p>
                                ) : null}
                                <p className="text-xs tabular-nums text-ink-muted">
                                  {formatDimsCm(size.lengthCm, size.widthCm, size.heightCm)}
                                  {boxCutNote(parcel.box, vi)}
                                  {' · '}
                                  {formatGAsKg(parcel.estimatedWeightG)}
                                  {parcel.shippingCostVnd != null
                                    ? ` · ${formatCurrency(parcel.shippingCostVnd)}`
                                    : ''}
                                </p>
                                <SharedParcelOrders parcel={parcel} orders={plan.orders} vi={vi} />
                                <MaterialTags materials={parcel.materials} />
                              </li>
                            )
                            })
                            return heading ? [heading, ...rows] : rows
                          })}
                        </ul>
                      </div>
                    )}
                    <details className="mt-3 border-t border-line pt-3">
                      <summary className="cursor-pointer text-xs font-medium text-ink-muted hover:text-ink">
                        {vi ? 'Tồn thùng' : 'Box stock'}
                      </summary>
                      {boxStockError ? (
                        <p className="mt-1 text-xs text-danger">
                          {boxStockError}
                        </p>
                      ) : boxStock.length === 0 ? (
                        <p className="mt-1 text-xs text-ink-subtle">
                          {vi
                            ? 'Chưa có thùng trong danh mục vật liệu.'
                            : 'No boxes in the material catalog.'}
                        </p>
                      ) : (
                        <Table containerClassName="mt-1.5 overflow-x-auto" className="text-xs">
                          <TableHeader className="[&_tr]:border-0">
                            <TableRow className="border-0 text-left text-ink-subtle hover:bg-transparent">
                              <TableHead scope="col" className="h-auto bg-transparent px-0 text-xs py-1 pr-2 font-normal">{vi ? 'Thùng' : 'Box'}</TableHead>
                              <TableHead scope="col" className="h-auto bg-transparent px-0 text-xs py-1 pl-2 text-right font-normal">{vi ? 'Mới' : 'New'}</TableHead>
                              <TableHead scope="col" className="h-auto bg-transparent px-0 text-xs whitespace-nowrap py-1 pl-2 text-right font-normal">{vi ? 'Tái dùng' : 'Reused'}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody className="tabular-nums">
                            {boxStock.map((row) => {
                              const size =
                                row.lengthCm != null &&
                                row.widthCm != null &&
                                row.heightCm != null
                                  ? formatDimsCm(row.lengthCm, row.widthCm, row.heightCm)
                                  : null
                              const suggested = plan?.parcels.some(
                                (parcel) => parcel.box.code === row.code,
                              )
                              return (
                                <TableRow
                                  key={row.code}
                                  className={`border-t border-b-0 border-line ${suggested ? 'text-primary' : 'text-ink'}`}
                                >
                                  <TableHead scope="row" className={`h-auto bg-transparent px-0 text-xs whitespace-normal py-1 pr-2 text-left ${suggested ? 'font-semibold' : 'font-normal'}`}>
                                    <span className="block">{row.name}</span>
                                    <span className="block text-xs font-normal text-ink-muted">
                                      {size ? <span className="tabular-nums">{size}</span> : null}
                                      {suggested ? (
                                        <span className="font-medium text-primary">
                                          {size ? ' · ' : ''}
                                          {vi ? 'kế hoạch đang dùng' : 'used by plan'}
                                        </span>
                                      ) : null}
                                    </span>
                                  </TableHead>
                                  <TableCell className={`h-auto bg-transparent px-0 text-xs py-1 pl-2 text-right ${row.qtyNew === 0 ? 'text-danger' : ''}`}>
                                    {row.qtyNew}
                                  </TableCell>
                                  <TableCell className="h-auto bg-transparent px-0 text-xs py-1 pl-2 text-right">{row.qtyReused}</TableCell>
                                </TableRow>
                              )
                            })}
                          </TableBody>
                        </Table>
                      )}
                    </details>
                  </section>

                  {tab === 'picked' &&
                  group.fulfillmentStatus === 'picked' ? (
                    plan?.status === 'rejected' ? (
                      <RejectedPlanPanel
                        key={`${plan.id}-${String(plan.version)}`}
                        groupId={group.id}
                        plan={plan}
                        vi={vi}
                        canAct={canAssign}
                        onPlan={(next) => setPlan((current) => retainProfileStale(current, next))}
                        onDone={(message) => {
                          showToast(message)
                          void refreshAfterAction()
                        }}
                      />
                    ) : (
                      <p className="rounded-lg border border-line bg-surface p-4 text-sm text-ink-muted">
                        {vi
                          ? 'Kho đã lấy xong — hệ thống đang tính kế hoạch đóng gói. Có kế hoạch nhóm sẽ sang «Chờ chấp nhận kế hoạch».'
                          : 'Picking finished — the packing plan is being computed. The group moves to pending approval when ready.'}
                      </p>
                    )
                  ) : null}

                </>
              ) : null}

              {actionError ? (
                <p className="text-sm text-danger">{actionError}</p>
              ) : null}
            </div>
          ) : null}

            {/* Mobile: 3D nằm dưới chi tiết, cuộn theo trang */}
            <div className="mt-5 space-y-2 border-t border-line pt-4 lg:hidden">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                {guide3dActive || tab === 'approved_for_packing'
                  ? vi
                    ? 'Hướng dẫn 3D'
                    : '3D packing guide'
                  : vi
                    ? 'Xem trước 3D'
                    : '3D preview'}
              </p>
              <Packing3DBoxViewer
                plan={plan}
                parcelNo={parcelNo}
                onParcelChange={setParcelNo}
                stepIndex={guideStepIndex}
                onStepIndexChange={setGuideStepIndex}
                autoRotate={
                  guide3dActive || tab === 'approved_for_packing'
                }
                onOpenDetail={() => setGuideDetailOpen(true)}
              />
              <MaterialTags materials={selectParcel(plan, parcelNo)?.materials ?? []} />
              <BoxComparisonTable
                comparison={selectParcel(plan, parcelNo)?.boxComparison}
                vi={vi}
                itemCount={selectParcel(plan, parcelNo)?.placements?.length ?? null}
              />
              <Button variant="secondary" size="sm" className="text-xs" onClick={() => setGuideDetailOpen(true)}>
                {vi ? 'Xem chi tiết' : 'View details'}
              </Button>
            </div>
          </div>
          {canApprove ? (
            <div className="pack-action-bar">
              <Button
                disabled={actionBusy}
                onClick={() => setRejectOpen(true)}
                variant="secondary"
                size="lg"
                icon={<XCircle />}
                className="whitespace-nowrap border-danger/40 text-danger"
              >
                {vi ? 'Từ chối & gửi Admin' : 'Reject & notify Admin'}
              </Button>
              <Button
                size="lg"
                className="whitespace-nowrap font-semibold"
                loading={actionBusy}
                icon={<CheckCircle2 />}
                onClick={() => {
                  // Vượt số kiện cần lý do — ô nhập nằm trong hộp thoại chấp nhận kế hoạch.
                  if (overParcelLimit) {
                    setActionError(null)
                    setPlanDialog('approve')
                  } else void onApprove()
                }}
              >
                {vi ? 'Chấp nhận thực hiện' : 'Accept & follow guide'}
              </Button>
            </div>
          ) : null}
        </section>

        <aside className="pack-bench-col pack-bench-guide hidden lg:flex">
          <div className="pack-bench-head">
            <h2 className="flex items-baseline gap-2">
              {guide3dActive || tab === 'approved_for_packing'
                ? vi
                  ? 'Hướng dẫn 3D'
                  : '3D packing guide'
                : vi
                  ? 'Xem trước 3D'
                  : '3D preview'}
              <span className="text-xs font-normal text-ink-muted">
                {vi ? 'kéo để xoay' : 'drag to orbit'}
              </span>
            </h2>
          </div>
          {/* 3D ghim trên, danh sách bước cuộn riêng bên dưới: tự cuộn theo bước đang phát không đẩy 3D ra khỏi màn hình. */}
          <div className="flex min-h-0 flex-1 flex-col px-3 pt-3">
            <Packing3DBoxViewer
              showCaption={false}
              plan={plan}
              parcelNo={parcelNo}
              onParcelChange={setParcelNo}
                stepIndex={guideStepIndex}
                onStepIndexChange={setGuideStepIndex}
              autoRotate={
                guide3dActive || tab === 'approved_for_packing'
              }
              className="pack-viewer relative w-full shrink-0 select-none overflow-hidden rounded-lg border border-line-strong bg-stage-3d"
              onOpenDetail={() => setGuideDetailOpen(true)}
            />
            {plan && plan.parcels.length > 0 ? (
              <div className="mt-2.5 mb-2 flex shrink-0 items-center gap-2 shadow-[inset_0_-1px_0_var(--ui-line)]">
                <Tabs value={asideTab} onValueChange={(next) => setAsideTab(next as typeof asideTab)} className="min-w-0 flex-1 gap-0">
                  <TabsList className="shadow-none">
                    <TabsTrigger value="guide">{vi ? 'Hướng dẫn' : 'Guide'}</TabsTrigger>
                    <TabsTrigger value="compare">{vi ? 'So sánh thùng' : 'Compare boxes'}</TabsTrigger>
                  </TabsList>
                </Tabs>
                {asideTab === 'guide' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mb-1 shrink-0 text-xs text-primary"
                    loading={actionBusy}
                    icon={<RefreshCw aria-hidden />}
                    onClick={() => void onWriteGuide()}
                  >
                    {guideParcel?.guide ? (vi ? 'Viết lại' : 'Rewrite') : vi ? 'Viết hướng dẫn' : 'Write guide'}
                  </Button>
                ) : null}
              </div>

            ) : null}
            <div data-guide-scroll className="pack-guide-scroll min-h-0 flex-1 overflow-y-auto pb-3">
            {asideTab === 'compare' ? (
              selectParcel(plan, parcelNo)?.boxComparison ? (
                <BoxComparisonTable
                  comparison={selectParcel(plan, parcelNo)?.boxComparison}
                  vi={vi}
                  itemCount={selectParcel(plan, parcelNo)?.placements?.length ?? null}
                />
              ) : plan && plan.parcels.length > 0 ? (
                <p className="mt-3 text-xs text-ink-subtle">
                  {vi
                    ? 'Chưa có bảng so sánh thùng cho kiện này. Tính lại kế hoạch để xem các lựa chọn.'
                    : 'No box comparison is available for this parcel. Recalculate the plan to see options.'}
                </p>
              ) : null
            ) : null}
            {asideTab === 'guide' && plan && plan.parcels.length > 0 ? (
              <div className="space-y-3 text-xs text-ink">
                <GuideSteps
                  guide={guideParcel?.guide}
                  parcel={guideParcel}
                  profiles={plan.itemProfiles}
                  activeIndex={guideStepIndex}
                  onSelect={setGuideStepIndex}
                  vi={vi}
                  busy={actionBusy}
                  showHeader={false}
                />
                {guideParcel?.guide && group ? (
                  <GuideRating
                    key={`${String(guideParcel.parcelNo)}:${guideParcel.guide.source}`}
                    groupId={group.id}
                    parcelNo={guideParcel.parcelNo}
                    guide={guideParcel.guide}
                    vi={vi}
                    onPlan={(next) => setPlan((current) => retainProfileStale(current, next))}
                    onToast={showToast}
                  />
                ) : null}
                {guideParcel?.guide && group && session?.role === UserRole.ADMIN ? (
                  <GuideTraceButton groupId={group.id} parcelNo={guideParcel.parcelNo} vi={vi} />
                ) : null}
              </div>
            ) : null}
            </div>
          </div>
        </aside>
      </div>

      {guideDetailOpen && stageEl && plan
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="guide-detail-title"
              className="absolute inset-0 z-[80] flex flex-col overflow-hidden rounded-[inherit] bg-surface"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3">
                <h3 id="guide-detail-title" className="text-base font-semibold text-ink">
                  {vi ? 'Chi tiết hướng dẫn đóng gói' : 'Packing guide details'}
                </h3>
                <Button
                  onClick={() => setGuideDetailOpen(false)}
                  variant="secondary"
                  iconOnly
                  aria-label={vi ? 'Đóng' : 'Close'}
                >
                  <X />
                </Button>
              </div>
              <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1.6fr)_22rem]">
                <div className="min-h-0 bg-surface-sunken p-3">
                  <Packing3DBoxViewer
                    plan={plan}
                    parcelNo={parcelNo}
                    onParcelChange={setParcelNo}
                stepIndex={guideStepIndex}
                onStepIndexChange={setGuideStepIndex}
                    autoRotate={guide3dActive || tab === 'approved_for_packing'}
                    showCaption={false}
                    className="relative h-full min-h-[280px] w-full select-none overflow-hidden rounded-lg border border-line-strong bg-stage-3d"
                  />
                </div>
                <aside data-guide-scroll className="min-h-0 overflow-y-auto border-t border-line p-5 lg:border-t-0 lg:border-l">
                  <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    {vi ? 'Mô tả' : 'Description'}
                  </p>
                  <p className="mt-2 text-sm font-medium text-ink">
                    {boxViewerLabel(plan, parcelNo, vi)}
                  </p>
                  <p className="mt-1 text-sm text-ink-muted">{boxViewerSub(plan, parcelNo, vi)}</p>
                  <div className="mt-3">
                    <MaterialTags materials={selectParcel(plan, parcelNo)?.materials ?? []} />
                  </div>
                  {(() => {
                    const parcel =
                      plan?.parcels.find((row) => row.parcelNo === parcelNo) ?? plan?.parcels[0]
                    return (
                      <div className="mt-5">
                        <GuideSteps
                          guide={parcel?.guide}
                          parcel={parcel}
                          profiles={plan.itemProfiles}
                          activeIndex={guideStepIndex}
                          onSelect={setGuideStepIndex}
                          vi={vi}
                          busy={actionBusy}
                          onWrite={plan && plan.parcels.length > 0 ? () => void onWriteGuide() : undefined}
                        />
                      </div>
                    )
                  })()}
                </aside>
              </div>
            </div>,
            stageEl,
          )
        : null}

      <Modal
        open={planDialog !== null}
        onClose={() => setPlanDialog(null)}
        busy={actionBusy}
        title={planDialog === 'approve' ? (vi ? 'Chấp nhận kế hoạch' : 'Accept plan') : vi ? 'Điều chỉnh thùng' : 'Adjust box'}
        closeLabel={vi ? 'Đóng' : 'Close'}
        footer={
          <>
            <Button variant="secondary" disabled={actionBusy} onClick={() => setPlanDialog(null)}>
              {vi ? 'Đóng' : 'Close'}
            </Button>
            {planDialog === 'approve' ? (
              <Button loading={actionBusy} onClick={() => void onApprove()}>
                {vi ? 'Chấp nhận thực hiện' : 'Accept & follow guide'}
              </Button>
            ) : (
              <Button loading={actionBusy} onClick={() => void onAdjust()}>
                {vi ? 'Đổi thùng' : 'Change box'}
              </Button>
            )}
          </>
        }
      >
              {planDialog === 'approve' ? (
        <div className="space-y-3">
          {overParcelLimit ? (
            <Input
                    label={vi ? 'Lý do chấp nhận khi vượt số kiện' : 'Override reason when over the parcel limit'}
                    value={overrideReason}
                    onChange={(event) => setOverrideReason(event.target.value)}
                  />
          ) : (
            <p className="text-sm text-ink-muted">
              {vi
                ? 'Chấp nhận phương án hiện tại. Không cần điền thêm.'
                : 'Accept the current plan. Nothing else to fill in.'}
            </p>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          <Select
                  label={vi ? 'Kiện' : 'Parcel'}
                  value={parcelNo == null ? '' : String(parcelNo)}
                  onChange={(next) => setParcelNo(Number(next))}
                  options={(plan?.parcels ?? []).map((parcel) => ({ value: String(parcel.parcelNo), label: `#${String(parcel.parcelNo)} ${parcel.box.code}` }))}
                />
          <Select
                  label={vi ? 'Thùng trong danh mục' : 'Catalog box'}
                  placeholder={vi ? 'Chọn thùng' : 'Choose a box'}
                  value={boxCode}
                  onChange={setBoxCode}
                  options={boxStock.map((row) => ({ value: row.code, label: `${row.name} (${row.code})` }))}
                />
          <Select
                  label={vi ? 'Lý do điều chỉnh' : 'Adjustment reason'}
                  value={adjustReason}
                  onChange={(next) => setAdjustReason(next as AdjustmentReason)}
                  options={ADJUSTMENT_REASONS.map((key) => ({ value: key, label: vi ? PACKING_REASON_LABELS[key].vi : PACKING_REASON_LABELS[key].en }))}
                />
          {adjustReason === 'OTHER' ? (
            <Input
                    label={vi ? 'Ghi chú' : 'Note'}
                    value={adjustNote}
                    onChange={(event) => setAdjustNote(event.target.value)}
                  />
          ) : null}
        </div>
      )}
        {actionError ? <p className="mt-3 text-sm text-danger">{actionError}</p> : null}
      </Modal>

      <Modal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        busy={actionBusy}
        title={vi ? 'Từ chối & gửi Admin' : 'Reject & notify Admin'}
        description={
          vi
            ? 'Chọn lý do. Nhóm quay về đã lấy hàng và Admin nhận thông báo.'
            : 'Choose a reason. The group returns to picked and Admin is notified.'
        }
        closeLabel={vi ? 'Đóng' : 'Close'}
        footer={
          <>
            <Button variant="secondary" disabled={actionBusy} onClick={() => setRejectOpen(false)}>
              {vi ? 'Đóng' : 'Close'}
            </Button>
            <Button variant="danger" loading={actionBusy} onClick={() => void onReject()}>
              {vi ? 'Gửi từ chối' : 'Send rejection'}
            </Button>
          </>
        }
      >
        <Select
          label={vi ? 'Lý do từ chối' : 'Rejection reason'}
          value={rejectCode}
          onChange={(next) => setRejectCode(next as RejectReason)}
          options={REJECT_REASONS.map((key) => ({ value: key, label: vi ? PACKING_REASON_LABELS[key].vi : PACKING_REASON_LABELS[key].en }))}
        />
        {rejectCode === 'OTHER' ? (
          <Textarea
            label={vi ? 'Ghi chú' : 'Note'}
            wrapperClassName="mt-3"
            value={rejectNote}
            onChange={(event) => setRejectNote(event.target.value)}
            rows={3}
            placeholder={vi ? 'Ghi chú bắt buộc khi chọn Khác' : 'Note required when reason is Other'}
          />
        ) : null}
        {actionError ? <p className="mt-3 text-sm text-danger">{actionError}</p> : null}
      </Modal>

      <ConfirmDialog
        open={boxConfirm !== null}
        title={vi ? 'Xác nhận thùng' : 'Confirm box'}
        description={
          boxConfirm
            ? vi
              ? `Đổi sang thùng ${boxConfirm.name.trim() || boxConfirm.code} (${boxConfirm.code})?`
              : `Change to box ${boxConfirm.name.trim() || boxConfirm.code} (${boxConfirm.code})?`
            : ''
        }
        confirmLabel={vi ? 'Xác nhận' : 'Confirm'}
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        loading={actionBusy}
        onCancel={() => {
          if (!actionBusy) setBoxConfirm(null)
        }}
        onConfirm={() => {
          const action = boxConfirm?.action
          setBoxConfirm(null)
          if (action === 'approve') void submitApprove()
          else if (action === 'adjust') void submitAdjust()
        }}
      />

      {confirmDialog}
    </div>
  )
}
