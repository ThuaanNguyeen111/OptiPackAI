import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { OrderDetailDrawer } from '../components/orders/OrderDetailDrawer'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { usePortal } from '../context/use-portal'
import { Spinner } from '../components/ui/Spinner'

/**
 * Deep-link /app/orders/:id — mở danh sách + drawer chi tiết (UI gần bản cũ).
 */
export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const [selectedId, setSelectedId] = useState<string | null>(id ?? null)

  // Đổi đường dẫn thì chọn lại ngay trong lúc render.
  const [routeId, setRouteId] = useState(id)
  if (routeId !== id) {
    setRouteId(id)
    setSelectedId(id ?? null)
  }

  if (!id) {
    return (
      <>
        <PortalTopBar
          breadcrumbs={[
            { label: 'OptiPackAI', to: '/app' },
            { label: vi ? 'Đơn đa kênh' : 'Omnichannel Orders', to: '/app/orders' },
          ]}
        />
        <main className="flex flex-1 items-center justify-center bg-surface-sunken portal-gutter py-6">
          <Link to="/app/orders" className="text-sm text-primary hover:underline">
            {vi ? '← Quay lại danh sách' : '← Back to list'}
          </Link>
        </main>
      </>
    )
  }

  return (
    <>
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          {
            label: vi ? 'Đơn đa kênh' : 'Omnichannel Orders',
            to: '/app/orders',
          },
          { label: id },
        ]}
      />
      <main className="relative flex flex-1 flex-col bg-surface-sunken">
        <div className="mx-auto w-full max-w-7xl portal-gutter py-6">
          <Link
            to="/app/orders"
            className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" />
            {vi ? 'Danh sách đơn đa kênh' : 'Omnichannel order list'}
          </Link>
          <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-8 text-sm text-ink-muted shadow-sm">
            <Spinner label="" />
            {vi
              ? 'Đang mở chi tiết đơn hàng…'
              : 'Opening order detail…'}
          </div>
        </div>
        <OrderDetailDrawer
          orderId={selectedId}
          locale={locale}
          onClose={() => navigate('/app/orders')}
          onOpenOrder={(nextId) => {
            setSelectedId(nextId)
            navigate(`/app/orders/${nextId}`, { replace: true })
          }}
          onFilterGroup={(groupId) =>
            navigate(`/app/orders?group=${encodeURIComponent(groupId)}`)
          }
        />
      </main>
    </>
  )
}
