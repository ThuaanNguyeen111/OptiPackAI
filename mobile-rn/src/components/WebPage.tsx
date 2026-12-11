import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { ScanCamera } from '@/components/ScanCamera';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { api, authStore, useAuth } from '@/features/auth/auth-store';
import { embedUrl, parseBridgeMessage, scanReplyScript, tokenReplyScript } from '@/features/web/web-bridge';
import { openDocument } from '@/features/web/web-documents';
import { navigateScript, useWeb, webStore } from '@/features/web/web-store';
import { env } from '@/lib/env';
import { useTheme } from '@/theme/theme';
import { webThemeScript } from '@/theme/theme-preference';

/**
 * WebView DUY NHẤT của app (tab `web`), đăng nhập sẵn bằng phiên của app. Web nạp một lần; mở trang khác
 * (tab, Menu, thông báo) là đổi trang trong web — không tải lại. Nghiệp vụ và giao diện là của web nên
 * luôn khớp web; app lo phần WebView không làm được: cấp token mới, mở PDF, đăng xuất, link ngoài, nút Back.
 */
export function WebPage(): React.JSX.Element {
  const { hex, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const [, requestCamera] = useCameraPermissions();
  const role = useAuth((s) => s.user?.role ?? null);
  const request = useWeb((s) => s.request);
  // Khai báo kiểu của react-native-webview mặc định P = undefined → props thành never: truyền P = object.
  const ref = useRef<WebView<object>>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Web nhờ quét mã: tiêu đề màn quét; null = đang không quét.
  const [scanTitle, setScanTitle] = useState<string | null>(null);
  const ready = useRef(false);
  const canGoBack = useRef(false);

  // Nạp web một lần (và mỗi lần Thử lại) ở trang đang được yêu cầu, bằng token hiện tại của app.
  useEffect(() => {
    if (role === null) return;
    let active = true;
    ready.current = false;
    // Trang cũ (của lần nạp trước hoặc tài khoản trước) không còn đúng.
    webStore.setState({ path: null });
    void api.accessTokenFor(null).then((token) => {
      if (!active) return;
      const path = webStore.getState().request?.path ?? '/app';
      if (token) setUrl(embedUrl(env.webBaseUrl, path, token, role, env.apiBaseUrl));
      else setFailed('Không lấy được phiên đăng nhập. Kiểm tra mạng rồi thử lại.');
    });
    return () => {
      active = false;
    };
  }, [role, attempt]);

  // AOFP-548 — đổi sáng/tối trong Menu: trang web đang mở đổi theo ngay, không tải lại.
  useEffect(() => {
    ref.current?.injectJavaScript(webThemeScript(mode));
  }, [mode]);

  // Mở trang khác khi web đã chạy: đổi trang ngay trong web.
  useEffect(() => {
    if (request && ready.current) ref.current?.injectJavaScript(navigateScript(request.path));
  }, [request]);

  const retry = (): void => {
    setFailed(null);
    setUrl(null);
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
    switch (msg.type) {
      case 'optipack:route': {
        // Trang đầu tiên đã dựng xong: từ giờ đổi trang bằng điều hướng trong web. Có yêu cầu mở trang
        // khác trong lúc web còn nạp thì mở ngay.
        const first = !ready.current;
        ready.current = true;
        webStore.setState({ path: msg.path });
        const wanted = webStore.getState().request?.path;
        if (first && wanted && wanted !== msg.path) ref.current?.injectJavaScript(navigateScript(wanted));
        break;
      }
      case 'optipack:token-request': {
        const token = await api.accessTokenFor(msg.stale);
        ref.current?.injectJavaScript(tokenReplyScript(token));
        break;
      }
      case 'optipack:document':
        setNotice(null);
        try {
          await openDocument(msg.path);
        } catch (error) {
          setNotice(error instanceof Error ? error.message : 'Không mở được tài liệu.');
        }
        break;
      case 'optipack:logout':
        await authStore.getState().logout();
        break;
      case 'optipack:camera':
        // Đã có quyền thì trả về ngay, không hiện hộp hỏi.
        await requestCamera();
        break;
      case 'optipack:scan':
        setScanTitle(msg.title);
        break;
    }
  }, [requestCamera]);

  const replyScan = (code: string | null): void => {
    setScanTitle(null);
    ref.current?.injectJavaScript(scanReplyScript(code));
  };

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
    // Không có thanh tiêu đề của app: chừa chỗ thanh trạng thái, cùng màu thanh trên của web.
    <View className="flex-1 bg-surface-sunken" style={{ paddingTop: insets.top, backgroundColor: hex['ui-topbar'] }}>
      {notice ? <Alert tone="warning" className="m-2">{notice}</Alert> : null}
      <WebView<object>
        key={attempt}
        ref={ref}
        source={{ uri: url }}
        // Web đọc giao diện từ localStorage lúc nạp: ghi trước để trang mở ra đúng màu của app.
        injectedJavaScriptBeforeContentLoaded={webThemeScript(mode)}
        style={{ flex: 1, backgroundColor: hex['ui-surface-sunken'] }}
        // Phiên web nằm trong localStorage của WebView.
        domStorageEnabled
        javaScriptEnabled
        // Ảnh bằng chứng (niêm phong, sự cố…): ô chọn ảnh của web mở camera / thư viện ảnh.
        allowFileAccess
        mediaCapturePermissionGrantType="grant"
        // Không phóng to trang bằng hai ngón (trang web đã dàn theo bề rộng điện thoại).
        setBuiltInZoomControls={false}
        overScrollMode="never"
        startInLoadingState
        renderLoading={() => (
          <View className="absolute inset-0 items-center justify-center bg-surface-sunken">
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
      {scanTitle !== null ? (
        <ScanCamera title={scanTitle} onClose={() => replyScan(null)} onScan={(code) => replyScan(code)} />
      ) : null}
    </View>
  );
}
