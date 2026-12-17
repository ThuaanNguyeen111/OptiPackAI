import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Boxes,
  ChevronRight,
  ClipboardList,
  Clock,
  Database,
  FileText,
  LayoutDashboard,
  ListChecks,
  Package,
  PackageOpen,
  PackageX,
  RefreshCw,
  ScanLine,
  Shield,
  SlidersHorizontal,
  Store,
  Truck,
  Undo2,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react-native';
import { Text } from '@/components/ui/Text';
import { ROLE_LABELS } from '@/features/auth/auth-models';
import { useAuth } from '@/features/auth/auth-store';
import { defaultFeaturesFor } from '@/features/auth/role-permissions';
import { menuFor, type MenuItem } from '@/features/home/tabs';
import { useUnread } from '@/features/notifications/unread-store';
import { openWeb } from '@/features/web/web-store';
import { warehouseReturns, warehouseReturnsOwner } from '@/features/warehouse-returns/warehouse-returns-repository';
import { useTheme } from '@/theme/theme';
import { setThemePreference, themePreference, type ThemePreference } from '@/theme/theme-preference';
import { Segmented } from '@/components/ui/Segmented';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Theo máy' },
  { value: 'light', label: 'Sáng' },
  { value: 'dark', label: 'Tối' },
];

/** Icon theo trang — cùng icon với menu bên của web (fe/src/lib/nav-config.ts). */
const ICONS: Record<string, LucideIcon> = {
  '/app': LayoutDashboard,
  '/app/analytics': BarChart3,
  '/app/orders': Package,
  '/app/admin/orders': Package,
  '/app/order-groups': ClipboardList,
  '/app/admin/incidents': AlertTriangle,
  '/returns': PackageX,
  '/app/order-sync': RefreshCw,
  '/app/admin/order-sync': RefreshCw,
  '/app/packaging-rules': SlidersHorizontal,
  '/app/staff': Users,
  '/app/admin': Users,
  '/app/admin/roles': Shield,
  '/app/admin/marketplace': Store,
  '/app/admin/warehouse': Warehouse,
  '/pick': ListChecks,
  '/stock': ScanLine,
  '/warehouse-returns': Undo2,
  '/app/packing': Boxes,
  '/shipping': Truck,
  '/shipper': ScanLine,
  '/app/inventory': Database,
  '/app/packaging-materials': PackageOpen,
  '/app/admin/packaging-materials': PackageOpen,
  '/app/history': Clock,
  '/app/admin/history': Clock,
};

const target = (item: MenuItem): string => ('path' in item ? item.path : item.route);

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '')).toUpperCase() || '?';
}

/** Menu: mọi trang tài khoản được mở (như menu bên của web), trang web mở trong tab web chung. */
export function MenuScreen(): React.JSX.Element | null {
  const { hex } = useTheme();
  const user = useAuth((s) => s.user);
  const features = useAuth((s) => s.features);
  const unread = useUnread((s) => s.count);
  const preference = themePreference((s) => s.preference);
  const receiver = useAuth(warehouseReturnsOwner);
  // Số việc chờ ở Hàng hoàn về kho: hỏi lại mỗi lần mở Menu; lỗi mạng thì không hiện số.
  const [returnsWaiting, setReturnsWaiting] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!receiver) return;
    let active = true;
    warehouseReturns.pendingCount().then((count) => { if (active) setReturnsWaiting(count); }, () => undefined);
    return () => { active = false; };
  }, [receiver]));
  if (!user) return null;
  const groups = menuFor(user.role, features ?? defaultFeaturesFor(user.role));

  const open = (item: MenuItem): void => {
    if ('path' in item) openWeb(item.path);
    else router.navigate(item.route);
  };

  return (
    <ScrollView contentContainerClassName="gap-5 px-4 pb-8 pt-4">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tài khoản ${user.name}`}
        onPress={() => router.push('/profile')}
        className="flex-row items-center gap-3 rounded-lg border-[1.5px] border-frame bg-surface p-3 active:bg-surface-alt"
      >
        <View className="size-12 items-center justify-center rounded-full bg-primary-soft">
          <Text className="font-semibold text-lg text-primary">{initials(user.name)}</Text>
        </View>
        <View className="min-w-0 flex-1">
          <Text className="font-semibold" numberOfLines={1}>{user.name}</Text>
          <Text className="text-sm text-ink-muted" numberOfLines={1}>
            {ROLE_LABELS[user.role]} · {user.email}
          </Text>
        </View>
        <ChevronRight size={20} color={hex['ui-ink-subtle']} />
      </Pressable>

      {/* Thông báo: đầu Menu, ngay dưới tài khoản — số chưa đọc cũng hiện trên tab Menu. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread > 0 ? `Thông báo, ${String(unread)} chưa đọc` : 'Thông báo'}
        onPress={() => router.push('/notifications')}
        className="min-h-14 flex-row items-center gap-3 rounded-lg border-[1.5px] border-frame bg-surface px-3 active:bg-surface-alt"
      >
        <Bell size={20} color={unread > 0 ? hex['ui-primary'] : hex['ui-ink-muted']} />
        <Text className={unread > 0 ? 'flex-1 font-semibold' : 'flex-1'}>Thông báo</Text>
        {unread > 0 ? (
          <View className="min-w-6 items-center rounded-full bg-danger px-2">
            <Text className="text-xs font-semibold leading-6 text-on-danger">{unread > 99 ? '99+' : String(unread)}</Text>
          </View>
        ) : (
          <Text className="text-sm text-ink-subtle">Đã đọc hết</Text>
        )}
        <ChevronRight size={18} color={hex['ui-ink-subtle']} />
      </Pressable>

      {groups.map((group, gi) => (
        <View key={group.title ?? `g${String(gi)}`} className="gap-1.5">
          {group.title ? (
            <Text className="px-1 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{group.title}</Text>
          ) : null}
          <View className="overflow-hidden rounded-lg border-[1.5px] border-frame bg-surface">
            {group.items.map((item, i) => {
              const Icon = ICONS[target(item)] ?? FileText;
              return (
                <Pressable
                  key={target(item)}
                  accessibilityRole="button"
                  onPress={() => open(item)}
                  className={`min-h-14 flex-row items-center gap-3 px-3 active:bg-surface-alt ${i > 0 ? 'border-t border-line' : ''}`}
                >
                  <Icon size={20} color={hex['ui-ink-muted']} />
                  <Text className="flex-1">{item.label}</Text>
                  {target(item) === '/warehouse-returns' && returnsWaiting > 0 ? (
                    <View accessibilityLabel={`${String(returnsWaiting)} việc chờ`} className="min-w-6 items-center rounded-full bg-primary px-2">
                      <Text className="text-xs font-semibold leading-6 text-on-primary">{returnsWaiting > 99 ? '99+' : String(returnsWaiting)}</Text>
                    </View>
                  ) : null}
                  <ChevronRight size={18} color={hex['ui-ink-subtle']} />
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}

      {/* AOFP-548 — đổi sáng/tối ngay trong app; tab web đổi theo. */}
      <View className="gap-1.5">
        <Text className="px-1 text-xs font-semibold uppercase tracking-wide text-ink-subtle">Giao diện</Text>
        <Segmented value={preference} options={THEME_OPTIONS} onChange={setThemePreference} />
      </View>
    </ScrollView>
  );
}
