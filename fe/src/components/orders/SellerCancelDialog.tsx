import { useState } from 'react'
import { sellerCancelGroup, sellerCancelOrder } from '../../api/order-groups.api'
import { formatApiError } from '../../lib/api'
import { platformName } from '../../lib/platforms'
import {
  displayOrderNumber,
  isSellerCancelStatus,
  type MarketplaceOrderDetail,
  type MarketplaceOrderListItem,
} from '../../types/marketplace-orders'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Textarea } from '../ui/Input'

export type SellerCancelTarget = 'order' | 'group'

/** Hộp hỏi lý do và xác nhận hủy phía người bán: một đơn hoặc cả nhóm. */
export function SellerCancelDialog({
  order,
  groupOrders = [],
  target,
  vi,
  onClose,
  onDone,
}: {
  order: MarketplaceOrderDetail
  /** Các đơn cùng nhóm gộp, gồm cả đơn đang xem. */
  groupOrders?: MarketplaceOrderListItem[]
  /** null thì hộp đóng. */
  target: SellerCancelTarget | null
  vi: boolean
  onClose: () => void
  onDone: (canceledIds: string[]) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const labelOf = (row: MarketplaceOrderListItem) => `${platformName(row.platform)} #${displayOrderNumber(row)}`
  const orderLabel = labelOf(order)
  const openOrders = groupOrders.filter((row) => isSellerCancelStatus(row.status))
  const groupId = openOrders.length > 1 ? order.consolidatedGroupId : null
  const wholeGroup = target === 'group'
  const close = (): void => {
    setError(null)
    onClose()
  }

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
      close()
      await onDone(ids)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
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
      onCancel={close}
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
  )
}
