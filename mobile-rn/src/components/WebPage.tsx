import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { api, authStore, useAuth } from '@/features/auth/auth-store';
import { embedUrl, parseBridgeMessage, tokenReplyScript } from '@/features/web/web-bridge';
import { openDocument } from '@/features/web/web-documents';
import { env } from '@/lib/env';
import { useTheme } from '@/theme/theme';

/**
 * Một trang của web nội bộ (`/app/...`) mở trong WebView, đăng nhập sẵn bằng phiên của app.
 * Nghiệp vụ và giao diện là của web nên luôn khớp web; app lo phần web không làm được trong WebView:
 * cấp token mới, mở PDF, đăng xuất, mở link ngoài, nút Back của Android.
 */
export function WebPage({ path }: { path: string }): React.JSX.Element {
  const { hex } = useTheme();
  const role = useAuth((s) => s.user?.role ?? null);
  // Khai báo kiểu của react-native-webview mặc định P = undefined → props thành never: truyền P = object.
  const ref = useRef<WebView<object>>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canGoBack = useRef(false);

  const [attempt, setAttempt] = useState(0);

  // Mở trang bằng token hiện tại của app (fragment không gửi lên máy chủ).
  useEffect(() => {
    if (role === null) return;
    let active = true;
    void api.accessTokenFor(null).then((token) => {
      if (!active) return;
      if (token) setUrl(embedUrl(env.webBaseUrl, path, token, role, env.apiBaseUrl));
      else setFailed('Không lấy được phiên đăng nhập. Kiểm tra mạng rồi thử lại.');
    });
    return () => {
      active = false;
    };
  }, [path, role, attempt]);

  const retry = (): void => {
    setFailed(null);
    setAttempt((n) => n + 1);
  };

  // Nút Back của Android: lùi trang trong web trước, hết trang mới để app xử lý.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!canGoBack.current) return false;
        ref.current?.goBack();
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  const onMessage = useCallback(async (event: WebViewMessageEvent) => {
    const msg = parseBridgeMessage(event.nativeEvent.data);
    if (!msg) return;
    if (msg.type === 'optipack:token-request') {
      const token = await api.accessTokenFor(msg.stale);
      ref.current?.injectJavaScript(tokenReplyScript(token));
    } else if (msg.type === 'optipack:document') {
      setNotice(null);
      try {
        await openDocument(msg.path);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'Không mở được tài liệu.');
      }
    } else {
      await authStore.getState().logout();
    }
  }, []);

  if (failed) {
    return (
      <View className="flex-1 gap-3 p-4">
        <Alert tone="danger">{failed}</Alert>
        <Button variant="secondary" onPress={retry}>Thử lại</Button>
      </View>
    );
  }
  if (!url) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator color={hex['ui-primary']} />
      </View>
    );
  }
  return (
    <View className="flex-1 bg-surface-sunken">
      {notice ? <Alert tone="warning" className="m-2">{notice}</Alert> : null}
      <WebView<object>
        key={attempt}
        ref={ref}
        source={{ uri: url }}
        style={{ flex: 1, backgroundColor: 'transparent' }}
        // Phiên web nằm trong localStorage của WebView: giữ giữa các lần mở tab.
        domStorageEnabled
        javaScriptEnabled
        // Ảnh bằng chứng (niêm phong, sự cố…): ô chọn ảnh của web mở camera / thư viện ảnh.
        allowFileAccess
        mediaCapturePermissionGrantType="grant"
        startInLoadingState
        renderLoading={() => (
          <View className="absolute inset-0 items-center justify-center">
            <ActivityIndicator color={hex['ui-primary']} />
          </View>
        )}
        onNavigationStateChange={(nav) => {
          canGoBack.current = nav.canGoBack;
        }}
        // Link mở tab mới (nhãn GHN, nhãn sàn…): mở bằng trình duyệt của điện thoại.
        onOpenWindow={({ nativeEvent }) => {
          if (/^https?:\/\//.test(nativeEvent.targetUrl)) void Linking.openURL(nativeEvent.targetUrl);
        }}
        onMessage={(event) => void onMessage(event)}
        onError={({ nativeEvent }) => setFailed(`Không mở được trang (${nativeEvent.description}).`)}
      />
    </View>
  );
}
