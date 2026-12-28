import { useEffect, useMemo, useState } from 'react'
import { useToast } from '../ui/toast-context'
import type { NoticeTone } from '../ui/tone-styles'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { MarketplaceOrdersView } from './MarketplaceOrdersView'
import { useAuth } from '../../context/use-auth'
import { listOpenIncidents, type OpenIncident } from '../../api/order-groups.api'
import { UserRole } from '../../types/auth'
import { usePortal } from '../../context/use-portal'
import { listAllMarketplaceShops, type PlatformShop } from '../../api/marketplace.api'
import { formatApiError } from '../../lib/api'
import { useMarketplaceOrders } from '../../hooks/useMarketplaceOrders'
import {
  formatPlatformOrderIds,
  isMultiPlatformGroup,
} from '../../lib/consolidation-display'
import { displayRef } from '../../utils/displayRef'
import {
  displayOrderNumber,
  type MarketplaceOrderListItem,
} from '../../types/marketplace-orders'
import { GROUP_CURRENT_STATUS_LABELS } from '../../lib/fulfillment-progress'
import { platformName } from '../../lib/platforms'

export type GroupMeta = {
  multiPlatform: boolean
  orderIdsText: string
  count: number
  groupCode: string
  members: MarketplaceOrderListItem[]
}

export type MarketplaceOrdersScreenProps = {
  detailPath: (orderId: string) => string
  marketplacePath?: string
  /** ops = gần UI Đơn đa kênh cũ; admin = giao diện quản trị */
  visualStyle?: 'ops' | 'admin'
  breadcrumbs: { label: string; to?: string }[]
  title: string
  canSync: boolean
  /** false = ẩn CTA Lấy hàng (Owner whitelist không có /app/warehouse) */
  canPick?: boolean
}

export function MarketplaceOrdersScreen({
  detailPath,
  marketplacePath = '/app/admin/marketplace',
  visualStyle = 'admin',
  breadcrumbs,
  title,
  canSync,
  canPick = true,
}: MarketplaceOrdersScreenProps) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const ops = visualStyle === 'ops'
  const [shops, setShops] = useState<PlatformShop[]>([])
  const ordersApi = useMarketplaceOrders()

  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [shopFilter, setShopFilter] = useState<string>('all')
  const [groupId, setGroupId] = useState(
    () => searchParams.get('group')?.trim() ?? '',
  )
  // Mở từ Tổng quan (?need_cancel_confirm=true): chỉ đơn chờ xác nhận hủy.
  const awaitingCancel = searchParams.get('need_cancel_confirm') === 'true'
  const [searchTerm, setSearchTerm] = useState('')
  // 22/12/2026 — ô tìm thông minh: gửi lên BE (`q`) sau khi ngừng gõ 350 ms, tìm trong MỌI đơn: tên sàn, mã đơn,
  // mã nhóm, tên / SĐT người nhận (bỏ dấu). Trước chỉ lọc tên sàn trong ~20 đơn đã tải nên gõ "tiki" không ra.
  // `?q=`: mở từ «Đơn cùng số điện thoại» ở trang chi tiết đơn.
  const [platformQuery, setPlatformQuery] = useState(() => searchParams.get('q')?.trim() ?? '')
  const [serverQuery, setServerQuery] = useState(platformQuery)
  useEffect(() => {
    const timer = window.setTimeout(() => setServerQuery(platformQuery.trim()), 350)
    return () => window.clearTimeout(timer)
  }, [platformQuery])
  const [consolidateView, setConsolidateView] = useState<
    'all' | 'grouped' | 'standalone'
  >('all')
  const { toast: pushToast } = useToast()
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null)

  function applyGroupFilter(next: string) {
    setGroupId(next)
    if (next) setSearchParams({ group: next }, { replace: true })
    else setSearchParams({}, { replace: true })
  }

  function resetFilters() {
    setStatusFilter('all')
    setShopFilter('all')
    setSearchTerm('')
    setPlatformQuery('')
    setConsolidateView('all')
    applyGroupFilter('')
  }

  const listParams = useMemo(() => {
    // 21/12/2026 — ô lọc theo bước kho (trạng thái nhóm), khớp cột Trạng thái; không còn lọc theo trạng thái sàn.
    const progress = statusFilter in GROUP_CURRENT_STATUS_LABELS ? statusFilter : undefined
    const rawGroup = groupId.trim()
    const validGroup = /^[a-fA-F0-9]{24}$/.test(rawGroup) ? rawGroup : undefined
    return {
      shop_id: shopFilter === 'all' ? undefined : shopFilter,
      progress,
      q: serverQuery || undefined,
      need_cancel_confirm: awaitingCancel ? (true as const) : undefined,
      consolidated_group_id: validGroup,
      consolidated_group_code: /^NG-\d{6}-[0-9A-F]{10}$/i.test(rawGroup) ? rawGroup : undefined,
    }
  }, [groupId, shopFilter, statusFilter, serverQuery, awaitingCancel])

  const { session } = useAuth()
  const canSeeIncidents = session?.role === UserRole.ADMIN || session?.role === UserRole.STORE_OWNER
  const [incidents, setIncidents] = useState<OpenIncident[]>([])
  useEffect(() => {
    if (!canSeeIncidents) return
    let cancelled = false
    listOpenIncidents()
      .then((rows) => {
        if (!cancelled) setIncidents(rows)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [canSeeIncidents])
  const incidentsByGroup = useMemo(() => {
    const map = new Map<string, OpenIncident[]>()
    for (const item of incidents) map.set(item.groupId, [...(map.get(item.groupId) ?? []), item])
    return map
  }, [incidents])

  useEffect(() => {
    void ordersApi.load(listParams)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listParams.shop_id, listParams.progress, listParams.q, listParams.need_cancel_confirm, listParams.consolidated_group_id, listParams.consolidated_group_code])

  useEffect(() => {
    let cancelled = false
    listAllMarketplaceShops()
      .then((rows) => {
        if (!cancelled) setShops(rows)
      })
      .catch((err: unknown) => {
        if (!cancelled) pushToast({ message: formatApiError(err), tone: 'warning' })
      })
    return () => {
      cancelled = true
    }
  }, [pushToast])

  function showToast(message: string, tone: NoticeTone = 'success') {
    pushToast({ message, tone })
  }

  async function handleSync() {
    const targets = shops.filter((shop) =>
      shopFilter === 'all' ? shop.isActive : shop.shopId === shopFilter,
    )
    if (targets.length === 0) {
      showToast(
        vi ? 'Chưa có shop nào đang kết nối để đồng bộ.' : 'No connected shop to sync.',
        'warning',
      )
      return
    }
    const result = await ordersApi.sync(targets, listParams)
    if (!result) return
    showToast(
      vi
        ? `Đã đồng bộ ${result.fetched} đơn, ${result.newlyConsolidated} đơn được gộp`
        : `Synced ${result.fetched} orders, ${result.newlyConsolidated} newly consolidated`,
    )
  }

  const needsConnect =
    ordersApi.errorCode === 'MKT_SHOP_NOT_CONNECTED' ||
    ordersApi.errorCode === 'MKT_TOKEN_REFRESH_FAILED'

  const allOrders = ordersApi.orders

  const groupMembersById = useMemo(() => {
    const map = new Map<string, MarketplaceOrderListItem[]>()
    for (const order of allOrders) {
      if (!order.isConsolidated || !order.consolidatedGroupId) continue
      const key = order.consolidatedGroupId
      const list = map.get(key) ?? []
      list.push(order)
      map.set(key, list)
    }
    return map
  }, [allOrders])

  const groupMetaById = useMemo(() => {
    const meta = new Map<string, GroupMeta>()
    for (const [key, members] of groupMembersById) {
      meta.set(key, {
        multiPlatform: isMultiPlatformGroup(members),
        count: members.length,
        groupCode: displayRef(members.find((row) => row.consolidatedGroupCode)?.consolidatedGroupCode),
        members,
        orderIdsText: formatPlatformOrderIds(
          members.map((m) => ({
            id: m.id,
            platform: m.platform,
            platformOrderId: m.platformOrderId,
            platformOrderNumber: m.platformOrderNumber,
            status: m.status,
          })),
          locale,
        ),
      })
    }
    return meta
  }, [groupMembersById, locale])

  const visibleOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    const seenMultiGroups = new Set<string>()
    const rows: MarketplaceOrderListItem[] = []

    for (const order of allOrders) {
      const grouped =
        order.isConsolidated && Boolean(order.consolidatedGroupId)
      const meta = order.consolidatedGroupId
        ? groupMetaById.get(order.consolidatedGroupId)
        : undefined

      // Nhóm đa sàn (nếu có) hiện 1 dòng; nhóm cùng sàn hiện từng đơn.
      if (grouped && meta?.multiPlatform && order.consolidatedGroupId) {
        if (seenMultiGroups.has(order.consolidatedGroupId)) continue
        seenMultiGroups.add(order.consolidatedGroupId)
      }

      // Tab Đơn gộp = mọi isConsolidated (khớp BE cùng sàn).
      if (consolidateView === 'grouped') {
        if (!grouped) continue
      }
      if (consolidateView === 'standalone') {
        if (grouped) continue
      }
      const group = groupId.trim().toUpperCase()
      if (group && order.consolidatedGroupId?.toUpperCase() !== group && !order.consolidatedGroupCode?.toUpperCase().includes(group)) {
        continue
      }

      if (q) {
        const memberHay =
          meta?.members
            ?.map((m) =>
              [
                displayOrderNumber(m),
                m.platformOrderId,
                platformName(m.platform),
                m.recipientName,
              ].join(' '),
            )
            .join(' ') ?? ''
        const hay = [
          displayOrderNumber(order),
          order.platformOrderId,
          order.recipientName,
          order.recipientCity,
          order.shopId,
          platformName(order.platform),
          meta?.orderIdsText ?? '',
          meta?.groupCode ?? '',
          memberHay,
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) continue
      }

      rows.push(order)
    }
    return rows
  }, [allOrders, consolidateView, groupId, groupMetaById, searchTerm])

  /** Số nhóm gộp cùng sàn. */
  const groupedCount = useMemo(() => groupMetaById.size, [groupMetaById])
  const standaloneCount = useMemo(() => {
    let inGroups = 0
    for (const meta of groupMetaById.values()) {
      inGroups += meta.count
    }
    return Math.max(0, allOrders.length - inGroups)
  }, [allOrders.length, groupMetaById])

  function openDetail(order: MarketplaceOrderListItem) {
    if (!ops) {
      navigate(detailPath(order.id))
      return
    }
    setSelectedOrderId(order.id)
  }

  const emptyOrders = vi
    ? canSync
      ? 'Chưa có đơn. Bấm Đồng bộ ngay nếu shop đã kết nối, hoặc kết nối shop mới.'
      : 'Chưa có đơn trong hệ thống. Liên hệ Admin để đồng bộ đơn từ sàn.'
    : canSync
      ? 'No orders yet. Sync now if the shop is connected, or connect a new shop.'
      : 'No orders yet. Ask an Admin to sync orders from the marketplace.'
  const emptyMessage = !awaitingCancel
    ? emptyOrders
    : vi ? 'Không có đơn nào chờ xác nhận hủy.' : 'No orders awaiting cancel confirmation.'

  const colSpan = ops ? 8 : 7

  return (
    <MarketplaceOrdersView
      locale={locale}
      ops={ops}
      breadcrumbs={breadcrumbs}
      title={title}
      marketplacePath={marketplacePath}
      canSync={canSync}
      consolidateView={consolidateView}
      onConsolidateViewChange={setConsolidateView}
      groupedCount={groupedCount}
      standaloneCount={standaloneCount}
      searchTerm={searchTerm}
      onSearchTermChange={setSearchTerm}
      platformQuery={platformQuery}
      onPlatformQueryChange={setPlatformQuery}
      shopFilter={shopFilter}
      onShopFilterChange={setShopFilter}
      shops={shops}
      statusFilter={statusFilter}
      onStatusFilterChange={setStatusFilter}
      groupId={displayRef(groupId, groupMetaById.get(groupId)?.groupCode ?? '')}
      hasGroupFilter={Boolean(groupId)}
      onApplyGroupFilter={applyGroupFilter}
      onClearCancelFilter={() => setSearchParams(groupId ? { group: groupId } : {}, { replace: true })}
      onResetFilters={resetFilters}
      syncing={ordersApi.syncing}
      onSync={() => void handleSync()}
      listParams={listParams}
      ordersCount={allOrders.length}
      error={ordersApi.error}
      needsConnect={needsConnect}
      visibleOrders={visibleOrders}
      groupMetaById={groupMetaById}
      incidentsByGroup={incidentsByGroup}
      loading={ordersApi.loading}
      loadingMore={ordersApi.loadingMore}
      nextCursor={ordersApi.nextCursor}
      emptyMessage={emptyMessage}
      colSpan={colSpan}
      onOpenDetail={openDetail}
      canPick={canPick}
      onPickOrder={(orderId) =>
        navigate(
          `/app/warehouse?orderId=${encodeURIComponent(orderId)}&action=start`,
        )
      }
      onLoadMore={() => ordersApi.loadMore(listParams)}
      selectedOrderId={selectedOrderId}
      onCloseDetail={() => setSelectedOrderId(null)}
      onOpenOrderId={(id) => setSelectedOrderId(id)}
    />
  )
}
