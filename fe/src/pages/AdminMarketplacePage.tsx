import { Link } from 'react-router-dom'
import { Package, Store } from 'lucide-react'
import { DirectConnectPanel } from '../components/marketplace/DirectConnectPanel'
import { FailedWritebackPanel } from '../components/marketplace/FailedWritebackPanel'
import { PushStockPanel } from '../components/marketplace/PushStockPanel'
import { LazadaConnectPanel } from '../components/marketplace/LazadaConnectPanel'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { useLazadaConnection } from '../hooks/useLazadaConnection'
import { usePortal } from '../context/use-portal'

export function AdminMarketplacePage() {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const connection = useLazadaConnection()

  return (
    <>
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Quản trị' : 'Admin', to: '/app/admin' },
          { label: vi ? 'Kết nối sàn' : 'Marketplace' },
        ]}
      />
      <main className="flex-1 overflow-auto portal-gutter py-6">
        <div className="mx-auto max-w-3xl space-y-4">
          <PageHeader
            title={vi ? 'Kết nối sàn' : 'Marketplace connection'}
            actions={
              <Link
                to="/app/admin/orders"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-sm font-medium text-ink hover:bg-surface-alt"
              >
                <Package className="size-4" />
                {vi ? 'Xem đơn hàng' : 'View orders'}
              </Link>
            }
          />

          <section className="rounded-lg border border-line bg-surface p-4">
            <LazadaConnectPanel api={connection} locale={locale} />
          </section>

          <section className="rounded-lg border border-line bg-surface p-4">
            <DirectConnectPanel locale={locale} platform="aurelle" />
          </section>

          <section className="rounded-lg border border-line bg-surface p-4">
            <DirectConnectPanel locale={locale} platform="chophien" />
          </section>

          <section className="rounded-lg border border-line bg-surface p-4">
            <DirectConnectPanel locale={locale} platform="tiki" />
          </section>

          <section className="rounded-lg border border-line bg-surface p-4">
            <PushStockPanel vi={vi} />
          </section>

          <section className="rounded-lg border border-line bg-surface p-4">
            <FailedWritebackPanel vi={vi} />
          </section>

          <section className="grid gap-3 sm:grid-cols-1">
            {(['TikTok Shop'] as const).map((name) => (
              <div
                key={name}
                className="rounded-lg border border-dashed border-line bg-surface/60 p-4 opacity-70"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-ink-muted">
                  <Store className="h-4 w-4" strokeWidth={1.75} />
                  {name}
                </div>
              </div>
            ))}
          </section>
        </div>
      </main>
    </>
  )
}
