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
  /** Trang sắp mở camera của máy (ô chọn file `capture`): WebView không tự xin quyền camera nên app xin hộ. */
  | { type: 'optipack:camera' }
  /** Trang web nhờ camera gốc của app quét mã vạch / QR (vd. shipper giả lập quét nhãn vận đơn). */
  | { type: 'optipack:scan'; title: string };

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
    case 'optipack:camera':
      return { type: msg.type };
    case 'optipack:scan':
      return { type: msg.type, title: typeof msg.title === 'string' && msg.title.trim() ? msg.title.slice(0, 80) : 'Quét mã' };
    case 'optipack:route':
      return typeof msg.path === 'string' && msg.path.startsWith('/') ? { type: msg.type, path: msg.path } : null;
    default:
      return null;
  }
}

/** Đoạn JS tiêm vào trang để trả token mới cho `requestEmbedToken` (null = phiên đã hết). */
export function tokenReplyScript(token: string | null): string {
  return `window.dispatchEvent(new CustomEvent('optipack:token', { detail: ${JSON.stringify(token)} }));true;`;
}

/** Đoạn JS tiêm vào trang để trả mã vừa quét cho `requestAppScan` (null = đóng không quét). */
export function scanReplyScript(code: string | null): string {
  return `window.dispatchEvent(new CustomEvent('optipack:scan', { detail: ${JSON.stringify(code)} }));true;`;
}
