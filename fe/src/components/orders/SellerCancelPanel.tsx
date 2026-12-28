import { useState } from 'react'
import { useAuth } from '../../context/use-auth'
import {
  canSellerCancelOrder,
  displayOrderNumber,
  isSellerCancelStatus,
  type MarketplaceOrderDetail,
  type MarketplaceOrderListItem,
} from '../../types/marketplace-orders'
import { Button } from '../ui/Button'
import { platformName } from '../../lib/platforms'
import { SellerCancelDialog } from './SellerCancelDialog'

export function SellerCancelPanel({
  order,
  groupOrders = [],
  vi,
  onDone,
}: {
  order: MarketplaceOrderDetail
  /** Các đơn cùng nhóm gộp, gồm cả đơn đang xem. */
  groupOrders?: MarketplaceOrderListItem[]
  vi: boolean
  onDone: (canceledIds: string[]) => Promise<void>
}) {
  const { session } = useAuth()
  const [target, setTarget] = useState<'order' | 'group' | null>(null)
  const [done, setDone] = useState(false)

  if (order.sellerCanceled) {
    return (
      <div className="mt-3 space-y-2 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2">
        <span className="inline-flex rounded-full border border-danger/40 bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger">
          {vi ? 'Người bán hủy' : 'Seller canceled'}
        </span>
        <p className="text-xs text-danger">
          {vi
            ? `Người bán đã hủy đơn này trên ${platformName(order.platform)}.`
            : `The seller already canceled this ${platformName(order.platform)} order.`}
        </p>
        {done ? (
          <p role="status" className="text-xs font-medium text-danger">
            {vi ? 'Đã hủy đơn, đã xếp lịch báo website' : 'Order canceled, website update scheduled'}
          </p>
        ) : null}
      </div>
    )
  }

  if (!canSellerCancelOrder(order, session?.role ?? null)) return null

  const labelOf = (row: MarketplaceOrderListItem) => `${platformName(row.platform)} #${displayOrderNumber(row)}`
  const orderLabel = labelOf(order)
  const openOrders = groupOrders.filter((row) => isSellerCancelStatus(row.status))
  const groupId = openOrders.length > 1 ? order.consolidatedGroupId : null

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-line bg-surface-alt px-3 py-2.5">
      <p className="text-xs font-semibold text-ink">
        {vi ? `Hủy đơn phía người bán (${platformName(order.platform)})` : `Seller cancel (${platformName(order.platform)})`}
      </p>
      {order.isConsolidated ? (
        <p className="text-xs text-ink-muted">
          {vi
            ? `Hủy riêng thì chỉ hủy đơn ${orderLabel}, các đơn khác trong nhóm gộp vẫn xử lý tiếp.`
            : `Canceling this order only affects ${orderLabel}. Other orders in the group continue.`}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="danger"
          size="sm"
          onClick={() => setTarget('order')}
          className="text-xs"
        >
          {order.isConsolidated
            ? vi ? 'Hủy riêng đơn này' : 'Cancel this order only'
            : vi ? 'Hủy đơn' : 'Cancel order'}
        </Button>
        {groupId ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setTarget('group')}
            className="text-xs text-danger"
          >
            {vi ? `Hủy cả nhóm (${openOrders.length} đơn)` : `Cancel whole group (${openOrders.length})`}
          </Button>
        ) : null}
      </div>
      <SellerCancelDialog
        {...{ order, groupOrders, target, vi }}
        onClose={() => setTarget(null)}
        onDone={async (ids) => {
          setDone(true)
          await onDone(ids)
        }}
      />
    </div>
  )
}
