import { View } from 'react-native';
import { Stack } from 'expo-router';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/features/auth/auth-store';
import { ChangePasswordScreen } from '@/features/auth/ChangePasswordScreen';
import { AppNavBar, useNavBarHidden } from '@/features/home/AppNavBar';
import { useTheme } from '@/theme/theme';
import { usePushNotifications } from '@/features/notifications/use-push-notifications';

/** Đã đăng nhập. Tài khoản dùng mật khẩu tạm phải đổi trước — BE chặn mọi API khác (AOFP-335). */
export default function AppLayout(): React.JSX.Element {
  const { hex } = useTheme();
  const mustChangePassword = useAuth((s) => s.mustChangePassword);
  usePushNotifications();
  const insets = useSafeAreaInsets();
  const navHidden = useNavBarHidden();
  if (mustChangePassword) return <ChangePasswordScreen forced />;
  return (
    <View style={{ flex: 1, backgroundColor: hex['ui-surface-sunken'] }}>
      {/* Thanh dưới đã chừa mép dưới máy: màn phía trên không cộng thêm lần nữa. */}
      <SafeAreaInsetsContext.Provider value={navHidden ? insets : { ...insets, bottom: 0 }}>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: hex['ui-topbar'] },
            headerTintColor: hex['ui-ink'],
            headerTitleStyle: { fontFamily: 'BeVietnamPro_700Bold' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: hex['ui-surface-sunken'] },
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="profile" options={{ title: 'Tài khoản' }} />
          <Stack.Screen name="notifications" options={{ title: 'Thông báo' }} />
          <Stack.Screen name="pick-group/[groupId]" options={{ title: 'Lượt lấy hàng' }} />
          <Stack.Screen name="stock-overview" options={{ title: 'Kho' }} />
          <Stack.Screen name="stock-bin" options={{ title: 'Chi tiết ô kệ' }} />
          <Stack.Screen name="shipment/[id]" options={{ title: 'Vận đơn' }} />
          <Stack.Screen name="shipment-new/[groupId]" options={{ title: 'Tạo vận đơn' }} />
          <Stack.Screen name="pickup-schedule" options={{ title: 'Lịch bàn giao' }} />
          <Stack.Screen name="return/[id]" options={{ title: 'Phiếu trả hàng' }} />
          <Stack.Screen name="return-inspect/[id]" options={{ title: 'Kiểm hàng hoàn' }} />
          <Stack.Screen name="order/[id]" options={{ title: 'Đơn hàng' }} />
          <Stack.Screen name="order-group/[id]" options={{ title: 'Nhóm đơn' }} />
          <Stack.Screen name="packing-group/[id]" options={{ title: 'Đóng gói' }} />
          <Stack.Screen name="packing-view/[id]" options={{ title: 'Xem kiện' }} />
          <Stack.Screen name="packing-reconfigure/[id]" options={{ title: 'Cấu hình lại kế hoạch' }} />
          <Stack.Screen name="packing-proposal/[id]" options={{ title: 'Đề xuất sửa bước' }} />
          <Stack.Screen name="packing-procedure" options={{ title: 'Quy trình đóng gói' }} />
          <Stack.Screen name="packing-review" options={{ title: 'Duyệt đề xuất đóng gói' }} />
          <Stack.Screen name="change-password" options={{ title: 'Đổi mật khẩu' }} />
        </Stack>
      </SafeAreaInsetsContext.Provider>
      {navHidden ? null : <AppNavBar />}
    </View>
  );
}
