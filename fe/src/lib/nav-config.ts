/** Danh mục menu của web nội bộ. Giao diện ở `components/layout/Sidebar.tsx`. */
import {
  AlertTriangle,
  BarChart3,
  Box,
  Boxes,
  ClipboardList,
  Clock,
  Database,
  LayoutDashboard,
  Package,
  PackageX,
  ScanLine,
  Settings,
  Shield,
  SlidersHorizontal,
  Store,
  Truck,
  Users,
  Warehouse,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { UserRole } from '../types/auth'
import { canSeeNavItem, type Feature } from './rbac'

export type NavItem = {
  to: string
  /** `true`: chỉ sáng khi đúng đường dẫn (không tính trang con). */
  end?: boolean
  labelVi: string
  labelEn: string
  icon: LucideIcon
}

export type NavGroup = {
  id: string
  label: { vi: string; en: string } | null
  items: NavItem[]
}

export const SHORTAGE_PATH = '/app/order-groups/shortage'

const dashboard: NavItem = { to: '/app', end: true, labelVi: 'Tổng quan', labelEn: 'Dashboard', icon: LayoutDashboard }
const orderGroups: NavItem[] = [
  { to: '/app/order-groups', end: true, labelVi: 'Nhóm đơn', labelEn: 'Order groups', icon: ClipboardList },
  { to: '/app/order-groups/express', labelVi: 'Đơn hỏa tốc', labelEn: 'Express orders', icon: Zap },
  { to: SHORTAGE_PATH, labelVi: 'Thiếu hàng', labelEn: 'Stock shortage', icon: AlertTriangle },
]
const picking: NavItem = { to: '/app/warehouse', labelVi: 'Lấy hàng trong kho', labelEn: 'Warehouse picking', icon: ScanLine }
const inventory: NavItem = { to: '/app/inventory', labelVi: 'Tình trạng kho', labelEn: 'Inventory', icon: Database }
const packing: NavItem = { to: '/app/packing', labelVi: 'Đóng gói', labelEn: 'Packing station', icon: Boxes }
const shipping: NavItem = { to: '/app/shipping', labelVi: 'Vận chuyển', labelEn: 'Shipping', icon: Truck }
const packingSettings: NavItem = { to: '/app/packaging-rules', labelVi: 'Cài đặt đóng gói & AI', labelEn: 'Packing & AI settings', icon: Box }
const analytics: NavItem = { to: '/app/analytics', labelVi: 'Báo cáo', labelEn: 'Analytics', icon: BarChart3 }

const warehouseLabel = { vi: 'Vận hành kho', en: 'Warehouse operations' }

/** Admin toàn quyền: đủ mọi trang vận hành + trang quản trị, giữ nguyên ở mọi route. */
const ADMIN_NAV: NavGroup[] = [
  { id: 'overview', label: null, items: [dashboard] },
  {
    id: 'directory',
    label: { vi: 'Quản trị', en: 'Administration' },
    items: [
      { to: '/app/admin', end: true, labelVi: 'Người dùng', labelEn: 'Users', icon: Users },
      { to: '/app/admin/roles', labelVi: 'Phân quyền', labelEn: 'Role access', icon: Shield },
    ],
  },
  {
    id: 'marketplace',
    label: { vi: 'Sàn & đơn hàng', en: 'Marketplace & orders' },
    items: [
      { to: '/app/admin/marketplace', labelVi: 'Kết nối sàn', labelEn: 'Marketplace', icon: Store },
      { to: '/app/admin/orders', labelVi: 'Đơn hàng', labelEn: 'Orders', icon: Package },
      ...orderGroups,
      { to: '/app/admin/order-sync', labelVi: 'Đồng bộ đơn', labelEn: 'Order sync', icon: SlidersHorizontal },
      { to: '/app/admin/returns', labelVi: 'Trả hàng', labelEn: 'Returns', icon: PackageX },
    ],
  },
  {
    id: 'warehouse',
    label: warehouseLabel,
    items: [
      { to: '/app/admin/warehouse', labelVi: 'Cấu hình kho', labelEn: 'Warehouse setup', icon: Warehouse },
      picking,
      inventory,
      { to: '/app/admin/packaging-materials', labelVi: 'Vật liệu đóng gói', labelEn: 'Packaging materials', icon: Box },
      packing,
      shipping,
    ],
  },
  { id: 'ai', label: { vi: 'AI & đóng gói', en: 'AI & packing' }, items: [packingSettings] },
  {
    id: 'reports',
    label: { vi: 'Báo cáo', en: 'Reports' },
    items: [analytics, { to: '/app/admin/history', labelVi: 'Lịch sử thao tác', labelEn: 'Activity history', icon: Clock }],
  },
]

/** Vai trò còn lại: lọc theo quyền trang (`@Features`). */
const STAFF_NAV: NavGroup[] = [
  { id: 'overview', label: null, items: [dashboard] },
  {
    id: 'store',
    label: { vi: 'Cửa hàng', en: 'Store' },
    items: [
      { to: '/app/orders', labelVi: 'Đơn đa kênh', labelEn: 'Omnichannel orders', icon: Package },
      ...orderGroups,
      { to: '/app/returns', labelVi: 'Trả hàng', labelEn: 'Returns', icon: PackageX },
      { to: '/app/order-sync', labelVi: 'Đồng bộ đơn', labelEn: 'Order sync', icon: SlidersHorizontal },
      packingSettings,
      { to: '/app/staff', labelVi: 'Nhân viên', labelEn: 'Staff directory', icon: Users },
    ],
  },
  {
    id: 'warehouse',
    label: warehouseLabel,
    items: [
      picking,
      packing,
      shipping,
      inventory,
      { to: '/app/packaging-materials', labelVi: 'Vật liệu đóng gói', labelEn: 'Packaging materials', icon: Box },
    ],
  },
  {
    id: 'reports',
    label: { vi: 'Báo cáo & Phân tích', en: 'Analytics' },
    items: [analytics, { to: '/app/history', labelVi: 'Lịch sử thao tác', labelEn: 'Activity history', icon: Clock }],
  },
  {
    id: 'system',
    label: { vi: 'Hệ thống', en: 'System' },
    items: [{ to: '/app/profile', labelVi: 'Hồ sơ & Cài đặt', labelEn: 'Profile & settings', icon: Settings }],
  },
]

/** Menu của một tài khoản; nhóm không còn mục nào thì bỏ. */
export function buildNav(role: UserRole, features: readonly Feature[] | null): NavGroup[] {
  if (role === UserRole.ADMIN) return ADMIN_NAV
  return STAFF_NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => canSeeNavItem(role, item.to, features)),
  })).filter((group) => group.items.length > 0)
}
