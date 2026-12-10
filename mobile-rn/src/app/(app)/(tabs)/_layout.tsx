import { useEffect } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { Tabs, router } from 'expo-router';
import {
  Bell,
  Boxes,
  LayoutDashboard,
  ListChecks,
  Menu,
  PackageX,
  ScanLine,
  Truck,
  type LucideIcon,
} from 'lucide-react-native';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { Text } from '@/components/ui/Text';
import { authStore, useAuth } from '@/features/auth/auth-store';
import { defaultFeaturesFor } from '@/features/auth/role-permissions';
import { webTabFor, workTabsFor, type WorkKey, type WorkTab } from '@/features/home/tabs';
import { refreshUnread, useUnread } from '@/features/notifications/unread-store';
import { openWeb, useWeb } from '@/features/web/web-store';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';

const WORK_ICONS: Record<WorkKey, LucideIcon> = {
  overview: LayoutDashboard,
  pick: ListChecks,
  stock: ScanLine,
  packing: Boxes,
  shipping: Truck,
  returns: PackageX,
};

/** Thông báo chưa đọc: hỏi lại mỗi phút và mỗi lần mở lại app. */
const UNREAD_POLL_MS = 60_000;

function TabButton({
  label,
  Icon,
  active,
  badge = 0,
  onPress,
}: {
  label: string;
  Icon: LucideIcon;
  active: boolean;
  badge?: number;
  onPress: () => void;
}): React.JSX.Element {
  const { hex } = useTheme();
  const color = active ? hex['ui-primary'] : hex['ui-ink-subtle'];
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={badge > 0 ? `${label}, ${String(badge)} chưa đọc` : label}
      onPress={onPress}
      className="flex-1 items-center justify-center gap-1 py-2 active:opacity-70"
    >
      <View className={cn('h-8 w-14 items-center justify-center rounded-full', active && 'bg-primary-soft')}>
        <Icon size={22} color={color} />
        {badge > 0 ? (
          <View className="absolute -top-0.5 right-2 min-w-[18px] items-center rounded-full bg-danger px-1">
            <Text className="text-[11px] font-semibold leading-[18px] text-on-danger">{badge > 99 ? '99+' : String(badge)}</Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} className={cn('text-xs', active ? 'font-semibold text-primary' : 'font-medium text-ink-subtle')}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Thanh dưới: ≤2 tab việc + Thông báo + Menu. Tab web chung một WebView, đổi tab không tải lại trang. */
function TabBar({ state, insets, work }: BottomTabBarProps & { work: WorkTab[] }): React.JSX.Element {
  const unread = useUnread((s) => s.count);
  const webPath = useWeb((s) => s.path);
  const current = state.routes[state.index]?.name;
  // Đang ở tab web mà trang không thuộc tab việc nào → trang mở từ Menu.
  const webKey = current === 'web' ? webTabFor(webPath ?? '', work) : null;
  const menuActive = current === 'menu' || (current === 'web' && webKey === null);

  return (
    <View className="flex-row border-t border-line bg-surface" style={{ paddingBottom: Math.max(insets.bottom, 6) }}>
      {work.map((tab) => (
        <TabButton
          key={tab.key}
          label={tab.label}
          Icon={WORK_ICONS[tab.key]}
          active={tab.kind === 'web' ? webKey === tab.key : current === tab.route}
          onPress={() => (tab.kind === 'web' ? openWeb(tab.path) : router.navigate(`/${tab.route}`))}
        />
      ))}
      <TabButton label="Thông báo" Icon={Bell} badge={unread} active={current === 'notifications'} onPress={() => router.navigate('/notifications')} />
      <TabButton label="Menu" Icon={Menu} active={menuActive} onPress={() => router.navigate('/menu')} />
    </View>
  );
}

const TITLES: Record<string, string> = { pick: 'Lấy hàng', stock: 'Kho', notifications: 'Thông báo', menu: 'Menu' };

/** Khung tab theo vai trò + trang Admin bật. Mở app thẳng vào tab việc đầu tiên. */
export default function TabsLayout(): React.JSX.Element | null {
  const { hex } = useTheme();
  const user = useAuth((s) => s.user);
  const features = useAuth((s) => s.features);

  useEffect(() => {
    void authStore.getState().loadFeatures();
  }, [user?.id]);

  useEffect(() => {
    void refreshUnread();
    const timer = setInterval(() => void refreshUnread(), UNREAD_POLL_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshUnread();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [user?.id]);

  const work = user ? workTabsFor(user.role, features ?? defaultFeaturesFor(user.role)) : [];

  if (!user) return null;

  return (
    <Tabs
      backBehavior="history"
      tabBar={(props) => <TabBar {...props} work={work} />}
      screenOptions={{
        headerStyle: { backgroundColor: hex['ui-topbar'] },
        headerTintColor: hex['ui-ink'],
        headerTitleStyle: { fontFamily: 'Inter_600SemiBold', fontSize: 17 },
        headerTitleAlign: 'left',
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: hex['ui-surface-sunken'] },
      }}
    >
      {/* Trang web tự có tiêu đề (h1) — thanh tiêu đề của app ở đây chỉ lặp lại tên trang. */}
      <Tabs.Screen name="web" options={{ headerShown: false }} />
      <Tabs.Screen name="pick" options={{ title: TITLES.pick }} />
      <Tabs.Screen name="stock" options={{ title: TITLES.stock }} />
      <Tabs.Screen name="notifications" options={{ title: TITLES.notifications }} />
      <Tabs.Screen name="menu" options={{ title: TITLES.menu }} />
    </Tabs>
  );
}
