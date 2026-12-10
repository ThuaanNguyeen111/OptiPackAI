import { router } from 'expo-router';
import { create } from 'zustand';

/**
 * Trạng thái của WebView dùng chung (tab `web`): web chỉ nạp MỘT lần, đổi trang bằng điều hướng trong web
 * nên chuyển tab không phải tải lại. `request` đổi mỗi lần app muốn mở một trang (kể cả trang đang mở).
 */
type WebState = {
  /** Trang web đang hiện (web báo qua `optipack:route`). */
  path: string | null;
  /** Tên trang (web báo qua `optipack:title`) — hiện ở thanh tiêu đề của app. */
  title: string | null;
  request: { path: string; n: number } | null;
};

export const webStore = create<WebState>(() => ({ path: null, title: null, request: null }));
export const useWeb = webStore;

let seq = 0;

/** Đặt trang web cần mở (chưa chuyển sang tab web). */
export function requestWeb(path: string): void {
  seq += 1;
  webStore.setState({ request: { path, n: seq } });
}

/** Mở một trang web `/app/...` trong tab web. */
export function openWeb(path: string): void {
  requestWeb(path);
  router.navigate('/web');
}

/** Đoạn JS đổi trang trong web (React Router nghe `popstate`), không nạp lại trang. */
export function navigateScript(path: string): string {
  return `window.history.pushState(null, '', ${JSON.stringify(path)});window.dispatchEvent(new PopStateEvent('popstate'));true;`;
}
