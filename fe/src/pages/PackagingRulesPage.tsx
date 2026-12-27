import { AiConnectionCard } from '../components/packaging-rules/AiConnectionCard'
import { AiTaskParamsCard } from '../components/packaging-rules/AiTaskParamsCard'
import { GuideFeedbackCard } from '../components/packaging-rules/GuideFeedbackCard'
import { ReconfigureProposalsCard } from '../components/packaging-rules/ReconfigureProposalsCard'
import { PackingRulesCard } from '../components/packaging-rules/PackingRulesCard'
import { SenderCard } from '../components/packaging-rules/SenderCard'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { PageHeader } from '../components/ui/PageHeader'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { UserRole } from '../types/auth'

/**
 * Cấu hình đóng gói (ngưỡng lệch cân, túi niêm phong…) + người gửi trên nhãn.
 * Danh mục thùng/vật tư nằm ở `/app/admin/packaging-materials` — không lặp bảng thùng ở đây.
 */
export function PackagingRulesPage() {
  const { locale } = usePortal()
  const { session } = useAuth()
  const vi = locale === 'vi'
  const isAdmin = session?.role === UserRole.ADMIN
  // BE chỉ cho Chủ shop / Admin lưu; vai trò khác được bật trang này thì chỉ xem.
  const canEdit = isAdmin || session?.role === UserRole.STORE_OWNER

  return (
    <>
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Cài đặt đóng gói & AI' : 'Packing & AI settings' },
        ]}
      />
      <main className="flex-1 overflow-auto portal-gutter py-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <PageHeader
            title={vi ? 'Cài đặt đóng gói & AI' : 'Packing & AI settings'}
            description={vi ? 'Mỗi khối có nút lưu riêng: đổi ở khối nào thì bấm lưu ở khối đó.' : 'Each block saves on its own: save in the block you changed.'}
          />
          {/* Khối đóng gói đứng trước, ba khối AI đứng liền nhau. */}
          <PackingRulesCard vi={vi} canEdit={canEdit} canEditTolerance={isAdmin} />
          {canEdit ? <SenderCard vi={vi} /> : null}
          {isAdmin ? <AiConnectionCard vi={vi} /> : null}
          {isAdmin ? <AiTaskParamsCard vi={vi} /> : null}
          {canEdit ? <GuideFeedbackCard vi={vi} canDecide={isAdmin} /> : null}
 {isAdmin ? <ReconfigureProposalsCard vi={vi} /> : null}
        </div>
      </main>
    </>
  )
}
