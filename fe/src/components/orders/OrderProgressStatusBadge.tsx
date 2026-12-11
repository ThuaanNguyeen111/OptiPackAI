import { StatusBadge } from '../ui/StatusBadge'
import { Badge } from '../ui/Badge'
import { groupStatusTone } from '../../lib/stage-colors'
import {
  fulfillmentProgressLabel,
  marketplaceStatusOverridesProgress,
} from '../../lib/fulfillment-progress'
import type { MarketplaceOrderStatus } from '../../types/marketplace-orders'

/** Trạng thái danh sách/chi tiết đơn: bước tiến trình nội bộ, trừ khi sàn đã hủy/hoàn/lỗi. */
export function OrderProgressStatusBadge({
  marketplaceStatus,
  fulfillmentStatus,
  locale = 'vi',
}: {
  marketplaceStatus: MarketplaceOrderStatus
  fulfillmentStatus?: string | null
  locale?: 'vi' | 'en'
}) {
  if (marketplaceStatusOverridesProgress(marketplaceStatus)) {
    return <StatusBadge domain="order" status={marketplaceStatus} locale={locale} />
  }
  const toneStatus = fulfillmentStatus || 'awaiting_packaging'
  return (
    <Badge tone={groupStatusTone(toneStatus)}>
      {fulfillmentProgressLabel(fulfillmentStatus, locale)}
    </Badge>
  )
}
