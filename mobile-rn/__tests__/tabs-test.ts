import { UserRole } from '@/features/auth/auth-models';
import { defaultFeaturesFor, parseFeatures } from '@/features/auth/role-permissions';
import { activeNavKey, menuFor, webTabFor, workTabsFor } from '@/features/home/tabs';

const labels = (role: UserRole, features: Set<string>) => workTabsFor(role, features).map((t) => t.label);

describe('tab theo vai trò', () => {
  it('tối đa 4 tab việc (thêm Menu là 5), việc chính của vai trò đứng đầu', () => {
    expect(labels(UserRole.WAREHOUSE_STAFF, defaultFeaturesFor(UserRole.WAREHOUSE_STAFF))).toEqual(['Lấy hàng', 'Kho', 'Hàng hoàn', 'Nhóm đơn']);
    expect(labels(UserRole.PACKAGING_STAFF, defaultFeaturesFor(UserRole.PACKAGING_STAFF))).toEqual(['Đóng gói', 'Nhóm đơn']);
    expect(labels(UserRole.SHIPPING_COORDINATOR, defaultFeaturesFor(UserRole.SHIPPING_COORDINATOR))).toEqual(['Giao hàng']);
    expect(labels(UserRole.STORE_OWNER, defaultFeaturesFor(UserRole.STORE_OWNER))).toEqual(['Tổng quan', 'Đơn hàng', 'Nhóm đơn', 'Trả hàng']);
    expect(labels(UserRole.ADMIN, defaultFeaturesFor(UserRole.ADMIN))).toEqual(['Tổng quan', 'Lấy hàng', 'Đóng gói', 'Đơn hàng']);
  });

  it('Admin tắt trang thì tab biến mất, bật thêm thì tab mới vào sau tab quen thuộc', () => {
    // Trang Đóng gói bị tắt thì trang Nhóm đơn của nhân viên đóng gói cũng mất theo.
    expect(labels(UserRole.PACKAGING_STAFF, new Set(['shipping']))).toEqual(['Giao hàng']);
    expect(labels(UserRole.SHIPPING_COORDINATOR, new Set(['shipping', 'dashboard', 'packing']))).toEqual(['Giao hàng', 'Tổng quan', 'Đóng gói']);
    expect(labels(UserRole.PACKAGING_STAFF, new Set(['packing', 'dashboard', 'picking', 'orders', 'shipping']))).toHaveLength(4);
  });

  it('mọi tab việc là màn của app; trang web mở từ Menu không làm sáng tab nào', () => {
    for (const role of [UserRole.ADMIN, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF, UserRole.SHIPPING_COORDINATOR]) {
      const tabs = workTabsFor(role, defaultFeaturesFor(role));
      expect(tabs.every((tab) => tab.kind === 'native')).toBe(true);
      expect(webTabFor('/app', tabs)).toBeNull();
      expect(webTabFor('/app/inventory', tabs)).toBeNull();
    }
    expect(workTabsFor(UserRole.ADMIN, defaultFeaturesFor(UserRole.ADMIN))).toMatchObject([
      { key: 'overview', route: 'overview' },
      { key: 'pick', route: 'pick' },
      { key: 'packing', route: 'packing' },
      { key: 'orders', route: 'orders' },
    ]);
  });

  it('Menu: việc hằng ngày mở màn của app; Thiết lập, Báo cáo, Lịch sử vẫn mở web', () => {
    const items = menuFor(UserRole.ADMIN, defaultFeaturesFor(UserRole.ADMIN)).flatMap((g) => g.items);
    const target = (label: string) => {
      const item = items.find((i) => i.label === label);
      return item && ('route' in item ? item.route : item.path);
    };
    expect(['Tổng quan', 'Đơn hàng', 'Nhóm đơn', 'Trả hàng', 'Hàng hoàn về kho', 'Đóng gói', 'Vận chuyển', 'Lịch bàn giao'].map(target)).toEqual([
      '/overview', '/orders', '/order-groups', '/returns', '/warehouse-returns', '/packing', '/shipping', '/pickup-schedule',
    ]);
    expect(['Người dùng', 'Lịch sử thao tác', 'Sự cố'].map(target)).toEqual(['/app/admin', '/app/admin/history', '/app/admin/incidents']);
    // Shipper giả lập đã bỏ khỏi app (18/12).
    expect(items.some((item) => item.label === 'Shipper giả lập')).toBe(false);
  });

  it('Menu lọc theo trang được bật; Báo cáo chỉ hiện riêng khi không xem được Tổng quan', () => {
    const items = (role: UserRole, f: Set<string>) => menuFor(role, f).flatMap((g) => g.items.map((i) => i.label));
    expect(items(UserRole.WAREHOUSE_STAFF, defaultFeaturesFor(UserRole.WAREHOUSE_STAFF))).toEqual([
      'Nhóm đơn',
      'Lấy hàng',
      'Tra cứu ô kệ & SKU',
      'Hàng hoàn về kho',
      'Lịch bàn giao',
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

describe('thanh dưới sáng đúng khu của màn đang mở', () => {
  const warehouse = workTabsFor(UserRole.WAREHOUSE_STAFF, defaultFeaturesFor(UserRole.WAREHOUSE_STAFF));
  const keys = warehouse.map((tab) => tab.key);

  it('màn chi tiết sáng tab nó thuộc về', () => {
    expect(keys).toContain('pick');
    expect(activeNavKey('/pick-group/abc', warehouse, null)).toBe('pick');
    expect(activeNavKey('/pick', warehouse, null)).toBe('pick');
    const coordinator = workTabsFor(UserRole.SHIPPING_COORDINATOR, defaultFeaturesFor(UserRole.SHIPPING_COORDINATOR));
    expect(activeNavKey('/pickup-schedule', coordinator, null)).toBe('shipping');
    expect(activeNavKey('/pickup-schedule', warehouse, null)).toBe('menu');
  });

  it('Hàng hoàn và màn kiểm hàng hoàn sáng tab Hàng hoàn; đơn của Admin sáng Đơn hàng', () => {
    expect(activeNavKey('/warehouse-returns', warehouse, null)).toBe('inbound');
    expect(activeNavKey('/return-inspect/abc', warehouse, null)).toBe('inbound');
    const admin = workTabsFor(UserRole.ADMIN, defaultFeaturesFor(UserRole.ADMIN));
    expect(activeNavKey('/order/abc', admin, null)).toBe('orders');
    expect(activeNavKey('/order-group/abc', admin, null)).toBe('menu');
  });

  it('màn không thuộc tab việc nào của vai trò này sáng Menu', () => {
    expect(activeNavKey('/order/abc', warehouse, null)).toBe('menu');
    expect(activeNavKey('/profile', warehouse, null)).toBe('menu');
    expect(activeNavKey('/', warehouse, null)).toBe('menu');
  });

  it('tab web theo trang web đang mở', () => {
    expect(activeNavKey('/web', warehouse, '/app/zzz-khong-co')).toBe('menu');
  });
});
