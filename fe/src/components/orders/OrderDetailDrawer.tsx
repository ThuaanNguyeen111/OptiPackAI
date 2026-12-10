import { cn } from '../../lib/cn'
import { useEffect, useState } from 'react'
import { Drawer } from '../ui/Modal'
import { Spinner } from '../ui/Spinner'
import { orderStatusTone } from '../../lib/stage-colors'
import {
  Clock,
  Layers,
  MapPin,
  Package,
  Phone,
  User,
} from 'lucide-react'
import { getOrderById, listOrders } from '../../api/orders.api'
import { formatApiError } from '../../lib/api'
import {
  displayOrderNumber,
  ORDER_STATUS_LABELS,
  type MarketplaceOrderDetail,
  type MarketplaceOrderListItem,
  type MarketplaceOrderStatus,
} from '../../types/marketplace-orders'
import { formatCurrency, formatDateTime } from '../../utils/format'
import { MarketplaceConsolidationBadge } from '../marketplace/MarketplaceConsolidationBadge'
import { MarketplaceOrderStatusBadge } from '../marketplace/MarketplaceOrderStatusBadge'
import { SellerCancelPanel } from './SellerCancelPanel'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { Button } from '../ui/Button'
import { platformName } from '../../lib/platforms'
import { isMultiPlatformGroup } from '../../lib/consolidation-display'

type OrderDetailDrawerProps = {
  orderId: string | null
  onClose: () => void
  onOpenOrder?: (orderId: string) => void
  onFilterGroup?: (groupId: string) => void
  locale?: 'vi' | 'en'
}

function ChannelBadge({ platform }: { platform: string }) {
  const label = platformName(platform)
  if (platform === 'lazada') {
    return (
      <span className="inline-flex items-center rounded-md border border-primary/28 bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
        {label}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-md border border-line bg-surface-alt px-2 py-0.5 text-xs font-semibold text-ink">
      {label}
    </span>
  )
}

function statusToneClass(status: MarketplaceOrderStatus): string {
  return `tone-${orderStatusTone(status)}`
}

export function OrderDetailDrawer({
  orderId,
  onClose,
  onOpenOrder,
  onFilterGroup,
  locale = 'vi',
}: OrderDetailDrawerProps) {
  const vi = locale === 'vi'
  const [loading, setLoading] = useState(Boolean(orderId))
  const [error, setError] = useState<string | null>(null)
  const [order, setOrder] = useState<MarketplaceOrderDetail | null>(null)
  const [siblings, setSiblings] = useState<MarketplaceOrderListItem[]>([])

  // Đổi đơn thì xoá dữ liệu cũ ngay trong lúc render.
  const [shownId, setShownId] = useState(orderId)
  if (shownId !== orderId) {
    setShownId(orderId)
    setOrder(null)
    setSiblings([])
    setError(null)
    setLoading(Boolean(orderId))
  }

  useEffect(() => {
    if (!orderId) return
    let cancelled = false
    void getOrderById(orderId)
      .then(async (detail) => {
        let nextSiblings: MarketplaceOrderListItem[] = []
        if (detail.isConsolidated && detail.consolidatedGroupId) {
          try {
            const res = await listOrders({
              consolidated_group_id: detail.consolidatedGroupId,
              limit: 100,
            })
            nextSiblings = [...res.orders].sort(
              (a, b) =>
                new Date(a.createdAt).getTime() -
                new Date(b.createdAt).getTime(),
            )
          } catch {
            /* siblings optional */
          }
        }
        if (!cancelled) {
          setOrder(detail)
          setSiblings(nextSiblings)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setOrder(null)
          setSiblings([])
          setError(formatApiError(err))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [orderId])

  if (!orderId) return null

  return (
    <Drawer
      open
      onClose={onClose}
      size="lg"
      className="max-w-2xl"
      closeLabel={vi ? 'Đóng' : 'Close'}
      title={
        <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <Package className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-mono text-sm font-semibold tracking-tight text-ink">
                  {order ? displayOrderNumber(order) : orderId}
                </h2>
                {order ? (
                  <span
                    className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ${statusToneClass(order.status)}`}
                  >
                    {ORDER_STATUS_LABELS[order.status][locale]}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-ink-muted">
                {vi ? 'Chi tiết đơn · chỉ xem' : 'Order detail · view only'}
                {order ? ` · ${platformName(order.platform)}` : ''}
              </p>
            </div>
          </span>
      }
    >
      <div className="space-y-5 text-xs">
          {loading ? (
            <div className="flex justify-center py-16">
              <Spinner size="md" />
            </div>
          ) : error || !order ? (
            <div className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-sm text-danger">
              {error ??
                (vi ? 'Không tải được đơn hàng.' : 'Could not load order.')}
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-line bg-surface-alt p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    {vi ? 'Tóm tắt' : 'Summary'}
                  </span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-primary">
                    {order.itemCount} {vi ? 'SP' : 'items'} ·{' '}
                    {formatCurrency(order.totalAmount, order.currency)}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-ink-muted">
                  <ChannelBadge platform={order.platform} />
                  <span className="inline-flex items-center gap-1 font-mono text-xs">
                    <Clock className="h-3.5 w-3.5 text-warning" />
                    {formatDateTime(order.createdAt)}
                  </span>
                  <MarketplaceConsolidationBadge
                    grouped={order.isConsolidated}
                    multiPlatform={
                      order.isConsolidated
                        ? isMultiPlatformGroup(
                            siblings.length > 0 ? siblings : [order],
                          )
                        : false
                    }
                    orderCount={
                      siblings.length > 1
                        ? siblings.length
                        : order.isConsolidated
                          ? 2
                          : 1
                    }
                    locale={locale}
                  />
                </div>
              </div>
              <SellerCancelPanel
                order={order}
                groupOrders={siblings}
                vi={vi}
                onDone={async (canceledIds) => {
                  const next = await getOrderById(order.id)
                  setOrder(next)
                  setSiblings((rows) => rows.map((s) => (canceledIds.includes(s.id) ? { ...s, status: next.status } : s)))
                }}
              />

              <div>
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-primary" />
                    <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                      {vi ? 'Người nhận' : 'Recipient'}
                    </h3>
                  </div>
                  {order.isConsolidated && siblings.length > 1 ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
                      <Layers className="h-3 w-3" />
                      {vi
                        ? `Gộp · ${siblings.length}`
                        : `Group · ${siblings.length}`}
                    </span>
                  ) : null}
                </div>

                <div className="mb-4 rounded-lg border border-primary/28 bg-primary-soft p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/18 pb-2.5">
                    <div>
                      <span className="text-xs font-medium tracking-wide text-primary uppercase">
                        {vi ? 'Người nhận' : 'Recipient'}
                      </span>
                      <h4 className="text-base font-semibold text-ink">
                        {order.recipientName}
                      </h4>
                    </div>
                    <ChannelBadge platform={order.platform} />
                  </div>
                  <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                    <div className="flex items-start gap-2">
                      <Phone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <div>
                        <span className="block text-xs text-ink-muted">
                          {vi ? 'SĐT' : 'Phone'}
                        </span>
                        <span className="font-mono font-semibold text-ink">
                          {order.recipientPhone || '—'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <div>
                        <span className="block text-xs text-ink-muted">
                          {vi ? 'Địa chỉ' : 'Address'}
                        </span>
                        <span className="leading-relaxed font-medium text-ink">
                          {[
                            order.recipientAddressLine1,
                            order.recipientAddressLine2,
                            order.recipientCity,
                            order.recipientPostalCode,
                            order.recipientCountry,
                          ]
                            .filter(Boolean)
                            .join(', ') || '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {order.isConsolidated &&
                order.consolidatedGroupId &&
                siblings.length > 0 ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold tracking-wider text-ink uppercase">
                        {vi
                          ? `Đơn trong cùng nhóm gộp (${siblings.length}):`
                          : `Orders in this group (${siblings.length}):`}
                      </p>
                      {onFilterGroup && order.consolidatedGroupId ? (
                        <Button
                          variant="link"
                          size="sm"
                          onClick={() => {
                            const gid = order.consolidatedGroupId
                            if (!gid) return
                            onFilterGroup(gid)
                            onClose()
                          }}
                          className="text-xs"
                        >
                          {vi ? 'Lọc nhóm trên bảng' : 'Filter group in list'}
                        </Button>
                      ) : null}
                    </div>
                    {siblings.map((sibling, idx) => {
                      const current = sibling.id === order.id
                      return (
                        <Button
                          variant="ghost"
                          key={sibling.id}
                          disabled={current || !onOpenOrder}
                          onClick={() => onOpenOrder?.(sibling.id)}
                          className={cn('h-auto', `w-full rounded-lg border p-4 text-left shadow-sm transition-colors ${
                            current
                              ? 'border-primary bg-primary-soft'
                              : 'cursor-pointer border-line bg-surface hover:border-primary/35 hover:bg-surface-alt'
                          }`)}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-surface-alt text-xs font-bold text-ink">
                                {idx + 1}
                              </span>
                              <div>
                                <p className="font-semibold text-ink">
                                  {displayOrderNumber(sibling)}
                                  {current
                                    ? vi
                                      ? ' (đang xem)'
                                      : ' (viewing)'
                                    : ''}
                                </p>
                                <p className="mt-0.5 text-xs text-ink-muted">
                                  {sibling.itemCount} {vi ? 'SP' : 'items'} ·{' '}
                                  {formatDateTime(sibling.createdAt)}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <MarketplaceOrderStatusBadge
                                status={sibling.status}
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
                        </Button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg border border-line bg-surface-alt p-3.5 text-xs text-ink-muted">
                    {vi
                      ? 'Đơn lẻ — chưa gộp với đơn khác cùng người nhận / điểm giao.'
                      : 'Standalone — not consolidated with another order.'}
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-3 font-semibold tracking-wider text-ink uppercase">
                  {vi ? 'Sản phẩm' : 'Products'}
                </h3>
                <div className="overflow-hidden rounded-lg border border-line">
                  <Table className="w-full text-xs">
                    <TableHeader>
                      <TableRow className="border-b border-line bg-surface-alt text-ink-muted">
                        <TableHead className="px-3 py-2.5 text-left font-semibold">
                          SKU
                        </TableHead>
                        <TableHead className="px-3 py-2.5 text-left font-semibold">
                          {vi ? 'Tên' : 'Name'}
                        </TableHead>
                        <TableHead className="px-3 py-2.5 text-left font-semibold">
                          {vi ? 'TT' : 'Status'}
                        </TableHead>
                        <TableHead className="px-3 py-2.5 text-right font-semibold">
                          {vi ? 'SL' : 'Qty'}
                        </TableHead>
                        <TableHead className="px-3 py-2.5 text-right font-semibold">
                          {vi ? 'Thành tiền' : 'Line'}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="divide-y divide-line">
                      {order.items.map((item) => (
                        <TableRow
                          key={`${item.sku}::${item.status}::${item.platformOrderItemIds.join(',')}`}
                        >
                          <TableCell className="px-3 py-2.5 font-mono text-xs text-ink-muted">
                            {item.sku}
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-ink">
                            {item.name}
                            {item.variation ? (
                              <span className="mt-0.5 block text-xs text-ink-muted">
                                {item.variation}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="px-3 py-2.5">
                            <MarketplaceOrderStatusBadge
                              status={item.status}
                              locale={locale}
                            />
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-right text-ink-muted">
                            {item.quantity}
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-right font-mono text-ink">
                            {formatCurrency(item.lineTotal, order.currency)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                    <tfoot>
                      <TableRow className="border-t border-line bg-surface-alt">
                        <TableCell
                          colSpan={4}
                          className="px-3 py-2.5 text-right text-ink-muted"
                        >
                          {vi ? 'Tổng đơn' : 'Order total'}
                        </TableCell>
                        <TableCell className="px-3 py-2.5 text-right font-mono font-bold text-ink">
                          {formatCurrency(order.totalAmount, order.currency)}
                        </TableCell>
                      </TableRow>
                    </tfoot>
                  </Table>
                </div>
              </div>

              <div className="rounded-lg border border-line bg-surface p-4">
                <h3 className="mb-2 font-semibold text-ink">
                  {vi ? 'Thông tin hệ thống' : 'System info'}
                </h3>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-muted">platformOrderId</dt>
                    <dd className="font-mono text-ink">
                      {order.platformOrderId}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-muted">shopId</dt>
                    <dd className="font-mono text-ink">
                      {order.shopId}
                    </dd>
                  </div>
                  {order.consolidatedGroupId ? (
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-muted">consolidatedGroupId</dt>
                      <dd className="truncate font-mono text-ink">
                        {order.consolidatedGroupId}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>
            </>
          )}
      </div>
    </Drawer>
  )
}
