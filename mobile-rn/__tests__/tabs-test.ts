import { UserRole } from '@/features/auth/auth-models';
import { defaultFeaturesFor, parseFeatures } from '@/features/auth/role-permissions';
import { menuFor, webTabFor, workTabsFor } from '@/features/home/tabs';

const labels = (role: UserRole, features: Set<string>) => workTabsFor(role, features).map((t) => t.label);

describe('tab theo vai trò', () => {
  it('tối đa 2 tab việc (thêm Thông báo + Menu là 4), việc chính của vai trò đứng đầu', () => {
    expect(labels(UserRole.WAREHOUSE_STAFF, defaultFeaturesFor(UserRole.WAREHOUSE_STAFF))).toEqual(['Lấy hàng', 'Kho']);
    expect(labels(UserRole.PACKAGING_STAFF, defaultFeaturesFor(UserRole.PACKAGING_STAFF))).toEqual(['Đóng gói']);
    expect(labels(UserRole.SHIPPING_COORDINATOR, defaultFeaturesFor(UserRole.SHIPPING_COORDINATOR))).toEqual(['Giao hàng']);
    expect(labels(UserRole.STORE_OWNER, defaultFeaturesFor(UserRole.STORE_OWNER))).toEqual(['Tổng quan', 'Trả hàng']);
    expect(labels(UserRole.ADMIN, defaultFeaturesFor(UserRole.ADMIN))).toEqual(['Tổng quan', 'Đóng gói']);
  });

  it('Admin tắt trang thì tab biến mất, bật thêm thì tab mới vào sau tab quen thuộc', () => {
    expect(labels(UserRole.PACKAGING_STAFF, new Set(['shipping']))).toEqual(['Giao hàng']);
    expect(labels(UserRole.SHIPPING_COORDINATOR, new Set(['shipping', 'dashboard', 'packing']))).toEqual(['Giao hàng', 'Tổng quan']);
  });

  it('sáng đúng tab theo trang web đang mở; trang ngoài tab (mở từ Menu) → null', () => {
    const tabs = workTabsFor(UserRole.ADMIN, defaultFeaturesFor(UserRole.ADMIN));
    expect(webTabFor('/app', tabs)).toBe('overview');
    expect(webTabFor('/app?tab=analytics', tabs)).toBe('overview');
    expect(webTabFor('/app/packing?group=1', tabs)).toBe('packing');
    expect(webTabFor('/app/inventory', tabs)).toBeNull();
    // Trả hàng + Giao hàng đã có màn riêng: không còn là tab web.
    const owner = workTabsFor(UserRole.STORE_OWNER, defaultFeaturesFor(UserRole.STORE_OWNER));
    expect(owner.find((t) => t.key === 'returns')).toMatchObject({ kind: 'native', route: 'returns' });
    expect(webTabFor('/app/returns/abc', owner)).toBeNull();
    const coordinator = workTabsFor(UserRole.SHIPPING_COORDINATOR, defaultFeaturesFor(UserRole.SHIPPING_COORDINATOR));
    expect(coordinator).toMatchObject([{ key: 'shipping', kind: 'native', route: 'shipping' }]);
  });

  it('Menu: Vận chuyển, Trả hàng, Hàng hoàn mở màn của app, không mở web', () => {
    const routes = menuFor(UserRole.ADMIN, defaultFeaturesFor(UserRole.ADMIN))
      .flatMap((g) => g.items)
      .filter((i) => ['Vận chuyển', 'Trả hàng', 'Hàng hoàn về kho'].includes(i.label))
      .map((i) => ('route' in i ? i.route : i.path));
    expect(routes).toEqual(['/returns', '/warehouse-returns', '/shipping']);
  });

  it('Menu lọc theo trang được bật; Báo cáo chỉ hiện riêng khi không xem được Tổng quan', () => {
    const items = (role: UserRole, f: Set<string>) => menuFor(role, f).flatMap((g) => g.items.map((i) => i.label));
    expect(items(UserRole.WAREHOUSE_STAFF, defaultFeaturesFor(UserRole.WAREHOUSE_STAFF))).toEqual([
      'Lấy hàng',
      'Kho (quét mã)',
      'Hàng hoàn về kho',
      'Tình trạng kho',
      'Vật liệu đóng gói',
      'Lịch sử thao tác',
    ]);
    expect(items(UserRole.SHIPPING_COORDINATOR, new Set(['analytics']))).toEqual(['Báo cáo']);
    expect(items(UserRole.SHIPPING_COORDINATOR, new Set(['analytics', 'dashboard']))).toEqual(['Tổng quan']);
  });

  it('đọc GET /role-permissions/me, sai dạng trả null', () => {
    expect(parseFeatures({ role: 1, features: ['picking', 3, 'history'] })).toEqual(new Set(['picking', 'history']));
    expect(parseFeatures({ role: 1 })).toBeNull();
    expect(parseFeatures(null)).toBeNull();
  });
});
