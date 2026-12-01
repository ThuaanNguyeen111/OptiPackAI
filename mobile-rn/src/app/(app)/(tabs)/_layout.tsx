import { useEffect } from 'react';
import { Pressable } from 'react-native';
import { Tabs, router } from 'expo-router';
import {
  Bell,
  ClipboardCheck,
  History,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  Package,
  Truck,
  Undo2,
  UserRound,
  Warehouse,
  type LucideIcon,
} from 'lucide-react-native';
import { authStore, useAuth } from '@/features/auth/auth-store';
import { defaultFeaturesFor } from '@/features/auth/role-permissions';
import { TABS, tabsFor, type TabKey } from '@/features/home/tabs';
import { useTheme } from '@/theme/theme';

const ICONS: Record<TabKey, LucideIcon> = {
  overview: LayoutDashboard,
  pick: ListChecks,
  stock: Warehouse,
  'warehouse-returns': Undo2,
  packing: Package,
  shipping: Truck,
  'returns-approval': ClipboardCheck,
  history: History,
  more: LayoutGrid,
  notifications: Bell,
};

const ALL_KEYS = Object.keys(TABS) as TabKey[];

/** Thanh tab dưới theo vai trò + trang Admin bật. Tab không được phép vẫn khai báo nhưng ẩn (`href: null`). */
export default function TabsLayout(): React.JSX.Element | null {
  const { hex } = useTheme();
  const user = useAuth((s) => s.user);
  const features = useAuth((s) => s.features);

  useEffect(() => {
    void authStore.getState().loadFeatures();
  }, [user?.id]);

  if (!user) return null;
  const visible = tabsFor(user.role, features ?? defaultFeaturesFor(user.role));
  const ordered = [...visible, ...ALL_KEYS.filter((k) => !visible.includes(k))];

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: hex['ui-topbar'] },
        headerTintColor: hex['ui-ink'],
        headerTitleStyle: { fontFamily: 'Inter_600SemiBold' },
        headerShadowVisible: false,
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tài khoản"
            hitSlop={8}
            onPress={() => router.push('/profile')}
            className="mr-3 size-10 items-center justify-center rounded-full active:bg-surface-alt"
          >
            <UserRound size={22} color={hex['ui-ink-muted']} />
          </Pressable>
        ),
        tabBarActiveTintColor: hex['ui-primary'],
        tabBarInactiveTintColor: hex['ui-ink-subtle'],
        tabBarStyle: { backgroundColor: hex['ui-surface'], borderTopColor: hex['ui-line'], height: 64, paddingTop: 6 },
        tabBarLabelStyle: { fontFamily: 'Inter_500Medium', fontSize: 12 },
        sceneStyle: { backgroundColor: hex['ui-surface-sunken'] },
      }}
    >
      {ordered.map((key) => {
        const Icon = ICONS[key];
        return (
          <Tabs.Screen
            key={key}
            name={key}
            options={{
              title: TABS[key].label,
              href: visible.includes(key) ? undefined : null,
              tabBarIcon: ({ color, size }) => <Icon color={color} size={size} />,
            }}
          />
        );
      })}
    </Tabs>
  );
}
