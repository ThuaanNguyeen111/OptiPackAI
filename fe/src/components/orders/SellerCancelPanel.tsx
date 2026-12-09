import { useState } from 'react'
import { sellerCancelGroup, sellerCancelOrder } from '../../api/order-groups.api'
import { useAuth } from '../../context/use-auth'
import { formatApiError } from '../../lib/api'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import {
  canSellerCancelOrder,
  displayOrderNumber,
  isSellerCancelStatus,
  type MarketplaceOrderDetail,
  type MarketplaceOrderListItem,
} from '../../types/marketplace-orders'
import { Textarea } from '../ui/Input'
import { Button } from '../ui/Button'
import { platformName } from '../../lib/platforms'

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
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
  const wholeGroup = target === 'group'

  const quickReasons = vi
    ? ['Sản phẩm đã hết hàng', 'Không liên hệ được người nhận', 'Sai thông tin địa chỉ']
    : ['Product is out of stock', 'Cannot reach the recipient', 'Recipient address is incorrect']

  const confirm = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const ids = wholeGroup && groupId ? openOrders.map((row) => row.id) : [order.id]
      if (wholeGroup && groupId) await sellerCancelGroup(groupId, ids, reason)
      else await sellerCancelOrder(order.id, reason)
      setReason('')
      setTarget(null)
      setDone(true)
      await onDone(ids)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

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
          onClick={() => {
            setError(null)
            setTarget('order')
          }}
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
            onClick={() => {
              setError(null)
              setTarget('group')
            }}
            className="text-xs text-danger"
          >
            {vi ? `Hủy cả nhóm (${openOrders.length} đơn)` : `Cancel whole group (${openOrders.length})`}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={target !== null}
        danger
        title={
          wholeGroup
            ? vi ? `Hủy cả ${openOrders.length} đơn trong nhóm?` : `Cancel all ${openOrders.length} orders in the group?`
            : vi ? `Hủy đơn ${orderLabel} và báo khách?` : `Cancel ${orderLabel} and notify the customer?`
        }
        description={
          wholeGroup
            ? vi
              ? 'Mọi đơn dưới đây bị hủy cùng lúc, khách thấy cùng một lý do trên website. Kiện đã đóng sẽ chuyển sang Cần tháo. Không hoàn tác được.'
              : 'All orders below are canceled together and the customer sees the same reason on each website. Packed parcels move to To unpack. This cannot be undone.'
            : order.isConsolidated
            ? vi
              ? 'Chỉ đơn này bị hủy, các đơn khác trong nhóm vẫn xử lý tiếp. Khách thấy lý do trên website. Kiện có hàng của đơn này sẽ chuyển sang Cần tháo, kể cả kiện đóng chung. Không hoàn tác được.'
              : 'Only this order is canceled; other orders in the group continue. The customer sees the reason on the website. Any parcel holding this order, shared ones included, moves to To unpack. This cannot be undone.'
            : vi
            ? 'Đơn sẽ bị hủy và khách thấy lý do trên website. Nếu đơn đã vào kiện, kiện sẽ chuyển sang Cần tháo. Không hoàn tác được.'
            : 'The order will be canceled and the customer sees the reason on the website. If it is already in a parcel, the parcel moves to To unpack. This cannot be undone.'
        }
        confirmLabel={wholeGroup ? (vi ? `Hủy cả ${openOrders.length} đơn` : `Cancel ${openOrders.length} orders`) : vi ? 'Hủy và báo khách' : 'Cancel and notify'}
        cancelLabel={vi ? 'Quay lại' : 'Back'}
        loading={busy}
        confirmDisabled={!reason.trim()}
        onCancel={() => setTarget(null)}
        onConfirm={() => void confirm()}
      >
        <div className="mt-3 space-y-2">
          {wholeGroup ? (
            <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-line px-3 py-2 text-sm text-ink">
              {openOrders.map((row) => (
                <li key={row.id}>
                  {labelOf(row)} · {row.recipientName}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-1">
            {quickReasons.map((quick) => (
              <Button
                variant="secondary"
                size="sm"
                key={quick}
                onClick={() => setReason(quick)}
                className="h-auto rounded-full px-2 py-0.5 text-xs"
              >
                {quick}
              </Button>
            ))}
          </div>
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
            rows={2}
            aria-label={vi ? 'Lý do hủy' : 'Cancel reason'}
            placeholder={vi ? 'Lý do khách sẽ thấy trên website' : 'Reason shown to the customer'}
            className="w-full"
          />
          {error ? <p className="text-xs text-danger">{error}</p> : null}
        </div>
      </ConfirmDialog>
    </div>
  )
}
