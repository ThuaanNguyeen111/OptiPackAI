import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/use-auth'
import { canAccessPath } from '../lib/rbac'
import { UserRole } from '../types/auth'
import { DashboardPage } from './DashboardPage'

/** Link Báo cáo cũ: mở tab trong Tổng quan; ai không được xem Tổng quan thì chỉ thấy phần báo cáo. */
export function AnalyticsRoute() {
  const { session, features } = useAuth()
  if (canAccessPath(session?.role ?? UserRole.STORE_OWNER, '/app', features)) {
    return <Navigate to="/app?tab=report" replace />
  }
  return <DashboardPage reportOnly />
}
