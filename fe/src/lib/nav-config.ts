/** Danh mục menu của web nội bộ. Giao diện ở `components/layout/Sidebar.tsx`. */
import {
  Archive,
  BarChart3,
  Boxes,
  ClipboardList,
  AlertTriangle,
  Clock,
  Container,
  Database,
  LayoutDashboard,
  Package,
  PackageOpen,
  PackageX,
  Receipt,
  RefreshCw,
  ScanLine,
  Settings,
  Shield,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Truck,
  Users,
  Warehouse,
  type LucideIcon,
  CalendarClock,
  ListChecks,
} from 'lucide-react'
import { UserRole } from '../types/auth'
import { canSeeNavItem, isOwnGroupsRole, PICKUP_SCHEDULE_PATH, type Feature } from './rbac'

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
  /** `null`: các mục hiện thẳng, không có dòng đóng/mở. */
  label: { vi: string; en: string } | null
  /** Icon của dòng đóng/mở; nhóm có `label` thì phải có. */
  icon?: LucideIcon
  /** Nhóm ít dùng: mặc định đóng. Mọi nhóm đều tự mở khi chuyển tới một trang trong nhóm. */
  defaultClosed?: boolean
  items: NavItem[]
}

/** Mục menu mang số đếm nhóm thiếu hàng (Hỏa tốc và Thiếu hàng là bộ lọc ngay trong trang này). */
export const ORDER_GROUPS_PATH = '/app/order-groups'
export const INCIDENTS_PATH = '/app/admin/incidents'
/** Mục Trả hàng mang số phiếu chờ duyệt: Admin và Chủ cửa hàng đi hai đường khác nhau. */
export const ADMIN_RETURNS_PATH = '/app/admin/returns'
export const RETURNS_PATH = '/app/returns'

const dashboard: NavItem = { to: '/app', end: true, labelVi: 'Tổng quan', labelEn: 'Dashboard', icon: LayoutDashboard }
const orderGroups: NavItem[] = [
  { to: ORDER_GROUPS_PATH, labelVi: 'Nhóm đơn', labelEn: 'Order groups', icon: ClipboardList },
]
const picking: NavItem = { to: '/app/warehouse', labelVi: 'Lấy hàng trong kho', labelEn: 'Warehouse picking', icon: ScanLine }
const inventory: NavItem = { to: '/app/inventory', end: true, labelVi: 'Tình trạng kho', labelEn: 'Inventory', icon: Database }
const reserveStock: NavItem = { to: '/app/inventory/reserve', labelVi: 'Khu lưu trữ', labelEn: 'Reserve stock', icon: Archive }
const packing: NavItem = { to: '/app/packing', labelVi: 'Đóng gói', labelEn: 'Packing station', icon: Boxes }
const shipping: NavItem = { to: '/app/shipping', labelVi: 'Vận chuyển', labelEn: 'Shipping', icon: Truck, end: true }
const pickupSchedule: NavItem = { to: PICKUP_SCHEDULE_PATH, labelVi: 'Lịch bàn giao', labelEn: 'Pickup schedule', icon: CalendarClock }
const packingProcedure: NavItem = { to: '/app/packing-procedure', labelVi: 'Quy trình đóng gói', labelEn: 'Packing procedure', icon: ListChecks }
const packingSettings: NavItem = { to: '/app/packaging-rules', labelVi: 'Cài đặt đóng gói & AI', labelEn: 'Packing & AI settings', icon: SlidersHorizontal }
const packagingCosts: NavItem = { to: '/app/packaging-costs', labelVi: 'Chi phí bao bì', labelEn: 'Packaging cost', icon: Receipt }
const analytics: NavItem = { to: '/app/analytics', labelVi: 'Báo cáo', labelEn: 'Analytics', icon: BarChart3 }

const warehouseHeader = { id: 'warehouse', label: { vi: 'Vận hành kho', en: 'Warehouse operations' }, icon: Container }

/**
 * Admin toàn quyền: tổng quan, việc hằng ngày (đơn, kho vận theo thứ tự luồng), rồi "Thiết lập" và cuối cùng là lịch sử thao tác.
 * Mọi nhóm đóng/mở như nhau; chỉ "Thiết lập" mặc định đóng để cả menu vừa màn 1366×768.
 */
const ADMIN_NAV: NavGroup[] = [
  {
    id: 'overview',
    label: null,
    // Báo cáo là một tab của Tổng quan.
    items: [dashboard],
  },
  {
    id: 'orders',
    label: { vi: 'Đơn hàng', en: 'Orders' },
    icon: ShoppingBag,
    items: [
      { to: '/app/admin/orders', labelVi: 'Đơn hàng', labelEn: 'Orders', icon: Package },
      ...orderGroups,
      { to: INCIDENTS_PATH, labelVi: 'Sự cố', labelEn: 'Incidents', icon: AlertTriangle },
      { to: ADMIN_RETURNS_PATH, labelVi: 'Trả hàng', labelEn: 'Returns', icon: PackageX },
    ],
  },
  {
    ...warehouseHeader,
    items: [
      picking,
      packing,
      shipping,
      pickupSchedule,
      inventory,
      reserveStock,
      { to: '/app/admin/packaging-materials', labelVi: 'Vật liệu đóng gói', labelEn: 'Packaging materials', icon: PackageOpen },
    ],
  },
  {
    id: 'setup',
    label: { vi: 'Thiết lập', en: 'Setup' },
    icon: Settings,
    defaultClosed: true,
    items: [
      { to: '/app/admin', end: true, labelVi: 'Người dùng', labelEn: 'Users', icon: Users },
      { to: '/app/admin/roles', labelVi: 'Phân quyền', labelEn: 'Role access', icon: Shield },
      { to: '/app/admin/marketplace', labelVi: 'Kết nối sàn', labelEn: 'Marketplace', icon: Store },
      { to: '/app/admin/order-sync', labelVi: 'Đồng bộ đơn', labelEn: 'Order sync', icon: RefreshCw },
      { to: '/app/admin/warehouse', labelVi: 'Cấu hình kho', labelEn: 'Warehouse setup', icon: Warehouse },
      packingProcedure,
      packingSettings,
    ],
  },
  { id: 'history', label: null, items: [{ to: '/app/admin/history', labelVi: 'Lịch sử thao tác', labelEn: 'Activity history', icon: Clock }] },
]

/** Vai trò còn lại: lọc theo quyền trang (`@Features`). */
const STAFF_NAV: NavGroup[] = [
  {
    id: 'overview',
    label: null,
    items: [dashboard, analytics],
  },
  {
    id: 'store',
    label: { vi: 'Cửa hàng', en: 'Store' },
    icon: ShoppingBag,
    items: [
      { to: '/app/orders', labelVi: 'Đơn đa kênh', labelEn: 'Omnichannel orders', icon: Package },
      ...orderGroups,
      { to: RETURNS_PATH, labelVi: 'Trả hàng', labelEn: 'Returns', icon: PackageX },
      { to: '/app/order-sync', labelVi: 'Đồng bộ đơn', labelEn: 'Order sync', icon: RefreshCw },
      packingSettings,
      packagingCosts,
      { to: '/app/staff', labelVi: 'Nhân viên', labelEn: 'Staff directory', icon: Users },
    ],
  },
  {
    ...warehouseHeader,
    items: [
      picking,
      packing,
      shipping,
      pickupSchedule,
      inventory,
      reserveStock,
      packingProcedure,
      { to: '/app/packaging-materials', labelVi: 'Vật liệu đóng gói', labelEn: 'Packaging materials', icon: PackageOpen },
    ],
  },
  { id: 'history', label: null, items: [{ to: '/app/history', labelVi: 'Lịch sử thao tác', labelEn: 'Activity history', icon: Clock }] },
]

/** Nhân viên kho / đóng gói: Nhóm đơn (việc được giao) nằm đầu mục Vận hành kho, không nằm ở Cửa hàng. */
const FLOOR_STAFF_NAV: NavGroup[] = STAFF_NAV.map((group) => {
  if (group.id === 'store') return { ...group, items: group.items.filter((item) => item.to !== ORDER_GROUPS_PATH) }
  return group.id === warehouseHeader.id ? { ...group, items: [...orderGroups, ...group.items] } : group
})

/** Menu của một tài khoản; nhóm không còn mục nào thì bỏ. */
export function buildNav(role: UserRole, features: readonly Feature[] | null): NavGroup[] {
  if (role === UserRole.ADMIN) return ADMIN_NAV
  // Báo cáo nằm trong Tổng quan; chỉ hiện mục riêng khi tài khoản không được xem Tổng quan.
  const hasDashboard = canSeeNavItem(role, dashboard.to, features)
  const hasMaterials = canSeeNavItem(role, '/app/packaging-materials', features)
  return (isOwnGroupsRole(role) ? FLOOR_STAFF_NAV : STAFF_NAV).map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        canSeeNavItem(role, item.to, features) &&
        !(item === analytics && hasDashboard) &&
        // AOFP-847 — chi phí bao bì là một tab của Vật liệu đóng gói; mục riêng chỉ còn cho tài khoản không có trang đó.
        !(item === packagingCosts && hasMaterials),
    ),
  })).filter((group) => group.items.length > 0)
}
