// Port phần chọn tab của mobile/test (tabLabelsFor trong app_shell.dart).
import { UserRole } from '@/features/auth/auth-models';
import { defaultFeaturesFor, parseFeatures } from '@/features/auth/role-permissions';
import { TABS, tabsFor } from '@/features/home/tabs';

const labels = (role: UserRole, features: Set<string>) => tabsFor(role, features).map((k) => TABS[k].label);

describe('tab theo vai trò', () => {
  it('quyền mặc định giống bảng trong mobile/README.md', () => {
    expect(labels(UserRole.WAREHOUSE_STAFF, defaultFeaturesFor(UserRole.WAREHOUSE_STAFF))).toEqual([
      'Lấy hàng',
      'Kho',
      'Hoàn hàng',
      'Lịch sử',
      'Thông báo',
    ]);
    expect(labels(UserRole.PACKAGING_STAFF, defaultFeaturesFor(UserRole.PACKAGING_STAFF))).toEqual([
      'Đóng gói',
      'Lịch sử',
      'Thông báo',
    ]);
    expect(labels(UserRole.SHIPPING_COORDINATOR, defaultFeaturesFor(UserRole.SHIPPING_COORDINATOR))).toEqual([
      'Giao hàng',
      'Lịch sử',
      'Thông báo',
    ]);
    expect(labels(UserRole.STORE_OWNER, defaultFeaturesFor(UserRole.STORE_OWNER))).toEqual([
      'Tổng quan',
      'Duyệt hoàn',
      'Lịch sử',
      'Thêm',
      'Thông báo',
    ]);
    expect(labels(UserRole.ADMIN, defaultFeaturesFor(UserRole.ADMIN))).toEqual([
      'Tổng quan',
      'Lấy hàng',
      'Đóng gói',
      'Thêm',
      'Thông báo',
    ]);
  });

  it('Admin tắt trang thì tab biến mất, bật thêm thì tab mới vào sau tab quen thuộc', () => {
    expect(labels(UserRole.PACKAGING_STAFF, new Set(['shipping']))).toEqual(['Giao hàng', 'Thông báo']);
    expect(labels(UserRole.SHIPPING_COORDINATOR, new Set(['shipping', 'dashboard', 'packing']))).toEqual([
      'Giao hàng',
      'Tổng quan',
      'Đóng gói',
      'Thông báo',
    ]);
  });

  it('tối đa 4 tab việc + Thông báo', () => {
    expect(tabsFor(UserRole.WAREHOUSE_STAFF, defaultFeaturesFor(UserRole.ADMIN))).toHaveLength(5);
  });

  it('đọc GET /role-permissions/me, sai dạng trả null', () => {
    expect(parseFeatures({ role: 1, features: ['picking', 3, 'history'] })).toEqual(new Set(['picking', 'history']));
    expect(parseFeatures({ role: 1 })).toBeNull();
    expect(parseFeatures(null)).toBeNull();
  });
});
