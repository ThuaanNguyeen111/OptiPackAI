import { StatusBadge } from '../components/ui/StatusBadge'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  MapPin,
  PackageX,
  Minus,
  PackageOpen,
  Play,
  Plus,
  Printer,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  Warehouse,
  Zap,
} from 'lucide-react'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PhoneScanLink } from '../components/proof/PhoneScanLink'
import { WarehouseReturnsPanel } from '../components/warehouse/WarehouseReturnsPanel'
import { useAuth } from '../context/use-auth'
import { canAccessPath } from '../lib/rbac'
import { canClaimUnassignedPick, canReassignPicker } from '../lib/warehouse-assign-access'
import { UserRole } from '../types/auth'
import {
  PICK_LIVE_MS,
  PICKED_HOLD_MS,
  applyServerBins,
  applyServerPicked,
  pickListRowClass,
  pickProgressLabel,
  type ServerBinKeys,
} from '../lib/pick-list-display'
import { ReportDamagedDialog, type DamagedCandidate, type DamagedSubmit } from '../components/warehouse/ReportDamagedDialog'
import { listReturns } from '../api/returns.api'
import { listShipments } from '../api/shipments.api'
import { getOrderGroupTimeline } from '../api/history.api'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Radio } from '../components/ui/Choice'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { CountInput, Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import { LoadingSkeleton } from '../components/ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { useToast } from '../components/ui/toast-context'
import { usePortal } from '../context/use-portal'
import {
  assignOrderGroup,
  completeOrderGroupPick,
  getOrderGroupById,
  getOrderGroupPickingList,
  listOrderGroups,
  listWarehouseStaffQueue,
  pickOrderGroupItem,
  reportDamagedOrderGroupItem,
  resumeMissingOrderGroup,
  startPickingOrderGroup,
  returnOrderGroup,
  searchOrderGroupStaff,
  type StaffSearchItem,
} from '../api/order-groups.api'
import {
  getWarehousePickingList,
  listWarehouses,
  openWarehouseDocument,
  pickingListDocumentPath,
  readStoredWarehouseId,
  writeStoredWarehouseId,
} from '../api/warehouse.api'
import { fetchMyProfile } from '../api/users.api'
import { ApiError, formatApiError, getApiErrorCode } from '../lib/api'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/DropdownMenu'
import { cn } from '../lib/cn'
import { recipientBorderClass, recipientChipClass } from '../lib/recipient-color'
import {
  GROUP_FULFILLMENT_STATUS_LABELS,
  hasPackableOrders,
  isFullyInactiveGroup,
  isPartiallyCanceledGroup,
  isWarehousePickableStatus,
  WAREHOUSE_HANDOFF_STATUSES,
  type OrderGroup,
  type PackableItem,
  type ScanMethod,
} from '../types/order-groups'
import type { WarehousePickingListItem, WarehouseRecord } from '../types/warehouse-admin'
import { formatDateTime, formatLotReceived } from '../utils/format'
import { placedOnTray, unplacedOnTrays } from './warehouse-tray-count'
import { displayRef } from '../utils/displayRef'
import { formatDimsCm, formatKg } from '../utils/units'
import { newClientEventId } from '../utils/client-event-id'
import { createPickEventIds, matchPickScan, pickScanLabel } from '../utils/pick-scan'
import { applyPickToLine, binStockChanges, extraStockWhenShort, formatPickPlan, partialPickMessage, type MovedToBin, type PickPlanLine } from '../utils/pick-plan'
import { setVisibleInterval } from '../utils/visible-interval'
import { listenGroupEvents } from '../lib/group-events'
import { platformName } from '../lib/platforms'
import { code39Bars } from '../lib/code39'
import type { HandoffBoard } from '../api/photo-handoff.api'
import {
  formatExpressWaitRemaining,
  isWaitingExpressCustomer,
  lineCompleteEnough,
} from '../lib/express-shortage'
import { useDeadlineTick } from '../hooks/useDeadlineTick'

type QueueTab =
  | 'to_pick'
  | 'review'
  | 'picked'
  | 'packed'
  | 'shipped'
  | 'returns'
  | 'canceled'

type PickLine = {
  /** `${group_id}|${sku}` — duy nhất cả khi lấy chung nhiều nhóm. */
  key: string
  group_id: string
  sku: string
  quantity: number
  length_cm: number
  width_cm: number
  height_cm: number
  weight_kg: number
  is_fragile: boolean
  zone_code: string
  bin_code: string
  bin_location_id: string | null
  master_sku: string | null
  other_bins: WarehousePickingListItem['other_bins']
  oldest_lot: WarehousePickingListItem['oldest_lot']
  order_allocations: WarehousePickingListItem['order_allocations']
  /** 21/12/2026 — số còn phải lấy chia theo ô (khu lấy hàng trước, rồi dự trữ). */
  pick_plan: WarehousePickingListItem['pick_plan']
  pick_plan_shortfall: number
  /** 23/12/2026 — ô đã lấy: tồn trước / sau. */
  picked_bins: WarehousePickingListItem['picked_bins']
  qtyPicked: number
  remainingStock: number | null
  /** AOFP-563 — khách đã đồng ý thiếu; Hoàn tất được khi qtyPicked >= quantity − số này. */
  short_allowed_quantity: number
}

type PickProgress = Record<
  string,
  { qtyPicked: number; remainingStock: number | null }
>

const PICK_PROGRESS_PREFIX = 'optipack.pickProgress.'
const UNASSIGNED_BIN = 'CHƯA GÁN VỊ TRÍ'

/** True when bin_code is a real shelf location (not empty / unassigned placeholder). */
function isBinAssigned(binCode: string): boolean {
  const code = binCode.trim()
  if (!code) return false
  const normalized = code.toLocaleLowerCase('vi')
  if (normalized.includes('chưa gán') || normalized.includes('chua gan')) return false
  return true
}

function formatLocationLabel(binCode: string, zoneCode: string): string {
  const bin = isBinAssigned(binCode) ? binCode.trim() : UNASSIGNED_BIN
  if (zoneCode.trim()) return `${bin} · ${zoneCode.trim()}`
  return bin
}

/** 23/12/2026 — tồn ô trước / sau khi lấy; ô không đủ cho đơn mới hiện thêm số còn trong Khu lưu trữ. */
function BinStockLines({ line, vi, className }: { line: PickPlanLine; vi: boolean; className?: string }) {
  const changes = binStockChanges(line)
  const extra = extraStockWhenShort(line)
  if (changes.length === 0 && !extra) return null
  return (
    <div className={cn('space-y-0.5 text-xs text-ink', className)}>
      {changes.map((row) => (
        <p key={row.key} className="tabular-nums">
          {changes.length > 1 ? <span className="text-ink-muted">{row.binCode} · </span> : null}
          {vi ? 'Tồn ô trước khi lấy: ' : 'Bin stock before: '}
          <span className="font-semibold">{row.before}</span>
          {vi ? ' · sau khi lấy: ' : ' · after: '}
          <span className="font-semibold">{row.after}</span>
        </p>
      ))}
      {extra ? (
        <p className="font-medium text-warning tabular-nums">
          {[
            vi ? 'Ô không đủ' : 'Not enough in this bin',
            extra.storage === null ? '' : vi ? `Khu lưu trữ còn ${String(extra.storage)}` : `Storage has ${String(extra.storage)}`,
            ...extra.others.map((bin) => (vi ? `ô ${bin.binCode} còn ${String(bin.quantity)}` : `bin ${bin.binCode} has ${String(bin.quantity)}`)),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      ) : null}
    </div>
  )
}

function LocationBadge({
  binCode,
  zoneCode,
}: {
  binCode: string
  zoneCode: string
}) {
  const assigned = isBinAssigned(binCode)
  const label = formatLocationLabel(binCode, zoneCode)
  if (assigned) {
  return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-success/40 bg-success-soft px-3 py-1 text-sm font-semibold text-success">
        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {label}
        </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning">
      <MapPin className="h-3 w-3 shrink-0" aria-hidden />
      {label}
    </span>
  )
}

const QUEUE_TABS: Array<{ id: QueueTab; labelVi: string; labelEn: string }> = [
  { id: 'to_pick', labelVi: 'Cần lấy', labelEn: 'To pick' },
  { id: 'review', labelVi: 'Thiếu hàng', labelEn: 'Missing' },
  { id: 'picked', labelVi: 'Đã lấy — giao gói', labelEn: 'Picked — to pack' },
  { id: 'packed', labelVi: 'Đã đóng', labelEn: 'Packed' },
  { id: 'shipped', labelVi: 'Đã giao vận', labelEn: 'Shipped' },
  { id: 'returns', labelVi: 'Hoàn hàng', labelEn: 'Returns' },
  { id: 'canceled', labelVi: 'Đã hủy', labelEn: 'Canceled' },
]

function isHandoffStatus(status: string): boolean {
  return (WAREHOUSE_HANDOFF_STATUSES as readonly string[]).includes(status)
}

function matchesTab(row: OrderGroup, tab: QueueTab): boolean {
  const status = row.fulfillmentStatus
  if (tab === 'canceled') {
    return (
      (isWarehousePickableStatus(status) ||
        status === 'pending_approval' ||
        status === 'approved_for_packing') &&
      isFullyInactiveGroup(row)
    )
  }
  if (tab === 'to_pick') {
    return isWarehousePickableStatus(status) && hasPackableOrders(row)
  }
  if (tab === 'review') return status === 'partial_needs_review'
  if (tab === 'picked') {
    return status === 'picked' || (isHandoffStatus(status) && hasPackableOrders(row))
  }
  if (tab === 'packed') return status === 'packed'
  if (tab === 'shipped') return status === 'shipped' || status === 'delivered'
  return false
}

function statusLabel(status: string, vi: boolean): string {
  const known = GROUP_FULFILLMENT_STATUS_LABELS[status]
  if (!known) return status
  return vi ? known.vi : known.en
}

type ExpressClock = { label: string; tone: 'ok' | 'soon' | 'late' }

function formatRemain(ms: number, vi: boolean): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  if (minutes < 60) return vi ? `${minutes} phút` : `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (rest === 0) return vi ? `${hours} giờ` : `${hours}h`
  return vi ? `${hours} giờ ${rest} phút` : `${hours}h ${rest}m`
}

/** Đơn hỏa tốc: đếm tới hạn đóng gói. Còn ≤ 15 phút thì vàng, quá hạn thì đỏ. */
function packDeadlineClock(
  group: OrderGroup | null | undefined,
  nowMs: number,
  vi: boolean,
): ExpressClock | null {
  if (!group || group.orderPriority !== 'express' || !group.packagingDeadline) return null
  if (group.fulfillmentStatus === 'canceled') return null
  const remainMs = new Date(group.packagingDeadline).getTime() - nowMs
  if (!Number.isFinite(remainMs)) return null
  const late = remainMs <= 0
  const soon = !late && remainMs <= 15 * 60 * 1000
  const amount = formatRemain(Math.abs(remainMs), vi)
  const label = late
    ? vi
      ? `Quá hạn đóng ${amount}`
      : `${amount} past pack deadline`
    : vi
      ? `Còn ${amount} để đóng`
      : `${amount} left to pack`
  return { label, tone: late ? 'late' : soon ? 'soon' : 'ok' }
}

function expressClockClass(tone: ExpressClock['tone']): string {
  if (tone === 'late') return 'border-danger/40 bg-danger-soft text-danger'
  if (tone === 'soon') return 'border-warning/40 bg-warning-soft text-warning'
  return 'border-warning/40 bg-warning-soft text-warning'
}

function readProgress(groupId: string): PickProgress {
  try {
    const raw = sessionStorage.getItem(PICK_PROGRESS_PREFIX + groupId)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {}
    }
    const out: PickProgress = {}
    for (const [sku, value] of Object.entries(parsed)) {
      if (typeof value !== 'object' || value === null) continue
      const row = value as { qtyPicked?: unknown; remainingStock?: unknown }
      const qtyPicked =
        typeof row.qtyPicked === 'number' && Number.isFinite(row.qtyPicked)
          ? row.qtyPicked
          : 0
      const remainingStock =
        typeof row.remainingStock === 'number' && Number.isFinite(row.remainingStock)
          ? row.remainingStock
          : null
      out[sku] = { qtyPicked, remainingStock }
    }
    return out
  } catch {
    return {}
  }
}

function writeProgress(groupId: string, progress: PickProgress): void {
  try {
    sessionStorage.setItem(PICK_PROGRESS_PREFIX + groupId, JSON.stringify(progress))
  } catch {
    // ignore
  }
}

function persistLinesProgress(nextLines: PickLine[]): void {
  const byGroup = new Map<string, PickProgress>()
  for (const line of nextLines) {
    let progress = byGroup.get(line.group_id)
    if (!progress) {
      progress = {}
      byGroup.set(line.group_id, progress)
    }
    if (line.qtyPicked > 0 || line.remainingStock != null) {
      progress[line.sku] = {
        qtyPicked: line.qtyPicked,
        remainingStock: line.remainingStock,
      }
    }
  }
  for (const [groupId, progress] of byGroup) {
    writeProgress(groupId, progress)
  }
}

function clearProgress(groupId: string): void {
  try {
    sessionStorage.removeItem(PICK_PROGRESS_PREFIX + groupId)
    sessionStorage.removeItem(TRAY_STORAGE_PREFIX + groupId)
  } catch {
    // ignore
  }
}

function mergeLines(
  items: Array<PackableItem | WarehousePickingListItem>,
  progressFor: (groupId: string) => PickProgress,
  fallbackGroupId: string,
): PickLine[] {
  const cache = new Map<string, PickProgress>()
  return items.map((item) => {
    const enriched = item as WarehousePickingListItem
    const groupId =
      typeof enriched.order_group_id === 'string' && enriched.order_group_id
        ? enriched.order_group_id
        : fallbackGroupId
    let progress = cache.get(groupId)
    if (!progress) {
      progress = progressFor(groupId)
      cache.set(groupId, progress)
    }
    const saved = progress[item.sku]
    return {
      key: `${groupId}|${item.sku}`,
      group_id: groupId,
      sku: item.sku,
      quantity: item.quantity,
      length_cm: item.length_cm,
      width_cm: item.width_cm,
      height_cm: item.height_cm,
      weight_kg: item.weight_kg,
      is_fragile: item.is_fragile,
      zone_code: typeof enriched.zone_code === 'string' ? enriched.zone_code : '',
      bin_code: typeof enriched.bin_code === 'string' ? enriched.bin_code : '',
      bin_location_id:
        typeof enriched.bin_location_id === 'string' ? enriched.bin_location_id : null,
      master_sku: typeof enriched.master_sku === 'string' ? enriched.master_sku : null,
      other_bins: Array.isArray(enriched.other_bins) ? enriched.other_bins : [],
      oldest_lot: enriched.oldest_lot ?? null,
      order_allocations: Array.isArray(enriched.order_allocations)
        ? enriched.order_allocations
        : [],
      pick_plan: Array.isArray(enriched.pick_plan) ? enriched.pick_plan : [],
      pick_plan_shortfall:
        typeof enriched.pick_plan_shortfall === 'number' ? enriched.pick_plan_shortfall : 0,
      picked_bins: Array.isArray(enriched.picked_bins) ? enriched.picked_bins : [],
      // AOFP-327 — tiến độ theo server (đổi máy / tab mới / sau «Lấy lại» vẫn đúng); sessionStorage chỉ là đường lùi BE cũ.
      qtyPicked: typeof item.picked_quantity === 'number' ? item.picked_quantity : (saved?.qtyPicked ?? 0),
      remainingStock: saved?.remainingStock ?? null,
      short_allowed_quantity:
        typeof enriched.short_allowed_quantity === 'number' && enriched.short_allowed_quantity > 0
          ? enriched.short_allowed_quantity
          : typeof (item as PackableItem).short_allowed_quantity === 'number' &&
              (item as PackableItem).short_allowed_quantity! > 0
            ? (item as PackableItem).short_allowed_quantity!
            : 0,
    }
  })
}

const INACTIVE_ORDER_STATUSES = new Set([
  'canceled',
  'failed',
  'lost',
  'lost_by_3pl',
  'damaged_by_3pl',
  'failed_delivery',
  'shipped_back_failed',
  'package_scrapped',
])

type PickTray = {
  /** `${groupId}|${orderId}` */
  key: string
  groupId: string
  groupCode: string | null
  orderId: string
  label: string
  recipientName: string
}

/** Khay theo đơn: A, B, C… — mỗi đơn còn hiệu lực một khay. */
function buildTrays(groups: OrderGroup[], lines: PickLine[]): PickTray[] {
  const trays: PickTray[] = []
  const seen = new Set<string>()
  const groupCodes = new Map(groups.map((group) => [group.id, group.groupCode ?? null]))
  const push = (groupId: string, orderId: string, name: string) => {
    const key = `${groupId}|${orderId}`
    if (seen.has(key)) return
    seen.add(key)
    trays.push({ key, groupId, groupCode: groupCodes.get(groupId) ?? null, orderId, label: '', recipientName: name })
  }
  for (const group of groups) {
    for (const order of group.orders ?? []) {
      if (INACTIVE_ORDER_STATUSES.has(order.status)) continue
      push(group.id, order.id, order.recipientName ?? '')
    }
  }
  for (const line of lines) {
    for (const row of line.order_allocations ?? []) {
      push(line.group_id, row.order_id, row.recipient_name)
    }
  }
  return trays.map((tray, index) => ({
    ...tray,
    label: index < 26 ? String.fromCharCode(65 + index) : `K${index + 1}`,
  }))
}

function trayCountKey(line: PickLine, orderId: string): string {
  return `${line.group_id}|${line.sku}|${orderId}`
}

/** Khay thiếu nhiều nhất (tham lam) để điền sẵn khi một SKU chia nhiều đơn. */
function suggestTray(
  line: PickLine,
  counts: Record<string, number>,
): string | null {
  let best: string | null = null
  let bestMissing = 0
  for (const row of line.order_allocations ?? []) {
    const missing = row.quantity - (counts[trayCountKey(line, row.order_id)] ?? 0)
    if (missing > bestMissing) {
      bestMissing = missing
      best = row.order_id
    }
  }
  return best
}

/**
 * Chia `qty` cái vừa quét cho các khay: khay ưu tiên trước, rồi khay còn thiếu nhiều nhất;
 * mỗi khay không nhận quá số đơn đó đặt. Phần còn dư (khi khay đã đủ) bị bỏ.
 */
function distributeToTrays(
  line: PickLine,
  counts: Record<string, number>,
  qty: number,
  preferOrderId?: string | null,
): Record<string, number> {
  const rows = line.order_allocations ?? []
  const missing = new Map(rows.map((row) => [row.order_id, Math.max(0, row.quantity - (counts[trayCountKey(line, row.order_id)] ?? 0))]))
  const order = [...rows]
    .sort((a, b) => (missing.get(b.order_id) ?? 0) - (missing.get(a.order_id) ?? 0))
    .map((row) => row.order_id)
  if (preferOrderId) order.unshift(preferOrderId)
  const out: Record<string, number> = {}
  let left = qty
  for (const orderId of order) {
    if (left <= 0) break
    const room = (missing.get(orderId) ?? 0) - (out[orderId] ?? 0)
    if (room <= 0) continue
    const put = Math.min(room, left)
    out[orderId] = (out[orderId] ?? 0) + put
    left -= put
  }
  return out
}

const TRAY_STORAGE_PREFIX = 'optipack-trays:'

function readTrayCounts(groupId: string, version: number): Record<string, number> {
  try {
    const raw = sessionStorage.getItem(TRAY_STORAGE_PREFIX + groupId)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as { version?: unknown; counts?: unknown }
    if (parsed.version !== version || !parsed.counts || typeof parsed.counts !== 'object') return {}
    const out: Record<string, number> = {}
    for (const [key, value] of Object.entries(parsed.counts as Record<string, unknown>)) {
      if (typeof value === 'number' && value > 0) out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

function writeTrayCounts(groupId: string, version: number, counts: Record<string, number>): void {
  try {
    if (Object.keys(counts).length === 0) sessionStorage.removeItem(TRAY_STORAGE_PREFIX + groupId)
    else sessionStorage.setItem(TRAY_STORAGE_PREFIX + groupId, JSON.stringify({ version, counts }))
  } catch {
    // ignore
  }
}

function trayNeeded(tray: PickTray, nextLines: PickLine[]): number {
  let total = 0
  for (const line of nextLines) {
    if (line.group_id !== tray.groupId) continue
    for (const row of line.order_allocations ?? []) {
      if (row.order_id === tray.orderId) total += row.quantity
    }
  }
  return total
}

function trayPlaced(
  tray: PickTray,
  counts: Record<string, number>,
  nextLines: PickLine[],
): number {
  let total = 0
  for (const line of nextLines) {
    if (line.group_id !== tray.groupId) continue
    total += placedOnTray(
      line.order_allocations,
      tray.orderId,
      line.qtyPicked,
      counts[trayCountKey(line, tray.orderId)] ?? 0,
    )
  }
  return total
}

function AllocationChips({
  line,
  trays,
  counts,
  onOpen,
}: {
  line: PickLine
  trays: PickTray[]
  counts: Record<string, number>
  /** Bấm chip để chuyển số giữa các khay (chỉ sửa bộ đếm trên máy). */
  onOpen?: () => void
}) {
  const rows = line.order_allocations ?? []
  if (rows.length === 0) return null
  const unplaced = unplacedOnTrays(
    rows,
    line.qtyPicked,
    Object.fromEntries(rows.map((row) => [row.order_id, counts[trayCountKey(line, row.order_id)] ?? 0])),
  )
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {rows.map((row) => {
        const tray = trays.find(
          (item) => item.groupId === line.group_id && item.orderId === row.order_id,
        )
        const placed = placedOnTray(
          rows,
          row.order_id,
          line.qtyPicked,
          counts[trayCountKey(line, row.order_id)] ?? 0,
        )
        const done = placed >= row.quantity
        const chipClass = cn(
          'inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-semibold',
          recipientChipClass(row.recipient_name),
        )
        const content = (
          <>
            {done ? '✓ ' : ''}
            {tray?.label ?? '?'} ×{row.quantity}
          </>
        )
        return onOpen ? (
          // eslint-disable-next-line no-restricted-syntax -- chip khay là nhãn nhỏ nhuộm màu người nhận, Button chung (cao 36px) làm vỡ hàng chip
          <button
            key={row.order_id}
            type="button"
            title={`${row.recipient_name || '—'} — bấm để xếp / chuyển số giữa các khay`}
            onClick={onOpen}
            className={cn(chipClass, 'cursor-pointer hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus')}
          >
            {content}
          </button>
        ) : (
          <span key={row.order_id} title={row.recipient_name || '—'} className={chipClass}>
            {content}
          </span>
        )
      })}
      {unplaced > 0 && onOpen ? (
        <Button variant="secondary" size="sm" className="ml-1 h-6 px-2 text-xs text-warning" onClick={onOpen}>
          Chưa xếp khay: {unplaced} cái · Xếp
        </Button>
      ) : null}
    </div>
  )
}

/** AOFP-538 — mã nút «Hoàn tất lấy hàng» trên điện thoại (không phải mã hàng/kệ nào). */
const PHONE_COMPLETE_CODE = 'OPTIPACK:HOAN-TAT-LAY'

/**
 * 21/12/2026 — áp danh sách lấy hàng mới của máy chủ lên màn: số đã lấy + (danh sách theo kho) ô chính / kế hoạch theo ô.
 * Dùng cho lượt hỏi định kỳ / tin đẩy và cho quét điện thoại khi ô cũ đã hết (tải lại ô rồi ghi tiếp).
 */
function mergeServerPickList(
  lines: PickLine[],
  items: Array<PackableItem | WarehousePickingListItem>,
  fallbackGroupId: string,
  withBins: boolean,
): { lines: PickLine[]; bumped: { line: PickLine; count: number } | null; moved: { line: PickLine; fromBin: string }[] } {
  const server = new Map<string, number>()
  const serverBins = new Map<string, Pick<PickLine, ServerBinKeys>>()
  for (const item of items) {
    const w = item as WarehousePickingListItem
    const groupId = w.order_group_id || fallbackGroupId
    if (typeof item.picked_quantity === 'number') server.set(`${groupId}|${item.sku}`, item.picked_quantity)
    if (withBins && typeof w.bin_code === 'string' && Array.isArray(w.pick_plan)) {
      serverBins.set(`${groupId}|${item.sku}`, {
        bin_location_id: typeof w.bin_location_id === 'string' ? w.bin_location_id : null,
        bin_code: w.bin_code,
        zone_code: typeof w.zone_code === 'string' ? w.zone_code : '',
        other_bins: Array.isArray(w.other_bins) ? w.other_bins : [],
        oldest_lot: w.oldest_lot ?? null,
        pick_plan: w.pick_plan,
        pick_plan_shortfall: typeof w.pick_plan_shortfall === 'number' ? w.pick_plan_shortfall : 0,
        picked_bins: Array.isArray(w.picked_bins) ? w.picked_bins : [],
      })
    }
  }
  const { lines: pickedLines, bumped } = applyServerPicked(lines, server)
  const binned = applyServerBins(pickedLines, serverBins)
  const merged = binned.moved.length === 0
    ? binned.lines
    : binned.lines.map((line) => {
      if (!binned.moved.some((m) => m.line.key === line.key)) return line
      const first = line.pick_plan[0]
      return { ...line, remainingStock: first && first.bin_location_id === line.bin_location_id ? first.quantity_on_hand : null }
    })
  return { lines: merged, bumped, moved: binned.moved }
}

/** Kết quả một lần ghi lấy hàng (để báo đúng số về điện thoại). */
type PickOutcome =
  | { ok: true; taken: number; shortBy: number; emptiedBin: string; movedTo: MovedToBin | null; sku: string }
  | { ok: false; code: string | null }

function lineMatchesScan(line: PickLine, scanned: string): boolean {
  return matchPickScan(line, scanned) !== null
}

/** AOFP-538 — 3 px mỗi vạch hẹp cho camera điện thoại đọc từ màn hình không cần phóng to; mã dài thì 2 px để vừa khung. */
function moduleOf(units: number): number {
  return units * 3 <= 720 ? 3 : 2
}

/** AOFP-534 — Code39 thật: súng quét / camera điện thoại đọc được ngay trên màn hình. */
function BarcodeGraphic({ code }: { code: string }) {
  const encoded = code39Bars(code)
  const quiet = 10
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-line bg-white px-4 py-3">
      {encoded ? (
        <svg
          // Số px nguyên mỗi vạch, không kéo giãn: tỉ lệ rộng/hẹp giữ đúng thì súng quét và camera mới đọc được.
          className="h-24 max-w-full"
          style={{ width: (encoded.width + quiet * 2) * moduleOf(encoded.width + quiet * 2) }}
          viewBox={`0 0 ${String(encoded.width + quiet * 2)} 40`}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          role="img"
          aria-label={`Code39 ${code}`}
        >
          {encoded.bars.map((bar) => (
            <rect key={bar.x} x={bar.x + quiet} y={0} width={bar.w} height={40} className="fill-ink" />
          ))}
        </svg>
      ) : null}
      <p className="mt-1 font-mono text-sm font-semibold tracking-[0.18em] text-ink">
        {code.length > 0 ? code : '—'}
      </p>
    </div>
  )
}

function SkuThumb({ sku }: { sku: string }) {
  const letters = sku.slice(0, 2).toUpperCase() || '?'
  return (
    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-line bg-surface-alt font-mono text-sm font-bold text-ink-muted">
      {letters}
    </div>
  )
}

/** Nhóm chờ bắt đầu: hỏi lại chừng này một lần, phòng khi mất luồng tin đẩy. */
const START_POLL_MS = 5_000

function canPickItems(status: string): boolean {
  return status === 'picking'
}

function canCompletePick(status: string): boolean {
  return status === 'picking'
}

function canReturn(status: string): boolean {
  return status === 'shipped' || status === 'delivered'
}

function bePickGateMessage(vi: boolean): string {
  return vi
    ? 'Nhóm này chưa ở bước lấy hàng nên chưa hoàn tất được. Tải lại rồi thử lại.'
    : 'This group is not in picking yet, so it cannot be completed. Refresh and try again.'
}

/**
 * Kho của nhóm đơn nếu còn dùng được. Danh sách rỗng (chưa tải / không có quyền)
 * thì tin kho của nhóm; đã có danh sách thì kho phải nằm trong đó (chỉ gồm kho hoạt động).
 */
function usableWarehouseId(
  id: string | null | undefined,
  active: WarehouseRecord[],
): string {
  if (!id) return ''
  if (active.length === 0) return id
  return active.some((row) => row.id === id) ? id : ''
}

export function WarehousePage() {
  const { locale } = usePortal()
  const { session, features } = useAuth()
  const vi = locale === 'vi'
  const navigate = useNavigate()
  const canOpenPacking = Boolean(
    session && canAccessPath(session.role, '/app/packing', features),
  )
  /** Chỉ nhân viên kho mới lọc «Của tôi» — Admin xem hàng đợi chung, không phải việc đã nhận. */
  const showMineFilter = session?.role === UserRole.WAREHOUSE_STAFF
  const mayReassignPicker = canReassignPicker(session?.role)
  const mayClaimPick = canClaimUnassignedPick(session?.role)
  const [searchParams] = useSearchParams()
  const groupIdParam = searchParams.get('groupId') ?? ''

  const [meId, setMeId] = useState('')
  const [tab, setTab] = useState<QueueTab>(() =>
    searchParams.get('tab') === 'returns' ? 'returns' : 'to_pick',
  )
  const [groups, setGroups] = useState<OrderGroup[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([])
  const [warehouseId, setWarehouseId] = useState(() => readStoredWarehouseId())
  const [returnQueueCount, setReturnQueueCount] = useState(0)
  const [returnsRefresh, setReturnsRefresh] = useState(0)
  const [warehouseListBlocked, setWarehouseListBlocked] = useState(false)

  const [group, setGroup] = useState<OrderGroup | null>(null)
  const waitingExpress = isWaitingExpressCustomer(group?.customerConfirmation)
  const waitTick = useDeadlineTick(waitingExpress)
  const [lines, setLines] = useState<PickLine[]>([])
  // 21/12/2026 — bản mới nhất của `lines` cho các bước async liên tiếp (quét điện thoại: tải lại ô rồi ghi tiếp).
  const latestLines = useRef<PickLine[]>(lines)
  useEffect(() => {
    latestLines.current = lines
  }, [lines])
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [hasBinRoute, setHasBinRoute] = useState(false)

  const [activeSku, setActiveSku] = useState('')
  const [scanInput, setScanInput] = useState('')
  const [scanMethod, setScanMethod] = useState<ScanMethod>('barcode')
  const [currentQty, setCurrentQty] = useState(1)

  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  /** 21/12/2026 — ô không đủ số cần lấy: báo đã trừ hết ô và sang ô nào (vàng, không phải lỗi). */
  const [pickNotice, setPickNotice] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => setVisibleInterval(() => setNowMs(Date.now()), 30_000), [])

  const [damagedKey, setDamagedKey] = useState<string | null>(null)
  const [damagedError, setDamagedError] = useState<string | null>(null)

  const [completeOpen, setCompleteOpen] = useState(false)
  const [returnOpen, setReturnOpen] = useState(false)

  const [assignOpen, setAssignOpen] = useState(false)
  const [assignMode, setAssignMode] = useState<'auto' | 'manual'>('auto')
  const [staffQuery, setStaffQuery] = useState('')
  const [staffList, setStaffList] = useState<StaffSearchItem[]>([])
  const [staffLoading, setStaffLoading] = useState(false)
  const [selectedStaffId, setSelectedStaffId] = useState('')
  const [queueFilter, setQueueFilter] = useState<'all' | 'mine' | 'express'>('all')
  const activeQueueFilter =
    queueFilter === 'mine' && !showMineFilter ? 'all' : queueFilter
  const [groupPickerOpen, setGroupPickerOpen] = useState(false)
  const [groupSearch, setGroupSearch] = useState('')
  const groupPickerRef = useRef<HTMLDivElement>(null)
  // AOFP-327 — mã thao tác lấy hàng giữ nguyên tới khi ghi thành công.
  const pickEventIds = useRef(createPickEventIds(() => newClientEventId('pick'))).current

  const [activeKey, setActiveKey] = useState('')
  const [trayCounts, setTrayCounts] = useState<Record<string, number>>({})
  const [trayPickOpen, setTrayPickOpen] = useState(false)
  const [pendingTray, setPendingTray] = useState<{
    lineKey: string
    /** `scan`: chia số vừa quét cho các khay; `move`: sửa số đã xếp ở từng khay. */
    mode: 'scan' | 'move'
    qty: number
  } | null>(null)
  /** Số từng khay trong hộp chọn khay (orderId → số). */
  const [trayDraft, setTrayDraft] = useState<Record<string, number>>({})
  /** Nhóm đã nạp bộ đếm khay từ sessionStorage — chặn ghi đè trước khi nạp xong. */
  const trayLoadedFor = useRef('')
  /** Món vừa lấy: hiện dấu tích trên thẻ món một lúc rồi mới sang món kế. */
  const [justPicked, setJustPicked] = useState<{ key: string; sku: string; count: number; bin: string; then: string } | null>(null)
  const holdTimer = useRef<number | null>(null)
  /** Tăng mỗi lần ghi / tải lại: kết quả hỏi ngầm bắt đầu trước đó là cũ, bỏ. */
  const liveGen = useRef(0)
  useEffect(() => () => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
  }, [])

  const { toast } = useToast()
  const showToast = useCallback((message: string) => toast({ message }), [toast])

  const loadGroups = useCallback(async () => {
    setListLoading(true)
    setListError(null)
    try {
      const rows = await listWarehouseStaffQueue()
      setGroups(rows)
    } catch (err: unknown) {
      setListError(formatApiError(err))
      setGroups([])
    } finally {
      setListLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadGroups()
      void Promise.all([
        listReturns({ status: 'awaiting_receipt', limit: 100 }),
        listReturns({ status: 'received', limit: 100 }),
        listShipments({ status: 'returning_to_warehouse', limit: 50 }).catch(() => ({
          items: [] as { id: string }[],
          total: 0,
        })),
      ])
        .then(([receipt, received, inbound]) => {
          setReturnQueueCount(receipt.total + inbound.items.length + received.total)
        })
        .catch(() => setReturnQueueCount(0))
      void fetchMyProfile()
        .then((profile) => setMeId(profile.id))
        .catch(() => setMeId(''))
          void listWarehouses()
        .then((allRows) => {
          const rows = allRows.filter((row) => row.isActive)
          setWarehouses(rows)
          setWarehouseListBlocked(false)
          setWarehouseId((current) => {
            if (current && rows.some((row) => row.id === current)) return current
            const next = rows[0]?.id ?? ''
            writeStoredWarehouseId(next)
            return next
          })
        })
        .catch((err: unknown) => {
          if (err instanceof ApiError && err.status === 403) {
            setWarehouseListBlocked(true)
          }
        })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [loadGroups])

  const counts = useMemo(() => {
    const next = {
      to_pick: 0,
      review: 0,
      picked: 0,
      packed: 0,
      shipped: 0,
      returns: 0,
      canceled: 0,
    }
    for (const row of groups) {
      if (matchesTab(row, 'to_pick')) next.to_pick += 1
      else if (matchesTab(row, 'canceled')) next.canceled += 1
      else if (matchesTab(row, 'review')) next.review += 1
      else if (matchesTab(row, 'picked')) next.picked += 1
      else if (matchesTab(row, 'packed')) next.packed += 1
      else if (matchesTab(row, 'shipped')) next.shipped += 1
    }
    next.returns = returnQueueCount
    return next
  }, [groups, returnQueueCount])

  const tabGroups = useMemo(() => {
    return groups
      .filter((row) => matchesTab(row, tab))
      .filter((row) => {
        if (activeQueueFilter === 'mine') {
          return Boolean(meId && row.assignedStaffId === meId)
        }
        if (activeQueueFilter === 'express') return row.orderPriority === 'express'
        return true
      })
      .sort((a, b) => {
        if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1
        const aExpress = a.orderPriority === 'express' ? 1 : 0
        const bExpress = b.orderPriority === 'express' ? 1 : 0
        if (aExpress !== bExpress) return bExpress - aExpress
        const aMine = meId && a.assignedStaffId === meId ? 1 : 0
        const bMine = meId && b.assignedStaffId === meId ? 1 : 0
        if (aMine !== bMine) return bMine - aMine
        return 0
      })
  }, [groups, tab, meId, activeQueueFilter])

  const selectedId = useMemo(() => {
    if (groupIdParam && tabGroups.some((row) => row.id === groupIdParam)) {
      return groupIdParam
    }
    return tabGroups[0]?.id ?? ''
  }, [groupIdParam, tabGroups])

  const filteredTabGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase()
    if (!q) return tabGroups
    return tabGroups.filter((row) => {
      const hay = [
        row.id,
        row.groupCode ?? '',
        platformName(row.platform),
        row.platform,
        String(row.orderCount),
        String(row.activeOrderCount),
        String(row.canceledOrderCount),
        row.orderPriority,
        row.fulfillmentStatus,
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [tabGroups, groupSearch])

  const [remoteMatches, setRemoteMatches] = useState<{
    q: string
    rows: OrderGroup[]
  }>({ q: '', rows: [] })

  const searchText = groupSearch.trim()

  useEffect(() => {
    if (searchText.length < 4) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      listOrderGroups({ q: searchText }, { signal: controller.signal })
        .then((rows) => setRemoteMatches({ q: searchText, rows }))
        .catch(() => {
          if (!controller.signal.aborted) {
            setRemoteMatches({ q: searchText, rows: [] })
          }
        })
    }, 350)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [searchText])

  const searchingElsewhere =
    searchText.length >= 4 && remoteMatches.q !== searchText

  /** Kết quả BE không nằm trong danh sách đang lọc, và có tab để mở. */
  const elsewhereGroups = useMemo(() => {
    if (searchText.length < 4 || remoteMatches.q !== searchText) return []
    const shown = new Set(filteredTabGroups.map((row) => row.id))
    return remoteMatches.rows.filter(
      (row) =>
        !shown.has(row.id) &&
        QUEUE_TABS.some((item) => matchesTab(row, item.id)),
    )
  }, [searchText, remoteMatches, filteredTabGroups])

  const openGroupElsewhere = (row: OrderGroup): void => {
    const target = QUEUE_TABS.find((item) => matchesTab(row, item.id))
    if (!target) return
    setGroups((prev) =>
      prev.some((item) => item.id === row.id) ? prev : [row, ...prev],
    )
    setQueueFilter('all')
    setTab(target.id)
    setGroupPickerOpen(false)
    setGroupSearch('')
    navigate(`/app/warehouse?groupId=${row.id}`)
  }

  const selectedGroupLabel = useMemo(() => {
    const row = tabGroups.find((g) => g.id === selectedId)
    if (!row) {
      return vi ? 'Chọn nhóm đơn…' : 'Select order group…'
    }
    const cancelHint = isPartiallyCanceledGroup(row)
      ? vi
        ? ' · một phần hủy'
        : ' · partial cancel'
      : isFullyInactiveGroup(row)
        ? vi
          ? ' · đã hủy'
          : ' · canceled'
        : ''
    return `${row.stockShortage ? '⚠ ' : ''}${row.orderPriority === 'express' ? '⚡ ' : ''}${
      meId && row.assignedStaffId === meId ? '● ' : ''
    }${displayRef(row.groupCode)} · ${platformName(row.platform)}${
      row.activeOrderCount !== row.orderCount
        ? ` · ${row.activeOrderCount}/${row.orderCount} ${vi ? 'đơn còn' : 'active'}`
        : ''
    }${cancelHint}`
  }, [tabGroups, selectedId, meId, vi])

  useEffect(() => {
    if (!groupPickerOpen) return
    function onPointerDown(event: MouseEvent): void {
      if (!groupPickerRef.current?.contains(event.target as Node)) {
        setGroupPickerOpen(false)
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') setGroupPickerOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [groupPickerOpen])

  // Đổi tab hoặc bộ lọc thì đóng ô chọn nhóm và xoá từ khoá.
  const queueViewKey = `${tab}|${activeQueueFilter}`
  const [seenQueueView, setSeenQueueView] = useState(queueViewKey)
  if (seenQueueView !== queueViewKey) {
    setSeenQueueView(queueViewKey)
    setGroupSearch('')
    setGroupPickerOpen(false)
  }

  useEffect(() => {
    if (listLoading) return
    if (!groupIdParam) return
    const found = groups.find((row) => row.id === groupIdParam)
    if (!found) return
    const nextTab = QUEUE_TABS.find((item) => matchesTab(found, item.id))
    if (nextTab && nextTab.id !== tab) {
      const id = window.setTimeout(() => setTab(nextTab.id), 0)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [listLoading, groupIdParam, groups, tab])

  const loadDetail = useCallback(
    async (id: string, currentWarehouseId: string) => {
      liveGen.current += 1
      if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
      holdTimer.current = null
      setJustPicked(null)
      setDetailLoading(true)
      setDetailError(null)
      setActionError(null)
      try {
        const latest = await getOrderGroupById(id)
        setGroup(latest)
        setGroups((prev) =>
          prev.map((row) => (row.id === latest.id ? latest : row)),
        )
        trayLoadedFor.current = latest.id
        setTrayCounts(readTrayCounts(latest.id, latest.version))
        const progressFor = (groupId: string): PickProgress => readProgress(groupId)
        // Kho của nhóm đã tắt (không còn trong danh sách) thì giữ kho người dùng chọn;
        // BE chuyển nhóm sang kho đó ở lần quét đầu nếu lượt này chưa quét món nào.
        const homeWarehouseId = usableWarehouseId(latest.warehouseId, warehouses)
        const pickWarehouseId = homeWarehouseId || currentWarehouseId
        if (homeWarehouseId && homeWarehouseId !== currentWarehouseId) {
          setWarehouseId(homeWarehouseId)
          writeStoredWarehouseId(homeWarehouseId)
        }
        if (pickWarehouseId) {
          try {
            const enriched = await getWarehousePickingList(pickWarehouseId, id)
            setLines(mergeLines(enriched, progressFor, latest.id))
            setHasBinRoute(true)
            return
          } catch (err: unknown) {
            // Không lùi về danh sách không có vị trí: mọi dòng sẽ hiện
            // "CHƯA GÁN VỊ TRÍ" và che mất lỗi thật (kho đã tắt, không có quyền...).
            setLines([])
            setHasBinRoute(false)
            setDetailError(formatApiError(err))
            return
          }
        }
        const packable = await getOrderGroupPickingList(id)
        setLines(mergeLines(packable, progressFor, id))
        setHasBinRoute(false)
      } catch (err: unknown) {
        setGroup(null)
        setLines([])
        setHasBinRoute(false)
        setDetailError(formatApiError(err))
      } finally {
        setDetailLoading(false)
      }
    },
    [warehouses],
  )

  useEffect(() => {
    if (!selectedId) {
      const clearId = window.setTimeout(() => {
        setGroup(null)
        setLines([])
        setActiveSku('')
        setActiveKey('')
        setTrayCounts({})
      }, 0)
      return () => window.clearTimeout(clearId)
    }
    const timer = window.setTimeout(() => {
      void loadDetail(selectedId, warehouseId)
    }, 80)
    return () => window.clearTimeout(timer)
  }, [selectedId, warehouseId, loadDetail])

  // Lượt đang lấy: hỏi lại số đã lấy để thấy món vừa quét ở app điện thoại.
  const livePicking = group?.id === selectedId && canPickItems(group.fulfillmentStatus) && lines.length > 0
  const liveTick = useRef<() => void>(() => {})
  liveTick.current = () => {
    if (!livePicking || busy || detailLoading || !selectedId) return
    const asked = liveGen.current
    const request = hasBinRoute && warehouseId
      ? getWarehousePickingList(warehouseId, selectedId)
      : getOrderGroupPickingList(selectedId)
    void request.then((items: Array<PackableItem | WarehousePickingListItem>) => {
      if (asked !== liveGen.current) return
      // 21/12/2026 — ô chính + kế hoạch theo ô của máy chủ (chỉ danh sách theo kho mới có): quét ở app làm ô kệ hết
      // hàng thì máy chủ đã chuyển sang ô kế / khu dự trữ — web phải theo, không chỉ cập nhật số đã lấy.
      const { lines: nextLines, bumped, moved } = mergeServerPickList(lines, items, selectedId, hasBinRoute)
      if (nextLines === lines) return
      setLines(nextLines)
      persistLinesProgress(nextLines)
      if (bumped && bumped.line.key === activeLine?.key) {
        celebrate(bumped.line, bumped.count, bumped.line.bin_code, nextLines, true)
      }
      const movedActive = moved.find((m) => m.line.key === activeLine?.key)
      if (movedActive) {
        const reserve = movedActive.line.pick_plan[0]?.zone_type === 'reserve'
        showToast(
          vi
            ? `Ô ${movedActive.fromBin} đã hết hàng — lấy tiếp ở ô ${movedActive.line.bin_code}${reserve ? ' (khu dự trữ)' : ''}.`
            : `Bin ${movedActive.fromBin} is empty — continue at bin ${movedActive.line.bin_code}${reserve ? ' (reserve zone)' : ''}.`,
        )
      }
    }, () => {})
  }
  useEffect(() => {
    if (!livePicking) return
    return setVisibleInterval(() => liveTick.current(), PICK_LIVE_MS)
  }, [livePicking])

  // Máy chủ báo nhóm vừa đổi (quét / hoàn tất trên app hay máy khác): cập nhật ngay, không chờ lượt hỏi.
  const queueRefresh = useRef<number | null>(null)
  const onGroupEvent = useRef<(groupId: string) => void>(() => {})
  onGroupEvent.current = (groupId) => {
    // Hàng đợi (số ở các tab, nhóm hoàn tất chuyển tab): gom các tin sát nhau thành một lần hỏi.
    if (queueRefresh.current === null) {
      queueRefresh.current = window.setTimeout(() => {
        queueRefresh.current = null
        void listWarehouseStaffQueue().then(setGroups, () => {})
      }, 800)
    }
    if (groupId !== selectedId) return
    liveTick.current()
    refreshSelectedGroup.current(groupId)
  }
  /** Hỏi lại nhóm đang mở; đổi phiên bản thì cập nhật màn (máy khác vừa bắt đầu / hoàn tất lấy hàng). */
  const refreshSelectedGroup = useRef<(groupId: string) => void>(() => {})
  refreshSelectedGroup.current = (groupId) => {
    const before = group
    void getOrderGroupById(groupId).then(
      (latest) => {
        if (before?.id !== latest.id || before.version === latest.version) return
        setGroup((prev) => (prev?.id === latest.id ? latest : prev))
        setGroups((prev) => prev.map((row) => (row.id === latest.id ? latest : row)))
        if (!canPickItems(before.fulfillmentStatus) && canPickItems(latest.fulfillmentStatus)) {
          showToast(
            vi
              ? `Nhóm ${displayRef(latest.groupCode)} vừa được bắt đầu lấy hàng trên máy khác — quét được rồi.`
              : `Group ${displayRef(latest.groupCode)} was started on another device — you can scan now.`,
          )
        }
        if (canPickItems(before.fulfillmentStatus) && !canPickItems(latest.fulfillmentStatus)) {
          clearProgress(latest.id)
          showToast(
            vi
              ? `Nhóm ${displayRef(latest.groupCode)} vừa được cập nhật trên máy khác: ${latest.fulfillmentStatus === 'picked' ? 'đã lấy xong' : 'đổi trạng thái'}.`
              : `Group ${displayRef(latest.groupCode)} was updated on another device.`,
          )
        }
      },
      () => {},
    )
  }
  // Nhóm đang chờ «Bắt đầu lấy hàng»: tin đẩy là chính, nhưng rớt luồng (mạng, thay pod) thì vẫn tự thấy
  // máy khác bấm bắt đầu nhờ hỏi lại định kỳ (lượt đang lấy đã có liveTick riêng).
  const waitingStart = group?.id === selectedId && group.fulfillmentStatus === 'awaiting_packaging'
  useEffect(() => {
    if (!waitingStart || !selectedId) return
    return setVisibleInterval(() => refreshSelectedGroup.current(selectedId), START_POLL_MS)
  }, [waitingStart, selectedId])

  useEffect(() => {
    const stop = listenGroupEvents((groupId) => onGroupEvent.current(groupId))
    return () => {
      stop()
      if (queueRefresh.current !== null) window.clearTimeout(queueRefresh.current)
    }
  }, [])

  const activeLine = useMemo(() => {
    return (
      lines.find((line) => line.key === activeKey) ??
      lines.find((line) => line.sku === activeSku) ??
      lines[0] ??
      null
    )
  }, [lines, activeKey, activeSku])

  const skuKey = useMemo(() => lines.map((line) => line.key).join('|'), [lines])

  const pickGroups = useMemo(() => (group ? [group] : []), [group])

  // Món hỏng chưa có món thay, theo `${nhóm}|${sku}`: tính từ lịch sử nhóm, kể từ lần "lấy xong" gần nhất.
  type DamageEvent = { sku: string; quantity: number; at: number }
  type PickEvent = { groupId: string; sku: string; quantity: number; at: number }
  const [damageEvents, setDamageEvents] = useState<Record<string, DamageEvent[]>>({})
  const [pickEvents, setPickEvents] = useState<PickEvent[]>([])
  const [incidentTick, setIncidentTick] = useState(0)
  const pickGroupsKey = pickGroups.map((row) => `${row.id}:${String(row.version)}`).join(',')
  useEffect(() => {
    if (pickGroupsKey === '') return
    let cancelled = false
    void Promise.all(
      pickGroups.map(async (row) => [row.id, (await getOrderGroupTimeline(row.id).catch(() => null))?.items ?? []] as const),
    ).then((rows) => {
      if (cancelled) return
      const damages: Record<string, DamageEvent[]> = {}
      const picks: PickEvent[] = []
      for (const [groupId, items] of rows) {
        const sorted = [...items].sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime())
        let lastPicked = 0
        for (const item of sorted) {
          if (item.action === 'order_group.status_changed' && item.toStatus === 'picked') lastPicked = new Date(item.occurredAt).getTime()
        }
        for (const item of sorted) {
          const sku = item.skus[0]
          const at = new Date(item.occurredAt).getTime()
          if (!sku || at <= lastPicked) continue
          if (item.action === 'order_group.damage_reported') {
            ;(damages[groupId] ??= []).push({ sku, quantity: item.quantity ?? 1, at })
          } else if (item.action === 'stock.pick' || item.action === 'stock.pack_replace') {
            picks.push({ groupId, sku, quantity: Math.abs(item.quantity ?? 1), at })
          }
        }
      }
      setDamageEvents(damages)
      setPickEvents(picks)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chạy lại khi đổi nhóm, đổi phiên bản hoặc vừa báo/xử lý sự cố
  }, [pickGroupsKey, incidentTick])

  const trays = useMemo(() => buildTrays(pickGroups, lines), [pickGroups, lines])
  /** Hộp chọn khay: scan = chia đủ số vừa quét; move = tổng các khay không vượt số đã lấy. */
  const trayDraftValid = useMemo(() => {
    if (!pendingTray) return false
    const line = lines.find((row) => row.key === pendingTray.lineKey)
    const sum = (line?.order_allocations ?? []).reduce((acc, row) => acc + (trayDraft[row.order_id] ?? 0), 0)
    return pendingTray.mode === 'scan' ? sum === pendingTray.qty : sum <= pendingTray.qty
  }, [pendingTray, trayDraft, lines])

  // Lưu bộ đếm khay theo nhóm: tải lại trang không mất (sessionStorage, theo lượt lấy).
  useEffect(() => {
    if (!group || trayLoadedFor.current !== group.id) return
    writeTrayCounts(group.id, group.version, trayCounts)
  }, [trayCounts, group])
  const trayShortfalls = useMemo(
    () =>
      trays.filter((tray) => trayPlaced(tray, trayCounts, lines) < trayNeeded(tray, lines)),
    [trays, trayCounts, lines],
  )
  const namesDiffer = pickGroups.some((row) => row.recipientNamesDiffer)
  const activeGroup =
    pickGroups.find((row) => row.id === activeLine?.group_id) ?? group
  const completeTargets = pickGroups.filter((row) =>
    canCompletePick(row.fulfillmentStatus),
  )

  useEffect(() => {
    if (!skuKey) {
      const clearId = window.setTimeout(() => {
        setActiveSku('')
        setActiveKey('')
        setScanInput('')
        setCurrentQty(1)
      }, 0)
      return () => window.clearTimeout(clearId)
    }
    const preferred =
      lines.find((line) => line.qtyPicked < line.quantity) ?? lines[0]
    const remaining = preferred
      ? Math.max(1, preferred.quantity - preferred.qtyPicked)
      : 1
    const syncId = window.setTimeout(() => {
      setActiveSku(preferred?.sku ?? '')
      setActiveKey(preferred?.key ?? '')
      setScanInput('')
      setScanMethod('barcode')
      setCurrentQty(remaining)
    }, 0)
    return () => window.clearTimeout(syncId)
    // skuKey đổi = nhóm/SKU mới. Không phụ thuộc `lines` để tránh reset sau mỗi lần pick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, skuKey])

  const scanMatch = activeLine ? matchPickScan(activeLine, scanInput) : null
  const isVerified = scanMatch !== null
  const remainingForActive = activeLine
    ? Math.max(0, activeLine.quantity - activeLine.qtyPicked)
    : 0
  const canConfirmItem = Boolean(
    activeGroup &&
      canPickItems(activeGroup.fulfillmentStatus) &&
      warehouseId &&
      activeLine &&
      isVerified &&
      currentQty > 0 &&
      currentQty <= remainingForActive &&
      remainingForActive > 0 &&
      Boolean(activeLine.bin_location_id) &&
      !busy,
  )

  /** Món đã lấy đủ thì không báo hỏng; món còn phải lấy (kể cả đã quét một phần) báo được. */
  const damagedCandidates: DamagedCandidate[] = lines
    .filter((line) => {
      if (line.qtyPicked >= line.quantity) return false
      const rowStatus = pickGroups.find((row) => row.id === line.group_id)?.fulfillmentStatus ?? ''
      return isWarehousePickableStatus(rowStatus) || rowStatus === 'picked'
    })
    .map((line) => ({
      key: line.key,
      groupId: line.group_id,
      sku: line.sku,
      binCode: isBinAssigned(line.bin_code) ? line.bin_code : null,
      binLocationId: line.bin_location_id,
      ordered: line.quantity,
      picked: line.qtyPicked,
    }))

  function openDamaged(preferredKey?: string) {
    const hit = damagedCandidates.find((row) => row.key === preferredKey) ?? damagedCandidates[0]
    if (!hit) return
    setDamagedError(null)
    setDamagedKey(hit.key)
  }

  // AOFP-563 — dòng đủ khi đã lấy >= đặt − phần khách hỏa tốc đã đồng ý thiếu.
  const pickedCount = lines.filter((line) => lineCompleteEnough(line)).length
  const totalUnits = lines.reduce((sum, line) => sum + line.quantity, 0)
  const pickedUnits = lines.reduce((sum, line) => sum + line.qtyPicked, 0)
  const allScanned = lines.length > 0 && pickedCount === lines.length
  // AOFP-538 — lấy đủ (hoặc đủ theo short_allowed): thẻ «Hoàn tất lấy hàng»; điện thoại có nút hoàn tất.
  const pickDone = allScanned && completeTargets.length > 0 && !waitingExpress
  const unclaimedTarget = completeTargets.some((row) => !row.assignedStaffId)
  const completeBlocked =
    busy ||
    lines.length === 0 ||
    unclaimedTarget ||
    waitingExpress ||
    (completeTargets.some((row) => row.fulfillmentStatus === 'picking') && !allScanned)
  const trayLabels = trays.map((tray) => tray.label).join(', ')
  const doneHint = trayLabels
    ? `Đưa khay ${trayLabels} sang bàn đóng gói rồi bấm «Hoàn tất lấy hàng».`
    : 'Đưa hàng sang bàn đóng gói rồi bấm «Hoàn tất lấy hàng».'
  const assignedName = useMemo(() => {
    if (!group?.assignedStaffId) return vi ? 'Chưa phân công' : 'Unassigned'
    if (meId && group.assignedStaffId === meId) return vi ? 'Bạn' : 'You'
    const hit = staffList.find((row) => row.staffId === group.assignedStaffId)
    // 21/12/2026 — danh sách nhân viên chỉ tải khi mở hộp «Đổi người» nên trước đây hiện «Nhân viên khác» cho tới khi
    // mở hộp đó; dùng tên BE gửi kèm nhóm (`assigned_staff_name`, trang Nhóm đơn cũng dùng) trước.
    return hit?.fullName ?? group.assignedStaffName ?? (vi ? 'Nhân viên khác' : 'Another picker')
  }, [group, meId, staffList, vi])

  // Gõ tay, súng quét hay điện thoại (AOFP-526) đều đi qua đây: mã khớp dòng khác thì nhảy sang dòng đó.
  function applyScan(value: string) {
    setScanInput(value)
    const match = lines.find((line) => lineMatchesScan(line, value))
    if (match && match.sku !== activeSku) {
      selectLine(match)
      setScanInput(value)
    }
  }

  // AOFP-534 — điện thoại làm máy quét: khớp dòng là ghi lấy luôn rồi nhảy món tiếp; kết quả đẩy về điện thoại.
  const [phoneNote, setPhoneNote] = useState<NonNullable<HandoffBoard['note']> | null>(null)
  // AOFP-545 — app quét liên tục: mọi mã trong lô vào hàng đợi, xử lý lần lượt từng mã ở lần vẽ sau
  // (để mỗi mã đọc `lines`/`busy` mới nhất), không chỉ lấy mã cuối nữa.
  const [phoneQueue, setPhoneQueue] = useState<string[]>([])
  const phoneRunning = useRef(false)
  function pickFromPhone(codes: string[]): void {
    const fresh = codes.map((code) => code.trim()).filter(Boolean)
    if (fresh.length > 0) setPhoneQueue((queue) => [...queue, ...fresh])
  }
  /** 21/12/2026 — câu báo về điện thoại theo số THẬT đã trừ (trước đây luôn báo "Đã lấy" đủ số cần). */
  function phonePickNote(outcome: PickOutcome, line: PickLine): NonNullable<HandoffBoard['note']> {
    if (!('taken' in outcome)) return { tone: 'danger', text: `${line.sku}: chưa ghi được — xem trên máy tính.` }
    if (outcome.shortBy > 0) {
      return {
        tone: 'info',
        text: partialPickMessage(
          { emptiedBin: outcome.emptiedBin, taken: outcome.taken, shortBy: outcome.shortBy, movedTo: outcome.movedTo },
          true,
        ).slice(0, 160),
      }
    }
    return { tone: 'success', text: `✓ Đã lấy ${String(outcome.taken)} × ${outcome.sku}` }
  }

  /** 21/12/2026 — tải lại danh sách lấy hàng theo kho (ô chính / kế hoạch theo ô) ngay, trả các dòng mới. */
  async function reloadPickBins(): Promise<PickLine[] | null> {
    if (!hasBinRoute || !warehouseId || !selectedId) return null
    try {
      const items = await getWarehousePickingList(warehouseId, selectedId)
      const merged = mergeServerPickList(latestLines.current, items, selectedId, true)
      latestLines.current = merged.lines
      setLines(merged.lines)
      persistLinesProgress(merged.lines)
      return merged.lines
    } catch {
      return null
    }
  }

  async function pickOneFromPhone(code: string): Promise<void> {
    if (code === PHONE_COMPLETE_CODE) {
      if (!pickDone || completeBlocked) {
        setPhoneNote({
          tone: 'danger',
          text: unclaimedTarget ? 'Nhận việc trên máy tính trước khi hoàn tất.' : 'Chưa hoàn tất được — xem trên máy tính.',
        })
        return
      }
      await handleCompletePick()
      return
    }
    const hits = lines.filter((line) => lineMatchesScan(line, code))
    const line = hits.find((row) => row.qtyPicked < row.quantity) ?? hits[0]
    if (!line) {
      setPhoneNote({ tone: 'danger', text: `${code}: không có trong danh sách lấy.` })
      return
    }
    if (line.qtyPicked >= line.quantity) {
      setPhoneNote({ tone: 'info', text: `${line.sku} đã lấy đủ ${String(line.quantity)}.` })
      return
    }
    const qty = line.quantity - line.qtyPicked
    selectLine(line)
    setScanInput(code)
    setPhoneNote({ tone: 'info', text: `Đang ghi ${String(qty)} × ${line.sku}…` })
    let outcome = await handlePickItem({ line, scan: code })
    // 21/12/2026 — ô web đang nhớ đã hết (máy khác / app vừa lấy) mà quét SKU: tải lại ô từ máy chủ rồi ghi luôn ở ô
    // mới (thường là khu dự trữ), không bắt quét lại. Quét MÃ Ô thì không tự đổi ô — người quét đang đứng ở ô đó.
    const failedCode = 'code' in outcome ? outcome.code : null
    if (failedCode === 'ORD_GROUP_INSUFFICIENT_STOCK' && matchPickScan(line, code)?.kind === 'sku') {
      const fresh = await reloadPickBins()
      const retry = fresh?.find((row) => row.key === line.key)
      if (retry && retry.qtyPicked < retry.quantity && retry.bin_location_id !== line.bin_location_id) {
        setActionError(null)
        outcome = await handlePickItem({ line: retry, scan: code })
      }
    }
    setPhoneNote(phonePickNote(outcome, line))
  }

  useEffect(() => {
    const code = phoneQueue[0]
    if (code === undefined || busy || phoneRunning.current) return
    phoneRunning.current = true
    void pickOneFromPhone(code).finally(() => {
      phoneRunning.current = false
      setPhoneQueue((queue) => queue.slice(1))
    })
  })

  const phoneBoard: HandoffBoard = {
    note: actionError
      ? { tone: 'danger', text: actionError.slice(0, 160) }
      : pickDone
        ? { tone: 'success', text: `✓ Đã lấy đủ ${String(lines.length)} món. ${unclaimedTarget ? 'Nhận việc trên máy tính rồi hoàn tất.' : doneHint}`.slice(0, 160) }
        : (phoneNote ?? undefined),
    ...(pickDone && !completeBlocked ? { action: { code: PHONE_COMPLETE_CODE, label: 'Hoàn tất lấy hàng' } } : {}),
    items: lines.slice(0, 100).map((line) => {
      const traysText = (line.order_allocations ?? [])
        .map((row) => {
          const tray = trays.find((item) => item.groupId === line.group_id && item.orderId === row.order_id)
          return `${tray?.label ?? '?'} ×${String(row.quantity)}`
        })
        .join(', ')
      const detail = [
        line.oldest_lot ? formatLotReceived(line.oldest_lot.lot_code, line.oldest_lot.received_at, vi) : '',
        traysText ? `Khay ${traysText}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
      return {
        title: line.sku,
        // 21/12/2026 — còn phải lấy ở nhiều ô (ô kệ thiếu → khu dự trữ) thì ghi rõ từng ô và số.
        subtitle: line.qtyPicked < line.quantity && line.pick_plan.length > 1
          ? `Lấy: ${formatPickPlan(line.pick_plan, true)}`.slice(0, 160)
          : line.bin_code
            ? `Ô ${line.bin_code}${line.pick_plan[0]?.zone_type === 'reserve' ? ' (dự trữ)' : ''}${line.zone_code ? ` · Khu ${line.zone_code}` : ''}`
            : 'Chưa gán ô',
        ...(detail ? { detail: detail.slice(0, 160) } : {}),
        done: line.qtyPicked,
        total: line.quantity,
        active: line.key === activeLine?.key,
      }
    }),
  }

  /** Hiện dấu tích cho món vừa lấy; `advance`: món đã đủ thì giữ dấu tích xong mới chọn món kế. */
  function celebrate(line: PickLine, count: number, bin: string, nextLines: PickLine[], advance: boolean): void {
    const nextPending = nextLines.find((row) => row.key !== line.key && row.qtyPicked < row.quantity)
    const full = line.qtyPicked >= line.quantity
    const then = !full
      ? vi ? `Còn ${String(line.quantity - line.qtyPicked)} món ${line.sku}` : `${String(line.quantity - line.qtyPicked)} more of ${line.sku}`
      : nextPending
        ? `${vi ? 'Tiếp theo' : 'Next'}: ${nextPending.bin_code ? `${vi ? 'ô' : 'bin'} ${nextPending.bin_code} · ` : ''}${nextPending.sku}`
        : vi ? 'Đã lấy đủ cả nhóm' : 'Whole group picked'
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
    setJustPicked({ key: line.key, sku: line.sku, count, bin, then })
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = null
      setJustPicked(null)
      if (advance && full && nextPending) selectLine(nextPending)
    }, PICKED_HOLD_MS)
  }

  function selectLine(line: PickLine) {
    setActiveSku(line.sku)
    setActiveKey(line.key)
    setScanInput('')
    setScanMethod('barcode')
    setCurrentQty(Math.max(1, line.quantity - line.qtyPicked))
    setActionError(null)
  }

  const goToNextGroup = useCallback(() => {
    if (tabGroups.length === 0) return
    const idx = tabGroups.findIndex((row) => row.id === selectedId)
    const next =
      idx >= 0
        ? tabGroups[(idx + 1) % tabGroups.length]
        : tabGroups[0]
    if (!next) return
    if (next.id === selectedId && tabGroups.length === 1) {
      showToast(
        vi
          ? 'Đây là nhóm duy nhất trong tab hiện tại.'
          : 'This is the only group in the current tab.',
      )
      return
    }
    navigate(`/app/warehouse?groupId=${next.id}`)
  }, [tabGroups, selectedId, navigate, showToast, vi])

  function applyPickedQtyToTrays(line: PickLine, qty: number) {
    const allocations = line.order_allocations ?? []
    // AOFP-535 — lấy đủ cả dòng thì khay nào cũng đủ, không hỏi (điện thoại tự lấy hết số còn cần, không ai trả lời hộp hỏi khay).
    if (allocations.length >= 2 && line.qtyPicked + qty >= allocations.reduce((sum, row) => sum + row.quantity, 0)) {
      setTrayCounts((prev) => {
        const next = { ...prev }
        for (const row of allocations) next[trayCountKey(line, row.order_id)] = row.quantity
        return next
      })
      return
    }
    if (allocations.length >= 2) {
      // Chia số vừa quét cho các khay (khay thiếu nhiều nhất trước); nhân viên sửa lại trong hộp.
      setPendingTray({ lineKey: line.key, mode: 'scan', qty })
      setTrayDraft(distributeToTrays(line, trayCounts, qty, suggestTray(line, trayCounts)))
      setTrayPickOpen(true)
      return
    }
    const only = allocations[0]
    if (!only) return
    const key = trayCountKey(line, only.order_id)
    setTrayCounts((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + qty }))
  }

  /** Bấm chip khay: xem và chuyển số đã xếp giữa các khay (kể cả khi đã lấy đủ). */
  function openTrayEditor(line: PickLine) {
    const allocations = line.order_allocations ?? []
    if (allocations.length < 2) return
    setPendingTray({ lineKey: line.key, mode: 'move', qty: line.qtyPicked })
    setTrayDraft(
      Object.fromEntries(
        allocations.map((row) => [
          row.order_id,
          placedOnTray(allocations, row.order_id, line.qtyPicked, trayCounts[trayCountKey(line, row.order_id)] ?? 0),
        ]),
      ),
    )
    setTrayPickOpen(true)
  }

  function closeTrayDialog() {
    setTrayPickOpen(false)
    setPendingTray(null)
  }

  function confirmTrayPick() {
    const line = pendingTray ? lines.find((row) => row.key === pendingTray.lineKey) : undefined
    if (!pendingTray || !line) {
      closeTrayDialog()
      return
    }
    setTrayCounts((prev) => {
      const next = { ...prev }
      for (const row of line.order_allocations ?? []) {
        const key = trayCountKey(line, row.order_id)
        const typed = Math.max(0, trayDraft[row.order_id] ?? 0)
        if (pendingTray.mode === 'scan') next[key] = (prev[key] ?? 0) + typed
        else next[key] = typed
      }
      return next
    })
    closeTrayDialog()
  }

  /** `phone` (AOFP-534): điện thoại quét khớp dòng → ghi luôn số còn cần, không chờ state ô quét. Trả true khi đã ghi. */
  async function handlePickItem(phone?: { line: PickLine; scan: string }): Promise<PickOutcome> {
    const target = phone?.line ?? activeLine
    const scan = phone?.scan ?? scanInput
    const qty = phone ? Math.max(1, phone.line.quantity - phone.line.qtyPicked) : currentQty
    if (!target || !warehouseId) return { ok: false, code: null }
    // Đang hiện dấu tích món vừa lấy: lượt quét ô tay lúc này là quét đúp.
    if (!phone && justPicked) return { ok: false, code: null }
    if (!target.bin_location_id) {
      setActionError(
        vi
          ? 'SKU chưa được gán ô — liên hệ Admin.'
          : 'This SKU has no bin. Ask an admin to assign it.',
      )
      return { ok: false, code: null }
    }
    if (!lineMatchesScan(target, scan)) {
      setActionError(
        vi
          ? 'Mã quét phải khớp SKU hoặc mã kệ của dòng đang chọn.'
          : 'Scan must match the selected SKU or bin code.',
      )
      return { ok: false, code: null }
    }
    // AOFP-327 — quét khớp ô phụ thì trừ tồn ở ô phụ đó, không phải ô chính.
    const match = matchPickScan(target, scan)
    const binId = match?.binLocationId ?? target.bin_location_id
    const eventKey = `${target.key}|${String(qty)}|${binId ?? ''}`
    setBusy(true)
    setActionError(null)
    setPickNotice(null)
    try {
      const result = await pickOrderGroupItem(target.group_id, {
        sku: target.sku,
        scanned_quantity: qty,
        scan_method: phone ? 'barcode' : scanMethod,
        warehouse_id: warehouseId,
        ...(binId ? { bin_location_id: binId } : {}),
        client_event_id: pickEventIds.idFor(eventKey),
      })
      pickEventIds.done(eventKey)
      liveGen.current += 1
      // 21/12/2026 — ô không đủ thì BE trừ hết ô (shortBy > 0); ô chính hết hàng thì chuyển sang ô kế.
      const picked = {
        ...target,
        qtyPicked: target.qtyPicked + result.decrementedBy,
        remainingStock: result.remainingStock,
      }
      const applied = binId
        ? applyPickToLine(picked, binId, result.decrementedBy, result.remainingStock)
        : { line: picked, movedTo: null }
      const movedTo = applied.line.qtyPicked < applied.line.quantity ? applied.movedTo : null
      const advanced = movedTo
        ? { ...applied.line, remainingStock: movedTo.quantity_on_hand }
        : applied.line
      const nextLines = latestLines.current.map((line) => (line.key === target.key ? advanced : line))
      latestLines.current = nextLines
      setLines(nextLines)
      persistLinesProgress(nextLines)
      applyPickedQtyToTrays(target, result.decrementedBy)
      const updated = nextLines.find((line) => line.key === target.key)
      if (updated) {
        celebrate(updated, result.decrementedBy, match && match.kind !== 'sku' ? match.code : target.bin_code, nextLines, target.key === activeLine?.key)
        if (updated.qtyPicked < updated.quantity) setCurrentQty(Math.max(1, updated.quantity - updated.qtyPicked))
        setScanInput('')
      }
      if (result.shortBy > 0) {
        setPickNotice(
          partialPickMessage(
            {
              emptiedBin: (match && match.kind !== 'sku' ? match.code : target.bin_code) || target.sku,
              taken: result.decrementedBy,
              shortBy: result.shortBy,
              movedTo,
            },
            vi,
          ),
        )
      } else if (movedTo) {
        showToast(
          vi
            ? `Đã trừ ${result.decrementedBy} × ${result.sku}. Ô này đã hết — lấy tiếp ở ô ${movedTo.bin_code}.`
            : `Picked ${result.decrementedBy} × ${result.sku}. This bin is empty — continue at bin ${movedTo.bin_code}.`,
        )
      } else {
        showToast(
          vi
            ? `Đã trừ ${result.decrementedBy} × ${result.sku}. Tồn kệ còn ${result.remainingStock}.`
            : `Picked ${result.decrementedBy} × ${result.sku}. Bin stock now ${result.remainingStock}.`,
        )
      }
      return {
        ok: true,
        taken: result.decrementedBy,
        shortBy: result.shortBy,
        emptiedBin: (match && match.kind !== 'sku' ? match.code : target.bin_code) || target.sku,
        movedTo,
        sku: target.sku,
      }
    } catch (err: unknown) {
      const code = getApiErrorCode(err)
      if (!(err instanceof ApiError)) {
        // Mất mạng / không có phản hồi: có thể server đã ghi — giữ nguyên mã thao tác để bấm lại không trừ 2 lần.
        setActionError(
          vi
            ? 'Chưa chắc đã ghi — bấm «Xác nhận lấy» lại (không bị trừ 2 lần).'
            : 'Not sure it was saved — press Confirm again (it will not be deducted twice).',
        )
      } else if (code === 'ORD_GROUP_STOCK_RESERVED_BY_OTHER') {
        pickEventIds.done(eventKey)
        setActionError(
          vi
            ? `Hàng này đang giữ cho nhóm khác. ${formatApiError(err)}`
            : `This stock is reserved for another group. ${formatApiError(err)}`,
        )
      } else if (code === 'ORD_GROUP_INSUFFICIENT_STOCK') {
        setActionError(
          vi
            ? 'Không đủ tồn trên kệ để trừ. Dừng món này — khi có hàng, tải lại rồi quét tiếp.'
            : 'Not enough stock on the bin. Stop this SKU — restock, then refresh and scan again.',
        )
      } else if (code === 'ORD_GROUP_ITEM_NOT_IN_GROUP') {
        setActionError(
          vi
            ? 'Mã này không thuộc nhóm đơn đang lấy. Kiểm tra lại kệ/SKU.'
            : 'This code is not in the current order group. Check the bin or SKU.',
        )
      } else if (code === 'ORD_GROUP_WRONG_WAREHOUSE') {
        setActionError(
          vi ? 'Nhóm đang lấy ở kho khác.' : 'This group is being picked in another warehouse.',
        )
        if (group?.warehouseId) {
          const home = usableWarehouseId(group.warehouseId, warehouses)
          if (home) {
            setWarehouseId(home)
            writeStoredWarehouseId(home)
          } else {
            setActionError(
              vi
                ? 'Lượt này đã quét ở kho hiện đã tắt. Nhờ Admin bật lại kho đó để quét tiếp.'
                : 'This round was scanned in a warehouse that is now inactive. Ask an Admin to reactivate it.',
            )
          }
        }
      } else {
        setActionError(formatApiError(err))
      }
      return { ok: false, code: code ?? null }
    } finally {
      setBusy(false)
    }
  }

  async function refreshGroupAfterWrite(id: string): Promise<OrderGroup | null> {
    try {
      const latest = await getOrderGroupById(id)
      setGroup(latest)
      setGroups((prev) => prev.map((row) => (row.id === latest.id ? latest : row)))
      return latest
    } catch {
      return null
    }
  }

  async function handleReportDamaged({ lines: reported, note }: DamagedSubmit) {
    if (!warehouseId || reported.length === 0) return
    // BE nhận một nhóm đơn mỗi lần: khi lấy chung nhiều nhóm thì gửi lần lượt từng nhóm.
    const byGroup = new Map<string, DamagedSubmit['lines']>()
    for (const line of reported) {
      byGroup.set(line.candidate.groupId, [...(byGroup.get(line.candidate.groupId) ?? []), line])
    }
    setBusy(true)
    setActionError(null)
    setDamagedError(null)
    let lastId: string | null = null
    let failedGroupId: string | null = null
    try {
      for (const [groupId, groupLines] of byGroup) {
        failedGroupId = groupId
        const target = pickGroups.find((row) => row.id === groupId) ?? group
        if (!target) continue
        const latest = await reportDamagedOrderGroupItem(target.id, {
          items: groupLines.map(({ candidate, quantity, alreadyScanned, photoUrls }) => ({
            sku: candidate.sku,
            quantity,
            already_scanned: alreadyScanned,
            photo_urls: photoUrls,
            ...(!alreadyScanned && candidate.binLocationId ? { bin_location_id: candidate.binLocationId } : {}),
          })),
          warehouse_id: warehouseId,
          note: note.trim() || undefined,
          expected_version: target.version,
        })
        lastId = latest.id
        setGroup((current) => (current?.id === latest.id ? latest : current))
        setGroups((prev) => prev.map((row) => (row.id === latest.id ? latest : row)))
      }
      failedGroupId = null
      setDamagedKey(null)
      setIncidentTick((tick) => tick + 1)
      showToast(
        vi
          ? 'Đã báo hàng hỏng. Admin và Chủ cửa hàng được thông báo — lấy món mới thay vào.'
          : 'Damaged items reported. Admins and the Store Owner were notified — pick replacements.',
      )
      if (lastId) {
        navigate(`/app/warehouse?groupId=${lastId}`)
        await loadDetail(lastId, warehouseId)
      }
      await loadGroups()
    } catch (err: unknown) {
      if (getApiErrorCode(err) === 'ORD_GROUP_STATE_CONFLICT' && failedGroupId) {
        await refreshGroupAfterWrite(failedGroupId)
      }
      if (lastId) {
        // Đã báo xong một số nhóm: đóng hộp để không báo trùng khi gửi lại, tải lại danh sách cho khớp kho.
        setDamagedKey(null)
        setActionError(
          `${formatApiError(err)} ${vi ? 'Một số nhóm đã được báo hỏng — kiểm tra lại danh sách rồi báo nốt phần còn lại.' : 'Some groups were already reported — check the list and report the rest.'}`,
        )
        if (warehouseId) await loadDetail(lastId, warehouseId)
      } else {
        // Hiện ngay trong hộp thoại — thông báo ở trang nằm sau lớp phủ.
        setDamagedError(formatApiError(err))
      }
    } finally {
      setBusy(false)
    }
  }

  /**
   * Xử lý hàng hỏng: chọn dòng, điền sẵn mã ô (ghi nhận là nhập tay) và số món thay, cuộn tới khung quét
   * để nhân viên chỉ còn bấm «Xác nhận lấy». Quét món thay trừ thêm tồn kho như mọi lần lấy.
   */
  function prepareReplacement(line: PickLine, damagedQty: number) {
    const qty = Math.max(1, Math.min(damagedQty, line.quantity - line.qtyPicked))
    selectLine(line)
    if (line.bin_location_id && line.bin_code) {
      setScanInput(line.bin_code)
      setScanMethod('manual')
    }
    setCurrentQty(qty)
    showToast(
      vi
        ? `Đã chuẩn bị lấy ${String(qty)} × ${line.sku} từ ô ${line.bin_code || '—'} — bấm «Xác nhận lấy» để trừ kho.`
        : `Ready to pick ${String(qty)} × ${line.sku} from ${line.bin_code || '—'} — press "Confirm" to deduct stock.`,
    )
    window.setTimeout(() => document.getElementById('barcode-input')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50)
  }

  /** AOFP-520 — nhóm mới chờ nhân viên xác nhận mới sang «Đang lấy hàng» và quét được. */
  async function handleStartPicking(target: OrderGroup) {
    setBusy(true)
    setActionError(null)
    try {
      const latest = await startPickingOrderGroup(target.id, target.version)
      setGroup((current) => (current?.id === latest.id ? latest : current))
      setGroups((prev) => prev.map((row) => (row.id === latest.id ? latest : row)))
      showToast(vi ? 'Đã bắt đầu lấy hàng — quét ô kệ và SKU theo lộ trình.' : 'Picking started — scan bins and SKUs along the route.')
      await loadGroups()
    } catch (err: unknown) {
      if (getApiErrorCode(err) === 'ORD_GROUP_STATE_CONFLICT') await refreshGroupAfterWrite(target.id)
      setActionError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  /** Nhân viên lấy hàng xử lý thiếu hàng: nhóm về lại "đang lấy hàng", rồi chọn đúng dòng để lấy bổ sung. */
  async function handleResumeMissing(target: OrderGroup, line: PickLine) {
    setBusy(true)
    setActionError(null)
    try {
      const latest = await resumeMissingOrderGroup(target.id, target.version)
      setGroup((current) => (current?.id === latest.id ? latest : current))
      setGroups((prev) => prev.map((row) => (row.id === latest.id ? latest : row)))
      setIncidentTick((tick) => tick + 1)
      selectLine(line)
      showToast(vi ? 'Nhóm quay lại bước lấy hàng — quét lấy bổ sung phần còn thiếu (trừ thêm tồn kho).' : 'Back to picking — scan the missing part (stock is deducted again).')
      await loadGroups()
    } catch (err: unknown) {
      if (getApiErrorCode(err) === 'ORD_GROUP_STATE_CONFLICT') await refreshGroupAfterWrite(target.id)
      setActionError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleCompletePick() {
    if (completeTargets.length === 0) return
    setBusy(true)
    setActionError(null)
    try {
      let last: OrderGroup | null = null
      for (const target of completeTargets) {
        const done = await completeOrderGroupPick(target.id, {
          expected_version: target.version,
        })
        last = done
        clearProgress(target.id)
        setGroups((prev) => prev.map((row) => (row.id === done.id ? done : row)))
        if (group?.id === last.id) setGroup(last)
      }
      setCompleteOpen(false)
      showToast(
        vi
          ? completeTargets.length > 1
            ? `Đã xác nhận lấy xong ${completeTargets.length} nhóm. Đưa khay sang bàn đóng gói.`
            : 'Đã xác nhận lấy xong cả nhóm. Đưa khay sang bàn đóng gói.'
          : completeTargets.length > 1
            ? `Marked ${completeTargets.length} groups as picked. Hand off to packing.`
            : 'Group marked as picked. Hand off to packing.',
      )
      if (last) navigate(`/app/warehouse?groupId=${last.id}`)
      await loadGroups()
    } catch (err: unknown) {
      const first = completeTargets[0]
      if (first && getApiErrorCode(err) === 'ORD_GROUP_STATE_CONFLICT') {
        await refreshGroupAfterWrite(first.id)
      }
      if (getApiErrorCode(err) === 'ORD_GROUP_INVALID_TRANSITION') {
        setCompleteOpen(false)
        setActionError(bePickGateMessage(vi))
      } else {
        setActionError(formatApiError(err))
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleReturn() {
    if (!group) return
    setBusy(true)
    setActionError(null)
    try {
      const latest = await returnOrderGroup(group.id, {
        expected_version: group.version,
      })
      setGroup(latest)
      setGroups((prev) => prev.map((row) => (row.id === latest.id ? latest : row)))
      setReturnOpen(false)
      showToast(vi ? 'Đã ghi nhận hoàn hàng.' : 'Return recorded.')
      navigate(`/app/warehouse?groupId=${latest.id}`)
      await loadGroups()
    } catch (err: unknown) {
      if (getApiErrorCode(err) === 'ORD_GROUP_STATE_CONFLICT') {
        await refreshGroupAfterWrite(group.id)
      }
      setActionError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!assignOpen) return
    const timer = window.setTimeout(() => {
      setStaffLoading(true)
      void searchOrderGroupStaff(staffQuery)
        .then((rows) => {
          setStaffList(rows)
          setSelectedStaffId((current) => {
            const selectable = rows.filter((row) => !row.onLeave)
            if (current && selectable.some((row) => row.staffId === current)) return current
            return selectable[0]?.staffId ?? ''
          })
        })
        .catch((err: unknown) => setActionError(formatApiError(err)))
        .finally(() => setStaffLoading(false))
    }, 220)
    return () => window.clearTimeout(timer)
  }, [assignOpen, staffQuery])

  async function handleAssign() {
    if (!group) return
    if (assignMode === 'manual') {
      if (!selectedStaffId) {
        setActionError(vi ? 'Chọn một nhân viên kho.' : 'Pick a warehouse staff member.')
        return
      }
      if (staffList.some((row) => row.staffId === selectedStaffId && row.onLeave)) {
        setActionError(vi ? 'Người đang nghỉ phép — chọn người khác.' : 'That person is on leave — pick someone else.')
        return
      }
    }
    setBusy(true)
    setActionError(null)
    try {
      const assigned = await assignOrderGroup(
        group.id,
        assignMode === 'manual' ? selectedStaffId : undefined,
      )
      const latest = (await refreshGroupAfterWrite(assigned.id)) ?? assigned
      setGroup(latest)
      setGroups((prev) => prev.map((row) => (row.id === latest.id ? latest : row)))
      setAssignOpen(false)
      setStaffQuery('')
      showToast(
        assignMode === 'auto'
          ? vi
            ? 'Đã gán tự động người đang ít việc nhất.'
            : 'Auto-assigned the least-busy staff.'
          : vi
            ? 'Đã đổi người phụ trách.'
            : 'Assignee updated.',
      )
    } catch (err: unknown) {
      setActionError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleClaimSelf() {
    if (!group || !meId) return
    setBusy(true)
    setActionError(null)
    try {
      const assigned = await assignOrderGroup(group.id, meId)
      const latest = (await refreshGroupAfterWrite(assigned.id)) ?? assigned
      setGroup(latest)
      setGroups((prev) => prev.map((row) => (row.id === latest.id ? latest : row)))
      showToast(vi ? 'Đã nhận việc lấy hàng.' : 'You claimed this pick.')
    } catch (err: unknown) {
      setActionError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  const status = group?.fulfillmentStatus ?? ''
  const handoff = isHandoffStatus(status)

  // Tab chính luôn hiện (kể cả «Hoàn hàng» khi chưa có việc, để kho biết chỗ nhận hàng hoàn); tab đang chọn cũng hiện, còn lại vào «Xem thêm».
  const PRIMARY_TAB_IDS: QueueTab[] = ['to_pick', 'review', 'picked', 'returns']
  const visibleTabs = QUEUE_TABS.filter((item) => PRIMARY_TAB_IDS.includes(item.id) || item.id === tab)
  const moreTabs = QUEUE_TABS.filter((item) => !visibleTabs.includes(item))

  const selectQueueTab = (id: QueueTab): void => {
    setTab(id)
    const first = groups.find((row) => {
      if (!matchesTab(row, id)) return false
      if (activeQueueFilter === 'mine') {
        return Boolean(meId && row.assignedStaffId === meId)
      }
      if (activeQueueFilter === 'express') {
        return row.orderPriority === 'express'
      }
      return true
    })
    if (first) {
      navigate(`/app/warehouse?groupId=${first.id}`)
    } else {
      navigate('/app/warehouse')
    }
  }



  return (
    <>
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Lấy hàng trong kho' : 'Warehouse picking' },
        ]}
        warehouseControl={
          <div className="flex items-center gap-2">
            <Warehouse aria-hidden className="hidden size-4 shrink-0 text-ink-subtle sm:block" />
            <Select
              aria-label={vi ? 'Kho đang lấy hàng' : 'Active warehouse'}
              placeholder={vi ? 'Chọn kho' : 'Choose warehouse'}
              disabled={warehouses.length === 0}
              value={warehouseId}
              onChange={(value) => {
                setWarehouseId(value)
                writeStoredWarehouseId(value)
              }}
              options={warehouses.map((row) => ({
                value: row.id,
                label: `${row.warehouseCode} · ${row.warehouseName}`,
              }))}
            />
          </div>
        }
      />

      <div className="flex-1 overflow-auto bg-transparent portal-gutter py-6">
        <div className="mx-auto max-w-7xl space-y-4">
          <div className="rounded-lg border border-line bg-surface p-3 shadow-xs sm:px-4 sm:py-3">
            <div className="flex flex-col gap-3 text-xs">
              <div className="-mx-1 flex min-w-0 items-center gap-1 px-1">
                <Tabs value={tab} onValueChange={(next) => selectQueueTab(next as QueueTab)} className="min-w-0 flex-1">
                  <TabsList className="border-b-0">
                    {visibleTabs.map((item) => (
                      <TabsTrigger
                        key={item.id}
                        value={item.id}
                        // Bấm lại tab đang chọn: mở lại nhóm đầu của tab (Radix không báo onValueChange).
                        onMouseDown={() => {
                          if (tab === item.id) selectQueueTab(item.id)
                        }}
                      >
                        {vi ? item.labelVi : item.labelEn}
                        <span
                          className={cn(
                            'min-w-5 rounded-full px-1.5 text-center text-xs tabular-nums',
                            item.id === 'review' && counts[item.id] > 0
                              ? 'bg-warning-soft text-warning'
                              : 'bg-surface-3 text-ink-muted',
                          )}
                        >
                          {counts[item.id]}
                        </span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                {moreTabs.length > 0 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="shrink-0">
                        {vi ? 'Xem thêm' : 'More'}
                        <ChevronDown aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-[11rem]">
                      {moreTabs.map((item) => (
                        <DropdownMenuItem
                          key={item.id}
                          onSelect={() => selectQueueTab(item.id)}
                          className="flex cursor-pointer items-center justify-between gap-3 text-sm"
                        >
                          {vi ? item.labelVi : item.labelEn}
                          <span className="rounded-full bg-surface-3 px-1.5 text-xs text-ink-muted tabular-nums">
                            {counts[item.id]}
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
                <Button
                  variant="secondary"
                  iconOnly
                  className="ml-auto shrink-0"
                  onClick={() => {
                    if (tab === 'returns') setReturnsRefresh((n) => n + 1)
                    else void loadGroups()
                  }}
                  title={vi ? 'Tải lại hàng đợi' : 'Reload queue'}
                  aria-label={vi ? 'Tải lại' : 'Reload'}
                >
                  <RefreshCw />
                </Button>
              </div>

              {tab === 'returns' ? null : (
              <div className="flex flex-wrap items-center gap-2">
              <Tabs value={activeQueueFilter} onValueChange={(next) => setQueueFilter(next as typeof queueFilter)}>
                <TabsList variant="segmented">
                  <TabsTrigger value="all">{vi ? 'Tất cả' : 'All'}</TabsTrigger>
                  {showMineFilter ? (
                    <TabsTrigger value="mine">{vi ? 'Của tôi' : 'Mine'}</TabsTrigger>
                  ) : null}
                  <TabsTrigger value="express">{vi ? 'Hỏa tốc' : 'Express'}</TabsTrigger>
                </TabsList>
              </Tabs>

              <div className="relative min-w-[14rem] max-w-[28rem] flex-1" ref={groupPickerRef}>
                <Button
                  variant="secondary"
                  disabled={groups.length === 0}
                  onClick={() => setGroupPickerOpen((open) => !open)}
                  aria-expanded={groupPickerOpen}
                  className="w-full justify-start px-2.5 text-left"
                >
                  <Search className="text-ink-subtle" />
                  <span className="min-w-0 flex-1 truncate font-mono text-sm font-semibold">
                    {tabGroups.length === 0
                      ? vi
                        ? 'Không có nhóm trong tab này'
                        : 'No groups in this tab'
                      : selectedGroupLabel}
                  </span>
                  <span className="shrink-0 rounded-md bg-surface-3 px-1.5 text-xs text-ink-muted tabular-nums">
                    {tabGroups.length}
                  </span>
                  <ChevronDown
                    className={cn('text-ink-subtle transition-transform', groupPickerOpen && 'rotate-180')}
                  />
                </Button>

                {groupPickerOpen && groups.length > 0 ? (
                  <div className="absolute top-[calc(100%+6px)] left-0 z-40 w-[min(100vw-2rem,22rem)] overflow-hidden rounded-md border border-line bg-surface shadow-lg">
                    <div className="border-b border-line p-2">
                      <Input
                        autoFocus
                        aria-label={vi ? 'Tìm nhóm' : 'Search groups'}
                        prefix={<Search />}
                        value={groupSearch}
                        onChange={(e) => setGroupSearch(e.target.value)}
                        placeholder={vi ? 'Tìm mã nhóm, mã đơn sàn, sàn…' : 'Search group code or order code…'}
                        className="font-mono"
                      />
                      <p className="mt-1.5 px-0.5 text-xs text-ink-muted">
                        {vi
                          ? `${filteredTabGroups.length}/${tabGroups.length} nhóm`
                          : `${filteredTabGroups.length}/${tabGroups.length} groups`}
          </p>
        </div>
                    <ul className="max-h-64 overflow-y-auto p-1">
                      {filteredTabGroups.length === 0 ? (
                        elsewhereGroups.length > 0 ? null : (
                          <li className="px-3 py-4 text-center text-xs text-ink-muted">
                            {searchingElsewhere
                              ? vi
                                ? 'Đang tìm ở các tab khác…'
                                : 'Searching other tabs…'
                              : vi
                                ? 'Không khớp từ khóa'
                                : 'No matches'}
                          </li>
                        )
                      ) : (
                        filteredTabGroups.map((row) => {
                          const active = row.id === selectedId
                          return (
                            <li key={row.id}>
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  navigate(`/app/warehouse?groupId=${row.id}`)
                                  setGroupPickerOpen(false)
                                  setGroupSearch('')
                                }}
                                aria-pressed={active}
                                className={cn(
                                  'h-auto w-full items-start justify-start px-2.5 py-2 text-left text-ink',
                                  active && 'bg-primary-soft hover:bg-primary-soft',
                                )}
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-mono text-sm font-semibold">
                                    {row.stockShortage ? '⚠ ' : ''}
                                    {row.orderPriority === 'express' ? '⚡ ' : ''}
                                    {meId && row.assignedStaffId === meId ? '● ' : ''}
                                    {displayRef(row.groupCode)}
                                  </span>
                                  <span className="mt-0.5 block text-xs font-normal text-ink-muted">
                                    {platformName(row.platform)} ·{' '}
                                    {row.activeOrderCount}/{row.orderCount}{' '}
                                    {vi ? 'còn/tổng' : 'active/total'}
                                    {isPartiallyCanceledGroup(row) ? (
                                      <span className="ml-1 font-semibold text-warning">
                                        {vi ? '· một phần hủy' : '· partial cancel'}
                                      </span>
                                    ) : null}
                                    {isFullyInactiveGroup(row) ? (
                                      <span className="ml-1 font-semibold text-danger">
                                        {vi ? '· đã hủy' : '· canceled'}
                                      </span>
                                    ) : null}
                                  </span>
                                </span>
                                {active ? <Check className="mt-0.5 text-primary" /> : null}
                              </Button>
                            </li>
                          )
                        })
                      )}
                    {elsewhereGroups.map((row) => {
                        const target = QUEUE_TABS.find((item) =>
                          matchesTab(row, item.id),
                        )
                        return (
                          <li key={`elsewhere-${row.id}`}>
                            <Button
                              variant="ghost"
                              onClick={() => openGroupElsewhere(row)}
                              className="h-auto w-full flex-col items-start gap-0 px-2.5 py-2 text-left text-ink"
                            >
                              <span className="block truncate font-mono text-sm font-semibold">
                                {displayRef(row.groupCode)}
                              </span>
                              <span className="mt-0.5 block text-xs font-normal text-ink-muted">
                                {platformName(row.platform)} ·{' '}
                                {statusLabel(row.fulfillmentStatus, vi)} ·{' '}
                                {vi ? 'ở tab ' : 'in tab '}
                                {vi ? target?.labelVi : target?.labelEn}
                              </span>
                            </Button>
                          </li>
                        )
                      })}
                    </ul>
      </div>
        ) : null}
      </div>
              </div>
              )}
        </div>
          </div>

          {warehouseListBlocked || !warehouseId ? (
            <p className="text-xs text-ink-muted">
              {warehouseListBlocked
                ? vi
                  ? 'Không tải được danh sách kho. Nhờ Admin kiểm tra quyền của tài khoản này.'
                  : 'Could not load warehouses. Ask an Admin to check this account’s access.'
                : vi
                  ? 'Chọn kho để quét lấy hàng hoặc báo thiếu.'
                  : 'Choose a warehouse to scan items or report missing stock.'}
            </p>
          ) : null}

          {tab !== 'returns' &&
          group?.warehouseId &&
          warehouses.length > 0 &&
          !usableWarehouseId(group.warehouseId, warehouses) &&
          canPickItems(group.fulfillmentStatus) ? (
            <div className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning">
              {vi
                ? 'Kho gắn với nhóm đơn này đã tắt. Đang dùng kho bạn chọn; nhóm chuyển sang kho đó khi quét món đầu tiên. Nếu đã quét dở ở kho cũ, nhờ Admin bật lại kho cũ.'
                : 'The warehouse linked to this group is inactive. Your selected warehouse is used; the group moves to it on the first scan. If scanning already started there, ask an Admin to reactivate it.'}
            </div>
          ) : null}

          {tab === 'returns' ? (
            <WarehouseReturnsPanel
              vi={vi}
              warehouses={warehouses}
              warehouseId={warehouseId}
              refreshToken={returnsRefresh}
              onCounts={setReturnQueueCount}
            />
          ) : null}

          {tab !== 'returns' && listError ? <Alert tone="danger">{listError}</Alert> : null}

          {tab === 'returns' ? null : listLoading ? (
            <LoadingSkeleton label={vi ? 'Đang tải hàng đợi lấy hàng…' : 'Loading pick queue…'} rows={4} className="rounded-lg border border-line bg-surface p-6" />
          ) : !selectedId ? (
            <div className="rounded-lg border border-dashed border-line bg-surface p-8 text-center">
              <p className="font-semibold text-ink">
                {vi ? 'Chưa có nhóm đơn' : 'No groups in this step'}
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                {vi
                  ? 'Admin có thể bấm Đồng bộ đơn ở trang Đồng bộ sàn. Nhóm đơn mới sẽ hiện sau vài phút.'
                  : 'An admin can sync orders on the Order sync page. New groups will appear in a few minutes.'}
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-line bg-surface p-4 shadow-xs sm:p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-line bg-surface-3 px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                        {displayRef(group?.groupCode)}
        </span>
                      <span className="rounded-md bg-surface-3 px-2.5 py-0.5 text-xs font-bold text-ink">
                        {platformName(group?.platform ?? '')}
        </span>
                      <StatusBadge domain="group" status={status} locale={vi ? 'vi' : 'en'} className="font-semibold" />
                      {group && isPartiallyCanceledGroup(group) ? (
                        <span className="rounded-md bg-warning-soft px-2.5 py-0.5 text-xs font-bold text-warning">
                          {vi
                            ? `Một phần đã hủy (${group.canceledOrderCount}/${group.orderCount})`
                            : `Partially canceled (${group.canceledOrderCount}/${group.orderCount})`}
                        </span>
                      ) : null}
                      {group && isFullyInactiveGroup(group) ? (
                        <span className="rounded-md bg-danger-soft px-2.5 py-0.5 text-xs font-bold text-danger">
                          {vi
                            ? 'Không còn đơn để lấy'
                            : 'No packable orders left'}
                        </span>
                      ) : null}
                      {group?.orderPriority === 'express' ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-warning-soft px-2 py-0.5 text-xs font-bold text-warning">
                          <Zap className="h-3 w-3" />
                          {vi ? 'Hỏa tốc' : 'Express'}
                        </span>
                      ) : null}
                      {(() => {
                        const clock = packDeadlineClock(group, nowMs, vi)
                        return clock ? (
                          <span
                            className={cn(
                              'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums',
                              expressClockClass(clock.tone),
                            )}
                          >
                            {clock.label}
                          </span>
                        ) : null
                      })()}
                      {group?.isOverdue ? (
                        <span className="rounded-md bg-danger-soft px-2 py-0.5 text-xs font-bold text-danger">
                          {vi ? 'Quá hạn' : 'Overdue'}
                        </span>
                      ) : null}
                      {group?.stockShortage ? (
                        <span
                          className="rounded-md bg-danger-soft px-2 py-0.5 text-xs font-bold text-danger"
                          title={group.stockShortageItems
                            .map(
                              (item) =>
                                `${item.sku}: thiếu ${item.shortage} (cần ${item.needed}, giữ ${item.reserved})`,
                            )
                            .join('\n')}
                        >
                          {vi ? 'Thiếu hàng' : 'Short stock'}
          </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-ink-muted">
                      {group?.orderCount ?? 0} {vi ? 'đơn trong nhóm' : 'orders in group'}
                      {group?.packagingDeadline
                        ? ` · ${vi ? 'Hạn đóng' : 'Deadline'} ${formatDateTime(group.packagingDeadline)}`
                        : ''}
                    </p>
                    {!hasBinRoute ? (
                      <p className="text-xs text-warning">
                        {vi ? 'Chưa gán kệ' : 'No bin assigned'}
                      </p>
                    ) : null}
                    {handoff ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="flex items-start gap-1.5 text-sm text-success">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          {vi
                            ? 'Đã lấy xong. Đưa khay sang bàn đóng gói.'
                            : 'Picking done. Hand the tote to packing.'}
                        </p>
                        {canOpenPacking ? (
                          <Button
                            size="sm"
                            onClick={() =>
                              navigate(
                                group?.groupCode
                                  ? `/app/packing?group=${encodeURIComponent(group.groupCode)}`
                                  : '/app/packing',
                              )
                            }
                          >
                            {vi ? 'Mở bàn đóng gói' : 'Open packing'}
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                    {namesDiffer ? (
                      <p className="flex items-start gap-1.5 text-xs text-warning">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {vi
                          ? 'Nhóm có nhiều người nhận khác tên — chia hàng vào đúng khay A/B/C, không trộn khay.'
                          : 'This group has different recipient names — put items in the matching A/B/C tray.'}
                      </p>
                    ) : null}
                    {status === 'partial_needs_review' ? (
                      <p className="flex items-start gap-1.5 text-xs text-warning">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {vi
                          ? 'Đang chờ duyệt phần thiếu — kho không tiếp tục được.'
                          : 'Waiting on shortage review — warehouse cannot continue.'}
                      </p>
        ) : null}
      </div>

                  <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                    <div className="flex min-w-[12rem] flex-1 items-center gap-2.5 rounded-md bg-surface-alt px-3 py-2 sm:flex-none">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-soft text-primary">
                        <Users className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p
                          className="truncate text-sm font-bold text-ink"
                          title={assignedName}
                        >
                          {assignedName}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {vi ? 'Nhân viên lấy hàng' : 'Assigned picker'}
                        </p>
                      </div>
                    </div>
                    {group?.assignedStaffId && mayReassignPicker ? (
                      <Button
                        variant="secondary"
                        icon={<UserCheck />}
                        onClick={() => {
                          setAssignMode('manual')
                          setAssignOpen(true)
                        }}
                      >
                        {vi ? 'Đổi người' : 'Reassign'}
                      </Button>
                    ) : null}
                    {!group?.assignedStaffId && (mayReassignPicker || mayClaimPick) ? (
                      <Button
                        variant="primary"
                        icon={<UserCheck />}
                        disabled={busy || (mayClaimPick && !mayReassignPicker && !meId)}
                        onClick={() => {
                          if (mayReassignPicker) {
                            setAssignMode('auto')
                            setAssignOpen(true)
                            return
                          }
                          void handleClaimSelf()
                        }}
                      >
                        {vi ? 'Nhận việc' : 'Claim'}
                      </Button>
                    ) : null}
                    {group && status === 'awaiting_packaging' && hasPackableOrders(group) ? (
                      <Button
                        icon={<Play />}
                        onClick={() => void handleStartPicking(group)}
                        disabled={busy}
                      >
                        {vi ? 'Bắt đầu lấy hàng' : 'Start picking'}
                      </Button>
                    ) : null}
                    {isWarehousePickableStatus(status) || status === 'picked' ? (
                      <Button
                        variant="secondary"
                        icon={<PackageX className="text-danger" />}
                        disabled={!warehouseId || busy || damagedCandidates.length === 0}
                        onClick={() => openDamaged(activeLine?.key)}
                      >
                        {vi ? 'Báo hàng hỏng' : 'Report damaged'}
                      </Button>
                    ) : null}
                    {group && canReturn(status) ? (
                      <Button variant="secondary" onClick={() => setReturnOpen(true)} disabled={busy}>
                        {vi ? 'Ghi nhận hoàn hàng' : 'Record return'}
                      </Button>
                    ) : null}
        </div>
                </div>
          </div>

              {trays.length >= 2 ? (
                <div className="rounded-lg border border-line bg-surface p-4 shadow-xs">
                  <h3 className="text-sm font-bold text-ink">
                    {vi ? 'Khay của nhóm' : 'Group trays'}
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {vi
                      ? 'Mỗi đơn còn hiệu lực một khay. Số đã xếp là đếm tay trên phiên này, không lưu lên máy chủ.'
                      : 'One tray per active order. Counts stay on this session only.'}
                  </p>
                  <div className="mt-3">
                    <Table dense className="[&_td]:px-3 [&_th]:px-3">
                      <TableHeader>
                        <TableRow>
                          <TableHead>{vi ? 'Khay' : 'Tray'}</TableHead>
                          <TableHead>{vi ? 'Người nhận' : 'Recipient'}</TableHead>
                          <TableHead numeric>{vi ? 'Đã xếp / cần' : 'Placed / need'}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {trays.map((tray) => {
                          const needed = trayNeeded(tray, lines)
                          const placed = trayPlaced(tray, trayCounts, lines)
                          return (
                            <TableRow
                              key={tray.key}
                              className={cn('border-l-4', recipientBorderClass(tray.recipientName))}
                            >
                              <TableCell>
                                <span
                                  className={cn(
                                    'inline-flex min-w-6 justify-center rounded border px-1.5 py-0.5 font-bold',
                                    recipientChipClass(tray.recipientName),
                                  )}
                                >
                                  {tray.label}
                                </span>
                              </TableCell>
                              <TableCell className="font-medium">{tray.recipientName || '—'}</TableCell>
                              <TableCell
                                numeric
                                className={cn(
                                  'font-mono font-semibold',
                                  placed < needed ? 'text-warning' : 'text-success',
                                )}
                              >
                                {placed}/{needed}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}

              {actionError ? <Alert tone="danger">{actionError}</Alert> : null}
              {pickNotice ? <Alert tone="warning">{pickNotice}</Alert> : null}
              {detailError ? <Alert tone="danger">{detailError}</Alert> : null}

              {detailLoading ? (
                <LoadingSkeleton label={vi ? 'Đang tải danh sách lấy hàng…' : 'Loading picking list…'} rows={5} className="rounded-lg border border-line bg-surface p-6" />
              ) : lines.length === 0 && detailError ? null : lines.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-surface px-6 py-14 text-center">
                  <div className="mb-4 grid h-14 w-14 place-items-center rounded-lg bg-surface-3 text-ink-muted">
                    <PackageOpen className="h-7 w-7" strokeWidth={1.75} />
                  </div>
                  <p className="text-base font-semibold text-ink">
                    {vi
                      ? 'Nhóm đơn này không còn SKU cần lấy'
                      : 'No SKUs left to pick in this group'}
                  </p>
                  <p className="mt-1.5 max-w-md text-sm text-ink-muted">
                    {vi
                      ? 'Đơn có thể đã hủy / sự cố logistics, hoặc đã lấy xong. Chuyển sang nhóm tiếp theo trong hàng đợi.'
                      : 'Orders may be canceled / logistics-blocked, or already picked. Move to the next group in the queue.'}
                  </p>
                  <Button size="lg" className="mt-6" onClick={goToNextGroup}>
                    {vi ? 'Chuyển đơn tiếp theo' : 'Next order'}
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="space-y-3 lg:col-span-7">
                    {activeLine ? (
                      <div className="relative rounded-lg border-2 border-primary bg-surface p-5 shadow-sm sm:p-6">
                        {justPicked?.key === activeLine.key ? (
                          <div
                            role="status"
                            className="pick-done absolute -inset-0.5 z-10 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-success bg-success-soft px-4 text-center"
                          >
                            <span className="pick-done-check flex size-16 items-center justify-center rounded-full bg-success text-surface">
                              <Check className="size-9" strokeWidth={3} aria-hidden />
                            </span>
                            <p className="text-lg font-bold text-success">
                              {vi ? 'Đã lấy' : 'Picked'} {justPicked.count} × <span className="font-mono">{justPicked.sku}</span>
                            </p>
                            {justPicked.bin ? (
                              <p className="font-mono text-sm text-ink-muted">{vi ? 'ô' : 'bin'} {justPicked.bin}</p>
                            ) : null}
                            <p className="text-base text-ink">{justPicked.then}</p>
                          </div>
                        ) : null}
                        <div className="flex items-start gap-3">
                          <SkuThumb sku={activeLine.sku} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="font-mono text-lg font-bold text-ink">
                                {activeLine.sku}
                              </h2>
                              {activeLine.is_fragile ? (
                                <span className="rounded-md bg-danger-soft px-2 py-0.5 text-xs font-bold text-danger">
                                  Fragile
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-2">
                              <LocationBadge
                                binCode={activeLine.bin_code}
                                zoneCode={activeLine.zone_code}
                              />
                              <BinStockLines line={activeLine} vi={vi} className="mt-1.5 text-sm" />
                              {activeLine.pick_plan.length > 1 || activeLine.pick_plan_shortfall > 0 ? (
                                <p className="mt-1 text-xs text-ink">
                                  <span className="font-medium">{vi ? 'Lấy lần lượt: ' : 'Pick in order: '}</span>
                                  <span className="font-mono">{formatPickPlan(activeLine.pick_plan, vi)}</span>
                                  {activeLine.pick_plan_shortfall > 0 ? (
                                    <span className="text-warning">
                                      {vi
                                        ? ` · kho còn thiếu ${String(activeLine.pick_plan_shortfall)}`
                                        : ` · ${String(activeLine.pick_plan_shortfall)} short in stock`}
                                    </span>
                                  ) : null}
                                </p>
                              ) : null}
                              {activeLine.oldest_lot ? (
                                <p className="mt-1 text-xs text-ink-muted">
                                  {formatLotReceived(
                                    activeLine.oldest_lot.lot_code,
                                    activeLine.oldest_lot.received_at,
                                    vi,
                                  )}
                                </p>
                              ) : null}
                              <AllocationChips
                                line={activeLine}
                                trays={trays}
                                counts={trayCounts}
                                onOpen={() => openTrayEditor(activeLine)}
                              />
                            </div>
                            <p className="mt-1.5 text-xs text-ink-muted">
                              {formatDimsCm(activeLine.length_cm, activeLine.width_cm, activeLine.height_cm)}
                {' · '}
                              {formatKg(activeLine.weight_kg)}
                              {activeLine.remainingStock != null && binStockChanges(activeLine).length === 0
                                ? ` · ${vi ? 'Tồn kệ còn' : 'Bin left'} ${activeLine.remainingStock}`
                                : ''}
                              {activeLine.short_allowed_quantity > 0
                                ? vi
                                  ? ` · Đã lấy ${activeLine.qtyPicked}/${activeLine.quantity} (khách đồng ý thiếu ${activeLine.short_allowed_quantity})`
                                  : ` · Picked ${activeLine.qtyPicked}/${activeLine.quantity} (allowed short ${activeLine.short_allowed_quantity})`
                                : ''}
              </p>
            </div>
          </div>

                        {waitingExpress && group?.customerConfirmation ? (
                          <Alert
                            tone="warning"
                            className="mt-4"
                            title={
                              vi
                                ? `Đang chờ khách — ${formatExpressWaitRemaining(group.customerConfirmation.deadlineAt, true, waitTick)}`
                                : `Waiting for customer — ${formatExpressWaitRemaining(group.customerConfirmation.deadlineAt, false, waitTick)}`
                            }
                          >
                            {vi
                              ? 'Hỏa tốc thiếu hàng: chưa hoàn tất lấy / báo thiếu thêm trong lúc chờ. Quá hạn hệ thống tự hủy đơn thiếu.'
                              : 'Express short pick: complete / report-missing stay off while waiting. Past the deadline, short orders cancel.'}
                          </Alert>
                        ) : null}

                        {handoff ? (
                          <p className="mt-5 rounded-md bg-surface-alt px-3 py-2.5 text-sm text-ink">
                            {vi
                              ? `Đã lấy ${activeLine.qtyPicked}/${activeLine.quantity} trên phiếu này. Không quét thêm ở kho.`
                              : `Picked ${activeLine.qtyPicked}/${activeLine.quantity} on this slip. Scanning is off.`}
                          </p>
                        ) : (
                        <>
                        {pickDone ? (
                          <div className="mt-4 rounded-lg border-2 border-success bg-success-soft p-4">
                            <p className="flex items-center gap-2 text-base font-semibold text-success">
                              <CheckCircle2 className="size-5 shrink-0" aria-hidden />
                              {vi
                                ? lines.some((line) => line.short_allowed_quantity > 0)
                                  ? `Đủ để hoàn tất ${String(pickedCount)}/${String(lines.length)} món (có món khách đồng ý thiếu)`
                                  : `Đã lấy đủ ${String(lines.length)}/${String(lines.length)} món`
                                : lines.some((line) => line.short_allowed_quantity > 0)
                                  ? `${String(pickedCount)}/${String(lines.length)} SKUs ready (customer accepted shortages)`
                                  : `All ${String(lines.length)} SKUs picked`}
                            </p>
                            <p className="mt-1 text-sm text-ink">
                              {vi
                                ? unclaimedTarget
                                  ? 'Nhận việc trước, rồi bấm «Hoàn tất lấy hàng» để chuyển nhóm cho nhân viên đóng gói.'
                                  : `${doneHint} Nhóm chuyển sang hàng chờ của nhân viên đóng gói.`
                                : 'Bring the trays to the packing desk, then complete picking to hand the group to packing.'}
                            </p>
                            <Button
                              size="lg"
                              icon={<CheckCircle2 />}
                              className="mt-3 h-12 w-full text-base"
                              disabled={completeBlocked}
                              onClick={() => setCompleteOpen(true)}
                            >
                              {vi ? 'Hoàn tất lấy hàng' : 'Complete picking'}
                            </Button>
                          </div>
                        ) : activeLine.bin_location_id && isBinAssigned(activeLine.bin_code) ? (
                          <div className="mt-4">
                            <p className="mb-1.5 text-xs font-medium text-ink-muted">
                              {vi ? 'Mã kệ để đối chiếu khi quét' : 'Bin code to match when scanning'}
                            </p>
                            <BarcodeGraphic code={activeLine.bin_code} />
                          </div>
                        ) : (
                          <div className="mt-5 rounded-md border border-dashed border-warning/40 bg-warning-soft px-3 py-2.5 text-center text-xs font-medium text-warning">
                            {vi
                              ? 'SKU chưa được gán ô — liên hệ Admin. Nút quét đang khóa.'
                              : 'This SKU has no bin. Scanning is locked until an admin assigns one.'}
                          </div>
                        )}
                        <div className="mt-5 space-y-3 rounded-md border border-line bg-surface-alt p-3.5 sm:p-4">
                          {/* Ẩn chứ không gỡ khi lấy đủ: giữ nguyên nối điện thoại bên dưới để điện thoại bấm Hoàn tất. */}
                          <div className={pickDone ? 'hidden' : undefined}>
                            <label
                              htmlFor="barcode-input"
                              className="block text-xs font-medium text-ink"
                            >
                              {vi
                                ? 'Quét mã kệ/SKU'
                                : 'Scan bin code or SKU (type if the label is unreadable)'}
                            </label>
                            <div className="mt-1.5 flex items-center gap-2">
                              <Input
                                id="barcode-input"
                                value={scanInput}
                                onChange={(e) => applyScan(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    if (canConfirmItem) void handlePickItem()
                                  }
                                }}
                                placeholder={
                                  activeLine.bin_location_id
                                    ? `${vi ? 'Quét hoặc nhập' : 'Scan or type'} ${activeLine.bin_code || activeLine.sku}`
                                    : ''
                                }
                                disabled={!canPickItems(status) || !activeLine.bin_location_id}
                                // Chữ gợi ý nhỏ, nhạt, không đậm để không bị tưởng là mã đã quét.
                                className="h-12 min-w-0 flex-1 font-mono text-base font-semibold placeholder:font-sans placeholder:text-sm placeholder:font-normal"
                              />
                              {isVerified ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-success-soft px-2 py-1 text-xs font-semibold text-success">
                                  <Check className="h-3 w-3 stroke-[3]" />
                                  {scanMatch ? pickScanLabel(scanMatch, vi) : vi ? 'Đã khớp' : 'Matched'}
                                </span>
                              ) : (
                                <Button
                                  variant="secondary"
                                  size="lg"
                                  className="h-12 shrink-0"
                                  onClick={() => {
                                    setScanInput(activeLine.sku)
                                    setScanMethod('manual')
                                  }}
                                  disabled={!canPickItems(status) || !activeLine.bin_location_id}
                                >
                                  {vi ? 'Nhập SKU' : 'Type SKU'}
                                </Button>
                              )}
                            </div>
          </div>
                          {canPickItems(status) ? (
                            <PhoneScanLink
                              vi={vi}
                              label={group?.groupCode ? `Lấy hàng ${displayRef(group.groupCode)}` : 'Lấy hàng'}
                              onCodes={pickFromPhone}
                              board={phoneBoard}
                            />
                          ) : null}
                          {scanMatch?.kind === 'other_bin' ? (
                            <p className="text-xs font-medium text-warning">
                              {vi
                                ? `Lấy từ ô ${scanMatch.code} (còn ${String(scanMatch.quantityOnHand)}) thay ô chính ${activeLine.bin_code || '—'}.`
                                : `Picking from bin ${scanMatch.code} (${String(scanMatch.quantityOnHand)} left) instead of main bin ${activeLine.bin_code || '—'}.`}
                            </p>
                          ) : null}

                          <div className={cn('grid grid-cols-1 gap-2.5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-end', pickDone && 'hidden')}>
                            <div className="flex flex-col items-center gap-1 sm:items-start">
                              <span className="text-xs font-medium text-ink-muted">
                                {vi ? 'Lấy lần này / còn cần' : 'This pick / still needed'}
                              </span>
                              <div className="flex items-center justify-center gap-1 sm:justify-start">
                              <Button
                                variant="secondary"
                                iconOnly
                                aria-label={vi ? 'Giảm số lượng' : 'Decrease'}
                                onClick={() => setCurrentQty((prev) => Math.max(1, prev - 1))}
                                disabled={currentQty <= 1 || !canPickItems(status)}
                                className="size-12"
                              >
                                <Minus />
                              </Button>
                              <div className="flex h-12 min-w-[96px] items-baseline justify-center gap-1 rounded-lg border border-line bg-surface px-3 pt-2.5 font-mono">
                                <span className="text-lg font-bold leading-none">{currentQty}</span>
                                <span className="text-sm text-ink-subtle">/ {remainingForActive}</span>
            </div>
                              <Button
                                variant="secondary"
                                iconOnly
                                aria-label={vi ? 'Tăng số lượng' : 'Increase'}
                                onClick={() => setCurrentQty((prev) => Math.min(remainingForActive, prev + 1))}
                                disabled={currentQty >= remainingForActive || !canPickItems(status)}
                                className="size-12"
                              >
                                <Plus />
                              </Button>
                              </div>
                            </div>
                            <Button
                              disabled={!canConfirmItem}
                              loading={busy}
                              icon={<CheckCircle2 />}
                              onClick={() => void handlePickItem()}
                              className="h-12 w-full text-base"
                            >
                              {busy ? (vi ? 'Đang ghi…' : 'Saving…') : vi ? 'Xác nhận lấy' : 'Confirm SKU pick'}
                            </Button>
                          </div>
                        </div>

                        {!canConfirmItem && canPickItems(status) && !pickDone ? (
                          <p className="mt-2 text-xs text-ink-subtle">
                            {!warehouseId
                              ? vi
                                ? 'Cần mã kho trước khi trừ tồn.'
                                : 'A warehouse id is required before decrementing stock.'
                              : !isVerified
                                ? vi
                                  ? 'Quét đúng mã kệ hoặc SKU.'
                                  : 'Scan the bin code or seller SKU.'
                                : remainingForActive <= 0
                                  ? vi
                                    ? 'SKU này đã lấy đủ số lượng trên phiên hiện tại.'
                                    : 'This SKU is already fully picked in this session.'
                                  : null}
                          </p>
          ) : null}
                        </>
                        )}

                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-line bg-surface p-8 text-center text-sm text-ink-muted">
                        {vi
                          ? handoff
                            ? 'Chọn một SKU bên phải để xem đã lấy bao nhiêu.'
                            : 'Chọn một SKU trong danh sách bên phải để bắt đầu quét.'
                          : handoff
                            ? 'Select a SKU on the right to see how many were picked.'
                            : 'Select a SKU from the list to start scanning.'}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-5">
                    <div className="rounded-lg border border-line bg-surface p-5 shadow-sm sm:p-6 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
                      <div className="border-b border-line pb-3">
                        <h3 className="font-bold text-ink">
                          {vi ? 'Danh sách lấy hàng' : 'Picking list'}
                        </h3>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {pickProgressLabel({
                            vi,
                            pickedCount,
                            lineCount: lines.length,
                            pickedUnits,
                            totalUnits,
                          })}
                        </p>
                        <div
                          className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={totalUnits}
                          aria-valuenow={pickedUnits}
                        >
                          <div
                            className="h-full rounded-full bg-success transition-[width]"
                            style={{
                              width: `${totalUnits > 0 ? Math.min(100, Math.round((pickedUnits / totalUnits) * 100)) : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                      <div className="mt-3 space-y-2">
                        {lines.map((line) => {
                          const done = line.qtyPicked >= line.quantity
                          const selected = line.key === activeLine?.key
                          const lineDamages = (damageEvents[line.group_id] ?? []).filter((event) => event.sku === line.sku)
                          const damagedTotal = lineDamages.reduce((sum, event) => sum + event.quantity, 0)
                          const firstDamageAt = lineDamages.length > 0 ? Math.min(...lineDamages.map((event) => event.at)) : 0
                          const replaced = pickEvents
                            .filter(
                              (event) =>
                                event.groupId === line.group_id &&
                                event.at > firstDamageAt &&
                                (event.sku === line.sku || event.sku === line.master_sku),
                            )
                            .reduce((sum, event) => sum + event.quantity, 0)
                          const damagedQty = done || firstDamageAt === 0 ? 0 : Math.max(0, damagedTotal - replaced)
                          const lineGroup = pickGroups.find((row) => row.id === line.group_id)
                          const missing =
                            lineGroup?.fulfillmentStatus === 'partial_needs_review' && lineGroup.missingReport?.sku === line.sku
                              ? lineGroup.missingReport
                              : null
                          return (
                            <div
                              key={line.key}
                              className={pickListRowClass({
                                done,
                                selected,
                                damaged: damagedQty > 0,
                                missing: Boolean(missing),
                              })}
                            >
                            <Button
                              variant="ghost"
                              onClick={() => selectLine(line)}
                              aria-pressed={selected}
                              className="h-auto w-full justify-start gap-3 rounded-none border-0 bg-transparent px-3 py-2.5 text-left font-normal text-ink hover:bg-transparent [&_svg]:size-3.5"
                            >
                              {done ? (
                                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-success text-white">
                                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                                </div>
                              ) : (
                                <div className="h-6 w-6 rounded-full border-2 border-line-strong" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-mono text-xs font-bold text-ink">
                                  {line.sku}
                                </p>
                                {line.master_sku ? (
                                  <p className="truncate text-xs font-medium text-primary">
                                    {vi ? 'Tồn chung' : 'Pooled'} {line.master_sku}
                                  </p>
                                ) : null}
                                <div className="mt-1 truncate">
                                  <LocationBadge
                                    binCode={line.bin_code}
                                    zoneCode={line.zone_code}
                                  />
                                </div>
                                <BinStockLines line={line} vi={vi} className="mt-1" />
                                {line.oldest_lot ? (
                                  <p className="mt-0.5 truncate text-xs text-ink-muted">
                                    {formatLotReceived(
                                      line.oldest_lot.lot_code,
                                      line.oldest_lot.received_at,
                                      vi,
                                    )}
                                  </p>
                                ) : null}
                                <AllocationChips
                                  line={line}
                                  trays={trays}
                                  counts={trayCounts}
                                  onOpen={() => openTrayEditor(line)}
                                />
              </div>
                              <span className="shrink-0 font-mono text-xs font-bold text-ink">
                                {line.qtyPicked}/{line.quantity}
                              </span>
                            </Button>
                            {damagedQty > 0 || missing ? (
                              <div
                                className={cn(
                                  'flex items-center gap-2 border-t px-3 py-2 text-xs',
                                  damagedQty > 0 ? 'border-danger/30' : 'border-warning/40',
                                )}
                              >
                                <AlertTriangle
                                  aria-hidden
                                  className={cn('size-3.5 shrink-0', damagedQty > 0 ? 'text-danger' : 'text-warning')}
                                />
                                <span className="min-w-0 flex-1 font-medium text-ink">
                                  {missing
                                    ? vi ? `Thiếu hàng ×${String(missing.quantity)} — chờ lấy bổ sung` : `Missing ×${String(missing.quantity)} — waiting for stock`
                                    : vi ? `Hàng hỏng ×${String(damagedQty)} — chờ lấy món thay` : `Damaged ×${String(damagedQty)} — pick a replacement`}
                                </span>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={
                                    busy ||
                                    Boolean(missing && lineGroup?.customerConfirmation) ||
                                    isWaitingExpressCustomer(lineGroup?.customerConfirmation)
                                  }
                                  title={
                                    isWaitingExpressCustomer(lineGroup?.customerConfirmation) ||
                                    (missing && lineGroup?.customerConfirmation)
                                      ? vi
                                        ? 'Đang chờ khách xác nhận giao thiếu'
                                        : 'Waiting for the customer'
                                      : undefined
                                  }
                                  onClick={() => {
                                    if (missing && lineGroup) void handleResumeMissing(lineGroup, line)
                                    else prepareReplacement(line, damagedQty)
                                  }}
                                >
                                  {vi ? 'Xử lý' : 'Handle'}
                                </Button>
                              </div>
                            ) : null}
                            </div>
                          )
                        })}
                      </div>
                      {group && warehouseId ? (
                        <div className="mt-4 border-t border-line pt-4">
                          <Button
                            variant="secondary"
                            icon={<Printer />}
                            className="w-full"
                            onClick={() => {
                              void (async () => {
                                try {
                                  await openWarehouseDocument(
                                    pickingListDocumentPath(warehouseId, group.id),
                                  )
                                } catch (err: unknown) {
                                  setActionError(formatApiError(err))
                                }
                              })()
                            }}
                          >
                            {vi ? 'In danh sách lấy hàng' : 'Print picking list'}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
          </div>



      {damagedKey ? (
        <ReportDamagedDialog
          vi={vi}
          candidates={damagedCandidates}
          initialKey={damagedKey}
          busy={busy}
          canSubmit={Boolean(warehouseId)}
          error={damagedError}
          returnsToPicking={damagedCandidates.some(
            (c) => (pickGroups.find((row) => row.id === c.groupId) ?? group)?.fulfillmentStatus === 'picked',
          )}
          onClose={() => setDamagedKey(null)}
          onSubmit={(input) => void handleReportDamaged(input)}
        />
      ) : null}

      <ConfirmDialog
        open={completeOpen}
        title={vi ? 'Hoàn tất lấy hàng' : 'Complete picking'}
        description={
          allScanned
            ? vi
              ? 'Đã quét đủ mọi SKU trên phiên này. Xác nhận chuyển nhóm sang «Đã lấy xong».'
              : 'Every SKU is scanned in this session. Confirm moving the group to picked.'
            : vi
              ? `Mới quét ${pickedCount}/${lines.length} SKU. Vẫn có thể xác nhận cả nhóm (Cách B — không theo dõi từng món).`
              : `${pickedCount}/${lines.length} SKUs scanned. You can still complete the whole group (simple path).`
        }
        confirmLabel={vi ? 'Xác nhận đã lấy xong' : 'Mark picked'}
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        loading={busy}
        onConfirm={() => void handleCompletePick()}
        onCancel={() => setCompleteOpen(false)}
      >
        {trayShortfalls.length > 0 ? (
          <Alert tone="warning" className="mt-3">
            {vi
              ? `Còn ${trayShortfalls.length} khay chưa xếp đủ (${trayShortfalls
                  .map((tray) => tray.label)
                  .join(', ')}). Đây chỉ là đếm tay trên phiên — vẫn có thể hoàn tất.`
              : `${trayShortfalls.length} tray(s) still short (${trayShortfalls
                  .map((tray) => tray.label)
                  .join(', ')}). Session-only counts — you can still complete.`}
          </Alert>
        ) : null}
      </ConfirmDialog>

      <Modal
        open={trayPickOpen}
        onClose={closeTrayDialog}
        closeLabel={vi ? 'Đóng' : 'Close'}
        title={pendingTray?.mode === 'move' ? (vi ? 'Chuyển số giữa các khay' : 'Move counts between trays') : vi ? 'Xếp vào khay nào?' : 'Which trays?'}
        description={
          vi
            ? 'SKU này thuộc nhiều đơn. Gõ số cái bỏ vào từng khay — chỉ đếm trên máy này, không gửi lên máy chủ.'
            : 'This SKU belongs to more than one order. Enter how many go in each tray. Counted on this device only.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={closeTrayDialog}>
              {vi ? 'Bỏ qua' : 'Skip'}
            </Button>
            <Button onClick={confirmTrayPick} disabled={!trayDraftValid}>
              {vi ? 'Lưu khay' : 'Save trays'}
            </Button>
          </>
        }
      >
        {(() => {
          const line = lines.find((row) => row.key === pendingTray?.lineKey)
          const allocations = line?.order_allocations ?? []
          const sum = allocations.reduce((acc, row) => acc + (trayDraft[row.order_id] ?? 0), 0)
          const limit = pendingTray?.qty ?? 0
          return (
            <div className="space-y-2">
              <p className="font-mono text-sm font-semibold">{line?.sku}</p>
              <p className={cn('text-sm', trayDraftValid ? 'text-ink-muted' : 'font-medium text-danger')}>
                {pendingTray?.mode === 'move'
                  ? vi
                    ? `Đã xếp ${sum} / đã lấy ${limit} cái.`
                    : `Placed ${sum} of ${limit} picked.`
                  : vi
                    ? `Vừa quét ${limit} cái — đã chia ${sum}.`
                    : `Just scanned ${limit} — assigned ${sum}.`}
              </p>
              {allocations.map((row) => {
                const tray = trays.find((item) => item.groupId === line?.group_id && item.orderId === row.order_id)
                const already = line && pendingTray?.mode === 'scan' ? (trayCounts[trayCountKey(line, row.order_id)] ?? 0) : 0
                return (
                  <div
                    key={row.order_id}
                    className={cn('flex items-center justify-between gap-3 rounded border px-3 py-2', recipientChipClass(row.recipient_name))}
                  >
                    <span className="min-w-0 text-sm">
                      <span className="font-bold">{tray?.label ?? '?'}</span>
                      {' · '}
                      {row.recipient_name || '—'}
                      <span className="block text-xs opacity-80">
                        {vi ? `Cần ${row.quantity}` : `Needs ${row.quantity}`}
                        {already > 0 ? (vi ? `, đã xếp ${already}` : `, placed ${already}`) : ''}
                      </span>
                    </span>
                    <CountInput
                      aria-label={vi ? `Số cái vào khay ${tray?.label ?? ''}` : `Items in tray ${tray?.label ?? ''}`}
                      wrapperClassName="w-20 shrink-0"
                      min={0}
                      max={Math.max(0, row.quantity - already)}
                      value={trayDraft[row.order_id] ?? 0}
                      onChange={(e) =>
                        setTrayDraft((prev) => ({
                          ...prev,
                          [row.order_id]: Math.max(0, Math.min(row.quantity - already, Math.floor(Number(e.target.value) || 0))),
                        }))
                      }
                    />
                  </div>
                )
              })}
            </div>
          )
        })()}
      </Modal>

      <ConfirmDialog
        open={returnOpen}
        title={vi ? 'Ghi nhận hoàn hàng' : 'Record return'}
        description={
          vi
            ? 'Dùng khi hàng hoàn về kho (sau shipped/delivered). Không dùng lúc đang lấy hàng — lúc đó hãy báo thiếu hàng.'
            : 'For goods returning after ship/deliver. During picking, report missing instead.'
        }
        confirmLabel={vi ? 'Xác nhận hoàn' : 'Confirm return'}
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        loading={busy}
        onConfirm={() => void handleReturn()}
        onCancel={() => setReturnOpen(false)}
      />

      <Modal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        closeLabel={vi ? 'Đóng' : 'Close'}
        title={vi ? 'Phân công nhân viên kho' : 'Assign warehouse staff'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignOpen(false)}>
              {vi ? 'Hủy' : 'Cancel'}
            </Button>
            <Button
              icon={<UserCheck />}
              loading={busy}
              onClick={() => void handleAssign()}
              disabled={
                assignMode === 'manual' &&
                (!selectedStaffId || staffList.some((row) => row.staffId === selectedStaffId && row.onLeave))
              }
            >
              {vi ? 'Xác nhận phân công' : 'Confirm assignment'}
            </Button>
          </>
        }
      >
        <Tabs value={assignMode} onValueChange={(next) => setAssignMode(next as 'auto' | 'manual')}>
          <TabsList variant="segmented">
            <TabsTrigger value="auto">{vi ? 'Tự động (ít việc nhất)' : 'Auto (least busy)'}</TabsTrigger>
            <TabsTrigger value="manual">{vi ? 'Chọn tay' : 'Manual'}</TabsTrigger>
          </TabsList>
        </Tabs>
        {assignMode === 'manual' ? (
          <div className="mt-3 space-y-2">
            <Input
              aria-label={vi ? 'Tìm nhân viên' : 'Search staff'}
              value={staffQuery}
              onChange={(e) => setStaffQuery(e.target.value)}
              placeholder={vi ? 'Tìm tên hoặc email' : 'Search name or email'}
            />
            <div className="max-h-56 space-y-1 overflow-auto">
              {staffLoading ? (
                <p className="p-3 text-sm text-ink-muted">{vi ? 'Đang tìm…' : 'Searching…'}</p>
              ) : staffList.length === 0 ? (
                <p className="p-3 text-sm text-ink-subtle">
                  {vi ? 'Không tìm thấy nhân viên kho.' : 'No warehouse staff found.'}
                </p>
              ) : (
                staffList.map((staff) => {
                  const blocked = staff.onLeave
                  return (
                  <label
                    key={staff.staffId}
                    className={cn(
                      'flex items-center justify-between rounded-md border px-3 py-2 text-sm',
                      blocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                      selectedStaffId === staff.staffId ? 'border-primary bg-primary-soft' : 'border-line',
                    )}
                    onClick={(event) => {
                      if (blocked) {
                        event.preventDefault()
                        return
                      }
                      setSelectedStaffId(staff.staffId)
                    }}
                  >
                    <span>
                      <span className="font-semibold">{staff.fullName}</span>
                      <span className="ml-2 text-ink-muted">{staff.email}</span>
                      {blocked ? (
                        <span className="ml-2 text-xs font-medium text-warning">
                          {vi ? 'đang nghỉ phép' : 'on leave'}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="text-ink-muted">
                        {staff.activeWorkload} {vi ? 'việc' : 'jobs'}
                      </span>
                      <Radio
                        name="staff"
                        checked={selectedStaffId === staff.staffId}
                        disabled={blocked}
                        onChange={() => {
                          if (!blocked) setSelectedStaffId(staff.staffId)
                        }}
                      />
                    </span>
                  </label>
                  )
                })
              )}
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-ink-muted">
            {vi
              ? 'Hệ thống chọn Warehouse Staff đang ít việc nhất (hòa điểm thì ưu tiên người được gán lâu nhất).'
              : 'The backend picks the least-busy warehouse staff (oldest assignment as tie-break).'}
          </p>
        )}
      </Modal>
    </>
  )
}
