// Port từ mobile/test/api_client_test.dart.
import { ApiClient } from '@/lib/api/api-client';
import { ApiError } from '@/lib/api/api-error';
import { createMemoryTokenStore } from '@/lib/storage/token-store';

type Reply = { status: number; body?: unknown } | 'network';
type Seen = { path: string; auth: string | null };

function fakeFetch(handler: (path: string, auth: string | null) => Promise<Reply> | Reply) {
  const seen: Seen[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? null;
    seen.push({ path, auth });
    const reply = await handler(path, auth);
    if (reply === 'network') throw new TypeError('Network request failed');
    return new Response(reply.body === undefined ? '' : JSON.stringify(reply.body), { status: reply.status });
  }) as typeof fetch;
  return { impl, seen, count: (p: string) => seen.filter((s) => s.path === p).length };
}

async function setup(handler: Parameters<typeof fakeFetch>[0]) {
  const tokens = createMemoryTokenStore();
  await tokens.saveTokens('old-access', 'old-refresh');
  const f = fakeFetch(handler);
  const api = new ApiClient('http://test', tokens, f.impl);
  const expired = jest.fn();
  api.onSessionExpired = expired;
  return { api, tokens, f, expired };
}

const NEW_TOKENS = { status: 200, body: { access_token: 'new-access', refresh_token: 'new-refresh' } };

describe('ApiClient', () => {
  it('gửi ảnh: FormData đi nguyên, không gắn Content-Type JSON (để fetch tự đặt boundary)', async () => {
    const tokens = createMemoryTokenStore();
    await tokens.saveTokens('old-access', 'old-refresh');
    const calls: RequestInit[] = [];
    const impl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init ?? {});
      return new Response(JSON.stringify({ photos: [] }), { status: 200 });
    }) as typeof fetch;
    const api = new ApiClient('http://test', tokens, impl);
    const form = new FormData();
    await api.post('/proof-photos', form);
    await api.post('/shipments', { a: 1 });
    expect(calls[0].body).toBe(form);
    expect((calls[0].headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect((calls[1].headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(calls[1].body).toBe('{"a":1}');
  });

  it('401 → refresh một lần rồi gửi lại request với token mới', async () => {
    const { api, tokens, f } = await setup((path, auth) =>
      path === '/auth/refresh' ? NEW_TOKENS : auth === 'Bearer new-access' ? { status: 200, body: { ok: true } } : { status: 401 },
    );
    await expect(api.get('/users/me')).resolves.toEqual({ ok: true });
    expect(await tokens.readAccessToken()).toBe('new-access');
    // Refresh token xoay vòng: phải lưu token mới.
    expect(await tokens.readRefreshToken()).toBe('new-refresh');
    expect(f.count('/auth/refresh')).toBe(1);
  });

  it('nhiều request 401 cùng lúc chỉ refresh MỘT lần (tránh BE thu hồi phiên)', async () => {
    const { api, f } = await setup(async (path, auth) => {
      if (path === '/auth/refresh') {
        await new Promise((r) => setTimeout(r, 30));
        return NEW_TOKENS;
      }
      return auth === 'Bearer new-access' ? { status: 200, body: { path } } : { status: 401 };
    });
    const results = await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(results).toEqual([{ path: '/a' }, { path: '/b' }, { path: '/c' }]);
    expect(f.count('/auth/refresh')).toBe(1);
  });

  it('refresh bị BE từ chối: báo hết phiên và xoá token, không treo', async () => {
    const { api, tokens, expired } = await setup((path) =>
      path === '/auth/refresh' ? { status: 401, body: { message: 'refresh hết hạn' } } : { status: 401 },
    );
    await expect(api.get('/users/me')).rejects.toMatchObject({ status: 401 });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(await tokens.readAccessToken()).toBeNull();
    expect(await tokens.readRefreshToken()).toBeNull();
  });

  it('mất mạng lúc refresh: KHÔNG đăng xuất, giữ token để lần sau thử lại', async () => {
    const { api, tokens, expired } = await setup((path) => (path === '/auth/refresh' ? 'network' : { status: 401 }));
    await expect(api.get('/users/me')).rejects.toMatchObject({ isNetwork: true });
    expect(expired).not.toHaveBeenCalled();
    expect(await tokens.readRefreshToken()).toBe('old-refresh');
  });

  it('BE lỗi 5xx lúc refresh cũng coi là tạm thời, không đăng xuất', async () => {
    const { api, expired } = await setup((path) => (path === '/auth/refresh' ? { status: 503 } : { status: 401 }));
    await expect(api.get('/users/me')).rejects.toMatchObject({ isNetwork: true });
    expect(expired).not.toHaveBeenCalled();
  });

  it('request công khai (đăng nhập) không gắn token và không refresh', async () => {
    const { api, f } = await setup(() => ({ status: 401, body: { message: 'Sai mật khẩu' } }));
    await expect(api.post('/auth/login', { email: 'a' }, { isPublic: true })).rejects.toMatchObject({
      message: 'Sai mật khẩu',
    });
    expect(f.seen).toEqual([{ path: '/auth/login', auth: null }]);
  });

  it('đọc error_code, message và details từ lỗi BE', async () => {
    const { api } = await setup(() => ({
      status: 409,
      body: { success: false, error_code: 'ORD_GROUP_PICK_INCOMPLETE', message: 'Còn món chưa lấy đủ', details: { items: [] } },
    }));
    const err: unknown = await api.post('/x', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    const e = err as ApiError;
    expect(e.status).toBe(409);
    expect(e.errorCode).toBe('ORD_GROUP_PICK_INCOMPLETE');
    expect(e.message).toBe('Còn món chưa lấy đủ');
    expect(e.details).toEqual({ items: [] });
    expect(e.isRetryable).toBe(false);
  });

  it('mất mạng được phân loại là lỗi tạm thời', async () => {
    const { api } = await setup(() => 'network');
    const e = (await api.get('/x').catch((err: unknown) => err)) as ApiError;
    expect(e.isNetwork).toBe(true);
    expect(e.isRetryable).toBe(true);
  });

  it('bỏ tham số rỗng khỏi query', async () => {
    const fetchSpy = jest.fn(async () => new Response('{}', { status: 200 }));
    const api = new ApiClient('http://test/', createMemoryTokenStore(), fetchSpy as unknown as typeof fetch);
    await api.get('/orders', { query: { q: 'áo', page: 2, status: '', shop: null } });
    expect(fetchSpy).toHaveBeenCalledWith('http://test/orders?q=%C3%A1o&page=2', expect.anything());
  });
});
