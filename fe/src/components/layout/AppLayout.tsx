import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/use-auth'
import { isEmbedMode, sendToApp } from '../../lib/embed-session'
import { UserRole } from '../../types/auth'
import { ErrorBoundary } from '../ErrorBoundary'
import { Sidebar } from './Sidebar'

export function AppLayout() {
  const { session } = useAuth()
  const location = useLocation()
  const embedded = isEmbedMode()
  const path = location.pathname + location.search

  // Trong app: báo trang đang mở để app sáng đúng tab và nút Back biết còn trang để lùi.
  useEffect(() => {
    if (embedded) sendToApp({ type: 'optipack:route', path })
  }, [embedded, path])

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
  // Lỗi của một trang chỉ thay phần nội dung, menu bên vẫn dùng được.
  const page = (
    <ErrorBoundary resetKey={location.pathname}>
      <Outlet />
    </ErrorBoundary>
  )

  // Trong app: thanh tab và menu là của app — bỏ menu bên của web.
  if (embedded) {
    return (
      <div className="owner-shell">
        <div className="owner-stage">
          {page}
        </div>
      </div>
    )
  }

  return (
    <div className="owner-shell">
      <Sidebar />
      <div className="owner-stage">
        {page}
      </div>
    </div>
  )
}
