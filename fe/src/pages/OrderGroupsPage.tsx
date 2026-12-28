import { useAbortPrevious } from '../hooks/useAbortPrevious'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUp,
  Check,
  Clock3,
  Copy,
  ExternalLink,
  History,
  Layers,
  Package,
  RefreshCw,
  Search,
  Store,
  Zap,
} from 'lucide-react'
import {
  getOrderGroupById,
  listOrderGroups,
  type GroupListParams,
} from '../api/order-groups.api'
import {
  getOrderGroupTimeline,
  historyShippingLine,
  type HistoryItem,
} from '../api/history.api'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { Spinner, LoadingSkeleton } from '../components/ui/Spinner'
import { StatusBadge } from '../components/ui/StatusBadge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { Tooltip } from '../components/ui/Tooltip'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { cn } from '../lib/cn'
import { formatApiError, isRequestCanceled } from '../lib/api'
import { useShortageCount } from '../hooks/useShortageCount'
import { useDeadlineTick } from '../hooks/useDeadlineTick'
import {
  isFullyInactiveGroup,
  isPartiallyCanceledGroup,
  type OrderGroup,
} from '../types/order-groups'
import { formatDateTime } from '../utils/format'
import { displayRef } from '../utils/displayRef'
import { useLocalQueuePagination } from '../hooks/useLocalQueuePagination'
import { Pagination } from '../components/ui/Pagination'
import { GroupOpsPanel } from './order-groups/GroupOpsPanel'
import { GroupReason, OrderCountCell } from './order-groups/GroupConsolidation'
import { GroupDetailBody } from './order-groups/GroupDetailBody'
import { groupPlatformsLabel } from './order-groups/group-platforms'
import { GroupSummaryCards } from './order-groups/GroupSummaryCards'
import { NO_FILTER, isExpressPackOverdue, type GroupFilter } from './order-groups/group-summary'
import { AssignPickerDialog } from './order-groups/AssignPickerDialog'
import { GroupNextStep } from './order-groups/GroupNextStep'
import { GroupStageTabs } from './order-groups/GroupStageTabs'
import { isGroupStageId, isKnownGroupStatus, stageById } from './order-groups/group-stages'
import { MARKETPLACE_PLATFORMS, platformName } from '../lib/platforms'
import { canAccessPath, isOwnGroupsRole } from '../lib/rbac'
import { UserRole } from '../types/auth'
import { PhotoThumbs } from '../components/ui/PhotoThumbs'
import {
  expressWaitUrgent,
  formatExpressWaitRemaining,
  formatShortItemLine,
  isWaitingCustomer,
  isWaitingExpressCustomer,
} from '../lib/express-shortage'

function toIso(value: string | Date | null | undefined): string | null {
  if (!value) return null
  return typeof value === 'string' ? value : new Date(value).toISOString()
}

function formatCompactDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const pad = (n: number) => String(n).padStart(2, '0')
  const sameYear = d.getFullYear() === new Date().getFullYear()
  const datePart = sameYear
    ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`
    : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${datePart}`
}

function groupMatchesSearch(group: OrderGroup, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const parts = [
    group.id,
    group.groupCode ?? '',
    group.platform,
    group.shopId,
    ...group.recipientNames,
    ...group.orders.flatMap((order) => [
      order.id,
      order.platformOrderId,
      order.recipientName,
      order.recipientPhone,
    ]),
  ]
  return parts.some((part) => part.toLowerCase().includes(q))
}

function RegroupLinkChips({
  group,
  vi,
  onOpen,
}: {
  group: OrderGroup
  vi: boolean
  /** Không truyền = chỉ xem, không có nút sang nhóm khác. */
  onOpen?: (id: string) => void
}) {
  const jump = (id: string, label: string) => (
    <Button
      variant="secondary"
      size="sm"
      className="h-6 rounded-full px-2 text-xs"
      onClick={(event) => {
        event.stopPropagation()
        onOpen?.(id)
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {label}
    </Button>
  )
  return (
    <>
      {group.hasMaskedRecipientName ? <Badge tone="neutral">{vi ? 'Tên bị che' : 'Masked name'}</Badge> : null}
      {onOpen && group.mergedIntoGroupId
        ? jump(
            group.mergedIntoGroupId,
            vi ? 'Mở nhóm đích' : 'Open merged group',
          )
        : null}
      {onOpen && group.splitFromGroupId
        ? jump(
            group.splitFromGroupId,
            vi ? 'Mở nhóm gốc' : 'Open original group',
          )
        : null}
    </>
  )
}

/** Nhãn phụ đi kèm trạng thái nhóm: hủy một phần / hủy hết (tránh lặp khi trạng thái đã là Đã hủy). */
function CancelBadges({ group, vi }: { group: OrderGroup; vi: boolean }) {
  return (
    <>
      {isPartiallyCanceledGroup(group) ? <Badge tone="warning">{vi ? 'Một phần đã hủy' : 'Partial cancel'}</Badge> : null}
      {isFullyInactiveGroup(group) && group.fulfillmentStatus !== 'canceled' ? (
        <Badge tone="danger">{vi ? 'Đã hủy hết' : 'All canceled'}</Badge>
      ) : null}
    </>
  )
}

/** Nhóm còn ở bước lấy hàng thì mới giao / đổi được người lấy. */
const PICKER_REASSIGNABLE = ['awaiting_packaging', 'picking', 'partial_needs_review']

/** Hai dòng "Lấy: …" và "Đóng: …" trong cột Người làm của bảng. */
function AssigneeLines({ group, vi }: { group: OrderGroup; vi: boolean }) {
  const line = (label: string, name: string | null) => (
    <p className="flex w-max max-w-[8.5rem] items-baseline gap-1 max-sm:max-w-full">
      <span className="shrink-0 text-ink-subtle">{label}</span>
      <span className={name ? 'text-ink' : 'text-ink-subtle italic'}>{name ?? (vi ? 'Chưa phân công' : 'Unassigned')}</span>
    </p>
  )
  return (
    <div className="space-y-0.5 text-xs">
      {line(vi ? 'Lấy' : 'Pick', group.assignedStaffName)}
      {line(vi ? 'Đóng' : 'Pack', group.assignedPackerName)}
    </div>
  )
}

const AWAITING_REVIEW = 'partial_needs_review'


/** Bộ lọc của trang lưu trên địa chỉ: `?status=picking&express=1&shortage=1&overdue=1&due_soon=1&platform=tiki` (kiểu `GroupFilter`). */
function readFilter(params: URLSearchParams): GroupFilter {
  const status = params.get('status')
  const stage = params.get('stage')
  const knownStatus = isKnownGroupStatus(status) ? status : null
  return {
    status: knownStatus,
    stage: !knownStatus && isGroupStageId(stage) ? stage : null,
    express: params.get('express') === '1',
    shortage: params.get('shortage') === '1',
    overdue: params.get('overdue') === '1',
    dueSoon: params.get('due_soon') === '1',
    platform: MARKETPLACE_PLATFORMS.find((id) => id === params.get('platform')) ?? null,
  }
}

/** "Thiếu hàng" = thiếu tồn HOẶC đang chờ duyệt vì báo thiếu lúc lấy. */
function isShortage(group: OrderGroup): boolean {
  return group.stockShortage || group.fulfillmentStatus === AWAITING_REVIEW
}

/** BE không lọc được "thiếu tồn HOẶC chờ duyệt" nên lọc Thiếu hàng ở tab Tất cả gọi 2 lần rồi gộp. */
async function fetchGroups(
  filter: GroupFilter,
  signal: AbortSignal,
  extra: GroupListParams = {},
): Promise<OrderGroup[]> {
  // Chặng gồm nhiều trạng thái: hỏi từng trạng thái rồi gộp, mới nhất lên đầu.
  const stage = filter.status ? null : stageById(filter.stage)
  if (stage) {
    const parts = await Promise.all(
      stage.statuses.map((item) => fetchGroups({ ...filter, stage: null, status: item.status }, signal, extra)),
    )
    return parts.flat().sort((a, b) => (toIso(b.createdAt) ?? '').localeCompare(toIso(a.createdAt) ?? ''))
  }
  const params: GroupListParams = {
    ...extra,
    ...(filter.status ? { fulfillment_status: filter.status } : {}),
    ...(filter.express ? { order_priority: 'express' } : {}),
    ...(filter.platform ? { platform: filter.platform } : {}),
    // Bỏ nhóm mẫu để số nhóm bằng đúng số Hỏa tốc quá hạn, sắp hạn ở Tổng quan.
    ...(filter.overdue ? { is_overdue: true, hide_demo: true } : {}),
    ...(filter.dueSoon ? { is_due_soon: true, hide_demo: true } : {}),
  }
  // Tab "Thiếu, chờ quyết định" vốn đã thuộc nhóm thiếu hàng, không cần lọc thêm.
  if (!filter.shortage || filter.status === AWAITING_REVIEW) return listOrderGroups(params, { signal })
  // Tìm theo mã: BE tìm một lần rồi lọc lại ở đây.
  if (params.q) {
    const found = await listOrderGroups(params, { signal })
    return found.filter(isShortage)
  }
  if (filter.status) return listOrderGroups({ ...params, stock_shortage: true }, { signal })
  const [short, review] = await Promise.all([
    listOrderGroups({ ...params, stock_shortage: true }, { signal }),
    listOrderGroups({ ...params, fulfillment_status: AWAITING_REVIEW }, { signal }),
  ])
  const seen = new Set(review.map((g) => g.id))
  return [...review, ...short.filter((g) => !seen.has(g.id))]
}

export function OrderGroupsPage() {
  const { locale } = usePortal()
  const { session, features } = useAuth()
  const vi = locale === 'vi'
  const role = session?.role
  const canRegroupRoles =
    role === UserRole.ADMIN ||
    role === UserRole.SHIPPING_COORDINATOR ||
    role === UserRole.STORE_OWNER
  const [searchParams, setSearchParams] = useSearchParams()
  const filterKey = searchParams.toString()
  const filter = useMemo(() => readFilter(new URLSearchParams(filterKey)), [filterKey])
  const filtered = Object.values(filter).some(Boolean)
  /** Mở đúng một nhóm từ trang khác (`?group=<id>`), kể cả khi nhóm nằm ngoài danh sách đã tải. */
  const linkedGroupId = searchParams.get('group')
  /** Nhân viên kho / đóng gói: chỉ nhóm giao cho mình, chỉ xem. */
  const ownOnly = isOwnGroupsRole(role)
  const shortageCount = useShortageCount(!ownOnly)
  const pageTitle = vi ? 'Nhóm đơn' : 'Order groups'

  const [groups, setGroups] = useState<OrderGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(linkedGroupId)
  const [detail, setDetail] = useState<OrderGroup | null>(null)
  const waitingExpressTick = useDeadlineTick(
    isWaitingExpressCustomer(detail?.customerConfirmation) ||
      groups.some((g) => isWaitingExpressCustomer(g.customerConfirmation)),
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [remoteGroups, setRemoteGroups] = useState<OrderGroup[] | null>(null)
  const [remoteSearching, setRemoteSearching] = useState(false)
  const [inlineTimeline, setInlineTimeline] = useState<HistoryItem[]>([])
  const [inlineTimelineLoading, setInlineTimelineLoading] = useState(false)
  const [inlineTimelineOpen, setInlineTimelineOpen] = useState(false)
  const [timelineTick, setTimelineTick] = useState(0)
  const [copiedCode, setCopiedCode] = useState(false)
  /** Tăng sau mỗi lần tải danh sách để thẻ tóm tắt tải lại số đếm. */
  const [loadTick, setLoadTick] = useState(0)
  const [assignOpen, setAssignOpen] = useState(false)
  const canSeeSummary = role === UserRole.ADMIN || role === UserRole.STORE_OWNER
  const incidentsPath =
    role !== undefined && canAccessPath(role, '/app/admin/incidents', features) ? '/app/admin/incidents' : null

  const nextSignal = useAbortPrevious()

  /** Màn hẹp xếp chi tiết dưới bảng nên chọn xong phải cuộn xuống, không thì tưởng bấm không ăn. */
  function selectGroup(id: string): void {
    setSelectedId(id)
    if (typeof window.matchMedia !== 'function' || !window.matchMedia('(max-width: 1023px)').matches) return
    window.requestAnimationFrame(() => {
      document.getElementById('group-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function applyFilter(next: GroupFilter): void {
    const params = new URLSearchParams()
    if (next.status) params.set('status', next.status)
    else if (next.stage) params.set('stage', next.stage)
    if (next.express) params.set('express', '1')
    if (next.shortage) params.set('shortage', '1')
    if (next.overdue) params.set('overdue', '1')
    if (next.dueSoon) params.set('due_soon', '1')
    if (next.platform) params.set('platform', next.platform)
    setRemoteGroups(null)
    setSearchParams(params, { replace: true })
  }

  const load = useCallback(async () => {
    const signal = nextSignal()
    setLoading(true)
    setError(null)
    try {
      const rows = await fetchGroups(filter, signal, ownOnly ? { mine: true } : {})
      setGroups(rows)
      setSelectedId((prev) => {
        if (prev && (prev === linkedGroupId || rows.some((g) => g.id === prev))) return prev
        return rows[0]?.id ?? null
      })
    } catch (err: unknown) {
      if (isRequestCanceled(err)) return
      setError(formatApiError(err))
      setGroups([])
    } finally {
      if (!signal.aborted) {
        setLoading(false)
        setLoadTick((tick) => tick + 1)
      }
    }
  }, [filter, nextSignal, ownOnly, linkedGroupId])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
    }, 150)
    return () => window.clearTimeout(timer)
  }, [load])

  useEffect(() => {
    if (!selectedId) {
      const clearId = window.setTimeout(() => setDetail(null), 0)
      return () => window.clearTimeout(clearId)
    }
    const fromList =
      groups.find((g) => g.id === selectedId) ??
      remoteGroups?.find((g) => g.id === selectedId) ??
      null
    let cancelled = false
    let gotFull = false
    const timer = window.setTimeout(() => {
      if (!cancelled && !gotFull) setDetail(fromList)
    }, 0)
    void getOrderGroupById(selectedId, ownOnly ? { mine: true } : {})
      .then((full) => {
        gotFull = true
        if (!cancelled) setDetail(full)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [selectedId, groups, remoteGroups, ownOnly])

  useEffect(() => {
    if (!inlineTimelineOpen || !selectedId) {
      const clear = window.setTimeout(() => setInlineTimeline([]), 0)
      return () => window.clearTimeout(clear)
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      setInlineTimelineLoading(true)
      void getOrderGroupTimeline(selectedId)
        .then((res) => {
          if (!cancelled) setInlineTimeline(res.items)
        })
        .catch(() => {
          if (!cancelled) setInlineTimeline([])
        })
        .finally(() => {
          if (!cancelled) setInlineTimelineLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [inlineTimelineOpen, selectedId, timelineTick])

  const stats = useMemo(() => {
    const express = groups.filter((g) => g.orderPriority === 'express').length
    const overdue = groups.filter((g) => isExpressPackOverdue(g)).length
    const shortage = groups.filter((g) => g.stockShortage).length
    const review = groups.filter((g) => g.fulfillmentStatus === AWAITING_REVIEW).length
    const waitingCustomer = groups.filter((g) => isWaitingCustomer(g.customerConfirmation)).length
    return { total: groups.length, express, overdue, shortage, review, waitingCustomer }
  }, [groups])

  /** Chỉ sắp xếp hiển thị: quá hạn / thiếu hàng / hỏa tốc lên đầu — không đổi state `groups`. */
  const displayGroups = useMemo(() => {
    const base = searchQuery.trim()
      ? groups
      : groups.filter((group) => !group.mergedIntoGroupId)
    return [...base].sort((a, b) => {
      const aLate = isExpressPackOverdue(a)
      if (aLate !== isExpressPackOverdue(b)) return aLate ? -1 : 1
      if (a.stockShortage !== b.stockShortage) return a.stockShortage ? -1 : 1
      const aExpress = a.orderPriority === 'express' ? 1 : 0
      const bExpress = b.orderPriority === 'express' ? 1 : 0
      if (aExpress !== bExpress) return bExpress - aExpress
      return 0
    })
  }, [groups, searchQuery])

  const localVisibleGroups = useMemo(() => {
    if (!searchQuery.trim()) return displayGroups
    return displayGroups.filter((g) => groupMatchesSearch(g, searchQuery))
  }, [displayGroups, searchQuery])
  const visibleGroups =
    remoteGroups && localVisibleGroups.length === 0
      ? remoteGroups
      : localVisibleGroups
  const queuePaging = useLocalQueuePagination(visibleGroups)

  useEffect(() => {
    const query = searchQuery.trim()
    if (query.length < 4 || localVisibleGroups.length > 0) {
      const clear = window.setTimeout(() => setRemoteGroups(null), 0)
      return () => window.clearTimeout(clear)
    }
    let cancelled = false
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setRemoteSearching(true)
      void fetchGroups(filter, controller.signal, { q: query, ...(ownOnly ? { mine: true } : {}) })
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
  }, [searchQuery, localVisibleGroups.length, filter, ownOnly])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: pageTitle },
        ]}
      />

      <main className="flex-1 overflow-y-auto bg-surface-sunken portal-gutter py-6">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-4">
          <PageHeader
            title={pageTitle}
            description={ownOnly ? (vi ? 'Chỉ hiện nhóm đơn được giao cho bạn.' : 'Only the groups assigned to you.') : undefined}
            actions={
              <Button variant="secondary" loading={loading} icon={<RefreshCw />} onClick={() => void load()}>
                {vi ? 'Tải lại' : 'Refresh'}
              </Button>
            }
          />

          <GroupSummaryCards
            enabled={canSeeSummary}
            vi={vi}
            filter={filter}
            onApply={applyFilter}
            reloadKey={loadTick}
            incidentsPath={incidentsPath}
          />

          {/* Thu hẹp danh sách theo hai tầng: trạng thái (tab một dòng), rồi tìm kiếm và bộ lọc ngay bên dưới. */}
          <div className="flex flex-col gap-3">
            <GroupStageTabs vi={vi} filter={filter} onApply={applyFilter} />

            <div className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-80">
                <Input
                  aria-label={vi ? 'Tìm nhóm đơn' : 'Search order groups'}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={vi ? 'Tìm mã nhóm, mã đơn, người nhận…' : 'Search group, order, recipient…'}
                  prefix={<Search aria-hidden />}
                  suffix={remoteSearching ? <Spinner label={vi ? 'Đang tìm' : 'Searching'} /> : undefined}
                />
              </div>
              <div role="group" aria-label={vi ? 'Lọc thêm' : 'Extra filters'} className="flex flex-wrap items-center gap-2">
                <Button
                  variant={filter.express ? 'primary' : 'secondary'}
                  aria-pressed={filter.express}
                  icon={<Zap />}
                  onClick={() => applyFilter({ ...filter, express: !filter.express, overdue: false, dueSoon: false })}
                >
                  {vi ? 'Hỏa tốc' : 'Express'}
                </Button>
                {filter.overdue ? (
                  <Button
                    variant="primary"
                    aria-pressed
                    icon={<Clock3 />}
                    onClick={() => applyFilter({ ...filter, overdue: false })}
                  >
                    {vi ? 'Đã quá hạn' : 'Overdue'}
                  </Button>
                ) : null}
                {filter.dueSoon ? (
                  <Button
                    variant="primary"
                    aria-pressed
                    icon={<Clock3 />}
                    onClick={() => applyFilter({ ...filter, dueSoon: false })}
                  >
                    {vi ? 'Hỏa tốc sắp hạn' : 'Express due soon'}
                  </Button>
                ) : null}
                {filter.platform ? (
                  <Button
                    variant="primary"
                    aria-pressed
                    icon={<Store />}
                    onClick={() => applyFilter({ ...filter, platform: null })}
                  >
                    {vi ? 'Sàn' : 'Platform'} {platformName(filter.platform)}
                  </Button>
                ) : null}
                <Button
                  variant={filter.shortage ? 'primary' : 'secondary'}
                  aria-pressed={filter.shortage}
                  icon={<AlertTriangle />}
                  onClick={() => applyFilter({ ...filter, shortage: !filter.shortage })}
                >
                  {vi ? 'Thiếu hàng' : 'Shortage'}
                  {shortageCount && !filter.platform ? ` (${String(shortageCount)})` : ''}
                </Button>
                {filtered ? (
                  <Button variant="link" onClick={() => applyFilter(NO_FILTER)}>
                    {vi ? 'Bỏ lọc' : 'Clear filters'}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_328px] xl:grid-cols-[minmax(0,1fr)_360px]">
            {/* Danh sách */}
            <Card id="group-list" className="min-w-0 overflow-hidden scroll-mt-4">
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
                <h2 className="mr-1 text-sm font-semibold">{vi ? 'Danh sách nhóm' : 'Group list'}</h2>
                <Badge tone="neutral" className="gap-1.5 tabular-nums">
                  <Layers aria-hidden className="size-3.5" />
                  {vi ? `${stats.total} nhóm` : `${stats.total} groups`}
                </Badge>
                {!filter.express && stats.express > 0 ? (
                  <Badge tone="warning" className="gap-1.5 tabular-nums">
                    <Zap aria-hidden className="size-3.5" />
                    {vi ? `${stats.express} hỏa tốc` : `${stats.express} express`}
                  </Badge>
                ) : null}
                {stats.overdue > 0 ? (
                  <Badge tone="danger" className="gap-1.5 tabular-nums">
                    <AlertTriangle aria-hidden className="size-3.5" />
                    {vi ? `${stats.overdue} quá hạn` : `${stats.overdue} overdue`}
                  </Badge>
                ) : null}
                {stats.shortage > 0 ? (
                  <Badge tone="warning" className="gap-1.5 tabular-nums">
                    <AlertTriangle aria-hidden className="size-3.5" />
                    {vi ? `${stats.shortage} thiếu hàng` : `${stats.shortage} stock short`}
                  </Badge>
                ) : null}
                {stats.waitingCustomer > 0 ? (
                  <Badge tone="warning" className="gap-1.5 tabular-nums">
                    <Clock3 aria-hidden className="size-3.5" />
                    {vi ? `${stats.waitingCustomer} chờ khách` : `${stats.waitingCustomer} waiting on customer`}
                  </Badge>
                ) : null}
                {stats.review > 0 ? (
                  <Badge tone="danger" className="tabular-nums">
                    {vi ? `${stats.review} chờ duyệt lấy thiếu` : `${stats.review} awaiting review`}
                  </Badge>
                ) : null}
              </div>

              <div className="overflow-x-auto">
                {loading ? (
                  <LoadingSkeleton label={vi ? 'Đang tải nhóm đơn…' : 'Loading order groups…'} rows={6} className="p-4" />
                ) : error ? (
                  <Alert tone="danger" className="m-4">{error}</Alert>
                ) : groups.length === 0 && !searchQuery.trim() ? (
                  <EmptyState
                    className="m-4"
                    icon={<Package />}
                    title={
                      filtered
                        ? vi ? 'Không có nhóm nào khớp bộ lọc' : 'No groups match these filters'
                        : ownOnly
                          ? vi ? 'Chưa có nhóm nào được giao cho bạn' : 'Nothing is assigned to you yet'
                          : vi ? 'Chưa có nhóm đơn' : 'No order groups yet'
                    }
                    description={
                      filtered || ownOnly
                        ? undefined
                        : vi
                          ? 'Nhóm được tạo khi hệ thống gộp đơn. Tải lại sau khi đồng bộ đơn.'
                          : 'Groups appear after consolidation. Refresh after syncing orders.'
                    }
                  />
                ) : visibleGroups.length === 0 ? (
                  remoteSearching ? (
                    <div className="flex justify-center py-16">
                      <Spinner size="md" />
                    </div>
                  ) : (
                    <EmptyState
                      className="m-4"
                      icon={<Search />}
                      title={vi ? 'Không tìm thấy nhóm đơn' : 'No matching groups'}
                      description={
                        filtered
                          ? vi
                            ? 'Đang tìm trong bộ lọc đã chọn. Bấm "Bỏ lọc" để tìm trong mọi nhóm.'
                            : 'Searching within the current filters. Clear filters to search every group.'
                          : undefined
                      }
                    />
                  )
                ) : (
                  <Table containerClassName="" className="[&_td]:px-2 [&_th]:px-2">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>{vi ? 'Nhóm' : 'Group'}</TableHead>
                        <TableHead>{vi ? 'Người làm' : 'Assigned to'}</TableHead>
                        <TableHead>{vi ? 'Trạng thái' : 'Status'}</TableHead>
                        <TableHead>
                          {filter.shortage
                            ? vi ? 'Đang thiếu' : 'Missing'
                            : filter.express
                              ? vi ? 'Hạn đóng gói' : 'Deadline'
                              : vi ? 'Ưu tiên' : 'Priority'}
                        </TableHead>
                        <TableHead numeric>{vi ? 'Số đơn' : 'Orders'}</TableHead>
                        <TableHead numeric>{vi ? 'Cập nhật' : 'Updated'}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {queuePaging.pagedItems.map((g) => {
                        const updated = toIso(g.updatedAt)
                        const late = isExpressPackOverdue(g)
                        return (
                          <TableRow
                            key={g.id}
                            selected={selectedId === g.id}
                            tabIndex={0}
                            onClick={() => selectGroup(g.id)}
                            onKeyDown={(event) => {
                              if (event.key !== 'Enter' && event.key !== ' ') return
                              event.preventDefault()
                              selectGroup(g.id)
                            }}
                            className={cn(
                              'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
                              late && selectedId !== g.id && 'bg-danger-soft/40',
                            )}
                          >
                            <TableCell className="whitespace-nowrap">
                              <div className="flex flex-col items-start gap-1">
                                <span className="font-mono text-xs font-medium text-ink">
                                  {displayRef(g.groupCode)}
                                </span>
                                <span className="text-xs text-ink-subtle">{groupPlatformsLabel(g)}</span>
                                {g.stockShortage ? (
                                  <Tooltip
                                    content={
                                      g.stockShortageItems.length
                                        ? g.stockShortageItems.map((i) => `${i.sku}: thiếu ${String(i.shortage)}`).join(', ')
                                        : vi ? 'Thiếu hàng trong kho' : 'Warehouse shortage'
                                    }
                                  >
                                    <span tabIndex={0} className="inline-flex rounded-full">
                                      <Badge tone="warning">{vi ? 'Thiếu hàng' : 'Shortage'}</Badge>
                                    </span>
                                  </Tooltip>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell>
                              <AssigneeLines group={g} vi={vi} />
                            </TableCell>
                            <TableCell className="min-w-31">
                              {/* 21/12/2026 — nhãn trạng thái luôn dòng 1, nhãn phụ (hủy, gộp người nhận, liên kết) luôn dòng 2. */}
                              <StatusBadge domain="group" status={g.fulfillmentStatus} locale={locale} className="whitespace-normal" />
                              <div className="mt-1 flex flex-wrap items-center gap-1 empty:hidden">
                                <CancelBadges group={g} vi={vi} />
                                {g.recipientNamesDiffer ? (
                                  <Badge tone="info" className="whitespace-normal">
                                    {vi ? `Gộp ${g.recipientNames.length} người nhận` : `Merged ${g.recipientNames.length} recipients`}
                                  </Badge>
                                ) : null}
                                <RegroupLinkChips group={g} vi={vi} onOpen={ownOnly ? undefined : setSelectedId} />
                              </div>
                            </TableCell>
                            <TableCell>
                              {filter.shortage ? (
                                <div className="space-y-0.5 text-xs">
                                  {g.fulfillmentStatus === AWAITING_REVIEW ? (
                                    <p className="font-semibold text-danger">{vi ? 'Chờ duyệt lấy thiếu' : 'Awaiting review'}</p>
                                  ) : null}
                                  {g.stockShortageItems.map((item) => (
                                    <p key={item.sku} className="font-mono">
                                      {item.sku} × {item.shortage}
                                    </p>
                                  ))}
                                </div>
                              ) : filter.express ? (
                                <span className={cn('text-xs tabular-nums', late && 'font-semibold text-danger')}>
                                  <span className="whitespace-nowrap">
                                    {toIso(g.packagingDeadline) ? formatCompactDateTime(toIso(g.packagingDeadline)!) : '—'}
                                  </span>
                                  {late ? (vi ? ' · Quá hạn' : ' · Overdue') : ''}
                                </span>
                              ) : late ? (
                                <Badge tone="danger" className="gap-1">
                                  <Zap aria-hidden className="size-3.5" />
                                  {vi ? 'Quá hạn' : 'Overdue'}
                                </Badge>
                              ) : isWaitingExpressCustomer(g.customerConfirmation) ? (
                                <Badge
                                  tone={
                                    expressWaitUrgent(g.customerConfirmation!.deadlineAt, waitingExpressTick)
                                      ? 'danger'
                                      : 'warning'
                                  }
                                  className="gap-1 whitespace-normal"
                                >
                                  <Clock3 aria-hidden className="size-3.5 shrink-0" />
                                  {vi
                                    ? `Chờ khách, ${formatExpressWaitRemaining(g.customerConfirmation!.deadlineAt, true, waitingExpressTick)}`
                                    : `Waiting, ${formatExpressWaitRemaining(g.customerConfirmation!.deadlineAt, false, waitingExpressTick)}`}
                                </Badge>
                              ) : isWaitingCustomer(g.customerConfirmation) ? (
                                <Badge tone="warning" className="gap-1 whitespace-normal">
                                  <Clock3 aria-hidden className="size-3.5 shrink-0" />
                                  <span>
                                    {vi ? 'Chờ khách xác nhận' : 'Awaiting customer'}
                                    {g.customerConfirmation?.deadlineAt
                                      ? ` · ${formatCompactDateTime(g.customerConfirmation.deadlineAt)}`
                                      : ''}
                                  </span>
                                </Badge>
                              ) : g.orderPriority === 'express' ? (
                                <Badge tone="warning" className="gap-1">
                                  <Zap aria-hidden className="size-3.5" />
                                  {vi ? 'Hỏa tốc' : 'Express'}
                                </Badge>
                              ) : (
                                <span className="text-xs text-ink-muted">{vi ? 'Thường' : 'Normal'}</span>
                              )}
                            </TableCell>
                            <TableCell numeric className="whitespace-nowrap text-xs">
                              <OrderCountCell group={g} vi={vi} />
                            </TableCell>
                            <TableCell
                              numeric
                              className="text-xs whitespace-nowrap text-ink-muted"
                              title={updated ? formatDateTime(updated) : undefined}
                            >
                              {updated ? formatCompactDateTime(updated) : '—'}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                )}
              </div>
              {!loading && !error && visibleGroups.length > 0 ? (
                <div className="border-t border-line px-3 py-2">
                  <Pagination
                    locale={locale}
                    rangeStart={queuePaging.rangeStart}
                    rangeEnd={queuePaging.rangeEnd}
                    total={queuePaging.total}
                    page={queuePaging.page}
                    totalPages={queuePaging.totalPages}
                    onPageChange={(next) => queuePaging.setPage(() => Math.min(queuePaging.totalPages, Math.max(1, next)))}
                  />
                </div>
              ) : null}
            </Card>

            {/* Chi tiết */}
            <Card id="group-detail" className="flex scroll-mt-4 flex-col overflow-hidden lg:sticky lg:top-6 lg:max-h-[calc(100vh-7.5rem)]">
              {detail ? (
                <div className="border-b border-line px-2 py-1 lg:hidden">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<ArrowUp aria-hidden />}
                    onClick={() => document.getElementById('group-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  >
                    {vi ? 'Về danh sách' : 'Back to list'}
                  </Button>
                </div>
              ) : null}
              <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
                <div className="min-w-0">
                  {detail ? (
                    <>
                      <div className="flex items-center gap-1">
                        <h2 className="min-w-0 font-mono text-base leading-snug font-semibold break-all text-ink select-all">
                          {displayRef(detail.groupCode)}
                        </h2>
                        <Button
                          variant="ghost"
                          size="sm"
                          iconOnly
                          className={cn('size-7 shrink-0', copiedCode && 'text-success')}
                          aria-label={vi ? 'Sao chép mã nhóm' : 'Copy group code'}
                          onClick={() => {
                            const code = displayRef(detail.groupCode)
                            void navigator.clipboard.writeText(code).then(() => {
                              setCopiedCode(true)
                              window.setTimeout(() => setCopiedCode(false), 1500)
                            }).catch(() => undefined)
                          }}
                        >
                          {copiedCode ? <Check aria-hidden /> : <Copy aria-hidden />}
                        </Button>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <StatusBadge domain="group" status={detail.fulfillmentStatus} locale={locale} />
                        <CancelBadges group={detail} vi={vi} />
                        {detail.orderPriority === 'express' ? (
                          <Badge tone={detail.isOverdue ? 'danger' : 'warning'} className="gap-1">
                            <Zap aria-hidden className="size-3" />
                            {vi ? 'Hỏa tốc' : 'Express'}
                          </Badge>
                        ) : null}
                        {isWaitingExpressCustomer(detail.customerConfirmation) ? (
                          <Badge
                            tone={
                              expressWaitUrgent(detail.customerConfirmation!.deadlineAt, waitingExpressTick)
                                ? 'danger'
                                : 'warning'
                            }
                            className="gap-1"
                          >
                            <Clock3 aria-hidden className="size-3" />
                            {vi
                              ? `Chờ khách, ${formatExpressWaitRemaining(detail.customerConfirmation!.deadlineAt, true, waitingExpressTick)}`
                              : `Waiting, ${formatExpressWaitRemaining(detail.customerConfirmation!.deadlineAt, false, waitingExpressTick)}`}
                          </Badge>
                        ) : isWaitingCustomer(detail.customerConfirmation) ? (
                          <Badge tone="warning" className="gap-1">
                            <Clock3 aria-hidden className="size-3" />
                            {vi ? 'Chờ khách xác nhận' : 'Awaiting customer'}
                          </Badge>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <>
                      <h2 className="text-sm font-semibold text-ink">
                        {vi ? 'Chi tiết nhóm' : 'Group detail'}
                      </h2>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {vi ? 'Chọn một nhóm ở bảng bên trái.' : 'Select a group from the table.'}
                      </p>
                    </>
                  )}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                {!detail ? (
                  <EmptyState
                    icon={<Layers />}
                    title={vi ? 'Chưa chọn nhóm' : 'No group selected'}
                    description={
                      vi ? 'Chọn một nhóm bên trái để xem chi tiết và thao tác.' : 'Select a group on the left to inspect and act.'
                    }
                  />
                ) : (
                  <>
                    <GroupDetailBody
                      detail={detail}
                      vi={vi}
                      canAssign={role === UserRole.ADMIN && PICKER_REASSIGNABLE.includes(detail.fulfillmentStatus)}
                      onAssign={() => setAssignOpen(true)}
                      next={<GroupNextStep status={detail.fulfillmentStatus} groupId={detail.id} vi={vi} />}
                      alerts={
                        <>
                          {detail.isOverdue ? (
                            <Alert
                              tone="danger"
                              title={
                                toIso(detail.packagingDeadline)
                                  ? vi ? 'Đã quá hạn đóng gói' : 'Past the packing deadline'
                                  : vi ? 'Đã quá hạn giao' : 'Past the deadline'
                              }
                            >
                              {toIso(detail.packagingDeadline) ? formatDateTime(toIso(detail.packagingDeadline)!) : null}
                            </Alert>
                          ) : null}
                          {isWaitingCustomer(detail.customerConfirmation) ? (
                            <Alert
                              tone={
                                isWaitingExpressCustomer(detail.customerConfirmation) &&
                                expressWaitUrgent(detail.customerConfirmation!.deadlineAt, waitingExpressTick)
                                  ? 'danger'
                                  : 'warning'
                              }
                              title={
                                isWaitingExpressCustomer(detail.customerConfirmation)
                                  ? vi
                                    ? `Đang chờ khách, ${formatExpressWaitRemaining(detail.customerConfirmation!.deadlineAt, true, waitingExpressTick)}`
                                    : `Waiting for customer, ${formatExpressWaitRemaining(detail.customerConfirmation!.deadlineAt, false, waitingExpressTick)}`
                                  : vi
                                    ? 'Đang chờ khách xác nhận nhận thiếu'
                                    : 'Waiting for the customer to accept a short delivery'
                              }
                            >
                              {detail.customerConfirmation!.shortItems.length > 0 ? (
                                <ul className="mt-1.5 space-y-0.5 font-mono text-xs text-ink">
                                  {detail.customerConfirmation!.shortItems.map((item) => (
                                    <li key={`${item.orderId}-${item.sku}`}>
                                      {formatShortItemLine(item, detail.orders).replaceAll(' · ', ', ')}
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                              <p className="mt-1.5 text-xs">
                                {isWaitingExpressCustomer(detail.customerConfirmation)
                                  ? vi
                                    ? `Hạn ${formatDateTime(detail.customerConfirmation!.deadlineAt)}. Quá hạn hệ thống tự hủy đơn thiếu (hỏa tốc ~30 phút). Không Giao phần có sẵn / Lấy lại trong lúc chờ.`
                                    : `Deadline ${formatDateTime(detail.customerConfirmation!.deadlineAt)}. Past it, short express orders cancel (~30 min). Ship-available / pick-again stay off while waiting.`
                                  : vi
                                    ? `Hạn ${formatDateTime(detail.customerConfirmation!.deadlineAt)}. Quá hạn hệ thống tự giao phần có sẵn (thường ~24 giờ). Quyết định Giao phần / Lấy lại ở màn Đóng gói sau khi hết chờ hoặc khách trả lời.`
                                    : `Deadline ${formatDateTime(detail.customerConfirmation!.deadlineAt)}. Past it, the system ships what is available (~24h). Packing decides ship-available / pick-again after the wait ends or the customer replies.`}
                              </p>
                            </Alert>
                          ) : detail.fulfillmentStatus === AWAITING_REVIEW ? (
                            <Alert tone="danger">
                              {vi
                                ? 'Nhóm đang chờ quyết định "Giao phần có sẵn" hoặc "Lấy lại". Nhân viên đóng gói hoặc Admin quyết định ở màn Đóng gói.'
                                : 'Awaiting "ship available" or "pick again". Packaging Staff or Admin decide on the Packing screen.'}
                            </Alert>
                          ) : null}
                          {detail.shortAllowance && detail.shortAllowance.items.length > 0 ? (
                            <Alert
                              tone="info"
                              title={vi ? 'Khách đã đồng ý nhận thiếu' : 'Customer accepted a short delivery'}
                            >
                              <ul className="mt-1.5 space-y-0.5 font-mono text-xs text-ink">
                                {detail.shortAllowance.items.map((item) => (
                                  <li key={`allow-${item.orderId}-${item.sku}`}>
                                    {formatShortItemLine(item, detail.orders).replaceAll(' · ', ', ')}
                                  </li>
                                ))}
                              </ul>
                              <p className="mt-1.5 text-xs">
                                {vi
                                  ? 'Kho lấy nốt các món còn lại. «Hoàn tất lấy hàng» được thiếu đúng các món trên.'
                                  : 'Warehouse finishes the remaining items. Complete picking may omit exactly these lines.'}
                              </p>
                            </Alert>
                          ) : null}
                            {detail.stockShortage ? (
                              <Alert tone="warning" title={vi ? 'Thiếu hàng trong kho' : 'Warehouse shortage'}>
                                {detail.stockShortageItems.length > 0 ? (
                                  <ul className="mt-1 space-y-0.5 font-mono text-xs">
                                    {detail.stockShortageItems.map((item) => (
                                      <li key={item.sku}>
                                        {item.sku}: {vi ? 'cần' : 'need'} {item.needed}, {vi ? 'giữ' : 'reserved'} {item.reserved},{' '}
                                        {vi ? 'thiếu' : 'short'} {item.shortage}
                                      </li>
                                    ))}
                                  </ul>
                                ) : null}
                              </Alert>
                            ) : null}
                        </>
                      }
                      reason={
                        <GroupReason group={detail} vi={vi}>
                          <RegroupLinkChips group={detail} vi={vi} onOpen={ownOnly ? undefined : setSelectedId} />
                        </GroupReason>
                      }
                      orders={
                        <GroupOpsPanel
                          detail={detail}
                          vi={vi}
                          canRegroup={canRegroupRoles}
                          onOpenGroup={setSelectedId}
                          onChanged={async () => {
                            await load()
                            const full = await getOrderGroupById(detail.id)
                            setDetail(full)
                          }}
                        />
                      }
                      history={
                        <div className="nt-history">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<History aria-hidden />}
                              onClick={() => setInlineTimelineOpen((open) => !open)}
                            >
                              {inlineTimelineOpen
                                ? vi ? 'Ẩn lịch sử nhanh' : 'Hide quick history'
                                : vi ? 'Lịch sử nhanh' : 'Quick history'}
                            </Button>
                            <div className="flex items-center gap-2">
                              {inlineTimelineOpen ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setTimelineTick((tick) => tick + 1)}
                                >
                                  {vi ? 'Tải lại' : 'Reload'}
                                </Button>
                              ) : null}
                              <Link
                                to={
                                  role === UserRole.ADMIN
                                    ? `/app/admin/history?group=${encodeURIComponent(detail.id)}`
                                    : `/app/history?group=${encodeURIComponent(detail.id)}`
                                }
                                className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                              >
                                {vi ? 'Mở lịch sử' : 'Full history'}
                                <ExternalLink aria-hidden className="size-3.5" />
                              </Link>
                            </div>
                          </div>
                          {inlineTimelineOpen ? (
                            <div className="max-h-56 overflow-auto rounded-md border border-line bg-surface-alt p-2.5">
                              {inlineTimelineLoading ? (
                                <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={2} />
                              ) : inlineTimeline.length === 0 ? (
                                <p className="text-xs text-ink-subtle">{vi ? 'Chưa có mốc.' : 'No events yet.'}</p>
                              ) : (
                                // 21/12/2026 — dòng thời gian có chấm: giờ · người làm dòng 1, nội dung dòng 2, mỗi mã hàng 1 dòng.
                                <ol>
                                  {inlineTimeline.map((item, index) => (
                                    <li key={item.id} className="relative pb-3 pl-4 text-xs last:pb-0">
                                      {index < inlineTimeline.length - 1 ? (
                                        <span aria-hidden className="absolute top-2.5 bottom-0 left-[3px] w-px bg-line" />
                                      ) : null}
                                      <span aria-hidden className="absolute top-1 left-0 size-[7px] rounded-full bg-primary" />
                                      <p className="text-ink-subtle tabular-nums">
                                        {formatDateTime(item.occurredAt)}
                                        {item.actor?.name ? ` · ${item.actor.name}` : ''}
                                      </p>
                                      <p className="mt-0.5 font-medium text-ink">
                                        {item.lines?.length && item.headline ? item.headline : item.summary || item.action}
                                      </p>
                                      {item.lines?.length && item.headline ? (
                                        <ul className="mt-1 space-y-0.5">
                                          {item.lines.map((line) => (
                                            <li key={line.sku} className="flex items-baseline justify-between gap-2 font-mono text-ink-muted">
                                              <span className="min-w-0 break-all">{line.sku}</span>
                                              <span className="shrink-0 tabular-nums text-ink">×{line.quantity}</span>
                                            </li>
                                          ))}
                                        </ul>
                                      ) : null}
                                      {historyShippingLine(item) ? (
                                        <p className="text-ink-subtle">{historyShippingLine(item)}</p>
                                      ) : null}
                                      {item.photoUrls?.length ? (
                                        <div className="mt-1">
                                          <PhotoThumbs urls={item.photoUrls} alt={vi ? 'Ảnh kiện' : 'Parcel photo'} size="h-12 w-12" />
                                        </div>
                                      ) : null}
                                    </li>
                                  ))}
                                </ol>
                              )}
                            </div>
                          ) : null}
                        </div>
                      }
                    />
                    <AssignPickerDialog
                      group={detail}
                      vi={vi}
                      open={assignOpen}
                      onClose={() => setAssignOpen(false)}
                      onAssigned={async () => {
                        await load()
                        setDetail(await getOrderGroupById(detail.id))
                      }}
                    />
                  </>
                )}
              </div>
            </Card>
          </div>
        </div>
      </main>
    </div>
  )
}
