import { Link } from 'react-router-dom'
import { Package } from 'lucide-react'
import { DirectConnectPanel } from '../components/marketplace/DirectConnectPanel'
import { LazadaConnectPanel } from '../components/marketplace/LazadaConnectPanel'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { useLazadaConnection } from '../hooks/useLazadaConnection'
import { usePortal } from '../context/use-portal'
import { MARKETPLACE_PLATFORMS } from '../lib/platforms'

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

          {MARKETPLACE_PLATFORMS.filter((platform) => platform !== 'lazada').map((platform) => (
            <section key={platform} className="rounded-lg border border-line bg-surface p-4">
              <DirectConnectPanel locale={locale} platform={platform} />
            </section>
          ))}

          {/* 21/12/2026 (Thuận) — bỏ ô "Tồn trên website và Tiki": BE tự đẩy tồn mỗi phút (cron marketplace-stock-push),
              nút đẩy tay chỉ hay báo hết giờ 12 giây. Chủ cửa hàng vẫn có nút này ở trang Đồng bộ đơn. */}
          {/* Khung "Báo website lỗi" (FailedWritebackPanel) tạm ẩn trước buổi bảo vệ: các dòng lỗi đều do BE máy dev
              gửi tới website localhost (be/.env ghi sai DISABLE_BACKGROUND_JOBS) hoặc nhóm mẫu, không phải lỗi của server. */}

          {/* 21/12/2026 (Thuận) — bỏ khung trang trí "TikTok Shop" (không kết nối TikTok). */}
        </div>
      </main>
    </>
  )
}
