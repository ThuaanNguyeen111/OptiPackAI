import { PageHeader } from '../ui/PageHeader'
import { cn } from '../../lib/cn'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Layers } from 'lucide-react'
import { MarketplaceConsolidationBadge } from './MarketplaceConsolidationBadge'
import { MarketplaceFulfillmentBlock } from './MarketplaceFulfillmentBlock'
import { MarketplaceOrderStatusBadge } from './MarketplaceOrderStatusBadge'
import { OrderProgressStatusBadge } from '../orders/OrderProgressStatusBadge'
import { PortalTopBar } from '../portal/PortalTopBar'
import { usePortal } from '../../context/use-portal'
import { listNotifications } from '../../api/notifications.api'
import { getOrderById, listOrders } from '../../api/orders.api'
import { formatApiError, getApiErrorCode } from '../../lib/api'
import {
  formatPlatformOrderIds,
  isMultiPlatformGroup,
} from '../../lib/consolidation-display'
import {
  displayOrderNumber,
  type MarketplaceOrderDetail,
  type MarketplaceOrderItem,
  type MarketplaceOrderListItem,
} from '../../types/marketplace-orders'
import type { AppNotification } from '../../types/notifications'
import { formatCurrency, formatDateTime } from '../../utils/format'
import { displayRef } from '../../utils/displayRef'
import { SellerCancelPanel } from '../orders/SellerCancelPanel'
import { OrderFulfillmentProgress } from '../orders/OrderFulfillmentProgress'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Spinner } from '../ui/Spinner'
import { platformName } from '../../lib/platforms'
import { distinctRecipientNames } from '../../lib/consolidation-display'

function recipientSummary(order: MarketplaceOrderDetail, vi: boolean): string {
  const parts = [
    order.recipientName,
    order.recipientPhone,
    order.recipientAddressLine1,
    order.recipientAddressLine2,
    order.recipientCity,
    order.recipientCountry,
  ].filter(Boolean)
  return parts.length > 0
    ? parts.join(' · ')
    : vi
      ? 'Không có thông tin người nhận'
      : 'No recipient info'
}

export type MarketplaceOrderDetailScreenProps = {
  listPath: string
  detailPath: (orderId: string) => string
  groupFilterPath: (groupId: string) => string
  breadcrumbs: (orderLabel: string) => { label: string; to?: string }[]
}

export function MarketplaceOrderDetailScreen({
  listPath,
  detailPath,
  groupFilterPath,
  breadcrumbs,
}: MarketplaceOrderDetailScreenProps) {
  const { id } = useParams<{ id: string }>()
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const [loaded, setLoaded] = useState<{
    id: string
    order: MarketplaceOrderDetail | null
    siblings: MarketplaceOrderListItem[]
    groupItems: Array<{
      platform: string
      orderNumber: string
      orderId: string
      item: MarketplaceOrderItem
      currency: string
    }>
    groupError: string | null
    error: string | null
    errorCode: string | null
  } | null>(null)
  /** Fallback chuông nếu field đơn thiếu (bản BE cũ) hoặc bổ sung nội dung message. */
  const [cancelConfirmNotif, setCancelConfirmNotif] =
    useState<AppNotification | null>(null)

  useEffect(() => {
    if (!id) return
    const orderId = id
    let cancelled = false

    async function load(): Promise<void> {
      try {
        const detail = await getOrderById(orderId)
        let siblings: MarketplaceOrderListItem[] = []
        let groupError: string | null = null
        const groupItems: Array<{
          platform: string
          orderNumber: string
          orderId: string
          item: MarketplaceOrderItem
          currency: string
        }> = []

        if (detail.isConsolidated && detail.consolidatedGroupId) {
          try {
            const res = await listOrders({
              consolidated_group_id: detail.consolidatedGroupId,
              limit: 100,
            })
            siblings = [...res.orders].sort(
              (a, b) =>
                new Date(a.createdAt).getTime() -
                new Date(b.createdAt).getTime(),
            )
          } catch (err: unknown) {
            groupError = formatApiError(err)
          }
        }

        const siblingIds =
          siblings.length > 0
            ? siblings.map((s) => s.id)
            : [detail.id]
        await Promise.all(
          siblingIds.map(async (sibId) => {
            try {
              const full =
                sibId === detail.id ? detail : await getOrderById(sibId)
              for (const item of full.items) {
                groupItems.push({
                  platform: full.platform,
                  orderNumber: displayOrderNumber(full),
                  orderId: full.id,
                  item,
                  currency: full.currency,
                })
              }
            } catch {
              // bỏ qua sibling lỗi — vẫn hiện SP đơn đang xem
            }
          }),
        )

        if (groupItems.length === 0) {
          for (const item of detail.items) {
            groupItems.push({
              platform: detail.platform,
              orderNumber: displayOrderNumber(detail),
              orderId: detail.id,
              item,
              currency: detail.currency,
            })
          }
        }

        if (!cancelled) {
          setLoaded({
            id: orderId,
            order: detail,
            siblings:
              siblings.length > 0
                ? siblings
                : [
                    {
                      id: detail.id,
                      platform: detail.platform,
                      shopId: detail.shopId,
                      platformOrderId: detail.platformOrderId,
                      platformOrderNumber: detail.platformOrderNumber,
                      status: detail.status,
                      recipientName: detail.recipientName,
                      recipientCity: detail.recipientCity,
                      isConsolidated: detail.isConsolidated,
                      consolidatedGroupId: detail.consolidatedGroupId,
                      totalAmount: detail.totalAmount,
                      currency: detail.currency,
                      itemCount: detail.itemCount,
                      createdAt: detail.createdAt,
                    },
                  ],
            groupItems,
            groupError,
            error: null,
            errorCode: null,
          })
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setLoaded({
            id: orderId,
            order: null,
            siblings: [],
            groupItems: [],
            groupError: null,
            error: formatApiError(err),
            errorCode: getApiErrorCode(err),
          })
        }
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [id, vi])

  useEffect(() => {
    if (!id) {
      const clearId = window.setTimeout(() => {
        setCancelConfirmNotif(null)
      }, 0)
      return () => window.clearTimeout(clearId)
    }
    if (!loaded || loaded.id !== id || !loaded.order) return

    const detail = loaded.order
    // Field AOFP-23 đủ dùng — bỏ gọi /notifications khi đã biết cần hủy.
    if (detail.needCancelConfirm || detail.isCancelPending) {
      const clearId = window.setTimeout(() => setCancelConfirmNotif(null), 0)
      return () => window.clearTimeout(clearId)
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      void listNotifications()
        .then((list) => {
          if (cancelled) return
          const match =
            list.find(
              (n) =>
                n.type === 'cancel_confirmation_required' &&
                n.relatedEntityId === id,
            ) ?? null
          setCancelConfirmNotif(match)
        })
        .catch(() => {
          if (!cancelled) setCancelConfirmNotif(null)
        })
    }, 400)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [id, loaded])

  const [platformTab, setPlatformTab] = useState<string>('all')

  const matches = loaded !== null && loaded.id === id
  const order = matches ? loaded.order : null
  const groupItems = matches ? loaded.groupItems : []
  const groupError = matches ? loaded.groupError : null
  const error = matches ? loaded.error : null
  const errorCode = matches ? loaded.errorCode : null
  const loading = Boolean(id) && !matches
  const orderLabel = order ? displayOrderNumber(order) : '—'

  const groupKey = order?.consolidatedGroupId ?? ''
  const siblings = useMemo(() => {
    return matches ? loaded.siblings : []
  }, [loaded, matches])

  const multiPlatform = isMultiPlatformGroup(siblings)
  const groupRecipientNames = order
    ? distinctRecipientNames(siblings.filter((s) => s.status !== 'canceled'), order)
    : []
  const groupCode = groupKey ? displayRef(order?.consolidatedGroupCode) : null
  const platformIdsText = formatPlatformOrderIds(
    siblings.map((s) => ({
      id: s.id,
      platform: s.platform,
      platformOrderId: s.platformOrderId,
      platformOrderNumber: s.platformOrderNumber,
      status: s.status,
    })),
    locale,
  )
  const platformsInGroup = useMemo(
    () => [...new Set(siblings.map((s) => s.platform.toLowerCase()))],
    [siblings],
  )
  const visibleSiblings =
    platformTab === 'all'
      ? siblings
      : siblings.filter((s) => s.platform.toLowerCase() === platformTab)

  const visibleGroupItems =
    platformTab === 'all'
      ? groupItems.filter((row) =>
          siblings.some((s) => s.id === row.orderId),
        )
      : groupItems.filter(
          (row) =>
            row.platform.toLowerCase() === platformTab &&
            siblings.some((s) => s.id === row.orderId),
        )

  return (
    <>
      <PortalTopBar
        breadcrumbs={breadcrumbs(orderLabel)}
      />
      <main className="flex-1 overflow-auto bg-surface-sunken portal-gutter py-6">
        <div className="mx-auto max-w-5xl space-y-4">
          <Link
            to={listPath}
            className="inline-flex items-center gap-1.5 text-sm text-ink-subtle hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" />
            {vi ? 'Danh sách đơn hàng' : 'Back to orders'}
          </Link>

          {!id ? (
            <div className="rounded-lg border border-line bg-surface p-6 text-sm text-ink-subtle">
              {vi ? 'Thiếu mã đơn.' : 'Missing order id.'}
            </div>
          ) : loading ? (
            <div className="flex justify-center py-16">
              <Spinner size="lg" className="text-ink-subtle" />
            </div>
          ) : error || !order ? (
            <div className="rounded-lg border border-line bg-surface p-6 text-sm text-ink-subtle">
              {error ?? (vi ? 'Không tải được đơn.' : 'Could not load order.')}
              {errorCode === 'ORD_INVALID_ORDER_ID' ||
              errorCode === 'ORD_ORDER_NOT_FOUND' ? (
                <p className="mt-2 text-xs text-ink-tertiary">{errorCode}</p>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-3">
              <section className="space-y-4 lg:col-span-2">
                <div className="rounded-lg border border-line bg-surface p-5">
                  <PageHeader
                    title={displayOrderNumber(order)}
                    titleExtra={
                      <>
                    <OrderProgressStatusBadge
                      marketplaceStatus={order.status}
                      fulfillmentStatus={order.fulfillmentStatus}
                      locale={locale}
                    />
                    <MarketplaceConsolidationBadge
                      grouped={order.isConsolidated && siblings.length > 1}
                      multiPlatform={
                        order.isConsolidated ? multiPlatform : false
                      }
                      orderCount={siblings.length || 1}
                      platformOrderIdsText={
                        siblings.length > 1 ? platformIdsText : undefined
                      }
                      compact={false}
                      showOrderIds={false}
                      locale={locale}
                    />
                      </>
                    }
                    description={
                      <span className="font-mono text-xs text-ink-tertiary">
                        {platformName(order.platform)} · shop {order.shopId}
                      </span>
                    }
                  />
                  {siblings.length > 1 ? (
                    <div className="mt-3 space-y-2">
                      {groupCode ? (
                        <p className="text-xs text-ink-muted">
                          {vi ? 'Mã nhóm nội bộ: ' : 'Internal group: '}
                          <span className="font-mono font-semibold text-ink">
                            {groupCode}
                          </span>
                        </p>
                      ) : null}
                      <div>
                        <p className="mb-1.5 text-xs text-ink-subtle">
                          {vi ? 'Mã đơn từng sàn' : 'Order IDs by platform'}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {siblings.map((s) => (
                            <Link
                              key={s.id}
                              to={detailPath(s.id)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs transition-colors ${
                                s.id === order.id
                                  ? 'border-primary bg-primary-soft font-semibold text-primary'
                                  : 'border-line bg-surface-alt text-ink-muted hover:border-primary/40'
                              }`}
                            >
                              <span>{platformName(s.platform)}</span>
                              <span>#{displayOrderNumber(s)}</span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {order.marketplace && order.marketplace.confirmationStatus !== 'not_required' ? (
                    <MarketplaceFulfillmentBlock
                      orderId={order.id}
                      info={order.marketplace}
                      vi={vi}
                    />
                  ) : null}

                  {order.needCancelConfirm ||
                  order.isCancelPending ||
                  cancelConfirmNotif ? (
                    <div className="mt-3 flex gap-2.5 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2.5 text-xs text-danger">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                      <div className="min-w-0 space-y-1">
                        <p className="font-semibold">
                          {cancelConfirmNotif?.title ||
                            (vi
                              ? `Cần xác nhận hủy trên ${platformName(order.platform)}`
                              : `Cancel confirmation required on ${platformName(order.platform)}`)}
                        </p>
                        {cancelConfirmNotif?.message ? (
                          <p className="leading-snug text-danger">
                            {cancelConfirmNotif.message}
                          </p>
                        ) : null}
                        {order.cancelTriggerTime ? (
                          <p className="text-xs text-danger">
                            {vi ? 'Thời điểm kích hoạt: ' : 'Triggered at: '}
                            {formatDateTime(
                              typeof order.cancelTriggerTime === 'string'
                                ? order.cancelTriggerTime
                                : new Date(order.cancelTriggerTime).toISOString(),
                            )}
                          </p>
                        ) : null}
                        {order.reverseOrderId ? (
                          <p className="font-mono text-xs text-danger">
                            {vi ? 'Mã yêu cầu hoàn' : 'Return request'} {displayRef(order.reverseOrderId)}
                          </p>
                        ) : null}
                        <p className="text-xs text-danger">
                          {vi
                            ? `Phản hồi trên trang người bán của ${platformName(order.platform)} trước hạn — hệ thống nội bộ không duyệt hủy thay sàn.`
                            : `Respond in the ${platformName(order.platform)} seller portal before the deadline — this app does not approve cancels on the marketplace.`}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <SellerCancelPanel
                    order={order}
                    groupOrders={siblings}
                    vi={vi}
                    onDone={async (canceledIds) => {
                      const detail = await getOrderById(order.id)
                      setLoaded((current) =>
                        current
                          ? {
                              ...current,
                              order: detail,
                              siblings: current.siblings.map((s) =>
                                canceledIds.includes(s.id) ? { ...s, status: detail.status } : s,
                              ),
                            }
                          : current,
                      )
                    }}
                  />

                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-ink-subtle">
                        {vi ? 'Người nhận' : 'Recipient'}
                      </dt>
                      <dd className="mt-0.5 font-medium text-ink">
                        {order.recipientName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-subtle">
                        {vi ? 'Điện thoại' : 'Phone'}
                      </dt>
                      <dd className="mt-0.5 font-mono text-ink-muted">
                        {order.recipientPhone || '—'}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-ink-subtle">
                        {vi ? 'Địa chỉ' : 'Address'}
                      </dt>
                      <dd className="mt-0.5 text-ink">
                        {[
                          order.recipientAddressLine1,
                          order.recipientAddressLine2,
                          order.recipientCity,
                          order.recipientPostalCode,
                          order.recipientCountry,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </dd>
                    </div>
                  </dl>
                </div>

                {order.isConsolidated && order.consolidatedGroupId ? (
                  <div className="rounded-lg border border-primary/25 bg-primary/5 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-medium text-ink">
                          <Layers
                            className="h-4 w-4 text-primary-hover"
                            strokeWidth={1.75}
                          />
                          {multiPlatform
                            ? vi
                              ? `Nhiều sàn · ${siblings.length} đơn`
                              : `Multi-platform · ${siblings.length} orders`
                            : vi
                              ? `Đơn gộp · ${siblings.length || '—'} đơn (cùng sàn)`
                              : `Grouped · ${siblings.length || '—'} (same platform)`}
                          {groupCode ? (
                            <span className="rounded bg-surface/80 px-1.5 py-0.5 font-mono text-xs text-ink-muted">
                              {groupCode}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">
                          {platformIdsText}
                        </p>
                      </div>
                      <Link
                        to={groupFilterPath(order.consolidatedGroupId)}
                        className="text-xs font-medium text-primary-hover hover:underline"
                      >
                        {vi
                          ? 'Lọc nhóm trên danh sách'
                          : 'Filter group in list'}
                      </Link>
                    </div>

                    <p className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink">
                      {recipientSummary(order, vi)}
                    </p>

                    {groupRecipientNames.length > 1 ? (
                      <Alert
                        tone="warning"
                        className="mt-3"
                        title={
                          vi
                            ? `Nhóm có ${groupRecipientNames.length} tên người nhận`
                            : `Group has ${groupRecipientNames.length} recipient names`
                        }
                      >
                        {vi
                          ? `${groupRecipientNames.join(', ')}, cùng số điện thoại và địa chỉ. Kiểm tra trước khi đóng chung.`
                          : `${groupRecipientNames.join(', ')}, same phone and address. Check before packing together.`}
                      </Alert>
                    ) : null}

                    {/* Platform tabs — click to see that marketplace's order detail */}
                    {platformsInGroup.length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Button
                          variant="ghost"
                          onClick={() => setPlatformTab('all')}
                          className={cn('h-auto', `inline-flex h-8 items-center rounded-md px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                            platformTab === 'all'
                              ? 'bg-ink text-ink-inverse'
                              : 'bg-surface text-ink-muted ring-1 ring-line hover:bg-surface-alt'
                          }`)}
                        >
                          {vi ? 'Tất cả sàn' : 'All platforms'} ({siblings.length})
                        </Button>
                        {platformsInGroup.map((ch) => {
                          const count = siblings.filter(
                            (s) => s.platform.toLowerCase() === ch,
                          ).length
                          return (
                            <Button
                              variant="ghost"
                              key={ch}
                              onClick={() => setPlatformTab(ch)}
                              className={cn('h-auto', `inline-flex h-8 items-center rounded-md px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                                platformTab === ch
                                  ? 'bg-primary-soft font-bold text-primary ring-1 ring-primary'
                                  : 'bg-surface text-ink-muted ring-1 ring-line hover:bg-surface-alt'
                              }`)}
                            >
                              {platformName(ch)} ({count})
                            </Button>
                          )
                        })}
                      </div>
                    ) : null}

                    {groupError ? (
                      <p className="mt-3 text-xs text-danger">{groupError}</p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {visibleSiblings.map((sibling, index) => {
                          const current = sibling.id === order.id
                          const canceled = sibling.status === 'canceled'
                          return (
                            <li key={sibling.id}>
                              <div
                                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm ${
                                  current
                                    ? 'border-primary/40 bg-surface ring-1 ring-primary/20'
                                    : 'border-line bg-surface'
                                } ${canceled ? 'opacity-80' : ''}`}
                              >
                                <Link
                                  to={detailPath(sibling.id)}
                                  className="min-w-0 flex-1 hover:opacity-90"
                                >
                                  <p className="font-medium text-ink">
                                    {platformName(sibling.platform)}
                                    {' · '}
                                    {displayOrderNumber(sibling)}
                                    {current
                                      ? vi
                                        ? ' (đang xem)'
                                        : ' (this order)'
                                      : ''}
                                  </p>
                                  <p className="mt-0.5 text-xs text-ink-subtle">
                                    {vi ? 'Đơn' : 'Order'} {index + 1} ·{' '}
                                    {sibling.itemCount}{' '}
                                    {vi ? 'SP' : 'items'} ·{' '}
                                    {formatDateTime(sibling.createdAt)}
                                  </p>
                                </Link>
                                <div className="flex flex-wrap items-center gap-2">
                                  <OrderProgressStatusBadge
                                    marketplaceStatus={sibling.status}
                                    fulfillmentStatus={sibling.fulfillmentStatus ?? order.fulfillmentStatus}
                                    locale={locale}
                                  />
                                  <span className="font-mono text-xs text-ink-muted">
                                    {formatCurrency(
                                      sibling.totalAmount,
                                      sibling.currency,
                                    )}
                                  </span>
                                </div>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    )}

                    <p className="mt-3 text-xs leading-snug text-ink-subtle">
                      {vi
                        ? 'Hệ thống tự gộp đơn cùng người nhận và địa chỉ. Muốn nối với nhóm khác, dùng Liên kết ở trang Nhóm đơn.'
                        : 'Orders with the same recipient and address are grouped automatically. Link other groups from the Order groups page.'}
                    </p>
                  </div>
                ) : (null
                )}

                <div className="rounded-lg border border-line bg-surface p-5">
                  <h2 className="text-sm font-medium text-ink">
                    {vi ? 'Sản phẩm của đơn này' : 'Items on this order'}
                    <span className="ml-2 font-mono text-xs font-normal text-ink-subtle">
                      ({platformName(order.platform)} #{displayOrderNumber(order)})
                    </span>
                  </h2>
                  <div className="mt-3 overflow-x-auto">
                    <Table className="w-full text-sm">
                      <TableHeader>
                        <TableRow className="border-b border-line text-ink-subtle">
                          <TableHead className="pb-2 text-left font-medium">SKU</TableHead>
                          <TableHead className="pb-2 text-left font-medium">
                            {vi ? 'Tên' : 'Name'}
                          </TableHead>
                          <TableHead className="pb-2 text-left font-medium">
                            {vi ? 'Trạng thái' : 'Status'}
                          </TableHead>
                          <TableHead className="pb-2 text-right font-medium">
                            {vi ? 'SL' : 'Qty'}
                          </TableHead>
                          <TableHead className="pb-2 text-right font-medium">
                            {vi ? 'Đơn giá' : 'Unit'}
                          </TableHead>
                          <TableHead className="pb-2 text-right font-medium">
                            {vi ? 'Thành tiền' : 'Line'}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {order.items.map((item) => (
                          <TableRow
                            key={`${item.sku}::${item.status}::${item.platformOrderItemIds.join(',')}`}
                            className="border-b border-line/50 last:border-0"
                          >
                            <TableCell className="py-2 font-mono text-xs text-ink-tertiary">
                              {item.sku}
                            </TableCell>
                            <TableCell className="py-2 text-ink">
                              {item.name}
                              {item.variation ? (
                                <span className="mt-0.5 block text-xs text-ink-subtle">
                                  {item.variation}
                                </span>
                              ) : null}
                            </TableCell>
                            <TableCell className="py-2">
                              <MarketplaceOrderStatusBadge
                                status={item.status}
                                locale={locale}
                              />
                            </TableCell>
                            <TableCell className="py-2 text-right text-ink-muted">
                              {item.quantity}
                            </TableCell>
                            <TableCell className="py-2 text-right font-mono text-ink-muted">
                              {formatCurrency(item.unitPrice, order.currency)}
                            </TableCell>
                            <TableCell className="py-2 text-right font-mono text-ink-muted">
                              {formatCurrency(item.lineTotal, order.currency)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      <tfoot>
                        {(() => {
                          const hasBreakdown = order.discountAmount != null || order.shippingFee != null
                          const lineSum = order.items.reduce((sum, line) => sum + line.lineTotal, 0)
                          const rows: { key: string; label: string; value: number; sign?: '-' | '+' }[] = []
                          if (hasBreakdown) {
                            rows.push({ key: 'subtotal', label: vi ? 'Tiền hàng' : 'Subtotal', value: order.subtotalAmount ?? lineSum })
                            if ((order.discountAmount ?? 0) > 0) {
                              rows.push({ key: 'discount', label: vi ? 'Giảm giá (mã giảm giá)' : 'Discount (voucher)', value: order.discountAmount ?? 0, sign: '-' })
                            }
                            if (order.shippingFee != null) {
                              rows.push({ key: 'shipping', label: vi ? 'Phí vận chuyển' : 'Shipping fee', value: order.shippingFee, sign: '+' })
                            }
                          }
                          const canceledOrder = order.status === 'canceled'
                          return (
                            <>
                              {rows.map((row) => (
                                <TableRow key={row.key}>
                                  <TableCell colSpan={5} className="pt-2 text-right text-ink-subtle">{row.label}</TableCell>
                                  <TableCell className={`pt-2 text-right font-mono ${row.sign === '-' ? 'text-success' : 'text-ink-muted'}`}>
                                    {row.sign === '-' ? '−' : row.sign === '+' ? '+' : ''}{formatCurrency(row.value, order.currency)}
                                  </TableCell>
                                </TableRow>
                              ))}
                              <TableRow>
                                <TableCell colSpan={5} className="pt-3 text-right text-ink-subtle">
                                  {hasBreakdown ? (vi ? 'Khách phải trả' : 'Customer pays') : `${vi ? 'Tổng đơn này' : 'This order'} · ${String(order.itemCount)} ${vi ? 'dòng' : 'lines'}`}
                                  {canceledOrder ? <span className="ml-2 text-danger">{vi ? '(đơn đã hủy)' : '(canceled)'}</span> : null}
                                </TableCell>
                                <TableCell className={`pt-3 text-right font-mono font-medium ${canceledOrder ? 'text-ink-subtle line-through' : 'text-ink'}`}>
                                  {formatCurrency(order.totalAmount, order.currency)}
                                </TableCell>
                              </TableRow>
                            </>
                          )
                        })()}
                      </tfoot>
                    </Table>
                  </div>
                </div>

                {siblings.length > 1 ? (
                  <div className="rounded-lg border border-primary/28 bg-primary-soft p-5">
                    <h2 className="text-sm font-medium text-ink">
                      {vi
                        ? 'Toàn bộ sản phẩm trong nhóm gộp'
                        : 'All items in consolidated group'}
                      {groupCode ? (
                        <span className="ml-2 font-mono text-xs font-normal text-ink-subtle">
                          {groupCode}
                        </span>
                      ) : null}
                    </h2>
                    <p className="mt-1 text-xs text-ink-subtle">
                      {vi
                        ? 'Mỗi dòng gắn sàn và mã đơn tương ứng.'
                        : 'Each row is tagged with marketplace + that platform order ID.'}
                    </p>
                    <div className="mt-3 overflow-x-auto">
                      <Table className="w-full text-sm">
                        <TableHeader>
                          <TableRow className="border-b border-line text-ink-subtle">
                            <TableHead className="pb-2 text-left font-medium">
                              {vi ? 'Sàn' : 'Channel'}
                            </TableHead>
                            <TableHead className="pb-2 text-left font-medium">
                              {vi ? 'Mã đơn' : 'Order'}
                            </TableHead>
                            <TableHead className="pb-2 text-left font-medium">SKU</TableHead>
                            <TableHead className="pb-2 text-left font-medium">
                              {vi ? 'Tên' : 'Name'}
                            </TableHead>
                            <TableHead className="pb-2 text-right font-medium">
                              {vi ? 'SL' : 'Qty'}
                            </TableHead>
                            <TableHead className="pb-2 text-right font-medium">
                              {vi ? 'Thành tiền' : 'Line'}
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {visibleGroupItems.map((row) => (
                            <TableRow
                              key={`${row.orderId}-${row.item.sku}-${row.item.platformOrderItemIds.join(',')}`}
                              className="border-b border-line/50 last:border-0"
                            >
                              <TableCell className="py-2 text-ink-muted">
                                {platformName(row.platform)}
                              </TableCell>
                              <TableCell className="py-2">
                                <Link
                                  to={detailPath(row.orderId)}
                                  className="font-mono text-xs font-semibold text-primary hover:underline"
                                >
                                  #{row.orderNumber}
                                </Link>
                              </TableCell>
                              <TableCell className="py-2 font-mono text-xs text-ink-tertiary">
                                {row.item.sku}
                              </TableCell>
                              <TableCell className="py-2 text-ink">
                                {row.item.name}
                                {row.item.variation ? (
                                  <span className="mt-0.5 block text-xs text-ink-subtle">
                                    {row.item.variation}
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell className="py-2 text-right text-ink-muted">
                                {row.item.quantity}
                              </TableCell>
                              <TableCell className="py-2 text-right font-mono text-ink-muted">
                                {formatCurrency(
                                  row.item.lineTotal,
                                  row.currency,
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                ) : null}
              </section>

              <div className="space-y-4">
              <section className="rounded-lg border border-line bg-surface p-5">
                <h2 className="text-sm font-medium text-ink">
                  {vi ? 'Thông tin đơn hàng' : 'Order information'}
                </h2>
                <dl className="mt-3 space-y-2 text-sm">
                  <div>
                    <dt className="text-ink-subtle">{vi ? 'Mã đơn sàn' : 'Platform order code'}</dt>
                    <dd className="font-mono text-xs text-ink-muted">
                      {displayOrderNumber(order)}
                    </dd>
                  </div>
                  {order.consolidatedGroupId ? (
                    <div>
                      <dt className="text-ink-subtle">{vi ? 'Mã nhóm' : 'Group code'}</dt>
                      <dd className="font-mono text-xs text-ink-muted">
                        {groupCode}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-ink-subtle">{vi ? 'Thời gian tạo' : 'Created at'}</dt>
                    <dd className="text-ink-muted">
                      {formatDateTime(order.createdAt)}
                    </dd>
                  </div>
                </dl>
              </section>
              <OrderFulfillmentProgress
                groupId={order.consolidatedGroupId ?? null}
                receivedAt={order.createdAt}
                canceled={order.status === 'canceled'}
                canceledBySeller={Boolean(order.sellerCanceled)}
                express={order.deliveryOption === 'express'}
                promisedDeliveryAt={order.promisedDeliveryAt ?? null}
              />
              </div>
            </div>
          )}
        </div>
      </main>
    </>
  )
}
