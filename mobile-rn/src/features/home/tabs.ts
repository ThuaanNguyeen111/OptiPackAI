import { UserRole } from '@/features/auth/auth-models';

/** Tên route trong src/app/(app)/(tabs)/. */
export type TabKey =
  | 'overview'
  | 'pick'
  | 'stock'
  | 'warehouse-returns'
  | 'packing'
  | 'shipping'
  | 'returns-approval'
  | 'history'
  | 'more'
  | 'notifications';

export type TabSpec = { key: TabKey; label: string; needs: string[] };

/** Nhãn + trang cần có (ít nhất 1 trong `needs`; rỗng = luôn hiện). Chép từ mobile/lib/features/home/app_shell.dart. */
export const TABS: Record<TabKey, TabSpec> = {
  overview: { key: 'overview', label: 'Tổng quan', needs: ['dashboard'] },
  pick: { key: 'pick', label: 'Lấy hàng', needs: ['picking'] },
  stock: { key: 'stock', label: 'Kho', needs: ['inventory'] },
  'warehouse-returns': { key: 'warehouse-returns', label: 'Hoàn hàng', needs: ['picking', 'inventory'] },
  packing: { key: 'packing', label: 'Đóng gói', needs: ['packing'] },
  shipping: { key: 'shipping', label: 'Giao hàng', needs: ['shipping'] },
  'returns-approval': { key: 'returns-approval', label: 'Duyệt hoàn', needs: ['returns'] },
  history: { key: 'history', label: 'Lịch sử', needs: ['history'] },
  more: { key: 'more', label: 'Thêm', needs: [] },
  notifications: { key: 'notifications', label: 'Thông báo', needs: [] },
};

/** Thanh dưới tối đa 5 mục: 4 tab việc + Thông báo. */
const MAX_WORK_TABS = 4;

const PREFERRED: Record<UserRole, TabKey[]> = {
  [UserRole.WAREHOUSE_STAFF]: ['pick', 'stock', 'warehouse-returns', 'history'],
  [UserRole.PACKAGING_STAFF]: ['packing'],
  [UserRole.SHIPPING_COORDINATOR]: ['shipping'],
  // Các trang còn lại của web nằm trong "Thêm".
  [UserRole.STORE_OWNER]: ['overview', 'returns-approval', 'history', 'more'],
  [UserRole.ADMIN]: ['overview', 'pick', 'packing', 'more'],
};

const ALL_WORK: TabKey[] = ['overview', 'pick', 'stock', 'warehouse-returns', 'packing', 'shipping', 'returns-approval', 'history'];

/**
 * Tab hiện cho vai trò, lọc theo trang Admin bật (`GET /role-permissions/me`).
 * Tab quen thuộc của vai trò trước, rồi tab của trang được bật thêm. Ẩn tab chỉ để gọn — quyền thật do BE kiểm.
 */
export function tabsFor(role: UserRole, features: Set<string>): TabKey[] {
  const tabs: TabKey[] = [];
  for (const key of [...PREFERRED[role], ...ALL_WORK]) {
    if (tabs.length >= MAX_WORK_TABS) break;
    const { needs } = TABS[key];
    const allowed = needs.length === 0 || needs.some((f) => features.has(f));
    if (allowed && !tabs.includes(key)) tabs.push(key);
  }
  return [...tabs, 'notifications'];
}
