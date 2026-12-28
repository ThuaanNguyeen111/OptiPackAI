import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import {
  ForceChangeRoute,
  GuestRoute,
  ProtectedRoute,
} from './components/auth/ProtectedRoute'
import { MfaDisabledNotice } from './components/auth/MfaDisabledNotice'
import { AppLayout } from './components/layout/AppLayout'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ToastProvider } from './components/ui/Toast'
import { AuthProvider } from './context/auth-provider'
import { SessionExpiredDialog } from './components/auth/SessionExpiredDialog'
import { PortalProvider } from './context/portal-provider'
import { ChangePasswordPage } from './pages/ChangePasswordPage'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage'
import { LoginPage } from './pages/LoginPage'
import { MarketplaceOAuthSuccessPage } from './pages/MarketplaceOAuthSuccessPage'
import { OAuthSuccessPage } from './pages/OAuthSuccessPage'
import { RegisterPage } from './pages/RegisterPage'
import { ResetPasswordPage } from './pages/ResetPasswordPage'

// Mỗi trang là một gói riêng: màn đăng nhập không phải tải `three` và các trang nặng.
const PhoneCapturePage = lazy(() =>
  import('./pages/PhoneCapturePage').then((m) => ({ default: m.PhoneCapturePage })),
)
const EmbedPackingPage = lazy(() =>
  import('./pages/EmbedPackingPage').then((m) => ({ default: m.EmbedPackingPage })),
)
const EmbedGuidePage = lazy(() =>
  import('./pages/EmbedGuidePage').then((m) => ({ default: m.EmbedGuidePage })),
)
const AdminMarketplacePage = lazy(() =>
  import('./pages/AdminMarketplacePage').then((m) => ({ default: m.AdminMarketplacePage })),
)
const AdminOrderDetailPage = lazy(() =>
  import('./pages/AdminOrderDetailPage').then((m) => ({ default: m.AdminOrderDetailPage })),
)
const AdminIncidentsPage = lazy(() =>
  import('./pages/AdminIncidentsPage').then((m) => ({ default: m.AdminIncidentsPage })),
)
const AdminOrdersPage = lazy(() =>
  import('./pages/AdminOrdersPage').then((m) => ({ default: m.AdminOrdersPage })),
)
const AdminRolesPage = lazy(() =>
  import('./pages/AdminRolesPage').then((m) => ({ default: m.AdminRolesPage })),
)
const AdminWarehousePage = lazy(() =>
  import('./pages/AdminWarehousePage').then((m) => ({ default: m.AdminWarehousePage })),
)
const AnalyticsRoute = lazy(() =>
  import('./pages/AnalyticsRoute').then((m) => ({ default: m.AnalyticsRoute })),
)
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })),
)
const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })),
)
const OrderDetailPage = lazy(() =>
  import('./pages/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage })),
)
const OrderGroupsPage = lazy(() =>
  import('./pages/OrderGroupsPage').then((m) => ({ default: m.OrderGroupsPage })),
)
const OrdersPage = lazy(() =>
  import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage })),
)
const PackingProcedurePage = lazy(() => import('./pages/PackingProcedurePage').then((m) => ({ default: m.PackingProcedurePage })))
const PackagingCostsPage = lazy(() => import('./pages/PackagingCostsPage').then((m) => ({ default: m.PackagingCostsPage })))
const PackagingMaterialsPage = lazy(() =>
  import('./pages/PackagingMaterialsPage').then((m) => ({ default: m.PackagingMaterialsPage })),
)
const PackagingRulesPage = lazy(() =>
  import('./pages/PackagingRulesPage').then((m) => ({ default: m.PackagingRulesPage })),
)
const PackingPage = lazy(() =>
  import('./pages/PackingPage').then((m) => ({ default: m.PackingPage })),
)
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
)
const ReturnsPage = lazy(() =>
  import('./pages/ReturnsPage').then((m) => ({ default: m.ReturnsPage })),
)
const OrderSyncSettingsPage = lazy(() =>
  import('./pages/OrderSyncSettingsPage').then((m) => ({ default: m.OrderSyncSettingsPage })),
)
const ShipperSimPage = lazy(() =>
  import('./pages/ShipperSimPage').then((m) => ({ default: m.ShipperSimPage })),
)
const PickupSchedulePage = lazy(() =>
  import('./pages/PickupSchedulePage').then((m) => ({ default: m.PickupSchedulePage })),
)
const ShippingPage = lazy(() =>
  import('./pages/ShippingPage').then((m) => ({ default: m.ShippingPage })),
)
const StaffManagementPage = lazy(() =>
  import('./pages/StaffManagementPage').then((m) => ({ default: m.StaffManagementPage })),
)
const WarehouseInventoryPage = lazy(() =>
  import('./pages/WarehouseInventoryPage').then((m) => ({ default: m.WarehouseInventoryPage })),
)
const WarehousePage = lazy(() =>
  import('./pages/WarehousePage').then((m) => ({ default: m.WarehousePage })),
)
const AdminPage = lazy(() => import('./pages/AdminPage'))
// Trang mẫu thành phần: chỉ có khi chạy dev, không vào bản build.
const UiKitPage = import.meta.env.DEV
  ? lazy(() => import('./pages/UiKitPage').then((m) => ({ default: m.UiKitPage })))
  : null

function PageFallback() {
  return (
    <div className="grid min-h-[40vh] place-items-center text-sm text-ink-muted" role="status">
      Đang tải…
    </div>
  )
}

function PortalRoot() {
  return (
    <PortalProvider>
      <MfaDisabledNotice />
      <Outlet />
    </PortalProvider>
  )
}

function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
      <AuthProvider>
        <SessionExpiredDialog />
        <ErrorBoundary>
        <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route index element={<LandingPage />} />
          {UiKitPage ? <Route path="ui" element={<UiKitPage />} /> : null}
          <Route path="oauth-success" element={<OAuthSuccessPage />} />
          <Route
            path="marketplace-oauth-success"
            element={<MarketplaceOAuthSuccessPage />}
          />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          {/* AOFP-525 — điện thoại quét QR từ máy tính để chụp ảnh, không cần đăng nhập. */}
          <Route path="chup-anh/:token" element={<PhoneCapturePage />} />
          <Route path="quet-ma/:token" element={<PhoneCapturePage />} />

          <Route element={<GuestRoute />}>
            <Route path="login" element={<LoginPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
          </Route>

          <Route element={<ForceChangeRoute />}>
            <Route path="change-password" element={<ChangePasswordPage />} />
          </Route>

          {/* Shipper hãng giả lập trên điện thoại: quét nhãn vận đơn, báo lấy/giao (chỉ khi BE bật mô phỏng). */}
          <Route path="shipper" element={<ProtectedRoute />}>
            <Route index element={<ShipperSimPage />} />
          </Route>

          {/* Trang nhúng cho WebView của app mobile (khung 3D, không có sidebar). */}
          <Route path="embed" element={<ProtectedRoute />}>
            <Route path="packing/:groupId" element={<EmbedPackingPage />} />
            <Route path="packing/:groupId/guide" element={<EmbedGuidePage />} />
          </Route>

          <Route path="app" element={<ProtectedRoute />}>
            <Route element={<PortalRoot />}>
              <Route element={<AppLayout />}>
                <Route index element={<DashboardPage />} />
                <Route path="orders" element={<OrdersPage />} />
                <Route path="orders/:id" element={<OrderDetailPage />} />
                <Route path="order-groups" element={<OrderGroupsPage />} />
                {/* Hai trang cũ đã gộp vào một: link cũ mở đúng bộ lọc. */}
                <Route path="order-groups/express" element={<Navigate to="/app/order-groups?express=1" replace />} />
                <Route path="order-groups/shortage" element={<Navigate to="/app/order-groups?shortage=1" replace />} />
                <Route path="returns" element={<ReturnsPage />} />
                <Route path="order-sync" element={<OrderSyncSettingsPage />} />
                <Route path="warehouse" element={<WarehousePage />} />
                <Route path="inventory" element={<WarehouseInventoryPage />} />
                <Route path="inventory/reserve" element={<WarehouseInventoryPage />} />
                <Route path="packing" element={<PackingPage />} />
                <Route path="shipping" element={<ShippingPage />} />
                <Route path="shipping/schedule" element={<PickupSchedulePage />} />
                <Route path="packaging-rules" element={<PackagingRulesPage />} />
                <Route path="packaging-materials" element={<PackagingMaterialsPage />} />
                <Route path="packaging-costs" element={<PackagingCostsPage />} />
                <Route path="packing-procedure" element={<PackingProcedurePage />} />
                <Route path="staff" element={<StaffManagementPage />} />
                <Route path="analytics" element={<AnalyticsRoute />} />
                <Route path="history" element={<HistoryPage />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="settings" element={<ProfilePage />} />
                {/* Cùng 1 layout với các trang /app/*: sidebar không bị dựng lại nên giữ nguyên vị trí cuộn. */}
                <Route path="admin">
                  <Route index element={<AdminPage />} />
                  <Route path="roles" element={<AdminRolesPage />} />
                  <Route path="marketplace" element={<AdminMarketplacePage />} />
                  <Route path="orders" element={<AdminOrdersPage />} />
                  <Route path="incidents" element={<AdminIncidentsPage />} />
                  <Route path="orders/:id" element={<AdminOrderDetailPage />} />
                  <Route path="order-sync" element={<OrderSyncSettingsPage />} />
                  <Route path="ai" element={<Navigate to="/app/admin" replace />} />
                  {/* BE tự tính kế hoạch sau lấy hàng — bookmark cũ → bàn đóng gói. */}
                  <Route path="packing-plans" element={<Navigate to="/app/packing" replace />} />
                  <Route path="warehouse" element={<AdminWarehousePage />} />
                  <Route path="packaging-materials" element={<PackagingMaterialsPage />} />
                  <Route path="returns" element={<ReturnsPage shell="admin" />} />
                  <Route path="history" element={<HistoryPage shell="admin" />} />
                </Route>
              </Route>
              <Route path="*" element={<Navigate to="/app" replace />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}

export default App
