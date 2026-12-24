import { ArrowRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { useAuth } from '../../context/use-auth'
import { canAccessPath, isOwnGroupsRole } from '../../lib/rbac'
import { UserRole } from '../../types/auth'
import { nextStepFor, ownWorkPage } from './group-stages'

/**
 * Nút "Bước tiếp theo": chuyển sang đúng trang làm việc của bước hiện tại.
 * Ẩn nếu tài khoản không được vào trang đó (VD Chủ cửa hàng mặc định không có Lấy hàng / Đóng gói).
 */
export function GroupNextStep({ status, groupId, vi }: { status: string; groupId: string; vi: boolean }) {
  const navigate = useNavigate()
  const { session, features } = useAuth()
  const role = session?.role
  if (role === undefined) return null
  const step = isOwnGroupsRole(role)
    ? ownWorkPage(role, status, groupId)
    : nextStepFor(status, groupId, role === UserRole.ADMIN)
  if (!step) return null
  // Quyền xét trên đường dẫn không kèm query.
  if (!canAccessPath(role, step.path.split('?')[0] ?? step.path, features)) return null
  return (
    // Khung chi tiết hẹp: nhãn nhỏ "Bước tiếp theo" ở trên, tên bước ở dưới, mũi tên bên phải,
    // để chữ không bị ép xuống dòng trong nút cao cố định như trước.
    <Button
      variant="primary"
      size="lg"
      className="h-auto min-h-12 w-full justify-between gap-3 py-2 text-left whitespace-normal"
      onClick={() => navigate(step.path)}
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-xs font-normal opacity-80">
          {isOwnGroupsRole(role) ? (vi ? 'Trang làm việc của bạn' : 'Your work page') : vi ? 'Bước tiếp theo' : 'Next step'}
        </span>
        <span className="text-sm font-semibold">{step.label[vi ? 0 : 1]}</span>
      </span>
      <ArrowRight aria-hidden />
    </Button>
  )
}
