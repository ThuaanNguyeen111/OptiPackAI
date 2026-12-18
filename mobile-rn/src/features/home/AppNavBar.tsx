import { useEffect } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Boxes,
  ClipboardList,
  LayoutDashboard,
  ListChecks,
  Menu,
  Package,
  PackageX,
  ScanLine,
  Truck,
  Undo2,
  type LucideIcon,
} from 'lucide-react-native';
import { create } from 'zustand';
import { Text } from '@/components/ui/Text';
import { authStore, useAuth } from '@/features/auth/auth-store';
import { defaultFeaturesFor } from '@/features/auth/role-permissions';
import { refreshUnread, useUnread } from '@/features/notifications/unread-store';
import { openWeb, useWeb } from '@/features/web/web-store';
import { cn } from '@/lib/cn';
import { UpdateBar } from '@/features/update/UpdateBar';
import { useTheme } from '@/theme/theme';
import { activeNavKey, workTabsFor, type WorkKey } from './tabs';

const WORK_ICONS: Record<WorkKey, LucideIcon> = {
  overview: LayoutDashboard,
  pick: ListChecks,
  stock: ScanLine,
  packing: Boxes,
  shipping: Truck,
  returns: PackageX,
  orders: Package,
  groups: ClipboardList,
  inbound: Undo2,
};

/** Thông báo chưa đọc: hỏi lại mỗi phút và mỗi lần mở lại app. */
const UNREAD_POLL_MS = 60_000;

/** Số màn đang xin ẩn thanh dưới (camera quét toàn màn hình). */
const navBarStore = create<{ hiders: number }>(() => ({ hiders: 0 }));

export const useNavBarHidden = (): boolean => navBarStore((s) => s.hiders > 0);

/** Màn camera gọi khi đang hiện: camera chiếm trọn màn, thanh dưới quay lại khi màn đóng. */
export function useHideNavBar(): void {
  useEffect(() => {
    navBarStore.setState((s) => ({ hiders: s.hiders + 1 }));
    return () => navBarStore.setState((s) => ({ hiders: s.hiders - 1 }));
  }, []);
}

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
  const color = active ? hex['ui-sidebar-selected-ink'] : hex['ui-sidebar-item'];
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={badge > 0 ? `${label}, ${String(badge)} chưa đọc` : label}
      onPress={onPress}
      className="flex-1 items-center justify-center gap-1 py-2 active:opacity-70"
    >
      {/* key: Android giữ nền vuông khi lớp nền được thêm vào View có sẵn. */}
      <View key={String(active)} className={cn('h-8 w-14 items-center justify-center rounded-full', active && 'bg-sidebar-selected')}>
        <Icon size={22} color={color} />
        {badge > 0 ? (
          <View className="absolute -top-0.5 right-2 min-w-[18px] items-center rounded-full bg-danger px-1">
            <Text className="text-[11px] font-semibold leading-[18px] text-on-danger">{badge > 99 ? '99+' : String(badge)}</Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} className={cn('text-xs', active ? 'font-semibold text-sidebar-ink' : 'font-medium text-sidebar-item')}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Thanh dưới của mọi màn trong app: ≤4 tab việc + Menu. Nằm ngoài khung tab nên màn chi tiết
 * (đơn, nhóm đơn, vận đơn…) vẫn có thanh; tab của màn chi tiết sáng theo khu nó thuộc về.
 * Nền xanh đậm như menu bên của web (fe/src/components/layout/Sidebar.tsx), viền trên chỉ một nét mảnh:
 * dải carton 4dp cũ chồng lên viền chân màn nên trông như hai thanh. Nền tô tới mép máy (vùng vạch vuốt),
 * Android không phủ lớp tối lên vùng đó nữa (plugins/with-nav-bar-no-scrim.js).
 */
export function AppNavBar(): React.JSX.Element | null {
  const { hex } = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const user = useAuth((s) => s.user);
  const features = useAuth((s) => s.features);
  const unread = useUnread((s) => s.count);
  const webPath = useWeb((s) => s.path);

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

  if (!user) return null;
  const work = workTabsFor(user.role, features ?? defaultFeaturesFor(user.role));
  const active = activeNavKey(pathname, work, webPath);

  return (
    <View>
      <UpdateBar />
      <View
        accessibilityRole="tablist"
        className="flex-row bg-sidebar"
        style={{ paddingBottom: Math.max(insets.bottom, 6), borderTopWidth: 1, borderTopColor: hex['ui-sidebar-line'] }}
      >
        {work.map((tab) => (
          <TabButton
            key={tab.key}
            label={tab.label}
            Icon={WORK_ICONS[tab.key]}
            active={active === tab.key}
            onPress={() => (tab.kind === 'web' ? openWeb(tab.path) : router.navigate(`/${tab.route}`))}
          />
        ))}
        <TabButton label="Menu" Icon={Menu} badge={unread} active={active === 'menu'} onPress={() => router.navigate('/menu')} />
      </View>
    </View>
  );
}
