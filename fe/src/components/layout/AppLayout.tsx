import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/use-auth'
import { UserRole } from '../../types/auth'
import { Sidebar } from './Sidebar'

export function AppLayout() {
  const { session } = useAuth()
  const location = useLocation()

  if (session?.role === UserRole.ADMIN) {
    if (
      location.pathname === '/app/returns' ||
      location.pathname.startsWith('/app/returns/')
    ) {
      return <Navigate to={`/app/admin/returns${location.search}`} replace />
    }
    if (
      location.pathname === '/app/history' ||
      location.pathname.startsWith('/app/history/')
    ) {
      return <Navigate to={`/app/admin/history${location.search}`} replace />
    }
  }

  // B1 — khung chung: menu bên + vùng nội dung (mỗi trang tự đặt thanh trên với breadcrumb).
  return (
    <div className="owner-shell">
      <Sidebar />
      <div className="owner-stage">
        <Outlet />
      </div>
    </div>
  )
}
