import { PageHeader } from '../ui/PageHeader'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ChevronRight,
  Layers,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Store,
  X,
} from 'lucide-react'
import { MarketplaceConsolidationBadge } from './MarketplaceConsolidationBadge'
import { OrderProgressStatusBadge } from '../orders/OrderProgressStatusBadge'
import { IncidentChip } from '../incidents/IncidentWarning'
import type { OpenIncident } from '../../api/order-groups.api'
import { OrderDetailDrawer } from '../orders/OrderDetailDrawer'
import { PortalTopBar } from '../portal/PortalTopBar'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Input } from '../ui/Input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/Table'
import { Tabs, TabsList, TabsTrigger } from '../ui/Tabs'
import { cn } from '../../lib/cn'
import {
  displayOrderNumber,
  type ListOrdersParams,
  type MarketplaceOrderListItem,
} from '../../types/marketplace-orders'
import { formatCurrency, formatDateTime } from '../../utils/format'
import { usePagedTable } from '../../hooks/useLocalQueuePagination'
import { Pagination } from '../ui/Pagination'
import { Select } from '../ui/Select'
import { Spinner } from '../ui/Spinner'
import { platformName } from '../../lib/platforms'
import { distinctPlatforms, distinctRecipientNames } from '../../lib/consolidation-display'
import { Tooltip } from '../ui/Tooltip'
import { GROUP_CURRENT_STATUS_LABELS } from '../../lib/fulfillment-progress'



/**
 * Ops list = CSS grid (không dùng <table>).
 * Cột Thao tác = max-content (ôm nút, sát mép phải); phần rộng thừa chia cho cột nội dung.
 */
const OPS_GRID =
  'grid w-full min-w-[1260px] grid-cols-[32px_minmax(190px,1.4fr)_130px_minmax(160px,1.4fr)_60px_minmax(110px,1fr)_120px_minmax(170px,1fr)_minmax(150px,0.9fr)_max-content] items-stretch'

/** Header cột — cùng cỡ/đậm cho mọi cột (không gắn font-mono vào đây) */
const OPS_HEAD_CELL =
  'px-3 py-3.5 text-center text-xs font-medium tracking-wide text-ink-muted uppercase'

const OPS_BODY_CELL =
  'flex w-full items-center justify-center px-3 py-3.5 text-xs font-normal text-ink'

const OPS_COL = {
  expand: 'w-8 shrink-0 justify-start self-start pl-1.5 pr-0',
  order: 'min-w-[190px] justify-center text-center px-2',
  channel: 'w-[130px] justify-center text-center',
  recipient: 'min-w-[160px] justify-center text-center',
  items: 'w-[60px] justify-center text-center',
  total: 'min-w-[110px] justify-center text-center whitespace-nowrap',
  group: 'min-w-0 justify-center text-center',
  status: 'min-w-0 flex-wrap justify-center gap-1 text-center',
  created: 'min-w-0 justify-center text-center whitespace-nowrap',
  action: 'justify-end text-right whitespace-nowrap pl-3 pr-6',
} as const

function canStartPicking(status: string): boolean {
  return ![
    'canceled',
    'failed',
    'returned',
    'delivered',
    'shipped',
  ].includes(status)
}

function isCanceledStatus(status: string): boolean {
  return status === 'canceled'
}

/** Tên người nhận; nhóm gộp có tên khác thì thêm «+N tên khác», rê chuột xem đủ tên. */
function RecipientName({
  order,
  members,
  vi,
  className,
}: {
  order: MarketplaceOrderListItem
  members: MarketplaceOrderListItem[] | undefined
  vi: boolean
  className?: string
}) {
  const names =
    members && members.length > 1
      ? distinctRecipientNames(members.filter((m) => !isCanceledStatus(m.status)), order)
      : []
  const others = names.length - 1
  return (
    <p className={className}>
      {order.recipientName}
      {others > 0 ? (
        <Tooltip
          content={
            <span className="block max-w-64">
              {vi ? 'Nhóm có nhiều tên người nhận: ' : 'Group has several recipient names: '}
              {names.join(', ')}
            </span>
          }
        >
          <span
            tabIndex={0}
            className="ml-1.5 inline-flex items-center gap-1 rounded-sm align-middle text-xs font-medium whitespace-nowrap text-warning focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span aria-hidden className="size-1.5 rounded-full bg-warning" />
            {vi ? `+${others} tên khác` : `+${others} other name${others > 1 ? 's' : ''}`}
          </span>
        </Tooltip>
      ) : null}
    </p>
  )
}

/** Tổng tiền cả nhóm gộp; đơn đã hủy không cộng, trừ khi chính dòng này đã hủy. */
function groupAmount(members: MarketplaceOrderListItem[], order: MarketplaceOrderListItem): number {
  const counted = isCanceledStatus(order.status) ? members : members.filter((m) => !isCanceledStatus(m.status))
  return counted.reduce((sum, m) => sum + m.totalAmount, 0)
}

const opsFilterInputClass =
  'border-line-strong rounded-md shadow-sm text-xs font-medium bg-surface focus-visible:border-primary'

function PlatformPill({ platform }: { platform: string }) {
  const label = platformName(platform)
  const tone =
    platform === 'lazada'
      ? 'border-primary/28 bg-primary-soft text-primary'
      : platform === 'tiktok'
        ? 'border-line-strong bg-surface-alt text-ink'
        : platform === 'shopee'
          ? 'border-warning/40 bg-warning-soft text-warning'
        : 'border-line bg-surface-alt text-ink'
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium leading-none ${tone}`}
    >
      {label}
    </span>
  )
}

/** ≥2 nền tảng → xếp dọc trong cột Kênh (dễ đọc hơn xếp ngang). */
function PlatformPillsCell({
  platforms,
}: {
  platforms: string[]
}) {
  const unique = [...new Set(platforms.map((p) => p.toLowerCase()))]
  if (unique.length <= 1) {
    return <PlatformPill platform={unique[0] ?? platforms[0] ?? ''} />
  }
  return (
    <div className="flex flex-col items-center gap-1">
      {unique.map((p) => (
        <PlatformPill key={p} platform={p} />
      ))}
    </div>
  )
}

function memberItemSummary(member: MarketplaceOrderListItem): string {
  return `${member.itemCount} SP`
}

/** Cột Mã đơn — không chứa chevron (chevron ở cột riêng sát trái). */
function OrderIdCell({
  members,
  groupCode,
  multiPlatform,
  onOpen,
  vi,
}: {
  members: MarketplaceOrderListItem[]
  groupCode?: string
  multiPlatform: boolean
  onOpen: (order: MarketplaceOrderListItem) => void
  vi: boolean
}) {
  const primary = members[0]
  if (!primary) return null

  return (
    <div className="flex min-w-0 flex-col items-center justify-center text-center">
      {multiPlatform && groupCode ? (
        <span className="inline-flex items-center rounded border border-primary/30 bg-primary-soft px-1.5 py-0.5 font-mono text-xs font-semibold text-primary">
          {groupCode}
        </span>
      ) : (
        <Button
          variant="link"
          onClick={() => onOpen(primary)}
          title={vi ? 'Xem chi tiết đơn' : 'View order detail'}
          className="mx-auto block max-w-full truncate font-mono font-semibold tabular-nums"
        >
          #{displayOrderNumber(primary)}
        </Button>
      )}
      {members.length > 1 ? (
        <p className="mt-0.5 text-xs leading-tight text-ink-subtle">
          {vi
            ? `${members.length} mã đơn`
            : `${members.length} order IDs`}
        </p>
      ) : null}
    </div>
  )
}

/** Nút mở rộng — mọi dòng đều có, sát mép trái, neo theo dòng đầu. */
function RowExpandToggle({
  expanded,
  onToggle,
  vi,
}: {
  expanded: boolean
  onToggle: () => void
  vi: boolean
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      aria-expanded={expanded}
      aria-label={
        expanded
          ? vi
            ? 'Thu gọn'
            : 'Collapse'
          : vi
            ? 'Xem chi tiết dòng'
            : 'Expand row'
      }
      className="w-8 text-xs"
    >
      <ChevronRight
      className={cn(
          'h-4 w-4 text-ink-subtle transition-transform duration-200 hover:text-ink-muted',
          expanded && 'rotate-90 text-ink-muted',
        )}
      />
    </Button>
  )
}

function OrderExpandPanel({
  members,
  onOpen,
  vi,
  accent = 'brand',
}: {
  members: MarketplaceOrderListItem[]
  onOpen: (order: MarketplaceOrderListItem) => void
  vi: boolean
  accent?: 'brand' | 'slate'
}) {
  const isBrand = accent === 'brand'
  return (
    <div
      className={cn(
        'border-b px-3 py-2.5',
        isBrand
          ? 'border-primary/18 border-l-[3px] border-l-primary bg-primary-soft'
          : 'border-line border-l-[3px] border-l-line-strong bg-surface-alt',
      )}
    >
      <p
        className={cn(
          'mb-2 pl-8 text-xs font-semibold uppercase tracking-wider',
          isBrand
            ? 'text-primary/75'
            : 'text-ink-subtle',
        )}
      >
        {vi ? 'Sàn · mã đơn' : 'Channel · order ID'}
      </p>
      <div
        className={cn(
          'ml-8 overflow-hidden rounded-lg border bg-surface',
          isBrand
            ? 'border-primary/22'
            : 'border-line',
        )}
      >
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)_3.5rem_7rem] gap-2 border-b border-line px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-ink-subtle">
          <span>{vi ? 'Sàn' : 'Channel'}</span>
          <span>{vi ? 'Mã đơn / SP' : 'Order / Items'}</span>
          <span className="text-center">{vi ? 'SL' : 'Qty'}</span>
          <span className="text-right">{vi ? 'Tổng' : 'Total'}</span>
        </div>
        {members.map((m, idx) => {
          const isLast = idx === members.length - 1
          return (
            <Button
              variant="ghost"
              key={m.id}
              onClick={() => onOpen(m)}
              className="h-auto justify-start whitespace-normal font-normal grid w-full cursor-pointer grid-cols-[6.5rem_minmax(0,1fr)_3.5rem_7rem] gap-2 border-b border-line px-3 py-2 text-left last:border-0 hover:bg-surface-alt"
            >
              <span className="flex items-center gap-1.5">
                <span
                  className="w-3 shrink-0 select-none font-mono text-xs text-ink-tertiary"
                  aria-hidden
                >
                  {members.length > 1 ? (isLast ? '└' : '├') : '·'}
                </span>
                <PlatformPill platform={m.platform} />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-mono text-xs font-semibold text-primary">
                  #{displayOrderNumber(m)}
                </span>
                <span className="block truncate text-xs text-ink-muted">
                  {memberItemSummary(m)}
                </span>
              </span>
              <span className="text-center font-mono text-sm tabular-nums text-ink">
                {m.itemCount}
              </span>
              <span className="text-right font-mono text-xs tabular-nums text-ink">
                {formatCurrency(m.totalAmount, m.currency)}
              </span>
            </Button>
          )
        })}
      </div>
    </div>
  )
}

export type MarketplaceOrdersViewProps = {
  locale: 'vi' | 'en'
  ops: boolean
  breadcrumbs: { label: string; to?: string }[]
  title: string
  marketplacePath: string
  canSync: boolean
  consolidateView: 'all' | 'grouped' | 'standalone'
  onConsolidateViewChange: (v: 'all' | 'grouped' | 'standalone') => void
  groupedCount: number
  standaloneCount: number
  searchTerm: string
  onSearchTermChange: (v: string) => void
  platformQuery: string
  onPlatformQueryChange: (v: string) => void
  shopFilter: string
  onShopFilterChange: (v: string) => void
  shops: { platform: string; shopId: string; shopName: string | null }[]
  statusFilter: string
  onStatusFilterChange: (v: string) => void
  groupId: string
  hasGroupFilter: boolean
  onApplyGroupFilter: (v: string) => void
  onClearCancelFilter: () => void
  onResetFilters: () => void
  syncing: boolean
  onSync: () => void
  listParams: ListOrdersParams
  ordersCount: number
  error: string | null
  needsConnect: boolean
  visibleOrders: MarketplaceOrderListItem[]
  /** Sự cố lấy hàng chưa giải quyết theo nhóm đơn (chỉ Admin / Chủ cửa hàng có dữ liệu). */
  incidentsByGroup?: Map<string, OpenIncident[]>
  groupMetaById?: Map<
    string,
    {
      multiPlatform: boolean
      orderIdsText: string
      count: number
      groupCode?: string
      members?: MarketplaceOrderListItem[]
    }
  >
  loading: boolean
  loadingMore: boolean
  nextCursor: string | null
  emptyMessage: string
  colSpan: number
  onOpenDetail: (order: MarketplaceOrderListItem) => void
  /** Owner whitelist không có warehouse — ẩn CTA Lấy hàng */
  canPick?: boolean
  onPickOrder: (orderId: string) => void
  onLoadMore: () => Promise<boolean>
  selectedOrderId: string | null
  onCloseDetail: () => void
  onOpenOrderId: (id: string) => void
}

export function MarketplaceOrdersView({
  locale,
  ops,
  breadcrumbs,
  title,
  marketplacePath,
  canSync,
  consolidateView,
  onConsolidateViewChange,
  groupedCount,
  standaloneCount,
  searchTerm,
  onSearchTermChange,
  platformQuery,
  onPlatformQueryChange,
  shopFilter,
  onShopFilterChange,
  shops,
  statusFilter,
  onStatusFilterChange,
  groupId,
  hasGroupFilter,
  onApplyGroupFilter,
  onClearCancelFilter,
  onResetFilters,
  syncing,
  onSync,
  listParams,
  ordersCount,
  error,
  needsConnect,
  visibleOrders,
  groupMetaById,
  incidentsByGroup,
  loading,
  loadingMore,
  nextCursor,
  emptyMessage,
  colSpan,
  onOpenDetail,
  canPick = true,
  onPickOrder,
  onLoadMore,
  selectedOrderId,
  onCloseDetail,
  onOpenOrderId,
}: MarketplaceOrdersViewProps) {
  const vi = locale === 'vi'
  /** UI-only: accordion mở/đóng cho hàng gộp đa sàn */
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(
    () => new Set(),
  )
  const paging = usePagedTable(visibleOrders)
  const pagedOrders = paging.pagedItems
  const onLoadMoreRef = useRef(onLoadMore)
  const loadMoreInFlight = useRef<Promise<boolean> | null>(null)
  const prefetchedCountRef = useRef(0)
  const [waitingPage, setWaitingPage] = useState(false)

  useEffect(() => {
    onLoadMoreRef.current = onLoadMore
  })

  const ensureLoadMore = useCallback((): Promise<boolean> => {
    if (loadMoreInFlight.current) return loadMoreInFlight.current
    const run = Promise.resolve(onLoadMoreRef.current()).then((ok) => ok === true)
    const tracked = run.finally(() => {
      loadMoreInFlight.current = null
    })
    loadMoreInFlight.current = tracked
    return tracked
  }, [])

  useEffect(() => {
    if (!nextCursor || loadingMore) return
    if (paging.page < paging.totalPages) return
    if (prefetchedCountRef.current === paging.total) return
    prefetchedCountRef.current = paging.total
    void ensureLoadMore()
  }, [paging.page, paging.totalPages, paging.total, nextCursor, loadingMore, ensureLoadMore])

  function toggleGroupExpanded(groupId: string): void {
    setExpandedGroupIds((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })
  }

  return (
    <>
      <PortalTopBar breadcrumbs={breadcrumbs} />
      <div
        className={
          ops
            ? 'flex-1 overflow-auto bg-surface-alt portal-gutter py-6'
            : 'flex-1 overflow-auto bg-surface-sunken portal-gutter py-6'
        }
      >
        <div className="mx-auto max-w-7xl space-y-4">
          {ops ? (
            <Card className="p-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary shadow-sm">
                    <Layers className="h-5 w-5" strokeWidth={1.75} />
                  </span>
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
                      {vi
                        ? 'Đơn từ các sàn'
                        : 'Orders from all platforms'}
                    </h3>
                    <p className="text-sm leading-relaxed text-ink">
                      {vi ? (
                        <>
                          Đơn đã đồng bộ từ sàn.{' '}
                          <span className="font-mono text-primary">
                            {groupedCount}
                          </span>{' '}
                          đơn gộp ·{' '}
                          <span className="font-mono text-ink">
                            {standaloneCount}
                          </span>{' '}
                          đơn lẻ trên trang này.
                        </>
                      ) : (
                        <>
                          Synced marketplace orders.{' '}
                          <span className="font-mono text-primary">
                            {groupedCount}
                          </span>{' '}
                          grouped ·{' '}
                          <span className="font-mono">{standaloneCount}</span>{' '}
                          standalone on this page.
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <Tabs
                  value={consolidateView}
                  onValueChange={(v) => {
                    if (
                      v === 'all' ||
                      v === 'grouped' ||
                      v === 'standalone'
                    ) {
                      onConsolidateViewChange(v)
                    }
                  }}
                >
                  <TabsList variant="segmented">
                    <TabsTrigger value="grouped">
                      <Layers className="h-3.5 w-3.5" />
                      {vi
                        ? `Đơn gộp (${groupedCount})`
                        : `Grouped (${groupedCount})`}
                    </TabsTrigger>
                    <TabsTrigger value="standalone">
                      <Package className="h-3.5 w-3.5" />
                      {vi
                        ? `Đơn lẻ (${standaloneCount})`
                        : `Standalone (${standaloneCount})`}
                    </TabsTrigger>
                    <TabsTrigger value="all">
                      {vi ? 'Tất cả' : 'All'}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
            </Card>
          ) : (
            <PageHeader
              className="items-end"
              title={title}
              actions={
              canSync ? (
                <div className="flex flex-wrap gap-2">
                  <Link
                    to={marketplacePath}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-alt"
                  >
                    <Store className="h-3.5 w-3.5" />
                    {vi ? 'Kết nối sàn' : 'Connect shop'}
                  </Link>
                  <Button
                    type="button"
                    variant="primary"
                    className="h-9 min-h-9 text-xs"
                    disabled={syncing}
                    onClick={onSync}
                  >
                    {syncing ? (
                      <Spinner label="" className="size-3.5" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {vi ? 'Đồng bộ ngay' : 'Sync now'}
                  </Button>
                </div>
              ) : null
              }
            />
          )}

          <Card
            className={
              ops
                ? 'flex flex-wrap items-center gap-2 rounded-lg p-3'
                : 'flex flex-wrap items-center gap-2 rounded-lg border-line bg-surface p-3 shadow-none'
            }
          >
            {ops ? (
              <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
                <Input
                  type="text"
                  placeholder={
                    vi
                      ? 'Tìm mã đơn, người nhận, shop…'
                      : 'Search order id, recipient, shop…'
                  }
                  value={searchTerm}
                  onChange={(e) => onSearchTermChange(e.target.value)}
                  className={cn(
                    'pl-9 font-mono placeholder:font-sans',
                    opsFilterInputClass,
                  )}
                />
              </div>
            ) : null}

            <div className="relative">
              <Select
                value={String(shopFilter)}
                onChange={onShopFilterChange}
                wrapperClassName="w-auto"
                className="w-auto min-w-64"
                options={[
                  { value: 'all', label: vi ? 'Shop: Tất cả' : 'Shop: All' },
                  ...shops.map((shop) => ({
                    value: shop.shopId,
                    label: `${platformName(shop.platform)} · ${shop.shopName ?? shop.shopId}`,
                  })),
                ]}
              />
            </div>

            <div className="relative">
              <Select
                value={String(statusFilter)}
                onChange={(next) => onStatusFilterChange(next)}
                wrapperClassName="w-auto"
                className="w-auto min-w-40"
                options={[
                  { value: 'all', label: vi ? 'Trạng thái: Tất cả' : 'Status: All' },
                  // 21/12/2026 (Thuận chốt) — lọc theo bước nhóm đang ở, đúng chữ cột Trạng thái (trước lọc theo trạng thái sàn nên lệch cột).
                  ...Object.entries(GROUP_CURRENT_STATUS_LABELS).map(([status, label]) => ({ value: status, label: ops
                      ? `${vi ? 'Trạng thái' : 'Status'}: ${label[locale]}`
                      : label[locale] })),
                ]}
              />
            </div>

            <div
              className={`relative ${ops ? 'min-w-[180px] flex-1' : 'min-w-[220px] flex-1'}`}
            >
              <Input
                value={platformQuery}
                onChange={(e) => onPlatformQueryChange(e.target.value)}
                placeholder={
                  vi
                    ? 'Tìm mã đơn, mã nhóm, tên / SĐT người nhận, sàn (lazada, tiki…)'
                    : 'Search order code, group code, recipient name / phone, platform'
                }
                className={
                  ops
                    ? cn(
                        'pr-8 font-mono placeholder:font-sans',
                        opsFilterInputClass,
                      )
                    : 'border-line bg-surface pr-8 font-mono text-ink placeholder:font-sans placeholder:text-ink-tertiary focus-visible:border-primary focus-visible:ring-primary/40'
                }
              />
              {platformQuery ? (
                <Button
                  variant="ghost"
                  onClick={() => onPlatformQueryChange('')}
                  aria-label={vi ? 'Xóa tìm theo sàn' : 'Clear platform search'}
                  size="sm"
                  iconOnly
                  className="absolute top-1/2 right-1 -translate-y-1/2"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>

            {listParams.need_cancel_confirm ? (
              <span className="inline-flex h-9 items-center gap-1 rounded-md border border-line bg-surface-alt pr-1 pl-2.5 text-xs text-ink">
                <span className="text-ink-muted">{vi ? 'Đang lọc' : 'Filtered'}</span>
                <span className="font-medium">{vi ? 'Chờ xác nhận hủy' : 'Cancel confirm'}</span>
                <Button
                  variant="ghost"
                  onClick={onClearCancelFilter}
                  aria-label={vi ? 'Bỏ lọc chờ xác nhận hủy' : 'Clear cancel filter'}
                  size="sm"
                  iconOnly
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </span>
            ) : null}

            {hasGroupFilter ? (
              <span className="inline-flex h-9 items-center gap-1 rounded-md border border-line bg-surface-alt pr-1 pl-2.5 text-xs text-ink">
                <span className="text-ink-muted">{vi ? 'Nhóm' : 'Group'}</span>
                <span className="font-mono font-medium">{groupId}</span>
                <Button
                  variant="ghost"
                  onClick={() => onApplyGroupFilter('')}
                  aria-label={vi ? 'Xóa lọc nhóm' : 'Clear group filter'}
                  size="sm"
                  iconOnly
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </span>
            ) : null}

            {ops ? (
              <Button
                type="button"
                variant="ghost"
                onClick={onResetFilters}
                className="ml-auto h-9 min-h-9 gap-1.5 px-2.5 text-xs font-medium text-ink-muted"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{vi ? 'Đặt lại bộ lọc' : 'Reset filters'}</span>
              </Button>
            ) : null}

            {ops && canSync ? (
              <div className="flex flex-wrap gap-2">
                <Link
                  to={marketplacePath}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-alt"
                >
                  <Store className="h-3.5 w-3.5" />
                  {vi ? 'Kết nối sàn' : 'Connect'}
                </Link>
                <Button
                  type="button"
                  variant="primary"
                  disabled={syncing}
                  onClick={onSync}
                  className="h-9 min-h-9 bg-primary px-3 text-xs text-on-primary hover:bg-primary-hover"
                >
                  {syncing ? (
                    <Spinner label="" className="size-3.5" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {vi ? 'Đồng bộ ngay' : 'Sync now'}
                </Button>
              </div>
            ) : null}
          </Card>

          {listParams.consolidated_group_id ? (
            <p className="text-xs text-ink-muted">
              {vi
                ? `Đang xem các đơn cùng nhóm gộp · ${ordersCount} đơn`
                : `Showing orders in this consolidation group · ${ordersCount} orders`}
            </p>
          ) : null}

          {error ? (
            <div
              className={
                ops
                  ? 'rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger'
                  : 'rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger'
              }
            >
              {error}
              {needsConnect && canSync ? (
                <>
                  {' '}
                  <Link to={marketplacePath} className="font-medium underline">
                    {vi ? 'Kết nối shop' : 'Connect shop'}
                  </Link>
                </>
              ) : null}
            </div>
          ) : null}

          {ops ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <h2 className="flex items-center gap-2 text-base font-semibold leading-snug text-ink">
                  <span>
                    {vi ? 'Hàng đợi đơn đa kênh' : 'Omnichannel order queue'}
                  </span>
                  <Badge
                    tone="primary"
                  className="rounded-md text-xs font-medium tabular-nums"
                  >
                    {visibleOrders.length}
                  </Badge>
                </h2>
            </div>
          ) : null}

          <Card
            className={
              ops
                ? 'overflow-hidden py-0 shadow-sm'
                : 'overflow-hidden rounded-lg border-line bg-surface py-0 shadow-none'
            }
          >
            {ops ? (
              <div className="w-full overflow-x-auto">
                <div className="w-full min-w-[1260px]">
                <div
                  className={`${OPS_GRID} border-b border-line`}
                >
                  <div
                    className={cn(OPS_HEAD_CELL, OPS_COL.expand, 'px-0')}
                    aria-hidden
                  />
                  <div className={cn(OPS_HEAD_CELL, OPS_COL.order)}>
                    {vi ? 'Mã đơn' : 'Order'}
                  </div>
                  <div className={cn(OPS_HEAD_CELL, OPS_COL.channel)}>
                    {vi ? 'Kênh' : 'Channel'}
                  </div>
                  <div className={cn(OPS_HEAD_CELL, OPS_COL.recipient)}>
                    {vi ? 'Người nhận' : 'Recipient'}
                  </div>
                  <div className={cn(OPS_HEAD_CELL, OPS_COL.items)}>
                    {vi ? 'SP' : 'Items'}
                  </div>
                  <div className={cn(OPS_HEAD_CELL, OPS_COL.total)}>
                    {vi ? 'Tổng' : 'Total'}
                  </div>
                  <div className={cn(OPS_HEAD_CELL, OPS_COL.group)}>
                    {vi ? 'Loại đơn' : 'Order type'}
                  </div>
                  <div className={cn(OPS_HEAD_CELL, OPS_COL.status)}>
                    {vi ? 'Trạng thái' : 'Status'}
                  </div>
                  <div className={cn(OPS_HEAD_CELL, OPS_COL.created)}>
                    {vi ? 'Ghi nhận' : 'Created'}
                  </div>
                  <div
                    className={cn(
                      OPS_HEAD_CELL,
                      OPS_COL.action,
                      'flex items-center justify-end',
                    )}
                  >
                    {vi ? 'Thao tác' : 'Action'}
                  </div>
                </div>

                {loading ? (
                  <div className="flex items-center justify-center px-4 py-12 text-ink-subtle">
                    <Spinner size="md" />
                  </div>
                ) : pagedOrders.length === 0 ? (
                  <div className="px-4 py-12 text-center text-sm text-ink-muted">
                    {emptyMessage}
                  </div>
                ) : (
                  pagedOrders.map((order) => {
                    const grouped =
                      order.isConsolidated &&
                      Boolean(order.consolidatedGroupId)
                    const meta = order.consolidatedGroupId
                      ? groupMetaById?.get(order.consolidatedGroupId)
                      : undefined
                    const multiPlatformGroup =
                      Boolean(grouped && meta?.multiPlatform && meta.members)
                    const members =
                      multiPlatformGroup && meta?.members
                        ? meta.members
                        : [order]
                    const itemCount = members.reduce(
                      (sum, m) => sum + m.itemCount,
                      0,
                    )
                    const totalAmount = members.reduce(
                      (sum, m) => sum + m.totalAmount,
                      0,
                    )
                    const pickableMember =
                      members.find((m) => canStartPicking(m.status)) ?? order
                    const pickable = canStartPicking(pickableMember.status)
                    const isTerminal = !pickable
                    const statusOrder =
                      members.find((m) => m.status === 'pending') ??
                      pickableMember
                    const canceled = isCanceledStatus(statusOrder.status)
                    const rowKey = multiPlatformGroup
                      ? `group-${order.consolidatedGroupId}`
                      : order.id
                    const expandKey = rowKey
                    const expanded = expandedGroupIds.has(expandKey)

                    return (
                      <div key={rowKey}>
                        <div
                          className={cn(
                            OPS_GRID,
                            'border-b border-line transition-colors hover:bg-surface-alt',
                            isTerminal && !canceled && 'opacity-90',
                            canceled &&
                              'bg-surface-alt text-ink-subtle hover:bg-surface-alt',
                            multiPlatformGroup &&
                              !canceled &&
                              'border-l-[3px] border-l-primary bg-primary-soft',
                            grouped &&
                              !multiPlatformGroup &&
                              !canceled &&
                              'border-l-2 border-l-line',
                            expanded && 'border-b-0',
                          )}
                        >
                          <div
                            className={cn(
                              OPS_BODY_CELL,
                              OPS_COL.expand,
                              'items-start self-start py-3.5',
                            )}
                          >
                            <RowExpandToggle
                              expanded={expanded}
                              onToggle={() => toggleGroupExpanded(expandKey)}
                              vi={vi}
                            />
                          </div>
                          <div
                            className={cn(
                              OPS_BODY_CELL,
                              OPS_COL.order,
                              'min-w-0',
                            )}
                          >
                            <OrderIdCell
                              members={members}
                              groupCode={meta?.groupCode}
                              multiPlatform={multiPlatformGroup}
                              onOpen={onOpenDetail}
                              vi={vi}
                            />
                          </div>
                          <div className={cn(OPS_BODY_CELL, OPS_COL.channel)}>
                            <PlatformPillsCell
                              platforms={members.map((m) => m.platform)}
                            />
                          </div>
                          <div
                            className={cn(
                              OPS_BODY_CELL,
                              OPS_COL.recipient,
                              'min-w-0',
                            )}
                          >
                            <div className="min-w-0 text-center">
                              <RecipientName
                                order={order}
                                members={grouped ? meta?.members : undefined}
                                vi={vi}
                                className="truncate text-sm font-medium text-ink"
                              />
                              <p className="truncate text-xs text-ink-muted">
                                {order.recipientCity}
                              </p>
                            </div>
                          </div>
                          <div
                            className={cn(
                              OPS_BODY_CELL,
                              OPS_COL.items,
                              'font-mono text-sm tabular-nums text-ink',
                            )}
                          >
                            {itemCount}
                          </div>
                          <div
                            className={cn(
                              OPS_BODY_CELL,
                              OPS_COL.total,
                              'font-mono text-sm font-medium tabular-nums text-ink',
                              canceled && 'text-ink-subtle',
                            )}
                          >
                            {formatCurrency(totalAmount, order.currency)}
                          </div>
                          <div className={cn(OPS_BODY_CELL, OPS_COL.group)}>
                            <MarketplaceConsolidationBadge
                              grouped={grouped}
                              multiPlatform={
                                grouped
                                  ? (meta?.multiPlatform ?? false)
                                  : false
                              }
                              orderCount={meta?.count ?? (grouped ? 2 : 1)}
                              platformOrderIdsText={meta?.orderIdsText}
                              compact
                              showOrderIds={false}
                              locale={locale}
                              onClick={
                                grouped && order.consolidatedGroupId
                                  ? () =>
                                      onApplyGroupFilter(
                                        order.consolidatedGroupId ?? '',
                                      )
                                  : undefined
                              }
                            />
                          </div>
                          <div className={cn(OPS_BODY_CELL, OPS_COL.status)}>
                            <OrderProgressStatusBadge
                              marketplaceStatus={statusOrder.status}
                              fulfillmentStatus={order.fulfillmentStatus}
                              locale={locale}
                            />
                            <IncidentChip incidents={order.consolidatedGroupId ? incidentsByGroup?.get(order.consolidatedGroupId) : undefined} vi={vi} />
                          </div>
                          <div
                            className={cn(
                              OPS_BODY_CELL,
                              OPS_COL.created,
                              'font-mono text-xs leading-tight tabular-nums text-ink-muted',
                              canceled && 'text-ink-subtle',
                            )}
                          >
                            {formatDateTime(order.createdAt)}
                          </div>
                          <div
                            className={cn(
                              OPS_BODY_CELL,
                              OPS_COL.action,
                              'justify-end',
                            )}
                          >
                            {pickable && canPick ? (
                              <Button
                                type="button"
                                variant="primary"
                                title={
                                  vi
                                    ? 'Chuyển sang M2 · Lấy hàng'
                                    : 'Go to M2 · Picking'
                                }
                                onClick={() => onPickOrder(pickableMember.id)}
                                className="bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover"
                              >
                                {vi ? 'Lấy hàng' : 'Pick'}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => onOpenDetail(order)}
                                className={cn(
                                  'h-8 min-h-8 border border-line-strong bg-transparent px-2.5 text-xs font-medium text-ink-muted shadow-none hover:bg-surface-alt',
                                  canceled &&
                                    'border-line text-ink-subtle hover:bg-surface-alt',
                                )}
                              >
                                {vi ? 'Chi tiết' : 'Detail'}
                              </Button>
                            )}
                          </div>
                        </div>
                        {expanded ? (
                          <OrderExpandPanel
                            members={members}
                            onOpen={onOpenDetail}
                            vi={vi}
                            accent={
                              multiPlatformGroup ? 'brand' : 'slate'
                            }
                          />
                  ) : null}
                      </div>
                    )
                  })
                )}
                </div>
              </div>
            ) : (
              <Table className="min-w-[920px] text-sm">
                <TableHeader>
                  <TableRow className="border-line hover:bg-transparent">
                    <TableHead>{vi ? 'Mã đơn' : 'Order'}</TableHead>
                    <TableHead>{vi ? 'Người nhận' : 'Recipient'}</TableHead>
                    <TableHead numeric>{vi ? 'SP' : 'Items'}</TableHead>
                    <TableHead numeric>{vi ? 'Tổng' : 'Total'}</TableHead>
                    <TableHead>{vi ? 'Loại đơn' : 'Order type'}</TableHead>
                    <TableHead>{vi ? 'Trạng thái' : 'Status'}</TableHead>
                    <TableHead numeric>{vi ? 'Ghi nhận' : 'Created'}</TableHead>
                </TableRow>
              </TableHeader>
                <TableBody>
                {loading ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={colSpan}
                      className="px-4 py-12 text-center text-ink-subtle"
                    >
                      <Spinner size="md" />
                    </TableCell>
                  </TableRow>
                  ) : pagedOrders.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={colSpan}
                      className="px-4 py-12 text-center text-sm text-ink-muted"
                    >
                      {emptyMessage}
                    </TableCell>
                  </TableRow>
                ) : (
                    pagedOrders.map((order) => {
                    const grouped =
                      order.isConsolidated &&
                      Boolean(order.consolidatedGroupId)
                      const meta = order.consolidatedGroupId
                        ? groupMetaById?.get(order.consolidatedGroupId)
                        : undefined
                    const groupTotal =
                      grouped && meta?.members && meta.members.length > 1
                        ? groupAmount(meta.members, order)
                        : null
                    return (
                      <TableRow
                        key={order.id}
                          className={`cursor-pointer border-line/70 last:border-0 hover:bg-surface-alt/60 ${
                                grouped
                                  ? 'border-l-2 border-l-primary/70 bg-primary/5'
                                  : ''
                          }`}
                                  onClick={() => onOpenDetail(order)}
                        >
                          <TableCell>
                              <p className="font-semibold text-ink">
                                {displayOrderNumber(order)}
                                {/* Nhóm gộp nhiều sàn: dòng này chỉ là một đơn, nhóm còn các mã đơn khác. */}
                                {grouped && meta?.multiPlatform && meta.members && meta.members.length > 1 ? (
                                  <Tooltip
                                    content={
                                      <span className="block max-w-72 space-y-0.5">
                                        <span className="block font-medium">
                                          {vi ? 'Các mã đơn khác trong nhóm' : 'Other order codes in this group'}
                                        </span>
                                        {meta.members
                                          .filter((member) => member.id !== order.id)
                                          .map((member) => (
                                            <span key={member.id} className="block">
                                              {platformName(member.platform)} · <span className="font-mono">{displayOrderNumber(member)}</span>
                                              {isCanceledStatus(member.status) ? (vi ? ' (đã hủy)' : ' (canceled)') : ''}
                                            </span>
                                          ))}
                                      </span>
                                    }
                                  >
                                    <span
                                      tabIndex={0}
                                      className="ml-1.5 rounded-sm bg-surface-alt px-1.5 py-0.5 text-xs font-medium text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                                    >
                                      {vi
                                        ? `+${String(meta.members.length - 1)} mã khác`
                                        : `+${String(meta.members.length - 1)} more`}
                                    </span>
                                  </Tooltip>
                                ) : null}
                              </p>
                              <p className="text-xs text-ink-tertiary">
                                {platformName(order.platform)}
                                {/* 21/12/2026 — đơn thuộc 1 sàn; nhóm gộp đa sàn thì ghi thêm các sàn còn lại của nhóm. */}
                                {grouped && meta?.multiPlatform && meta.members
                                  ? ` + ${distinctPlatforms(meta.members)
                                      .filter((p) => p !== order.platform.trim().toLowerCase())
                                      .map(platformName)
                                      .join(' + ')}`
                                  : null}
                              </p>
                        </TableCell>
                          <TableCell>
                            <RecipientName
                              order={order}
                              members={grouped ? meta?.members : undefined}
                              vi={vi}
                              className="text-ink"
                            />
                          <p className="text-xs text-ink-muted">
                            {order.recipientCity}
                          </p>
                        </TableCell>
                          <TableCell numeric className="text-ink-muted">
                          {order.itemCount}
                        </TableCell>
                          <TableCell numeric className="font-semibold">
                            {formatCurrency(
                              groupTotal ?? order.totalAmount,
                              order.currency,
                            )}
                        </TableCell>
                          <TableCell>
                            <div className="flex">
                          <MarketplaceConsolidationBadge
                            grouped={grouped}
                              multiPlatform={
                                grouped
                                  ? (meta?.multiPlatform ?? false)
                                  : false
                              }
                              orderCount={meta?.count ?? (grouped ? 2 : 1)}
                              platformOrderIdsText={meta?.orderIdsText}
                              compact
                              showOrderIds={false}
                            locale={locale}
                            onClick={
                              grouped && order.consolidatedGroupId
                                ? () =>
                                    onApplyGroupFilter(
                                      order.consolidatedGroupId ?? '',
                                    )
                                : undefined
                            }
                          />
                            </div>
                        </TableCell>
                          <TableCell>
                            <div className="flex">
                          <OrderProgressStatusBadge
                            marketplaceStatus={order.status}
                            fulfillmentStatus={order.fulfillmentStatus}
                            locale={locale}
                          />
                            </div>
                            <IncidentChip incidents={order.consolidatedGroupId ? incidentsByGroup?.get(order.consolidatedGroupId) : undefined} vi={vi} />
                        </TableCell>
                          <TableCell numeric className="text-xs text-ink-subtle">
                          {formatDateTime(order.createdAt)}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
            )}
            {visibleOrders.length > 0 && !loading ? (
              <Pagination
                rangeStart={paging.rangeStart}
                rangeEnd={paging.rangeEnd}
                total={paging.total}
                page={paging.page}
                totalPages={paging.totalPages}
                pageSize={paging.pageSize}
                onPageSizeChange={paging.setPageSize}
                hasMore={Boolean(nextCursor)}
                busy={waitingPage}
                locale={vi ? 'vi' : 'en'}
                onPageChange={(next) => {
                  if (next <= paging.totalPages) {
                    paging.setPage(next)
                    return
                  }
                  if (!nextCursor && !loadMoreInFlight.current) return
                  setWaitingPage(true)
                  void ensureLoadMore().then((ok) => {
                    setWaitingPage(false)
                    if (ok) paging.setPage(next)
                  })
                }}
              />
            ) : null}
          </Card>
        </div>
      </div>

      {ops ? (
        <OrderDetailDrawer
          orderId={selectedOrderId}
          locale={locale}
          onClose={onCloseDetail}
          onOpenOrder={onOpenOrderId}
          onFilterGroup={onApplyGroupFilter}
        />
      ) : null}

    </>
  )
}
