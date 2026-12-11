import '../../global.css';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { authStore, useAuth } from '@/features/auth/auth-store';
import { ThemeProvider, useTheme } from '@/theme/theme';
import { restoreThemePreference } from '@/theme/theme-preference';

export default function RootLayout(): React.JSX.Element | null {
  const [loaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  useEffect(() => {
    void authStore.getState().restore();
    void restoreThemePreference();
  }, []);
  if (!loaded) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Screens />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/** Chưa đăng nhập chỉ vào được màn đăng nhập / quên mật khẩu; đăng nhập rồi chỉ vào được (app). */
function Screens(): React.JSX.Element {
  const { mode, hex } = useTheme();
  const status = useAuth((s) => s.status);
  if (status === 'loading') {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator color={hex['ui-primary']} />
      </View>
    );
  }
  const signedIn = status === 'signedIn';
  return (
    <>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: hex['ui-surface-sunken'] } }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" />
          <Stack.Screen name="forgot-password" />
        </Stack.Protected>
        {/* AOFP-545 — mã nối là chìa khoá (như trang web /quet-ma), không cần đăng nhập. */}
        <Stack.Screen name="quet-ma/[token]" />
      </Stack>
    </>
  );
}
