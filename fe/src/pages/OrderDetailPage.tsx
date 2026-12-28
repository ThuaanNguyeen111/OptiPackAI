import { MarketplaceOrderDetailScreen } from '../components/marketplace/MarketplaceOrderDetailScreen'
import { usePortal } from '../context/use-portal'

/** Chi tiết đơn của Chủ cửa hàng: cùng trang với Admin, chỉ khác đường dẫn. */
export function OrderDetailPage() {
  const { locale } = usePortal()
  const vi = locale === 'vi'

  return (
    <MarketplaceOrderDetailScreen
      listPath="/app/orders"
      detailPath={(id) => `/app/orders/${id}`}
      groupFilterPath={(groupId) => `/app/orders?group=${encodeURIComponent(groupId)}`}
      breadcrumbs={(orderLabel) => [
        { label: 'OptiPackAI', to: '/app' },
        { label: vi ? 'Đơn đa kênh' : 'Omnichannel Orders', to: '/app/orders' },
        { label: orderLabel },
      ]}
    />
  )
}
