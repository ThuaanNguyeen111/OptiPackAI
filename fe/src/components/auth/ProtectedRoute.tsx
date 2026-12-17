import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { clearAfterLogin, peekAfterLogin, rememberAfterLogin, resolveAfterLogin } from '../../lib/after-login'
import { useAuth } from '../../context/use-auth'
import { canAccessPath, homePath } from '../../lib/rbac'
import { UserRole } from '../../types/auth'

/** AOFP-334 — đang tải quyền trang: khung chờ thay vì màn trắng. */
function RouteSkeleton() {
  return (
    <div className="space-y-3 p-6" role="status" aria-busy="true" aria-label="Đang tải">
      <div className="h-6 w-48 animate-pulse rounded bg-surface-alt" />
      <div className="h-4 w-full max-w-xl animate-pulse rounded bg-surface-alt" />
      <div className="h-4 w-2/3 max-w-md animate-pulse rounded bg-surface-alt" />
    </div>
  )
}

export function ProtectedRoute() {
  const { session, ready, features } = useAuth()
  const location = useLocation()
  const here = location.pathname + location.search

  // Đã vào đúng trang đã nhớ → xoá, lần sau không tự nhảy lại.
  useEffect(() => {
    if (session && peekAfterLogin() === here) clearAfterLogin()
  }, [session, here])

  if (!ready) return null
  if (!session) {
    rememberAfterLogin(here)
    return <Navigate to="/login" replace />
  }
  if (session.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />
  }
  // Chờ quyền trang (Admin không cần) — tránh đẩy nhầm về trang khác lúc đang tải.
  if (features === null && session.role !== UserRole.ADMIN) return <RouteSkeleton />
  if (!canAccessPath(session.role, location.pathname, features)) {
    return <Navigate to={homePath(session.role, features)} replace />
  }
  return <Outlet />
}

export function GuestRoute() {
  const { session, ready } = useAuth()

  if (!ready) return null
  if (session?.mustChangePassword) {
    return <Navigate to="/change-password" replace />
  }
  if (session) {
    return <Navigate to={resolveAfterLogin(homePath(session.role))} replace />
  }
  return <Outlet />
}

export function ForceChangeRoute() {
  const { session, ready } = useAuth()

  if (!ready) return null
  if (!session) {
    return <Navigate to="/login" replace />
  }
  if (!session.mustChangePassword) {
    return <Navigate to={homePath(session.role)} replace />
  }
  return <Outlet />
}
