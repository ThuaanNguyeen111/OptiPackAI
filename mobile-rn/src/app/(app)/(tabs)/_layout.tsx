import { Tabs } from 'expo-router';
import { useAuth } from '@/features/auth/auth-store';
import { useTheme } from '@/theme/theme';

const TITLES: Record<string, string> = { overview: 'Tổng quan', pick: 'Lấy hàng', stock: 'Kho', packing: 'Đóng gói', shipping: 'Giao hàng', returns: 'Trả hàng', orders: 'Đơn hàng', 'order-groups': 'Nhóm đơn', 'warehouse-returns': 'Hàng hoàn về kho', menu: 'Menu' };

/** Các màn tab; thanh dưới vẽ ở khung app (`AppNavBar`) để màn chi tiết cũng có. */
export default function TabsLayout(): React.JSX.Element | null {
  const { hex } = useTheme();
  const user = useAuth((s) => s.user);
  if (!user) return null;

  return (
    <Tabs
      backBehavior="history"
      tabBar={() => null}
      screenOptions={{
        headerStyle: { backgroundColor: hex['ui-topbar'], borderBottomWidth: 1, borderBottomColor: hex['ui-frame'] },
        headerTintColor: hex['ui-ink'],
        headerTitleStyle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 20 },
        headerTitleAlign: 'left',
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: hex['ui-surface-sunken'] },
      }}
    >
      {/* Trang web tự có tiêu đề (h1) — thanh tiêu đề của app ở đây chỉ lặp lại tên trang. */}
      <Tabs.Screen name="web" options={{ headerShown: false }} />
      <Tabs.Screen name="overview" options={{ title: TITLES.overview }} />
      <Tabs.Screen name="pick" options={{ title: TITLES.pick }} />
      <Tabs.Screen name="stock" options={{ title: TITLES.stock }} />
      <Tabs.Screen name="packing" options={{ title: TITLES.packing }} />
      <Tabs.Screen name="shipping" options={{ title: TITLES.shipping }} />
      <Tabs.Screen name="returns" options={{ title: TITLES.returns }} />
      <Tabs.Screen name="orders" options={{ title: TITLES.orders }} />
      <Tabs.Screen name="order-groups" options={{ title: TITLES['order-groups'] }} />
      <Tabs.Screen name="warehouse-returns" options={{ title: TITLES['warehouse-returns'] }} />
      <Tabs.Screen name="menu" options={{ title: TITLES.menu }} />
    </Tabs>
  );
}
