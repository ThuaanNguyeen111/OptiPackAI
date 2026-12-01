import type { MarketplaceOrderStatus } from '../../types/marketplace-orders'
import { StatusBadge } from '../ui/StatusBadge'

export function MarketplaceOrderStatusBadge({
  status,
  locale = 'vi',
}: {
  status: MarketplaceOrderStatus
  locale?: 'vi' | 'en'
}) {
  return <StatusBadge domain="order" status={status} locale={locale} />
}
