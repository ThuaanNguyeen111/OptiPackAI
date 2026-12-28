import { StatusBadge } from '../ui/StatusBadge'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router-dom'
import { canAccessPath } from '../../lib/rbac'
import { useAuth } from '../../context/use-auth'
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  ListOrdered,
  Package,
  Rotate3d,
  RefreshCw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Store,
  X,
  XCircle,
} from 'lucide-react'
import {
  approvePackingPlan,
  undoApprovePackingPlan,
  assignPacker,
  changeParcelBox,
  movePlanItem,
  getPackagingUsage,
  getPackingPlan,
  getPackingSettings,
  listPackingPlanSummaries,
  listPackingStaff,
  requestParcelGuide,
  recomputePackingPlan,
  markSlipsPrinted,
  parcelSlipPath,
} from '../../api/packing-plan.api'
import {
  decidePartialOrderGroup,
  getOrderGroupById,
  listOrderGroups,
} from '../../api/order-groups.api'
import { fetchMyProfile } from '../../api/users.api'
import { openShippingDocument } from '../../api/shipping.api'
import { platformName } from '../../lib/platforms'
import { listenGroupEvents } from '../../lib/group-events'
import {
  formatExpressWaitRemaining,
  isWaitingExpressCustomer,
} from '../../lib/express-shortage'
import { useDeadlineTick } from '../../hooks/useDeadlineTick'
import { groupParcelItems } from '../../lib/parcel-item-lines'
import { ParcelItemChecklist } from './ParcelItemChecklist'
import {
  listPackagingMaterials,
  type PackagingMaterialStock,
} from '../../api/packaging-materials.api'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { Spinner, LoadingSkeleton } from '../ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { Tabs, TabsList, TabsTrigger } from '../ui/Tabs'
import { useToast } from '../ui/toast-context'
import { usePortal } from '../../context/use-portal'
import { UserRole } from '../../types/auth'
import { ApiError, formatApiError, isUncertainWrite } from '../../lib/api'
import {
  groupParcelsByOrder,
  parcelBorderClass,
  parcelOrderCaption,
  parcelOrderHeading,
} from '../../lib/parcel-order-display'
import { boxSelectOption, boxSpecLine } from './box-option'
import { MailerNotice } from './MailerBadge'
import { MoveItemDialog, type MoveItemInput } from './MoveItemDialog'
import { PlanExplanation } from './PlanExplanation'
import { BoxChoiceSteps } from './BoxChoiceSteps'
import { ParcelPlanCard } from './ParcelPlanCard'
import { canMoveAnyItem } from './move-item'
import { BackToPickingForm, PlanRedoPanel, ReconfigureForm } from './ReconfigurePlanPanel'
import { editSummary, learnedMessage } from './reconfigure-draft'
import { missingReportLine } from '../../utils/missing-report'
import {
  hasPackableOrders,
  isPartiallyCanceledGroup,
  type GroupOrderView,
  type OrderGroup,
} from '../../types/order-groups'
import {
  ADJUSTMENT_REASONS,
  outerCm,
  PACKING_REASON_LABELS,
  type AdjustmentReason,
  type PackagingUsageLine,
  type PackingPlan,
  type PackingPlanParcel,
  type PackingPlanSummary,
  type PackingStaffMember,
} from '../../types/packing-plan'
import { formatDateTime } from '../../utils/format'
import { displayRef } from '../../utils/displayRef'
import { formatDimsCm } from '../../utils/units'
import { QUEUE_PAGE_SIZE, useLocalQueuePagination } from '../../hooks/useLocalQueuePagination'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'
import { QueuePaginationBar } from '../ui/QueuePaginationBar'
import { selectParcel } from '../../utils/packing-layout'
import { PackingSessionPanel } from './PackingSessionPanel'
import { GroupLabelReprint, PrintLabelCard } from './PrintLabelCard'
import { PackResultDialog } from './PackResultDialog'
import { ResultDialog, type ResultTone } from '../ui/ResultDialog'
import { buildPackResult, type PackResult } from '../../lib/pack-result'
import { BoxComparisonTable } from './BoxComparisonTable'
import { GuideRating, GuideTraceButton } from './GuideFeedback'
import { GuideFeedbackButton } from './GuideFeedbackDialog'
import { StepProposalButton } from './StepProposalDialog'
import { GuideSteps } from './GuideSteps'
import { LayerList } from './LayerList'
import { hasLayers } from '../../utils/packing-layout'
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

const QUEUE_TABS = ['partial_needs_review', 'approved_for_packing', 'awaiting_packaging', 'pending_approval', 'blocked', 'packed'] as const
type QueueTab = (typeof QUEUE_TABS)[number]

/** Tab hàng đợi chứa nhóm theo trạng thái; null = nhóm không còn/chưa tới bước đóng gói (vd đang lấy hàng, đã hủy). */
function queueTabForGroup(group: OrderGroup, blockedIds: ReadonlySet<string>): QueueTab | null {
  if (blockedIds.has(group.id)) return 'blocked'
  switch (group.fulfillmentStatus) {
    case 'pending_approval':
    case 'picked':
      return 'pending_approval'
    case 'partial_needs_review':
      return 'partial_needs_review'
    case 'approved_for_packing':
      return 'approved_for_packing'
    case 'awaiting_packaging':
      return 'awaiting_packaging'
    case 'packed':
    case 'shipped':
      return 'packed'
    default:
      return null
  }
}

/** Chữ cái đầu của tên gọi (từ cuối — tên người Việt) cho ô đại diện người nhận. */
function recipientInitial(name: string): string {
  return name.trim().split(/\s+/).at(-1)?.charAt(0).toLocaleUpperCase('vi') || '?'
}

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

/** Từ số nhân viên này trở lên thì menu gán người đóng có ô tìm. */
const PACKER_SEARCH_FROM = 5

/** Bỏ dấu + chữ thường để tìm không phân biệt dấu tiếng Việt. */
function foldSearch(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase()
}

function emptyCopy(
  tab: QueueTab,
  vi: boolean,
  counts: { awaiting: number },
): { title: string; body: string } {
  if (tab === 'pending_approval') {
    if (counts.awaiting > 0) {
      return vi
        ? {
            title: 'Chưa có kế hoạch chờ chấp nhận',
            body: `Kho đang lấy ${String(counts.awaiting)} nhóm. Lấy xong, hệ thống tự tính kế hoạch rồi nhóm sẽ hiện tại đây để chấp nhận.`,
          }
        : {
            title: 'Nothing to approve yet',
            body: `Warehouse is picking ${String(counts.awaiting)} group(s). A plan is computed automatically after picking.`,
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
          body: 'Sau khi bạn chấp nhận kế hoạch, nhóm hiện ở đây — xếp hàng rồi niêm phong từng kiện.',
        }
      : {
          title: 'No approved plans waiting',
          body: 'After you accept a plan, groups appear here — scan the items, then seal each parcel.',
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

const Packing3DBoxViewer = lazy(() =>
  import('./Packing3DBoxViewer').then((module) => ({ default: module.Packing3DBoxViewer })),
)

// Từ 80rem mới đủ chỗ cho cột 3D riêng; hẹp hơn thì 3D nằm trong cột kế hoạch.
const desktopQuery = '(min-width: 80rem)'
/** Trạng thái nhóm mà trang Đóng gói hiển thị từ danh sách chung (nhóm Đang lấy hàng không hiện ở đây). */
const QUEUE_STATUSES = new Set(['awaiting_packaging', 'pending_approval', 'picked', 'partial_needs_review', 'approved_for_packing'])
function queueRows(rows: OrderGroup[]): OrderGroup[] {
  return rows.filter((row) => QUEUE_STATUSES.has(row.fulfillmentStatus))
}
/** Tải lại ngầm: dữ liệu giống hệt thì giữ mảng cũ để màn không chạy lại gì (VD kho đang quét nhóm khác). */
function sameRows(a: OrderGroup[], b: OrderGroup[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function subscribeDesktop(onChange: () => void) {
  const media = window.matchMedia(desktopQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

const noSubscribe = (): (() => void) => () => {}

export function PackagingWorkbench() {
  const { locale } = usePortal()
  const { session, features } = useAuth()
  // AOFP-772 — ai được bật trang Quy trình đóng gói thì có lối sang sửa các bước thao tác chung.
  const canEditProcedure = session != null && canAccessPath(session.role, '/app/packing-procedure', features)
  const vi = locale === 'vi'
  const desktop = useSyncExternalStore(subscribeDesktop, () => window.matchMedia(desktopQuery).matches, () => false)
  const canAssign =
    session?.role === UserRole.PACKAGING_STAFF || session?.role === UserRole.ADMIN
  // Khớp vai trò được phép ở `GET /documents/shipping-label/:groupId` (Đóng gói + Admin).
  const canPrintLabel = canAssign

  const [queueQuery, setQueueQuery] = useState('')
  // Mở thẳng một nhóm: /app/packing?group=<mã nhóm hoặc id nhóm> (trang Lấy hàng, nút "Bước tiếp theo" ở Nhóm đơn).
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkCode = searchParams.get('group')?.trim() || null
  // Mở đúng tab từ Tổng quan: /app/packing?tab=pending_approval | approved_for_packing.
  const urlTab = QUEUE_TABS.find((id) => id === searchParams.get('tab')) ?? null
  const [tab, setTab] = useState<QueueTab>(urlTab ?? 'pending_approval')
  const [tabBootstrapped, setTabBootstrapped] = useState(urlTab !== null)
  const [allGroups, setAllGroups] = useState<OrderGroup[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [packedLoading, setPackedLoading] = useState(true)
  const listRequest = useRef(0)
  const [listError, setListError] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [group, setGroup] = useState<OrderGroup | null>(null)
  const waitingExpress = isWaitingExpressCustomer(group?.customerConfirmation)
  const waitTick = useDeadlineTick(waitingExpress)
  const [plan, setPlan] = useState<PackingPlan | null>(null)
  /** AOFP-780 — tồn trước/sau của vật tư kế hoạch dùng; `key` để không dính số của nhóm hay phiên bản khác. */
  const [usage, setUsage] = useState<{ key: string; lines: PackagingUsageLine[] } | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<{
    tone: ResultTone
    title: string
    message: string
    retry?: () => void
  } | null>(null)
  /** Kết quả đóng gói cả nhóm — hiện hộp giữa màn hình. */
  const [packResult, setPackResult] = useState<PackResult | null>(null)
  /** Đơn vừa đóng xong: lật hàng đợi tới đúng trang chứa nó. */
  const [revealId, setRevealId] = useState<string | null>(null)
  const [boxConfirm, setBoxConfirm] = useState<{
    code: string
    name: string
  } | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const { toast: pushToast } = useToast()

  const [planDialog, setPlanDialog] = useState<'approve' | 'adjust' | null>(null)
  const [parcelNo, setParcelNo] = useState<number | null>(null)
  const [boxCode, setBoxCode] = useState('')
  const [moveOpen, setMoveOpen] = useState(false)
  const [adjustReason, setAdjustReason] = useState<AdjustmentReason>(
    'RECOMMENDED_BOX_NOT_IN_STOCK',
  )
  const [adjustNote, setAdjustNote] = useState('')
  // AOFP-772 — không đồng ý kế hoạch thì cấu hình lại (thay Từ chối + Đóng thủ công).
  const [reconfigureOpen, setReconfigureOpen] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [guide3dActive, setGuide3dActive] = useState(false)
  const [asideTab, setAsideTab] = useState<'plan' | 'guide' | 'layers' | 'compare'>('plan')
  /** ≥ 80rem: hàng đợi là ngăn kéo phủ lên sân khấu 3D; tự mở khi chưa chọn nhóm. */
  const [queueOpen, setQueueOpen] = useState(true)
  const queueToggleRef = useRef<HTMLButtonElement>(null)
  const queueDrawerRef = useRef<HTMLElement>(null)
  const [guideDetailOpen, setGuideDetailOpen] = useState(false)
  /** Khung nội dung app (chừa sidebar) — chi tiết 3D phủ full vùng này. */
  // Khung trang đã nằm trong DOM sau lần vẽ đầu; React tự đọc lại sau khi gắn.
  const stageEl = useSyncExternalStore(
    noSubscribe,
    () => document.querySelector<HTMLElement>('.owner-stage'),
    () => null,
  )
  const [boxStock, setBoxStock] = useState<PackagingMaterialStock[]>([])
  /** Túi niêm phong đang dùng — kiện túi chỉ đổi sang túi (12/12/2026). */
  const [mailerStock, setMailerStock] = useState<PackagingMaterialStock[]>([])
  const [boxStockError, setBoxStockError] = useState<string | null>(null)
  const [summaries, setSummaries] = useState<Record<string, PackingPlanSummary>>({})
  const [staff, setStaff] = useState<PackingStaffMember[]>([])
  // Packaging Staff: "Việc của tôi" (mặc định — kế hoạch giao cho mình) hoặc "Tất cả" hàng chờ.
  const isPackagingStaff = session?.role === UserRole.PACKAGING_STAFF
  // 'mine' = việc của tôi (chỉ Packaging Staff), 'all' = mọi nhân viên, còn lại = id một nhân viên đóng gói.
  const [queueScope, setQueueScope] = useState<string>(isPackagingStaff ? 'mine' : 'all')
  const [myUserId, setMyUserId] = useState<string | null>(null)
  const [packerQuery, setPackerQuery] = useState('')
  const [requireSealPhoto, setRequireSealPhoto] = useState(false)
  /** Ảnh niêm phong của lối đóng nhanh, khoá `${planId}:${parcelNo}`. */
  const [blockedGroups, setBlockedGroups] = useState<OrderGroup[]>([])
  // Tải riêng theo trạng thái: nhóm đã đóng dễ rơi khỏi 100 nhóm mới nhất.
  const [packedGroups, setPackedGroups] = useState<OrderGroup[]>([])
  const [remoteGroups, setRemoteGroups] = useState<OrderGroup[] | null>(null)
  const [remoteSearching, setRemoteSearching] = useState(false)
  const [recomputing, setRecomputing] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])


  const drawerOpen = desktop && (queueOpen || !selectedId)
  useEffect(() => {
    if (!drawerOpen || !selectedId) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || guideDetailOpen) return
      setQueueOpen(false)
      queueToggleRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen, selectedId, guideDetailOpen])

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

  // silent: tải lại ngầm khi nhận tin nhóm đổi — không hiện vòng tải, không xoá tóm tắt cũ, lỗi thì giữ danh sách cũ.
  const loadList = useCallback(async (opts: { silent?: boolean } = {}) => {
    const silent = opts.silent === true
    const request = ++listRequest.current
    if (!silent) {
      setListLoading(true)
      setPackedLoading(true)
      setListError(null)
    }
    try {
      const packerId =
        session?.role === UserRole.PACKAGING_STAFF
          ? (await fetchMyProfile()).id
          : ''
      if (request !== listRequest.current) return
      if (packerId) setMyUserId(packerId)
      const filterId = queueScope === 'mine' ? packerId : queueScope === 'all' ? '' : queueScope
      const mineOnly = filterId ? { assigned_packer_id: filterId } : {}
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
        .then((packed) => {
          if (request === listRequest.current) {
            setPackedGroups((prev) => (silent && sameRows(prev, packed) ? prev : packed))
            setPackedLoading(false)
          }
        })
      let rows: OrderGroup[]
      if (filterId && !isPackagingStaff) {
        // Admin / chủ shop đang xem việc của một nhân viên cụ thể: chỉ nhóm giao cho người đó, ở mọi bước.
        rows = await listOrderGroups({ assigned_packer_id: filterId })
      } else if (packerId) {
        // Nhân viên đóng gói chỉ thấy việc được giao cho chính mình (BE cũng ép như vậy).
        rows = await listOrderGroups({ assigned_packer_id: packerId })
      } else {
        rows = await listOrderGroups({})
      }
      if (request !== listRequest.current) return
      setAllGroups((prev) => (silent && sameRows(queueRows(prev), queueRows(rows)) ? prev : rows))
      setListLoading(false)

      // Tóm tắt chỉ bổ sung thông tin cho thẻ, nên hàng đợi có thể hiển thị trước.
      if (!silent) setSummaries({})
      if (rows.length > 0) {
        void listPackingPlanSummaries(rows.map((row) => row.id))
          .then((items) => {
            if (request === listRequest.current) {
              setSummaries(Object.fromEntries(items.map((item) => [item.orderGroupId, item])))
            }
          })
          .catch(() => undefined)
      }
      await packedRequest
    } catch (err: unknown) {
      if (request !== listRequest.current) return
      if (silent) return
      setListError(formatApiError(err))
      setAllGroups([])
      setPackedGroups([])
      setListLoading(false)
      setPackedLoading(false)
    }
  }, [session?.role, queueScope, isPackagingStaff])
  const matchedStaff = useMemo(() => {
    const needle = foldSearch(packerQuery.trim())
    if (!needle) return staff
    return staff.filter((person) => foldSearch(`${person.fullName} ${person.email}`).includes(needle))
  }, [staff, packerQuery])
  const queueLoading = tab === 'packed' ? packedLoading : listLoading

  const usageGroupId = plan?.orderGroupId ?? null
  const usageKey = plan ? `${plan.id}:${String(plan.version)}` : null
  useEffect(() => {
    if (!usageGroupId || !usageKey) return
    let cancelled = false
    getPackagingUsage(usageGroupId)
      .then((lines) => {
        if (!cancelled) setUsage({ key: usageKey, lines })
      })
      .catch(() => {
        if (!cancelled) setUsage(null)
      })
    return () => {
      cancelled = true
    }
  }, [usageGroupId, usageKey])

  const loadBoxStock = useCallback(async () => {
    try {
      const rows = await listPackagingMaterials()
      setBoxStock(rows.filter((row) => row.kind === 'box' && row.isActive))
      setMailerStock(rows.filter((row) => row.kind === 'mailer' && row.isActive))
      setBoxStockError(null)
    } catch (err: unknown) {
      setBoxStockError(formatApiError(err))
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadList()
      void loadBoxStock()
    }, 0)
    return () => {
      window.clearTimeout(timer)
      listRequest.current += 1
    }
  }, [loadList, loadBoxStock])

  // Máy chủ báo «nhóm vừa đổi» qua `/realtime/order-groups` khi có thao tác ghi trên /order-groups/:id
  // (quét món, Hoàn tất lấy hàng, báo thiếu/hỏng, quyết định thiếu hàng, phân công…) và, từ AOFP-874, trên kế hoạch
  // đóng gói (tính lại, cấu hình lại, quét, niêm phong, việc chạy nền). Gom các tin trong 1 giây rồi tải lại hàng đợi
  // ngầm; nhóm đang mở mà vừa đổi thì tải lại luôn kế hoạch của nó, nên cả màn (kiện, hình 3D, hướng dẫn) theo kịp
  // máy khác mà không phải bấm tải lại. Tab Kẹt vẫn tự hỏi lại 15 giây như cũ.
  const reloadOnGroupEvent = useRef<(changed: Set<string>) => void>(() => undefined)
  const livePlanRequest = useRef(0)
  useEffect(() => {
    reloadOnGroupEvent.current = (changed) => {
      void loadList({ silent: true })
      if (!selectedId || !changed.has(selectedId)) return
      const request = ++livePlanRequest.current
      void getPackingPlan(selectedId)
        .then((next) => {
          // Tin đến sau một lần tải mới hơn, hoặc kế hoạch đã bị thay (nhóm rời tab): bỏ, danh sách tự xử.
          if (request !== livePlanRequest.current || !next) return
          setPlan((current) => (current && current.orderGroupId === next.orderGroupId ? retainProfileStale(current, next) : current))
          setParcelNo((no) => (next.parcels.some((p) => p.parcelNo === no) ? no : (next.parcels[0]?.parcelNo ?? null)))
        })
        .catch(() => undefined) // tải ngầm: lỗi thì giữ màn đang xem, tin sau sẽ tải lại
    }
  }, [loadList, selectedId])
  useEffect(() => {
    let timer: number | null = null
    let changed = new Set<string>()
    const stop = listenGroupEvents((groupId) => {
      changed.add(groupId)
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        const batch = changed
        changed = new Set()
        reloadOnGroupEvent.current(batch)
      }, 1000)
    })
    return () => {
      stop()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    if (isPackagingStaff) return
    const timer = window.setTimeout(() => {
      void listPackingStaff()
        .then(setStaff)
        .catch(() => setStaff([]))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [isPackagingStaff])

  // Nhân viên đóng gói cũng đọc được cài đặt — cần biết bắt buộc ảnh.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void getPackingSettings()
        .then((settings) => {
          setRequireSealPhoto(settings.requireSealPhoto ?? false)
        })
        .catch(() => {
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
    const inStatus = (status: string): OrderGroup[] =>
      allGroups.filter((g) => g.fulfillmentStatus === status && hasPackableOrders(g))
    // Đã lấy xong (đang tính kế hoạch hoặc bị từ chối) đứng sau nhóm đã sẵn sàng chấp nhận.
    if (tab === 'pending_approval') return [...inStatus('pending_approval'), ...inStatus('picked')]
    return inStatus(tab)
  }, [allGroups, blockedGroups, packedGroups, tab])
  const localVisibleGroups = useMemo(() => {
    if (!queueQuery.trim()) return groups
    return groups.filter((group) => groupMatchesSearch(group, queueQuery))
  }, [groups, queueQuery])
  const searchingRemote = Boolean(remoteGroups) && localVisibleGroups.length === 0
  const visibleGroups = searchingRemote && remoteGroups ? remoteGroups : localVisibleGroups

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

  const blockedIds = useMemo(() => new Set(blockedGroups.map((g) => g.id)), [blockedGroups])

  // Mở thẳng nhóm từ link: chuyển sang tab chứa nhóm rồi chọn nhóm đó.
  // Không có trong hàng đợi đã tải (hoặc nhóm không ở bước đóng gói) → điền mã vào ô tìm để tìm trên server.
  useEffect(() => {
    if (!deepLinkCode || listLoading) return
    const code = deepLinkCode.toUpperCase()
    const found = [...allGroups, ...packedGroups, ...blockedGroups].find(
      (g) => g.id === deepLinkCode || (g.groupCode ?? '').toUpperCase() === code,
    )
    if (!found && packedLoading) return
    const target = found ? queueTabForGroup(found, blockedIds) : null
    const id = window.setTimeout(() => {
      setTabBootstrapped(true)
      if (found && target) {
        setTab(target)
        setSelectedId(found.id)
        // Đã chọn đúng nhóm: đóng hàng đợi để thấy ngay bàn đóng gói của nhóm đó.
        if (desktop) setQueueOpen(false)
      } else {
        setQueueQuery(deepLinkCode)
      }
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('group')
        return next
      }, { replace: true })
    }, 0)
    return () => window.clearTimeout(id)
  }, [deepLinkCode, listLoading, packedLoading, allGroups, packedGroups, blockedGroups, blockedIds, setSearchParams, desktop])

  // Chỉ nhảy tới tab thao tác được.
  useEffect(() => {
    if (listLoading || tabBootstrapped || deepLinkCode) return
    const id = window.setTimeout(() => {
      if (counts.pending + counts.picked > 0) {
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
    deepLinkCode,
    counts.pending,
    counts.picked,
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
    }, 0)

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
  const platformOf = (orderId: string): string =>
    group?.orders?.find((order) => order.id === orderId)?.platform ?? group?.platform ?? ''

  function showToast(msg: string) {
    pushToast({ message: msg })
  }

  async function refreshAfterAction(): Promise<void> {
    await loadList()
  }

  /** Hộp kết quả giữa màn hình cho thao tác quan trọng (thành công hoặc thất bại). */
  function showSuccess(title: string, message: string): void {
    setOutcome({ tone: 'success', title, message })
  }

  function reloadPlanAfterConflict(err: unknown, fail?: { title: string; retry?: () => void }): void {
    // AOFP-323 — mất mạng / hết giờ sau khi bấm: không biết đã lưu chưa → tải lại kế hoạch.
    const uncertain = isUncertainWrite(err)
    if (fail) {
      // Thao tác quan trọng: hộp riêng, không để dòng chữ đỏ nhỏ bị bỏ sót.
      setActionError(null)
      setOutcome({
        tone: 'danger',
        title: fail.title,
        message: uncertain
          ? vi
            ? 'Chưa chắc thao tác đã được lưu. Hệ thống đang tải lại kế hoạch — kiểm tra trạng thái rồi làm lại nếu cần.'
            : 'It is not certain the action was saved. Reloading the plan — check its state, then try again if needed.'
          : formatApiError(err),
        // Lỗi không rõ đã lưu chưa thì không cho bấm lại mù quáng.
        ...(fail.retry && !uncertain ? { retry: fail.retry } : {}),
      })
    } else {
      setActionError(uncertain ? (vi ? 'Chưa chắc đã lưu, đang tải lại…' : 'Not sure it was saved, reloading…') : formatApiError(err))
    }
    if (!group || !(uncertain || (err instanceof ApiError && err.status === 409))) return
    lastPackagingKeyRef.current = null
    void getPackingPlan(group.id)
      .then((next) => {
        setPlan(next)
        if (next) {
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
    await submitApprove()
  }

  async function submitApprove(): Promise<void> {
    if (!group || !plan) return
    const needsOverride = plan.orders.some((order) => order.overParcelLimit)
    setActionBusy(true)
    setActionError(null)
    try {
      const next = await approvePackingPlan(
        group.id,
        plan.version,
        needsOverride ? overrideReason.trim() : undefined,
      )
      const updatedGroup: OrderGroup = { ...group, fulfillmentStatus: 'approved_for_packing' }
      setPlan(next)
      setGroup(updatedGroup)
      setAllGroups((rows) => rows.some((row) => row.id === group.id)
        ? rows.map((row) => row.id === group.id ? updatedGroup : row)
        : [...rows, updatedGroup])
      setQueueQuery('')
      setRevealId(group.id)
      setGuide3dActive(true)
      setPlanDialog(null)
      setTab('approved_for_packing')
    } catch (err: unknown) {
      reloadPlanAfterConflict(err, {
        title: vi ? 'Chưa chấp nhận được kế hoạch' : 'Could not accept the plan',
        retry: () => void submitApprove(),
      })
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
      showSuccess(
        vi ? 'Đã quay lại chờ chấp nhận' : 'Returned to pending acceptance',
        vi ? 'Kế hoạch chưa còn hiệu lực. Có thể chấp nhận hoặc từ chối lại.' : 'The plan is no longer in force. You can accept or reject it again.',
      )
      setGuide3dActive(false)
      setPlanDialog(null)
      await refreshAfterAction()
      setTab('pending_approval')
    } catch (err: unknown) {
      reloadPlanAfterConflict(err, {
        title: vi ? 'Chưa quay lại được' : 'Could not go back',
        retry: () => void onUndoApprove(),
      })
    } finally {
      setActionBusy(false)
    }
  }

  const adjustMailer = plan?.parcels.find((parcel) => parcel.parcelNo === parcelNo)?.box.kind === 'mailer'
  const adjustChoices = adjustMailer ? mailerStock : boxStock

  async function onAdjust(): Promise<void> {
    if (!group || !plan || parcelNo == null) {
      setActionError(
        vi ? 'Chọn kiện cần đổi thùng.' : 'Choose a parcel to change box.',
      )
      return
    }
    const chosen = adjustChoices.find((row) => row.code === boxCode)
    if (!chosen) {
      setActionError(
        adjustMailer ? (vi ? 'Chọn túi trong danh mục.' : 'Choose a mailer from the catalog.') : vi ? 'Chọn thùng trong danh mục.' : 'Choose a box from the catalog.',
      )
      return
    }
    if (adjustReason === 'OTHER' && !adjustNote.trim()) {
      setActionError(
        vi ? 'Nhập ghi chú khi chọn lý do Khác.' : 'Note required for Other.',
      )
      return
    }
    setBoxConfirm({ code: chosen.code, name: chosen.name })
  }

  async function submitAdjust(): Promise<void> {
    if (!group || !plan || parcelNo == null) return
    const chosen = adjustChoices.find((row) => row.code === boxCode)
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
      showSuccess(
        vi ? 'Đã đổi thùng' : 'Box changed',
        vi ? `Kiện ${String(parcelNo)} đóng bằng thùng ${chosen.code}.` : `Parcel ${String(parcelNo)} will use box ${chosen.code}.`,
      )
      setPlanDialog(null)
    } catch (err: unknown) {
      reloadPlanAfterConflict(err, {
        title: vi ? 'Chưa đổi được thùng' : 'Could not change the box',
        retry: () => void submitAdjust(),
      })
    } finally {
      setActionBusy(false)
    }
  }

  async function submitMove(input: MoveItemInput): Promise<void> {
    if (!group || !plan) return
    setActionBusy(true)
    setActionError(null)
    try {
      const next = await movePlanItem(group.id, input.parcelNo, {
        expectedVersion: plan.version,
        itemKey: input.itemKey,
        toParcelNo: input.toParcelNo,
        reason: input.reason,
        note: input.note,
      })
      setPlan((current) => retainProfileStale(current, next))
      // Số kiện có thể đổi (gộp / tách) nên về kiện đầu.
      setParcelNo(next.parcels[0]?.parcelNo ?? null)
      setMoveOpen(false)
      showSuccess(
        vi ? 'Đã chuyển món' : 'Item moved',
        vi ? `Kế hoạch hiện có ${String(next.parcels.length)} kiện.` : `The plan now has ${String(next.parcels.length)} parcels.`,
      )
    } catch (err: unknown) {
      setMoveOpen(false)
      reloadPlanAfterConflict(err, { title: vi ? 'Chưa chuyển được món' : 'Could not move the item' })
    } finally {
      setActionBusy(false)
    }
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

  /** AOFP-474 — in phiếu đơn hàng ngay ở bước "Đặt phiếu đơn hàng" (cùng việc với nút ở khung niêm phong). */
  async function onPrintSlip(no: number): Promise<void> {
    if (!group || !plan) return
    setActionBusy(true)
    setActionError(null)
    try {
      await openShippingDocument(parcelSlipPath(group.id, no))
      const next = await markSlipsPrinted(group.id, plan.version, no)
      setPlan((current) => retainProfileStale(current, next))
      // In xong plan lên version mới — giữ nguyên bước đang xem thay vì nhảy về bước 1.
      setGuideStepState({ key: `${next.id}:${String(next.version)}:${String(no)}`, index: guideStepIndex })
    } catch (err: unknown) {
      reloadPlanAfterConflict(err)
    } finally {
      setActionBusy(false)
    }
  }

  /** Nút in phiếu ở danh sách bước: chỉ khi đang trong phiên đóng gói và kiện còn chờ niêm phong. */
  function canPrintSlip(parcel: PackingPlanParcel | null | undefined): parcel is PackingPlanParcel {
    return (
      group?.fulfillmentStatus === 'approved_for_packing' &&
      parcel?.status === 'pending' &&
      (plan?.status === 'approved' || plan?.status === 'packing')
    )
  }

  async function onDecidePartial(approve: boolean): Promise<void> {
    if (!group) return
    setActionBusy(true)
    setActionError(null)
    try {
      const next = await decidePartialOrderGroup(group.id, {
        approve,
        expected_version: group.version,
      })
      showToast(
        approve
          ? next.customerConfirmation
            ? vi
              ? 'Đã báo khách, chờ xác nhận tối đa 24 giờ.'
              : 'Customer asked to confirm, waiting up to 24 hours.'
            : vi
              ? 'Đã giao phần có sẵn.'
              : 'Shipped available items.'
          : vi
            ? 'Đã trả hàng về kệ, nhóm quay lại lấy hàng.'
            : 'Items returned to shelves, group is picking again.',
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
  })
  const canApprove =
    tab === 'pending_approval' &&
    plan?.status === 'ready' &&
    plan.orderGroupId === selectedId &&
    group?.id === selectedId &&
    group.fulfillmentStatus === 'pending_approval'
  const isViewOnlyTab = tab === 'awaiting_packaging' || tab === 'blocked'
  const sessionListsItems =
    tab === 'approved_for_packing' &&
    group?.fulfillmentStatus === 'approved_for_packing' &&
    (plan?.status === 'approved' || plan?.status === 'packing')
  // Nhóm đã lấy xong nằm trong tab chờ chấp nhận: khung kế hoạch đã nói rõ đang tính hay bị từ chối.
  const statusDiffers =
    group != null &&
    group.fulfillmentStatus !== tab &&
    !(tab === 'pending_approval' && group.fulfillmentStatus === 'picked')
  const queueTabs = useMemo(
    () =>
      [
        [
          'pending_approval',
          vi ? 'Chờ chấp nhận kế hoạch' : 'Pending plan',
          counts.pending + counts.picked,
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
  const setQueuePage = queuePaging.setPage

  // Chạy sau khi hook phân trang đã tự về trang 1 vì danh sách đổi.
  useEffect(() => {
    if (!revealId) return
    const index = visibleGroups.findIndex((row) => row.id === revealId)
    if (index < 0) return
    const timer = window.setTimeout(() => {
      setQueuePage(Math.floor(index / QUEUE_PAGE_SIZE) + 1)
      setRevealId(null)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [revealId, visibleGroups, setQueuePage])

  /** Đóng xong cả nhóm → sang tab Đã đóng gói, chọn đúng đơn đó để in vận đơn. */
  async function goToPacked(groupId: string): Promise<void> {
    // Phải tải xong danh sách trước, không thì tab mới chưa có đơn này và sẽ chọn nhầm đơn khác.
    await refreshAfterAction()
    setQueueQuery('')
    setTab('packed')
    setSelectedId(groupId)
    setRevealId(groupId)
    await loadBoxStock()
  }

  const overParcelLimit = plan?.orders.some((order) => order.overParcelLimit) ?? false
  // Dưới 80rem (không có sân khấu 3D) hoặc nhóm chưa có kiện thì không có tab: tấm bên phải luôn là Kế hoạch.
  const sheetTab = desktop && plan && plan.parcels.length > 0 ? asideTab : 'plan'

  const groupHeading: ReactNode = (
    <>
          {group && group.id === selectedId ? (
            <>
              <span className="font-mono">{displayRef(group.groupCode)}</span>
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
    </>
  )

  return (
    <div className="mx-auto flex w-full max-w-[112rem] flex-col gap-4">
      {/* Breadcrumb đã ghi "Đóng gói" — tiêu đề chỉ giữ cho trình đọc màn hình. */}
      {/* eslint-disable-next-line no-restricted-syntax -- tiêu đề ẩn cho trình đọc màn hình, trang này không có đầu trang */}
      <h1 className="sr-only">{vi ? 'Đóng gói' : 'Packing'}</h1>
      <div className="flex items-end gap-3 border-b border-frame">
        <Tabs value={tab} onValueChange={(next) => {
          setTabBootstrapped(true)
          setTab(next as typeof tab)
        }} className="min-w-0 flex-1 gap-0">
          <TabsList className="gap-3 border-b-0 *:text-xs 2xl:gap-5 2xl:*:text-sm" aria-label={vi ? 'Hàng đợi đóng gói' : 'Packing queues'}>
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

      <div className="pack-bench" data-queue={drawerOpen ? 'open' : undefined}>
        {drawerOpen && selectedId ? (
          // Bấm ra ngoài ngăn kéo để đóng; bàn phím dùng Esc hoặc nút đóng.
          <div aria-hidden className="pack-queue-scrim" onClick={() => setQueueOpen(false)} />
        ) : null}
        <section
          ref={queueDrawerRef}
          id="pack-queue-drawer"
          className="pack-bench-col pack-bench-queue"
          aria-label={vi ? 'Hàng đợi' : 'Queue'}
        >
          <div className="pack-bench-head">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h2>{vi ? 'Hàng đợi' : 'Queue'}</h2>
                {desktop && selectedId ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    className="-my-1 -mr-2"
                    aria-label={vi ? 'Đóng hàng đợi' : 'Close queue'}
                    onClick={() => {
                      setQueueOpen(false)
                      queueToggleRef.current?.focus()
                    }}
                  >
                    <X />
                  </Button>
                ) : null}
              </div>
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
                <p className="mt-2 text-xs text-ink-muted">
                  {vi ? 'Chỉ hiện việc được giao cho bạn.' : 'Showing only the work assigned to you.'}
                </p>
              ) : (
                <div className="mt-2 space-y-1">
                  <p className="text-xs text-ink-subtle">{vi ? 'Xem việc của' : 'Show work of'}</p>
                  <Select
                    searchable
                    aria-label={vi ? 'Xem việc của nhân viên' : 'Show work of packer'}
                    value={queueScope}
                    onChange={setQueueScope}
                    options={[
                      { value: 'all', label: vi ? 'Tất cả nhân viên' : 'All packers' },
                      ...staff.map((person) => ({
                        value: person.staffId,
                        label: person.fullName,
                        hint: vi ? `${String(person.activeWorkload)} kế hoạch` : `${String(person.activeWorkload)} plans`,
                      })),
                    ]}
                  />
                </div>
              )}
            </div>
          </div>
          <div className="pack-bench-scroll">
            {queueLoading ? (
              <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={5} className="p-3" />
            ) : listError ? (
              <p className="p-3 text-sm text-danger">{listError}</p>
            ) : groups.length === 0 && !queueQuery.trim() ? (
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
                      onClick={() => {
                        // Kết quả tìm trên server có thể thuộc tab khác: chuyển sang đúng tab rồi mở nhóm.
                        const target = searchingRemote ? queueTabForGroup(g, blockedIds) : null
                        if (target && target !== tab) {
                          setTabBootstrapped(true)
                          setTab(target)
                        }
                        setSelectedId(g.id)
                        if (desktop) setQueueOpen(false)
                        // Màn hẹp: chi tiết nằm dưới hàng đợi — cuộn tới để thấy ngay nhóm vừa chọn.
                        if (window.matchMedia('(max-width: 1023px)').matches) {
                          requestAnimationFrame(() => document.querySelector('.pack-bench-detail')?.scrollIntoView({ block: 'start' }))
                        }
                      }}
                      variant="ghost"
                      className="pack-queue-item block h-auto w-full rounded-none text-left font-normal whitespace-normal text-ink [&_svg]:size-auto"
                      aria-current={selectedId === g.id ? 'true' : undefined}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-ink">
                          {displayRef(g.groupCode)}
                        </span>
                        {/* Tên sàn đã có ở đầu cột kế hoạch; thẻ hàng đợi chỉ giữ mã nhóm. */}
                        {g.orderPriority === 'express' ? (
                          <span className="rounded bg-warning-soft px-1.5 py-px text-xs font-semibold text-warning">
                            {vi ? 'Hỏa tốc' : 'Express'}
                          </span>
                        ) : null}
                      </div>
                      {searchingRemote ? (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-subtle">
                          <StatusBadge domain="group" status={g.fulfillmentStatus} locale={vi ? 'vi' : 'en'} />
                          {queueTabForGroup(g, blockedIds) === null
                            ? vi
                              ? 'Không ở bước đóng gói'
                              : 'Not at the packing step'
                            : null}
                        </div>
                      ) : null}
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
                      {tab === 'pending_approval' && g.fulfillmentStatus === 'picked' ? (
                        <p
                          className={`mt-1 text-xs font-medium ${summaries[g.id]?.status === 'rejected' ? 'text-warning' : 'text-ink-subtle'}`}
                        >
                          {summaries[g.id]?.status === 'rejected'
                            ? vi
                              ? 'Kế hoạch bị từ chối'
                              : 'Plan rejected'
                            : vi
                              ? 'Đã lấy hàng, chưa có kế hoạch'
                              : 'Picked, no plan yet'}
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
          {!queueLoading && !listError && visibleGroups.length > 0 && queuePaging.totalPages > 1 ? (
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

        {/* Cột giữa: 3D là vùng lớn nhất; đặt trước cột kế hoạch để thứ tự Tab khớp thứ tự nhìn. */}
        <aside className="pack-bench-col pack-bench-guide hidden xl:flex" aria-label={vi ? 'Sân khấu 3D' : '3D stage'}>
          <div className="pack-bench-head pack-stage-head">
            <Button
              ref={queueToggleRef}
              variant={drawerOpen ? 'primary' : 'secondary'}
              size="sm"
              className="shrink-0 pr-2"
              icon={<ListOrdered aria-hidden />}
              aria-expanded={drawerOpen}
              aria-controls="pack-queue-drawer"
              onClick={() => {
                const next = !drawerOpen
                setQueueOpen(next)
                if (next) requestAnimationFrame(() => queueDrawerRef.current?.querySelector<HTMLElement>('input, button')?.focus())
              }}
            >
              {vi ? 'Hàng đợi' : 'Queue'}
              {/* Cùng kiểu chip số với tab hàng đợi phía trên. */}
              <span className="pack-count-chip">{visibleGroups.length}</span>
            </Button>
            <span aria-hidden className="h-5 w-px shrink-0 bg-line" />
            <h2 className="flex min-w-0 flex-1 items-center gap-2 truncate">{groupHeading}</h2>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-subtle">
              <Rotate3d className="size-3.5" aria-hidden />
              {vi ? 'Kéo để xoay' : 'Drag to orbit'}
            </span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col p-3">
            {desktop && guideParcel ? (
              <Suspense fallback={<LoadingSkeleton label={vi ? 'Đang tải 3D…' : 'Loading 3D…'} rows={2} />}>
                <Packing3DBoxViewer
                  plan={plan}
                  parcelNo={parcelNo}
                  onParcelChange={setParcelNo}
                  stepIndex={guideStepIndex}
                  onStepIndexChange={setGuideStepIndex}
                  autoRotate={guide3dActive || tab === 'approved_for_packing'}
                  className="relative min-h-0 w-full flex-1 select-none overflow-hidden rounded-lg border border-line-strong bg-stage-3d"
                  onOpenDetail={() => setGuideDetailOpen(true)}
                />
              </Suspense>
            ) : (
              <div className="grid flex-1 place-items-center rounded-lg border border-dashed border-line-strong bg-stage-3d p-6 text-center text-sm text-stage-3d-muted">
                {!selectedId
                  ? vi
                    ? 'Chọn một nhóm đơn trong hàng đợi để xem kiện 3D.'
                    : 'Pick an order group from the queue to see its parcels in 3D.'
                  : detailLoading
                    ? vi
                      ? 'Đang tải kế hoạch…'
                      : 'Loading plan…'
                    : vi
                      ? 'Nhóm này chưa có kế hoạch để dựng 3D.'
                      : 'This group has no plan to render yet.'}
              </div>
            )}
          </div>
        </aside>

        <section className="pack-bench-col pack-bench-detail" aria-label={vi ? 'Kế hoạch đóng gói' : 'Packing plan'}>
          <div className="pack-bench-head">
            <div className="min-w-0 flex-1">
              {desktop ? (
                plan && plan.parcels.length > 0 ? (
                    <Tabs value={sheetTab} onValueChange={(next) => setAsideTab(next as typeof asideTab)} className="min-w-0 flex-1 gap-0">
                      <TabsList className="border-b-0">
                        <TabsTrigger value="plan">{vi ? 'Kế hoạch' : 'Plan'}</TabsTrigger>
                        <TabsTrigger value="guide">{vi ? 'Hướng dẫn' : 'Guide'}</TabsTrigger>
                        {hasLayers(guideParcel) ? (
                          <TabsTrigger value="layers">{vi ? 'Theo lớp' : 'Layers'}</TabsTrigger>
                        ) : null}
                        <TabsTrigger value="compare">{vi ? 'Vì sao chọn' : 'Why this box'}</TabsTrigger>
                      </TabsList>
                    </Tabs>
                ) : (
                  <h2 className="pb-3">{vi ? 'Kế hoạch' : 'Plan'}</h2>
                )
              ) : (
                <h2 className="flex flex-wrap items-center gap-2">{groupHeading}</h2>
              )}
            </div>
          </div>
          <div className="pack-bench-scroll pb-12" data-guide-scroll={sheetTab === 'plan' ? undefined : ''}>
          {sheetTab !== 'plan' ? (
            <div className="space-y-3 text-xs text-ink">
            {/* AOFP-575/597 — vì sao chọn thùng: kết luận → ① thử → ② phễu → ③ chứng minh; bảng đầy đủ thu gọn ở cuối. */}
            {sheetTab === 'compare' && plan && plan.parcels.length > 0 ? (
              <>
                <BoxChoiceSteps plan={plan} parcel={selectParcel(plan, parcelNo) ?? plan.parcels[0]!} onParcelChange={setParcelNo} />
                {selectParcel(plan, parcelNo)?.boxComparison ? (
                  <details className="border-t border-line pt-3">
                    <summary className="cursor-pointer text-xs font-medium text-ink-muted hover:text-ink">
                      {vi ? 'Bảng so sánh đầy đủ' : 'Full comparison table'}
                    </summary>
                    <div className="mt-2">
                      <BoxComparisonTable
                        comparison={selectParcel(plan, parcelNo)?.boxComparison}
                        vi={vi}
                        itemCount={selectParcel(plan, parcelNo)?.placements?.length ?? null}
                      />
                    </div>
                  </details>
                ) : null}
              </>
            ) : null}
            {sheetTab === 'layers' && plan && guideParcel && hasLayers(guideParcel) ? (
              <LayerList
                parcel={guideParcel}
                profiles={plan.itemProfiles}
                activeIndex={guideStepIndex}
                onSelect={setGuideStepIndex}
                vi={vi}
              />
            ) : null}
            {sheetTab === 'guide' && plan && plan.parcels.length > 0 ? (
              <div className="space-y-3 text-xs text-ink">
                <GuideSteps
                  guide={guideParcel?.guide}
                  parcel={guideParcel}
                  profiles={plan.itemProfiles}
                  activeIndex={guideStepIndex}
                  onSelect={setGuideStepIndex}
                  vi={vi}
                  busy={actionBusy}
                  onWrite={() => void onWriteGuide()}
                  onPrintSlip={canPrintSlip(guideParcel) ? () => void onPrintSlip(guideParcel.parcelNo) : undefined}
                />
                {guideParcel?.orderRule ? (
                  <p className="text-xs text-ink-muted">
                    {guideParcel.orderRule.applied
                      ? vi
                        ? 'Thứ tự đặt món theo luật kho đã duyệt cho loại hàng này.'
                        : 'Placing order follows the warehouse rule approved for these product types.'
                      : vi
                        ? `Có luật thứ tự cho loại hàng này nhưng không áp được, giữ thứ tự hệ thống tính. ${guideParcel.orderRule.reason ?? ''}`
                        : `An order rule exists for these product types but could not apply; the computed order is kept. ${guideParcel.orderRule.reason ?? ''}`}
                  </p>
                ) : null}
                {canEditProcedure && guideParcel?.guide ? (
                  <p className="text-xs text-ink-muted">
                    {vi ? 'Bước chung (đặt phiếu, đếm món, dán thùng…) chưa hợp lý? ' : 'A general step (slip, count, taping…) is off? '}
                    <Link to={group?.warehouseId ? `/app/packing-procedure?warehouse=${group.warehouseId}` : '/app/packing-procedure'} className="font-medium text-primary hover:underline">
                      {vi ? 'Sửa quy trình đóng gói' : 'Edit the packing procedure'}
                    </Link>
                  </p>
                ) : null}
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
                {guideParcel && group ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <GuideFeedbackButton
                      key={guideParcel.parcelNo}
                      groupId={group.id}
                      parcelNo={guideParcel.parcelNo}
                      vi={vi}
                      stepCount={guideParcel.guide ? (guideParcel.placements?.length ?? 0) : 0}
                    />
                    {canAssign ? <StepProposalButton key={`proposal-${String(guideParcel.parcelNo)}`} groupId={group.id} parcel={guideParcel} vi={vi} /> : null}
                    {guideParcel.guide && session?.role === UserRole.ADMIN ? (
                      <GuideTraceButton groupId={group.id} parcelNo={guideParcel.parcelNo} vi={vi} />
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            </div>
          ) : !selectedId ? (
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
              {statusDiffers ||
              group.packagingDeadline ||
              group.deliveryDeadline ||
              group.requiresExpressCarrier ? (
              <div>
                <dl className="pack-facts">
                  {statusDiffers ? (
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
                {group.requiresExpressCarrier ? (
                  <p className="mt-2 text-xs text-ink-muted">
                    {vi
                      ? 'Giao hỏa tốc qua Ahamove — vận đơn tạo riêng ở bước giao hàng, không gộp chuyến.'
                      : 'Express delivery via Ahamove — the shipment is created separately at the delivery step, no shared trip.'}
                  </p>
                ) : null}
              </div>
              ) : null}

              {/* AOFP-518 — chỉ khi đã có vận đơn; nhóm chờ vận đơn in lại tem ngay ở dòng "Mã vận đơn" của từng kiện. */}
              {group.fulfillmentStatus === 'shipped' && canPrintLabel ? (
                <PrintLabelCard key={group.id} groupId={group.id} vi={vi} carrierLabel={session?.role === UserRole.ADMIN} />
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
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
                      {/* Mỗi SKU một link: mở thẳng form nhập số đo của SKU đó (?sku=). */}
                      {((group?.packingBlocked?.skus ?? []).length > 0 ? group?.packingBlocked?.skus ?? [] : ['']).map((sku, _i, all) => (
                        <Link
                          key={sku || 'all'}
                          to={`/app/admin/warehouse?catalog=link${sku ? `&sku=${encodeURIComponent(sku)}` : ''}`}
                          className="text-sm font-medium underline"
                        >
                          {all.length > 1
                            ? vi ? `Nhập số đo ${sku}` : `Measure ${sku}`
                            : vi ? 'Mở hồ sơ kho / SKU' : 'Open warehouse / SKU profiles'}
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs">
                      {vi
                        ? 'Nhờ Admin hoặc kho đo hồ sơ SKU rồi tính lại kế hoạch.'
                        : 'Ask Admin or warehouse to measure the SKU profile, then recompute.'}
                    </p>
                  )}
                </div>
              ) : null}

              {plan && (tab === 'pending_approval' || tab === 'approved_for_packing') ? (
                <MailerNotice parcels={plan.parcels} vi={vi} />
              ) : null}

              {tab === 'approved_for_packing' ? (
                <div className="text-sm text-ink">
                  {plan?.status !== 'approved' ? (
                    <p className="text-ink-muted">
                      {vi
                        ? 'Đã chấp nhận kế hoạch. Xem hướng dẫn 3D bên cạnh, xếp hàng rồi niêm phong từng kiện.'
                        : 'Plan accepted. Follow the 3D guide, pack the items, then seal each parcel.'}
                    </p>
                  ) : null}
                  {canAssign &&
                  plan &&
                  (plan.status === 'packing' || plan.status === 'approved') ? (
                    <Button
                      disabled={actionBusy}
                      onClick={() => void onUndoApprove()}
                      variant="secondary"
                      className="mt-2"
                      size="sm"
                    >
                      {vi ? 'Quay lại chờ chấp nhận' : 'Return to pending acceptance'}
                    </Button>
                  ) : null}
                  {group?.fulfillmentStatus === 'approved_for_packing' ? (
                    <div className="mt-4 border-t border-line pt-4">
                      {plan &&
                      (plan.status === 'approved' || plan.status === 'packing') ? (
                        <PackingSessionPanel
                          groupId={group.id}
                          plan={plan}
                          boxes={[...boxStock, ...mailerStock]}
                          vi={vi}
                          requireSealPhoto={requireSealPhoto}
                          platformOf={platformOf}
                          onPlan={(next) => {
                            setPlan((current) => retainProfileStale(current, next))
                            // Niêm phong kiện cuối → BE tự chuyển nhóm sang packed.
                            if (next.status === 'packed') {
                              setPackResult(buildPackResult(group, next))
                              setGuide3dActive(false)
                              void goToPacked(group.id)
                            }
                          }}
                          onError={(err) => reloadPlanAfterConflict(err)}
                          onFailure={(title, err, retry) => reloadPlanAfterConflict(err, { title, retry })}
                        />
                      ) : null}
                    </div>
                  ) : null}
                  {actionError && tab === 'approved_for_packing' ? (
                    <p role="alert" className="mt-2 text-sm text-danger">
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
                  {waitingExpress && group?.customerConfirmation ? (
                    <p role="status" className="mt-2 text-sm font-semibold text-ink">
                      {vi
                        ? `Đang chờ khách hỏa tốc — ${formatExpressWaitRemaining(group.customerConfirmation.deadlineAt, true, waitTick)}`
                        : `Waiting for express customer — ${formatExpressWaitRemaining(group.customerConfirmation.deadlineAt, false, waitTick)}`}
                    </p>
                  ) : group?.customerConfirmation ? (
                    <p role="status" className="mt-2 text-sm font-semibold text-ink">
                      {vi ? 'Đang chờ khách xác nhận giao thiếu — hạn ' : 'Waiting for the customer to accept a short delivery — by '}
                      {formatDateTime(group.customerConfirmation.deadlineAt)}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {group?.customerConfirmation ? null : (
                      <Button disabled={actionBusy} icon={<CheckCircle2 />} onClick={() => void onDecidePartial(true)}>
                        {vi ? 'Giao phần có sẵn' : 'Ship available items'}
                      </Button>
                    )}
                    {waitingExpress ? null : (
                      <Button variant="secondary" disabled={actionBusy} icon={<XCircle />} onClick={() => void onDecidePartial(false)}>
                        {vi ? 'Lấy lại (trả hàng đã lấy về kệ)' : 'Pick again (return picked items)'}
                      </Button>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-warning">
                    {vi
                      ? 'Đơn mua trên website của shop bị thiếu hàng sẽ được báo giao thiếu cho khách.'
                      : 'Customers are told about short deliveries on storefront orders.'}
                  </p>
                </div>
              ) : null}

              {/* Đang đóng thì danh sách trong thẻ kiện đã liệt kê đủ hàng — không lặp lại. */}
              {packOrders.length > 0 && !sessionListsItems &&
              !(tab === 'packed' && plan && plan.parcels.length > 0 &&
                plan.parcels.every((parcel) => groupParcelItems(parcel, plan.orders).length > 0)) ? (
                <section aria-labelledby="pack-items-head">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 id="pack-items-head" className="text-sm font-semibold text-ink">
                      {tab === 'packed' ? (vi ? 'Hàng đã đóng' : 'Packed items') : vi ? 'Hàng cần đóng' : 'Items to pack'}
                    </h3>
                    <span className="text-xs text-ink-subtle tabular-nums">
                      {String(packOrders.reduce((n, o) => n + o.items.reduce((m, it) => m + it.quantity, 0), 0))} {vi ? 'món' : 'items'}
                    </span>
                  </div>
                  <div className="mt-2 space-y-3">
                    {packOrders.map((order) => (
                      <div key={order.id} className="overflow-hidden rounded-lg border border-line bg-surface">
                        <div className="flex items-center gap-3 border-b border-line bg-surface-alt px-3.5 py-2.5">
                          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary" aria-hidden>
                            {recipientInitial(order.recipientName)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-base leading-snug font-semibold text-ink" title={order.recipientName}>
                              {order.recipientName || (vi ? 'Chưa có tên người nhận' : 'No recipient name')}
                            </p>
                            <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs">
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 font-medium text-ink ring-1 ring-line">
                                <Store className="size-3 text-ink-muted" aria-hidden />
                                {platformName(order.platform)}
                              </span>
                            </p>
                          </div>
                        </div>
                        <ul className="divide-y divide-line">
                          {order.items.map((item, idx) => (
                            <li key={`${item.sku}-${String(idx)}`} className="flex items-center gap-3 px-3.5 py-2.5">
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-ink" title={item.name}>
                                  {item.name}
                                </span>
                                <span className="block truncate font-mono text-xs text-ink-subtle">{item.sku}</span>
                              </span>
                              {/* ×1 là mặc định nên nhạt; từ ×2 tô màu để người đóng không bỏ sót. */}
                              <span
                                className={
                                  item.quantity > 1
                                    ? 'shrink-0 rounded-md bg-primary-soft px-2 py-0.5 text-sm font-semibold text-primary tabular-nums'
                                    : 'shrink-0 px-2 text-sm text-ink-subtle tabular-nums'
                                }
                              >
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
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-ink">{vi ? 'Kế hoạch đóng gói' : 'Packing plan'}</h3>
                        {plan ? (
                          <p className="text-xs text-ink-subtle">
                            {planStatusLabel(plan.status, vi)} · {String(plan.totals.parcels)} {vi ? 'kiện' : 'parcels'}
                          </p>
                        ) : null}
                      </div>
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
                        {editSummary(plan, vi) ? <p className="rounded-md bg-surface-alt px-2.5 py-2 text-xs text-ink-muted">{editSummary(plan, vi)}</p> : null}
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
                        <ul className="space-y-2.5">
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
                            // Một người nhận thì tên đã nằm ở "Hàng cần đóng"; chỉ ghi khi nhiều người nhận / kiện chung.
                            const caption = layout.multi || (parcel.orderIds?.length ?? 0) > 1 ? parcelOrderCaption(parcel, vi) : null
                            // 1 kiện chứa cả nhóm: danh sách món đã ở "Hàng cần đóng" ngay trên — không lặp lại.
                            const itemsAbove = plan.parcels.length === 1 && packOrders.length > 0 && tab !== 'packed'
                            return (
                              <ParcelPlanCard
                                key={parcel.parcelNo}
                                parcel={parcel}
                                total={plan.parcels.length}
                                caption={caption}
                                usage={usage?.key === usageKey ? usage.lines.filter((line) => line.parcelNo === parcel.parcelNo) : []}
                                accentClass={parcelBorderClass(parcel.recipientName, layout.multi)}
                                vi={vi}
                                trackingAction={
                                  !sessionListsItems && group?.fulfillmentStatus === 'packed' ? (
                                    <GroupLabelReprint groupId={group.id} parcelNo={parcel.parcelNo} vi={vi} />
                                  ) : undefined
                                }
                                items={
                                  !sessionListsItems && !itemsAbove ? (
                                    <ParcelItemChecklist blocks={groupParcelItems(parcel, plan.orders, platformOf)} vi={vi} showScanProgress={false} />
                                  ) : undefined
                                }
                              />
                            )
                            })
                            return heading ? [heading, ...rows] : rows
                          })}
                        </ul>
                        {canApprove ? (
                          <div className="flex divide-x divide-line overflow-hidden rounded-lg border border-line bg-surface">
                          {/* Thiếu số đo/danh mục cũ đã có nút riêng trong cảnh báo bên dưới. */}
                          {plan && !plan.profileStale && !plan.catalogStale ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-9 flex-1 rounded-none text-xs text-ink"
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
                              variant="ghost"
                              size="sm"
                              className="h-9 flex-1 rounded-none text-xs text-ink"
                              icon={<Package aria-hidden />}
                            >
                              {vi ? 'Đổi thùng' : 'Change box'}
                            </Button>
                          ) : null}
                          {plan && canMoveAnyItem(plan) ? (
                            <Button
                              disabled={actionBusy}
                              onClick={() => {
                                setActionError(null)
                                setMoveOpen(true)
                              }}
                              variant="ghost"
                              size="sm"
                              className="h-9 flex-1 rounded-none text-xs text-ink"
                              icon={<ArrowLeftRight aria-hidden />}
                            >
                              {vi ? 'Chuyển món' : 'Move item'}
                            </Button>
                          ) : null}
                          </div>
                        ) : null}
                      </div>
                    )}
                    {/* Admin đọc các câu giải thích ở mục Chứng chỉ của khối trên. */}
                    {plan && session?.role !== UserRole.ADMIN ? <PlanExplanation orders={plan.orders} vi={vi} /> : null}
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
                        <>
                        {boxStock.some((row) => row.reusable && row.qtyReused > 0) ? (
                          <p className="mt-1.5 text-xs text-ink-muted">
                            {vi
                              ? 'Khi niêm phong, hệ thống tự lấy thùng tái sử dụng trước; hết mới lấy thùng mới. Không cần chọn tay.'
                              : 'On seal, the system takes reused boxes first, then new ones. No manual choice needed.'}
                          </p>
                        ) : null}
                        <Table containerClassName="mt-1.5 overflow-x-auto" className="text-xs">
                          <TableHeader className="[&_tr]:border-0">
                            <TableRow className="border-0 text-left text-ink-subtle hover:bg-transparent">
                              <TableHead scope="col" className="h-auto bg-transparent px-0 text-xs py-1 pr-2 font-normal">{vi ? 'Thùng' : 'Box'}</TableHead>
                              <TableHead scope="col" className="h-auto bg-transparent px-0 text-xs whitespace-nowrap py-1 pl-2 text-right font-normal">{vi ? 'Dùng được' : 'Usable'}</TableHead>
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
                                  <TableCell className={`h-auto bg-transparent px-0 text-xs py-1 pl-2 text-right ${row.qtyNew + row.qtyReused === 0 ? 'text-danger' : ''}`}>
                                    {row.qtyNew + row.qtyReused}
                                    {row.reusable && row.qtyReused > 0 ? (
                                      <span className="block text-xs font-normal text-ink-muted">
                                        {vi
                                          ? `tái sử dụng ${String(row.qtyReused)} · mới ${String(row.qtyNew)}`
                                          : `reused ${String(row.qtyReused)} · new ${String(row.qtyNew)}`}
                                      </span>
                                    ) : null}
                                  </TableCell>
                                </TableRow>
                              )
                            })}
                          </TableBody>
                        </Table>
                        </>
                      )}
                    </details>
                  </section>

                  {tab === 'pending_approval' &&
                  group.fulfillmentStatus === 'picked' ? (
                    plan && (plan.status === 'rejected' || plan.status === 'failed') ? (
                      <PlanRedoPanel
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
                          ? 'Kho đã lấy xong — hệ thống đang tính kế hoạch đóng gói. Có kế hoạch là bạn chấp nhận được ngay tại đây.'
                          : 'Picking finished — the packing plan is being computed. You can accept it here when it is ready.'}
                      </p>
                    )
                  ) : null}

                </>
              ) : null}

              {canAssign &&
              plan &&
              ['ready', 'approved', 'packing'].includes(plan.status) &&
              (group.fulfillmentStatus === 'pending_approval' ||
                group.fulfillmentStatus === 'approved_for_packing') ? (
                <div className="flex items-end justify-between gap-3 border-t border-line pt-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-ink-subtle">
                      {vi ? 'Người đóng gói' : 'Packer'}
                      {!plan.session?.assignedPackerId && !isPackagingStaff ? (
                        <span className="ml-1.5 text-ink-muted">
                          {vi ? '— chọn "Tự gán" hoặc một nhân viên cụ thể' : '— pick "Auto-assign" or a specific packer'}
                        </span>
                      ) : null}
                    </p>
                    {isPackagingStaff ? (
                      <p className="-ml-2 mt-0.5 inline-flex max-w-full items-center gap-2 px-2 py-1 text-sm font-semibold text-ink">
                        <span
                          aria-hidden
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary"
                        >
                          {(plan.session?.assignedPackerName ?? '?').trim().charAt(0).toUpperCase() || '?'}
                        </span>
                        <span className="truncate">
                          {plan.session?.assignedPackerName ?? (vi ? 'Chưa giao' : 'Unassigned')}
                          {myUserId && plan.session?.assignedPackerId === myUserId ? (
                            <span className="font-normal text-primary">{vi ? ' (bạn)' : ' (you)'}</span>
                          ) : null}
                        </span>
                      </p>
                    ) : (
                    <DropdownMenu onOpenChange={(open) => { if (!open) setPackerQuery('') }}>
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
                      <DropdownMenuContent align="start" className="w-80 rounded-lg p-1.5">
                        <DropdownMenuItem
                          onSelect={() => void onAssign('auto')}
                          className="cursor-pointer gap-2.5 rounded-lg py-2"
                        >
                          <Shuffle className="h-4 w-4 text-primary" />
                          <span className="flex flex-col">
                            <span className="font-medium">{vi ? 'Tự gán' : 'Auto-assign'}</span>
                            <span className="text-xs text-ink-muted">
                              {vi ? 'Giao cho người đang giữ ít kế hoạch nhất' : 'Packer holding the fewest plans'}
                            </span>
                          </span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-xs font-medium text-ink-muted">
                          {vi ? 'Nhân viên đóng gói' : 'Packing staff'}
                        </DropdownMenuLabel>
                        {staff.length > PACKER_SEARCH_FROM ? (
                          <div className="px-1.5 pb-1.5">
                            <Input
                              type="search"
                              controlSize="sm"
                              prefix={<Search aria-hidden />}
                              value={packerQuery}
                              onChange={(event) => setPackerQuery(event.target.value)}
                              onKeyDown={(event) => event.stopPropagation()}
                              placeholder={vi ? 'Tìm nhân viên…' : 'Find a packer…'}
                              aria-label={vi ? 'Tìm nhân viên đóng gói' : 'Find a packer'}
                            />
                          </div>
                        ) : null}
                        {staff.length === 0 ? (
                          <p className="px-2 py-1.5 text-xs text-ink-muted">
                            {vi ? 'Chưa có nhân viên đóng gói.' : 'No packing staff.'}
                          </p>
                        ) : null}
                        {staff.length > 0 && matchedStaff.length === 0 ? (
                          <p className="px-2 py-1.5 text-xs text-ink-muted">
                            {vi ? 'Không có nhân viên khớp.' : 'No matching packer.'}
                          </p>
                        ) : null}
                        <div className="max-h-72 overflow-y-auto">
                        {matchedStaff.map((person) => {
                          const current = person.staffId === plan.session?.assignedPackerId
                          const breakdown =
                            !person.onLeave && person.workloadByStatus && person.activeWorkload > 0
                              ? [
                                  person.workloadByStatus.ready > 0
                                    ? vi
                                      ? `${String(person.workloadByStatus.ready)} chờ chấp nhận`
                                      : `${String(person.workloadByStatus.ready)} pending`
                                    : null,
                                  person.workloadByStatus.approved > 0
                                    ? vi
                                      ? `${String(person.workloadByStatus.approved)} chờ đóng`
                                      : `${String(person.workloadByStatus.approved)} to pack`
                                    : null,
                                  person.workloadByStatus.packing > 0
                                    ? vi
                                      ? `${String(person.workloadByStatus.packing)} đang đóng`
                                      : `${String(person.workloadByStatus.packing)} packing`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')
                              : ''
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
                              <span className="flex min-w-0 flex-1 flex-col">
                                <span className={`truncate ${person.onLeave ? 'text-ink-subtle' : ''}`}>{person.fullName}</span>
                                {breakdown ? <span className="truncate text-xs text-ink-subtle">{breakdown}</span> : null}
                              </span>
                              <span
                                className="shrink-0 text-xs tabular-nums text-ink-muted"
                                title={
                                  vi
                                    ? 'Số kế hoạch đóng gói đang mở đã giao cho người này, gồm cả các bước chờ chấp nhận, chờ đóng và đang đóng. Hàng đợi bên trái chỉ hiện một bước mỗi lần.'
                                    : 'Open packing plans assigned to this person across all steps. The queue on the left shows one step at a time.'
                                }
                              >
                                {person.onLeave
                                  ? vi
                                    ? 'nghỉ phép'
                                    : 'on leave'
                                  : person.activeWorkload === 0
                                    ? vi
                                      ? 'đang rảnh'
                                      : 'free'
                                    : vi
                                      ? `${String(person.activeWorkload)} kế hoạch`
                                      : `${String(person.activeWorkload)} plans`}
                              </span>
                              {current ? (
                                <Check className="h-4 w-4 shrink-0 text-primary" aria-label={vi ? 'Đang giao' : 'Assigned'} />
                              ) : null}
                            </DropdownMenuItem>
                          )
                        })}
                        </div>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    )}
                  </div>
                </div>
              ) : null}

              {!desktop && plan && plan.parcels.length > 0 && tab !== 'partial_needs_review' && tab !== 'awaiting_packaging' ? (
                <details className="rounded-lg border border-line px-3 py-2">
                  <summary className="cursor-pointer text-sm font-semibold text-ink">{vi ? 'Vì sao chọn thùng này' : 'Why this box'}</summary>
                  <div className="mt-3">
                    <BoxChoiceSteps plan={plan} parcel={selectParcel(plan, parcelNo) ?? plan.parcels[0]!} onParcelChange={setParcelNo} />
                  </div>
                </details>
              ) : null}

              {/* Tab đang đóng đã báo lỗi ngay dưới nút xác nhận — không lặp lại ở cuối khung. */}
              {actionError && tab !== 'approved_for_packing' ? (
                <p className="text-sm text-danger">{actionError}</p>
              ) : null}
            </div>
          ) : null}

            {/* Dưới 80rem không có sân khấu 3D: 3D nằm dưới chi tiết, cuộn theo cột */}
            <div className="mt-5 space-y-2 border-t border-line pt-4 xl:hidden">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                {guide3dActive || tab === 'approved_for_packing'
                  ? vi
                    ? 'Hướng dẫn 3D'
                    : '3D packing guide'
                  : vi
                    ? 'Xem trước 3D'
                    : '3D preview'}
              </p>
              {!desktop && guideParcel ? (
                <Suspense fallback={<LoadingSkeleton label={vi ? 'Đang tải 3D…' : 'Loading 3D…'} rows={2} />}>
                  <Packing3DBoxViewer
                    plan={plan}
                    parcelNo={parcelNo}
                    onParcelChange={setParcelNo}
                    stepIndex={guideStepIndex}
                    onStepIndexChange={setGuideStepIndex}
                    autoRotate={guide3dActive || tab === 'approved_for_packing'}
                    onOpenDetail={() => setGuideDetailOpen(true)}
                  />
                </Suspense>
              ) : null}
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
                onClick={() => setReconfigureOpen(true)}
                variant="secondary"
                size="lg"
                icon={<SlidersHorizontal />}
                title={vi ? 'Đổi thùng, chuyển món sang kiện khác, thêm hoặc bớt kiện' : 'Change boxes, move items between parcels, add or remove parcels'}
                className="shrink-0 whitespace-nowrap"
              >
                {vi ? 'Cấu hình lại' : 'Reconfigure'}
              </Button>
              <Button
                size="lg"
                className="min-w-0 flex-1 whitespace-nowrap font-semibold"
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
                {vi ? 'Bắt đầu đóng gói' : 'Start packing'}
              </Button>
            </div>
          ) : null}
        </section>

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
                  <Suspense fallback={<LoadingSkeleton label={vi ? 'Đang tải 3D…' : 'Loading 3D…'} rows={2} />}>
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
                  </Suspense>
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
                          onPrintSlip={canPrintSlip(parcel) ? () => void onPrintSlip(parcel.parcelNo) : undefined}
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
                {vi ? 'Bắt đầu đóng gói' : 'Start packing'}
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
                  onChange={(next) => {
                    setParcelNo(Number(next))
                    setBoxCode(plan?.parcels.find((parcel) => parcel.parcelNo === Number(next))?.box.code ?? '')
                  }}
                  options={(plan?.parcels ?? []).map((parcel) => ({ value: String(parcel.parcelNo), label: `#${String(parcel.parcelNo)} ${parcel.box.code}` }))}
                />
          <Select searchable
                  label={adjustMailer ? (vi ? 'Túi trong danh mục' : 'Catalog mailer') : vi ? 'Thùng trong danh mục' : 'Catalog box'}
                  placeholder={adjustMailer ? (vi ? 'Chọn túi' : 'Choose a mailer') : vi ? 'Chọn thùng' : 'Choose a box'}
                  value={boxCode}
                  onChange={setBoxCode}
                  hint={boxSpecLine(adjustChoices.find((row) => row.code === boxCode), vi)}
                  options={adjustChoices.map((row) => boxSelectOption(row, vi))}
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

      {moveOpen && plan ? (
        <MoveItemDialog
          vi={vi}
          plan={plan}
          initialParcelNo={parcelNo}
          busy={actionBusy}
          onClose={() => setMoveOpen(false)}
          onSubmit={(input) => void submitMove(input)}
        />
      ) : null}

      <Modal
        open={reconfigureOpen && plan != null && group != null}
        onClose={() => setReconfigureOpen(false)}
        size="xl"
        dirty
        title={vi ? 'Cấu hình lại kế hoạch' : 'Reconfigure the plan'}
        description={
          vi
            ? 'Không đồng ý kế hoạch thì sửa ngay tại đây. Hình 3D và các bước đặt món sẽ theo đúng cấu hình bạn lưu.'
            : 'Disagree with the plan? Fix it here. The 3D view and placement steps follow what you save.'
        }
        closeLabel={vi ? 'Đóng' : 'Close'}
      >
        {plan && group ? (
          <div className="space-y-4">
            <ReconfigureForm
              key={`${plan.id}-${String(plan.version)}`}
              groupId={group.id}
              plan={plan}
              vi={vi}
              onSaved={(next, learned) => {
                setPlan((current) => retainProfileStale(current, next))
                setReconfigureOpen(false)
                setGuide3dActive(false)
                showSuccess(
                  vi ? 'Đã lưu cấu hình' : 'Configuration saved',
                  `${vi ? 'Kế hoạch đã theo cấu hình mới. Bạn bấm «Bắt đầu đóng gói» được ngay.' : 'The plan follows the new configuration. You can start packing now.'} ${learnedMessage(learned, vi)}`.trim(),
                )
                void refreshAfterAction()
              }}
            />
            <details className="border-t border-line pt-3">
              <summary className="cursor-pointer text-sm font-medium text-ink-muted hover:text-ink">
                {vi ? 'Hàng hỏng hoặc lấy nhầm? Trả về lấy hàng' : 'Damaged or wrong item? Send back to picking'}
              </summary>
              <div className="mt-3">
                <BackToPickingForm
                  groupId={group.id}
                  plan={plan}
                  vi={vi}
                  onDone={(next) => {
                    setPlan((current) => retainProfileStale(current, next))
                    setReconfigureOpen(false)
                    setGuide3dActive(false)
                    showToast(vi ? 'Đã trả về lấy hàng. Kho quét bù số món đã khai.' : 'Sent back to picking.')
                    void refreshAfterAction()
                  }}
                />
              </div>
            </details>
          </div>
        ) : null}
      </Modal>

      <PackResultDialog
        // Nhóm mới → trạng thái "đã in tem" làm lại từ đầu.
        key={packResult?.groupId ?? 'none'}
        result={packResult}
        vi={vi}
        onClose={() => setPackResult(null)}
        onPackNext={() => {
          setPackResult(null)
          setTab('approved_for_packing')
        }}
      />

      {outcome ? (
        <ResultDialog
          tone={outcome.tone}
          title={outcome.title}
          message={outcome.message}
          closeLabel={vi ? 'Đóng' : 'Close'}
          retryLabel={vi ? 'Thử lại' : 'Try again'}
          okLabel={vi ? 'Đã rõ' : 'Got it'}
          onClose={() => setOutcome(null)}
          {...(outcome.retry ? { onRetry: outcome.retry } : {})}
        />
      ) : null}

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
          setBoxConfirm(null)
          void submitAdjust()
        }}
      />

    </div>
  )
}
