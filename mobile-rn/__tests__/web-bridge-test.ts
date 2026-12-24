import { UserRole } from '@/features/auth/auth-models';
import { resolveNotificationPath } from '@/features/notifications/notification-nav';
import { mapNotification } from '@/features/notifications/notifications-repository';
import { embedUrl, parseBridgeMessage, scanReplyScript, tokenReplyScript } from '@/features/web/web-bridge';
import { navigateScript } from '@/features/web/web-store';
import { ApiClient } from '@/lib/api/api-client';
import { createMemoryTokenStore } from '@/lib/storage/token-store';

describe('cầu nối trang web trong WebView', () => {
  it('địa chỉ trang: phiên đi trong fragment (không gửi lên máy chủ), giữ query của trang', () => {
    const url = embedUrl('https://optipack.io.vn/', '/app/warehouse?tab=returns', 'tok', UserRole.WAREHOUSE_STAFF, 'https://api.optipack.io.vn');
    const [base, fragment] = url.split('#');
    expect(base).toBe('https://optipack.io.vn/app/warehouse?tab=returns');
    const params = new URLSearchParams(fragment);
    expect(params.get('embed')).toBe('1');
    expect(params.get('t')).toBe('tok');
    expect(params.get('r')).toBe(String(UserRole.WAREHOUSE_STAFF));
    expect(params.get('a')).toBe('https://api.optipack.io.vn');
  });

  it('chỉ nhận tin nhắn đúng khuôn; tài liệu phải là đường dẫn API tương đối', () => {
    expect(parseBridgeMessage('{"type":"optipack:token-request","stale":"x"}')).toEqual({ type: 'optipack:token-request', stale: 'x' });
    expect(parseBridgeMessage('{"type":"optipack:document","path":"/documents/order-slip/1"}')).toEqual({
      type: 'optipack:document',
      path: '/documents/order-slip/1',
    });
    expect(parseBridgeMessage('{"type":"optipack:document","path":"https://evil.example/x"}')).toBeNull();
    expect(parseBridgeMessage('{"type":"optipack:document","path":"//evil.example/x"}')).toBeNull();
    expect(parseBridgeMessage('{"type":"optipack:logout"}')).toEqual({ type: 'optipack:logout' });
    expect(parseBridgeMessage('không phải JSON')).toBeNull();
    // Web nhờ app quét mã: tiêu đề rỗng thì dùng mặc định.
    expect(parseBridgeMessage('{"type":"optipack:scan","title":"Quét nhãn"}')).toEqual({ type: 'optipack:scan', title: 'Quét nhãn' });
    expect(parseBridgeMessage('{"type":"optipack:scan"}')).toEqual({ type: 'optipack:scan', title: 'Quét mã' });
    expect(scanReplyScript('LYPPHN')).toContain(`new CustomEvent('optipack:scan', { detail: "LYPPHN" })`);
    expect(scanReplyScript(null)).toContain('detail: null');
    expect(parseBridgeMessage('{"type":"khác"}')).toBeNull();
  });

  it('đoạn JS trả token cho trang: token là chuỗi JSON (không chèn được mã)', () => {
    expect(tokenReplyScript('a"b')).toContain('"a\\"b"');
    expect(tokenReplyScript(null)).toContain('detail: null');
  });
});

describe('ApiClient.accessTokenFor — token cho trang web', () => {
  async function setup(status: number) {
    const tokens = createMemoryTokenStore();
    await tokens.saveTokens('app-access', 'app-refresh');
    const fetchImpl = jest.fn(async () => new Response(JSON.stringify({ access_token: 'new-access', refresh_token: 'new-refresh' }), { status }));
    const api = new ApiClient('http://test', tokens, fetchImpl as unknown as typeof fetch);
    const expired = jest.fn();
    api.onSessionExpired = expired;
    return { api, fetchImpl, expired };
  }

  it('trang web đang dùng token cũ hơn của app: đưa token hiện tại, không refresh', async () => {
    const { api, fetchImpl } = await setup(200);
    await expect(api.accessTokenFor('older')).resolves.toBe('app-access');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('token trang web bị 401 trùng token app: refresh một lần rồi đưa token mới', async () => {
    const { api, fetchImpl } = await setup(200);
    await expect(api.accessTokenFor('app-access')).resolves.toBe('new-access');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('BE từ chối refresh: báo hết phiên, trả null', async () => {
    const { api, expired } = await setup(401);
    await expect(api.accessTokenFor('app-access')).resolves.toBeNull();
    expect(expired).toHaveBeenCalled();
  });
});

describe('thông báo', () => {
  it('đọc dòng BE (snake_case), bỏ dòng thiếu id', () => {
    expect(mapNotification({ id: 'n1', type: 'pending_approval', severity: 'warning', title: 'T', message: 'M', related_entity_type: 'order_group', related_entity_id: 'g1', is_read: false, created_at: '2026-12-10T00:00:00.000Z' })).toEqual({
      id: 'n1', type: 'pending_approval', severity: 'warning', title: 'T', message: 'M', relatedEntityType: 'order_group', relatedEntityId: 'g1', isRead: false, createdAt: '2026-12-10T00:00:00.000Z',
    });
    expect(mapNotification({ title: 'thiếu id' })).toBeNull();
    expect(mapNotification(null)).toBeNull();
  });

  it('chạm thông báo mở đúng trang web như chuông trên web', () => {
    const n = (type: string, relatedEntityId: string | null = 'g1', relatedEntityType: string | null = 'order_group') => ({ type, relatedEntityId, relatedEntityType });
    expect(resolveNotificationPath(n('picking_assigned'), UserRole.WAREHOUSE_STAFF)).toBe('/app/warehouse?groupId=g1');
    expect(resolveNotificationPath(n('pending_approval'), UserRole.PACKAGING_STAFF)).toBe('/app/packing');
    expect(resolveNotificationPath(n('delivery_failed'), UserRole.SHIPPING_COORDINATOR)).toBe('/app/shipping');
    expect(resolveNotificationPath(n('pickup_unconfirmed'), UserRole.SHIPPING_COORDINATOR)).toBe('/app/shipping/schedule');
    expect(resolveNotificationPath(n('pickup_shift_missed'), UserRole.SHIPPING_COORDINATOR)).toBe('/app/shipping/schedule');
    expect(resolveNotificationPath(n('return_requested'), UserRole.ADMIN)).toBe('/app/admin/returns');
    expect(resolveNotificationPath(n('không biết', null, null), UserRole.ADMIN)).toBe('/app');
  });
});

describe('WebView chung — đổi trang không tải lại', () => {
  it('trang xin mở camera', () => {
    expect(parseBridgeMessage('{"type":"optipack:camera"}')).toEqual({ type: 'optipack:camera' });
  });

  it('web báo trang đang mở; đường dẫn lạ bị bỏ', () => {
    expect(parseBridgeMessage('{"type":"optipack:route","path":"/app/packing"}')).toEqual({ type: 'optipack:route', path: '/app/packing' });
    expect(parseBridgeMessage('{"type":"optipack:route","path":"https://x"}')).toBeNull();
  });

  it('đổi trang bằng history + popstate, đường dẫn là chuỗi JSON', () => {
    const script = navigateScript('/app/x?q="a"');
    expect(script).toContain('pushState(null, \'\', "/app/x?q=\\"a\\"")');
    expect(script).toContain("new PopStateEvent('popstate')");
  });
});
