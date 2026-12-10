import type { UserRole } from '@/features/auth/auth-models';

/**
 * Cầu nối với trang web mở trong WebView (fe/src/lib/embed-session.ts).
 * App đưa phiên qua fragment `#embed=1&t=<access>&r=<role>&a=<API>` (fragment không gửi lên máy chủ);
 * trang web gửi lại các việc cần app làm qua `window.ReactNativeWebView.postMessage`.
 */
export function embedUrl(webBase: string, path: string, token: string, role: UserRole, apiBase: string): string {
  const fragment = new URLSearchParams({ embed: '1', t: token, r: String(role), a: apiBase }).toString();
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${webBase.replace(/\/+$/, '')}${clean}#${fragment}`;
}

export type BridgeMessage =
  | { type: 'optipack:token-request'; stale: string | null }
  | { type: 'optipack:document'; path: string }
  | { type: 'optipack:logout' }
  | { type: 'optipack:route'; path: string }
  | { type: 'optipack:title'; title: string };

/** Tin nhắn từ trang web; không đúng khuôn thì bỏ qua (null). */
export function parseBridgeMessage(raw: string): BridgeMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const msg = data as Record<string, unknown>;
  switch (msg.type) {
    case 'optipack:token-request':
      return { type: msg.type, stale: typeof msg.stale === 'string' ? msg.stale : null };
    case 'optipack:document':
      // Chỉ đường dẫn API tương đối (vd. /documents/...): không cho trang web bắt app tải địa chỉ lạ kèm token.
      return typeof msg.path === 'string' && /^\/[^/]/.test(msg.path) ? { type: msg.type, path: msg.path } : null;
    case 'optipack:logout':
      return { type: msg.type };
    case 'optipack:route':
      return typeof msg.path === 'string' && msg.path.startsWith('/') ? { type: msg.type, path: msg.path } : null;
    case 'optipack:title':
      return typeof msg.title === 'string' && msg.title.trim() ? { type: msg.type, title: msg.title.trim().slice(0, 80) } : null;
    default:
      return null;
  }
}

/** Đoạn JS tiêm vào trang để trả token mới cho `requestEmbedToken` (null = phiên đã hết). */
export function tokenReplyScript(token: string | null): string {
  return `window.dispatchEvent(new CustomEvent('optipack:token', { detail: ${JSON.stringify(token)} }));true;`;
}
