import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { api, useAuth } from '@/features/auth/auth-store';
import { embedUrl, parseBridgeMessage, tokenReplyScript } from '@/features/web/web-bridge';
import { openDocument } from '@/features/web/web-documents';
import { env } from '@/lib/env';
import { useTheme } from '@/theme/theme';
import { webThemeScript } from '@/theme/theme-preference';

/**
 * Một trang `/embed/...` của web (cảnh 3D, hướng dẫn từng bước) nằm trong màn của app. Khác `WebPage`
 * (WebView chung của tab web): trang nhúng không gửi `optipack:route`, nên ở đây không chờ tin «sẵn sàng»;
 * chỉ trả token mới khi trang xin và mở PDF khi trang nhờ.
 */
export function EmbedView({ path }: { path: string }): React.JSX.Element {
  const { hex, mode } = useTheme();
  const role = useAuth((s) => s.user?.role ?? null);
  const ref = useRef<WebView<object>>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (role === null) return;
    let active = true;
    void api.accessTokenFor(null).then((token) => {
      if (!active) return;
      if (token) setUrl(embedUrl(env.webBaseUrl, path, token, role, env.apiBaseUrl));
      else setFailed('Không lấy được phiên đăng nhập. Kiểm tra mạng rồi thử lại.');
    });
    return () => { active = false; };
  }, [path, role, attempt]);

  async function onMessage(event: WebViewMessageEvent) {
    const msg = parseBridgeMessage(event.nativeEvent.data);
    if (msg?.type === 'optipack:token-request') ref.current?.injectJavaScript(tokenReplyScript(await api.accessTokenFor(msg.stale)));
    else if (msg?.type === 'optipack:document') await openDocument(msg.path).catch(() => undefined);
  }

  if (failed) {
    return (
      <View className="flex-1 gap-3 p-4">
        <Alert tone="danger">{failed}</Alert>
        <Button variant="secondary" onPress={() => { setFailed(''); setUrl(null); setAttempt((n) => n + 1); }}>Thử lại</Button>
      </View>
    );
  }
  if (!url) return <View className="flex-1 items-center justify-center"><ActivityIndicator color={hex['ui-primary']} /></View>;
  return (
    <WebView
      ref={ref}
      source={{ uri: url }}
      style={{ flex: 1, backgroundColor: hex['ui-surface-sunken'] }}
      injectedJavaScript={webThemeScript(mode)}
      onMessage={(event) => void onMessage(event)}
      onError={() => setFailed('Không mở được trang. Kiểm tra mạng rồi thử lại.')}
      startInLoadingState
      renderLoading={() => <View className="absolute inset-0 items-center justify-center"><ActivityIndicator color={hex['ui-primary']} /></View>}
      javaScriptEnabled
      domStorageEnabled
      setSupportMultipleWindows={false}
    />
  );
}
