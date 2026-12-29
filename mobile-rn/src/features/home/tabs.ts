import { UserRole } from '@/features/auth/auth-models';

type NativeRoute = 'overview' | 'pick' | 'stock' | 'packing' | 'shipping' | 'returns' | 'orders' | 'order-groups' | 'warehouse-returns';
type MenuRoute = `/${NativeRoute}` | '/pickup-schedule' | '/packing-review';

/** Tab việc. `web`: một trang của web mở trong WebView chung (tab `web`); `native`: màn của app. */
export type WorkKey = 'overview' | 'pick' | 'stock' | 'packing' | 'shipping' | 'returns' | 'orders' | 'groups' | 'inbound';
export type WorkTab = { key: WorkKey; label: string; needs: string[] } & (
  | { kind: 'native'; route: NativeRoute }
  | { kind: 'web'; path: string }
);

/** Nhãn + trang cần có (ít nhất 1 trong `needs`). */
export const WORK_TABS: Record<WorkKey, WorkTab> = {
  overview: { key: 'overview', label: 'Tổng quan', needs: ['dashboard'], kind: 'native', route: 'overview' },
  pick: { key: 'pick', label: 'Lấy hàng', needs: ['picking'], kind: 'native', route: 'pick' },
  stock: { key: 'stock', label: 'Kho', needs: ['inventory'], kind: 'native', route: 'stock' },
  packing: { key: 'packing', label: 'Đóng gói', needs: ['packing'], kind: 'native', route: 'packing' },
  shipping: { key: 'shipping', label: 'Giao hàng', needs: ['shipping'], kind: 'native', route: 'shipping' },
  returns: { key: 'returns', label: 'Trả hàng', needs: ['returns'], kind: 'native', route: 'returns' },
  orders: { key: 'orders', label: 'Đơn hàng', needs: ['orders'], kind: 'native', route: 'orders' },
  groups: { key: 'groups', label: 'Nhóm đơn', needs: ['order_groups'], kind: 'native', route: 'order-groups' },
  inbound: { key: 'inbound', label: 'Hàng hoàn', needs: ['picking'], kind: 'native', route: 'warehouse-returns' },
};

/** Thanh dưới tối đa 5 mục: 4 tab việc + Menu (Thông báo ở đầu Menu; mọi trang còn lại nằm trong Menu). */
const MAX_WORK_TABS = 4;

const PREFERRED: Record<UserRole, WorkKey[]> = {
  [UserRole.WAREHOUSE_STAFF]: ['pick', 'stock', 'inbound'],
  [UserRole.PACKAGING_STAFF]: ['packing'],
  [UserRole.SHIPPING_COORDINATOR]: ['shipping'],
  [UserRole.STORE_OWNER]: ['overview', 'orders', 'groups', 'returns'],
  [UserRole.ADMIN]: ['overview', 'pick', 'packing', 'orders'],
};

/** Bù chỗ trống khi Admin bật thêm trang cho vai trò: việc theo dòng chảy đơn trước. */
const ALL_WORK: WorkKey[] = ['overview', 'pick', 'packing', 'shipping', 'orders', 'groups', 'returns', 'stock', 'inbound'];

/**
 * Nhân viên kho / đóng gói có trang làm việc của mình thì có luôn trang Nhóm đơn (chỉ nhóm được giao, chỉ xem),
 * khớp `canAccessPath` của web (fe/src/lib/rbac.ts).
 */
function withOwnGroups(role: UserRole, features: Set<string>): Set<string> {
  const own =
    (role === UserRole.WAREHOUSE_STAFF && features.has('picking')) || (role === UserRole.PACKAGING_STAFF && features.has('packing'));
  return own ? new Set([...features, 'order_groups']) : features;
}

const allowed = (needs: string[], features: Set<string>): boolean => needs.some((f) => features.has(f));

/**
 * Tab việc cho vai trò, lọc theo trang Admin bật (`GET /role-permissions/me`): tab quen thuộc của vai trò
 * trước, rồi tab của trang được bật thêm. Ẩn tab chỉ để gọn — quyền thật do BE kiểm.
 */
export function workTabsFor(role: UserRole, features: Set<string>): WorkTab[] {
  const pages = withOwnGroups(role, features);
  const keys: WorkKey[] = [];
  for (const key of [...PREFERRED[role], ...ALL_WORK]) {
    if (keys.length >= MAX_WORK_TABS) break;
    if (allowed(WORK_TABS[key].needs, pages) && !keys.includes(key)) keys.push(key);
  }
  return keys.map((k) => WORK_TABS[k]);
}

/** Tab web nào ứng với trang web đang mở (đường dẫn dài nhất khớp; `/app` chỉ khớp đúng trang Tổng quan). */
export function webTabFor(path: string, tabs: WorkTab[]): WorkKey | null {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  let best: { key: WorkKey; len: number } | null = null;
  for (const tab of tabs) {
    if (tab.kind !== 'web') continue;
    const hit = tab.path === '/app' ? clean === '/app' : clean === tab.path || clean.startsWith(`${tab.path}/`);
    // Admin: /app/returns tự chuyển sang /app/admin/returns.
    const adminHit = clean.startsWith(tab.path.replace('/app/', '/app/admin/')) && tab.path !== '/app';
    if ((hit || adminHit) && (!best || tab.path.length > best.len)) best = { key: tab.key, len: tab.path.length };
  }
  return best?.key ?? null;
}

/** Một mục trong Menu: trang web, hoặc màn native của app. */
/** Màn chi tiết thuộc tab nào: đoạn đầu của đường dẫn app (vd. `/pick-group/…` thuộc Lấy hàng). */
const SECTION_OF: Record<string, WorkKey> = {
  overview: 'overview',
  pick: 'pick', 'pick-group': 'pick',
  stock: 'stock', 'stock-overview': 'stock', 'stock-bin': 'stock',
  packing: 'packing', 'packing-group': 'packing', 'packing-view': 'packing',
  shipping: 'shipping', shipment: 'shipping', 'shipment-new': 'shipping', 'pickup-schedule': 'shipping',
  returns: 'returns', return: 'returns',
  orders: 'orders', order: 'orders',
  'order-groups': 'groups', 'order-group': 'groups',
  'warehouse-returns': 'inbound', 'return-inspect': 'inbound',
};

/** Tab sáng trên thanh dưới cho màn đang mở; màn không thuộc tab việc nào của vai trò này → Menu. */
export function activeNavKey(pathname: string, tabs: WorkTab[], webPath: string | null): WorkKey | 'menu' {
  const first = pathname.split(/[?#]/)[0].split('/').filter(Boolean)[0] ?? '';
  const key = first === 'web' ? webTabFor(webPath ?? '', tabs) : SECTION_OF[first] ?? null;
  return key && tabs.some((tab) => tab.key === key) ? key : 'menu';
}

/** `feature`: trang cần có; mảng = có một trong các trang là thấy. */
export type MenuItem = { label: string; feature: string | string[] | null } & ({ path: string } | { route: MenuRoute });
export type MenuGroup = { title: string | null; items: MenuItem[] };

// Chép từ fe/src/lib/nav-config.ts (ADMIN_NAV / STAFF_NAV) — sửa bên web thì sửa cả đây.
const ADMIN_MENU: MenuGroup[] = [
  { title: null, items: [{ label: 'Tổng quan', route: '/overview', feature: null }] },
  {
    title: 'Đơn hàng',
    items: [
      { label: 'Đơn hàng', route: '/orders', feature: null },
      { label: 'Nhóm đơn', route: '/order-groups', feature: null },
      { label: 'Sự cố', path: '/app/admin/incidents', feature: null },
      { label: 'Trả hàng', route: '/returns', feature: null },
    ],
  },
  {
    title: 'Vận hành kho',
    items: [
      { label: 'Lấy hàng', route: '/pick', feature: null },
      { label: 'Tra cứu ô kệ & SKU', route: '/stock', feature: null },
      { label: 'Hàng hoàn về kho', route: '/warehouse-returns', feature: null },
      { label: 'Đóng gói', route: '/packing', feature: null },
      { label: 'Vận chuyển', route: '/shipping', feature: null },
      { label: 'Lịch bàn giao', route: '/pickup-schedule', feature: null },
      { label: 'Tình trạng kho', path: '/app/inventory', feature: null },
      { label: 'Vật liệu đóng gói', path: '/app/admin/packaging-materials', feature: null },
    ],
  },
  {
    title: 'Thiết lập',
    items: [
      { label: 'Người dùng', path: '/app/admin', feature: null },
      { label: 'Phân quyền', path: '/app/admin/roles', feature: null },
      { label: 'Kết nối sàn', path: '/app/admin/marketplace', feature: null },
      { label: 'Đồng bộ đơn', path: '/app/admin/order-sync', feature: null },
      { label: 'Cấu hình kho', path: '/app/admin/warehouse', feature: null },
      { label: 'Cài đặt đóng gói & AI', path: '/app/packaging-rules', feature: null },
      // AOFP-846 — Admin duyệt góp ý, đề xuất sửa bước và cách sửa từ cấu hình lại ngay trên app.
      { label: 'Duyệt đề xuất đóng gói', route: '/packing-review', feature: null },
    ],
  },
  { title: null, items: [{ label: 'Lịch sử thao tác', path: '/app/admin/history', feature: null }] },
];

const STAFF_MENU: MenuGroup[] = [
  {
    title: null,
    items: [
      { label: 'Tổng quan', route: '/overview', feature: 'dashboard' },
      { label: 'Báo cáo', path: '/app/analytics', feature: 'analytics' },
    ],
  },
  {
    title: 'Đơn hàng',
    items: [
      { label: 'Đơn hàng', route: '/orders', feature: 'orders' },
      { label: 'Nhóm đơn', route: '/order-groups', feature: 'order_groups' },
      { label: 'Trả hàng', route: '/returns', feature: 'returns' },
    ],
  },
  {
    title: 'Vận hành kho',
    items: [
      { label: 'Lấy hàng', route: '/pick', feature: 'picking' },
      { label: 'Tra cứu ô kệ & SKU', route: '/stock', feature: 'inventory' },
      { label: 'Hàng hoàn về kho', route: '/warehouse-returns', feature: 'picking' },
      { label: 'Đóng gói', route: '/packing', feature: 'packing' },
      { label: 'Vận chuyển', route: '/shipping', feature: 'shipping' },
      // Điều phối bàn giao, nhân viên kho chỉ xem (như canAccessPath của web).
      { label: 'Lịch bàn giao', route: '/pickup-schedule', feature: ['shipping', 'picking'] },
      { label: 'Tình trạng kho', path: '/app/inventory', feature: 'inventory' },
      { label: 'Vật liệu đóng gói', path: '/app/packaging-materials', feature: 'packaging_materials' },
    ],
  },
  {
    title: 'Thiết lập',
    items: [
      { label: 'Nhân viên', path: '/app/staff', feature: 'staff' },
      { label: 'Đồng bộ đơn', path: '/app/order-sync', feature: 'order_sync' },
      { label: 'Cài đặt đóng gói & AI', path: '/app/packaging-rules', feature: 'packaging_rules' },
    ],
  },
  { title: null, items: [{ label: 'Lịch sử thao tác', path: '/app/history', feature: 'history' }] },
];

/** Nhân viên kho / đóng gói: Nhóm đơn (việc được giao) nằm đầu mục Vận hành kho (khớp web `FLOOR_STAFF_NAV`). */
const FLOOR_STAFF_MENU: MenuGroup[] = STAFF_MENU.map((group) => {
  const isGroups = (item: MenuItem) => item.feature === 'order_groups';
  if (group.title === 'Đơn hàng') return { ...group, items: group.items.filter((item) => !isGroups(item)) };
  if (group.title !== 'Vận hành kho') return group;
  return { ...group, items: [...STAFF_MENU.flatMap((g) => g.items.filter(isGroups)), ...group.items] };
});

/** Menu của một tài khoản; nhóm không còn mục nào thì bỏ. Báo cáo chỉ hiện riêng khi không xem được Tổng quan. */
export function menuFor(role: UserRole, features: Set<string>): MenuGroup[] {
  if (role === UserRole.ADMIN) return ADMIN_MENU;
  const pages = withOwnGroups(role, features);
  const floorStaff = role === UserRole.WAREHOUSE_STAFF || role === UserRole.PACKAGING_STAFF;
  return (floorStaff ? FLOOR_STAFF_MENU : STAFF_MENU).map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => item.feature !== null && allowed([item.feature].flat(), pages) && !(item.feature === 'analytics' && pages.has('dashboard')),
    ),
  })).filter((group) => group.items.length > 0);
}
