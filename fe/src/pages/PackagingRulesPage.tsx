import { AiConnectionCard } from '../components/packaging-rules/AiConnectionCard';
import { AiTaskParamsCard } from '../components/packaging-rules/AiTaskParamsCard';
import { GuideFeedbackCard } from '../components/packaging-rules/GuideFeedbackCard';
import { PackingRulesCard } from '../components/packaging-rules/PackingRulesCard';
import { SenderCard } from '../components/packaging-rules/SenderCard';
import { type NavSection, SectionNav } from '../components/packaging-rules/SectionNav';
import { PortalTopBar } from '../components/portal/PortalTopBar';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../context/use-auth';
import { usePortal } from '../context/use-portal';
import { cn } from '../lib/cn';
import { UserRole } from '../types/auth';

/**
 * Cấu hình đóng gói (ngưỡng lệch cân, túi niêm phong…) + người gửi trên nhãn.
 * Danh mục thùng/vật tư nằm ở `/app/admin/packaging-materials` — không lặp bảng thùng ở đây.
 */
export function PackagingRulesPage() {
  const { locale } = usePortal();
  const { session } = useAuth();
  const vi = locale === 'vi';
  const isAdmin = session?.role === UserRole.ADMIN;
  // BE chỉ cho Chủ shop / Admin lưu; vai trò khác được bật trang này thì chỉ xem.
  const canEdit = isAdmin || session?.role === UserRole.STORE_OWNER;

  return (
    <>
      <PortalTopBar
        breadcrumbs={[
          { label: 'OptiPackAI', to: '/app' },
          { label: vi ? 'Cài đặt đóng gói & AI' : 'Packing & AI settings' },
        ]}
      />
      <main className="flex-1 overflow-auto portal-gutter py-6">
        <PackagingRulesBody vi={vi} isAdmin={isAdmin} canEdit={canEdit} />
      </main>
    </>
  );
}

/** Thân trang, tách khỏi thanh trên để dựng riêng được. Khối đóng gói đứng trước, ba khối AI đứng liền nhau. */
export function PackagingRulesBody({
  vi,
  isAdmin,
  canEdit,
}: {
  vi: boolean;
  isAdmin: boolean;
  canEdit: boolean;
}) {
  const sections: (NavSection | null)[] = [
    {
      id: 'packing-rules',
      label: vi ? 'Quy tắc đóng gói' : 'Packing rules',
      children: [
        { id: 'rules-box', label: vi ? 'Chọn thùng' : 'Box choice' },
        { id: 'rules-checks', label: vi ? 'Kiểm tra khi đóng' : 'Checks while packing' },
        { id: 'rules-mailer', label: vi ? 'Túi niêm phong' : 'Mailers' },
        { id: 'rules-guide-style', label: vi ? 'Văn phong hướng dẫn AI' : 'AI guide style' },
      ],
    },
    canEdit ? { id: 'sender', label: vi ? 'Người gửi trên nhãn' : 'Sender on labels' } : null,
    isAdmin ? { id: 'ai-connection', label: vi ? 'Kết nối AI' : 'AI connection' } : null,
    isAdmin ? { id: 'ai-params', label: vi ? 'Tham số AI' : 'AI parameters' } : null,
    canEdit
      ? { id: 'guide-feedback', label: vi ? 'Góp ý hướng dẫn AI' : 'AI guide feedback' }
      : null,
  ];
  const nav = sections.filter((s): s is NavSection => s !== null);
  // Chỉ một khối (vai trò chỉ xem) thì không cần mục lục, giữ cột giữa như cũ.
  const withNav = nav.length > 1;

  return (
    <div className="@container">
      <div
        className={cn(
          'mx-auto grid max-w-4xl gap-y-6',
          withNav &&
            '@min-[70rem]:max-w-[70rem] @min-[70rem]:grid-cols-[minmax(0,1fr)_12rem] @min-[70rem]:gap-x-8',
        )}
      >
        <PageHeader
          title={vi ? 'Cài đặt đóng gói & AI' : 'Packing & AI settings'}
          description={
            vi
              ? 'Mỗi khối có nút lưu riêng: đổi ở khối nào thì bấm lưu ở khối đó.'
              : 'Each block saves on its own: save in the block you changed.'
          }
        />
        {withNav ? (
          <SectionNav
            sections={nav}
            label={vi ? 'Trên trang này' : 'On this page'}
            className="@min-[70rem]:col-start-2 @min-[70rem]:row-span-2 @min-[70rem]:row-start-1"
          />
        ) : null}
        <div className="min-w-0 space-y-6 @min-[70rem]:col-start-1">
          <div id="packing-rules" className={ANCHOR}>
            <PackingRulesCard vi={vi} canEdit={canEdit} canEditTolerance={isAdmin} />
          </div>
          {canEdit ? (
            <div id="sender" className={ANCHOR}>
              <SenderCard vi={vi} />
            </div>
          ) : null}
          {isAdmin ? (
            <div id="ai-connection" className={ANCHOR}>
              <AiConnectionCard vi={vi} />
            </div>
          ) : null}
          {isAdmin ? (
            <div id="ai-params" className={ANCHOR}>
              <AiTaskParamsCard vi={vi} />
            </div>
          ) : null}
          {canEdit ? (
            <div id="guide-feedback" className={ANCHOR}>
              <GuideFeedbackCard vi={vi} canDecide={isAdmin} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Chừa chỗ cho thanh mục lục dính đầu khi nhảy tới khối. */
const ANCHOR = 'scroll-mt-16';
