import { useLocalSearchParams } from 'expo-router';
import { WebPage } from '@/components/WebPage';

/** Mở một trang web bất kỳ (`/web?path=/app/...`), vd. khi chạm vào thông báo. */
export default function WebRoute(): React.JSX.Element {
  const { path } = useLocalSearchParams<{ path?: string }>();
  // Chỉ trang nội bộ /app/*: không để tham số lạ mở địa chỉ khác kèm phiên đăng nhập.
  const safe = typeof path === 'string' && /^\/app(\/|\?|$)/.test(path) ? path : '/app';
  return <WebPage key={safe} path={safe} />;
}
