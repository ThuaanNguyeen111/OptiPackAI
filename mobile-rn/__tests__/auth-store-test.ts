// Luồng đăng nhập của store: chép hành vi từ mobile/lib/features/auth/auth_controller.dart.
import { ApiClient } from '@/lib/api/api-client';
import { createMemoryTokenStore } from '@/lib/storage/token-store';
import { AuthRepository } from '@/features/auth/auth-repository';
import { createAuthStore } from '@/features/auth/auth-store';
import { GoogleSignInCanceled, type GoogleIdTokenProvider } from '@/features/auth/google-sign-in';

const ME = { id: 'u1', name: 'Kho A', email: 'kho@optipack.vn', role: 1 };

type Route = (body: Record<string, unknown>) => { status: number; body?: unknown } | 'network';

function setup(routes: Record<string, Route>, google?: Partial<GoogleIdTokenProvider>) {
  const tokens = createMemoryTokenStore();
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ path, body });
    const route = routes[path];
    const reply = route ? route(body) : { status: 404 };
    if (reply === 'network') throw new TypeError('Network request failed');
    return new Response(reply.body === undefined ? '' : JSON.stringify(reply.body), { status: reply.status });
  }) as typeof fetch;
  const api = new ApiClient('http://test', tokens, fetchImpl);
  const repo = new AuthRepository(api, tokens);
  const store = createAuthStore({
    api,
    repo,
    google: { idToken: async () => 'google-id-token', signOut: async () => {}, ...google },
  });
  return { store, tokens, calls };
}

const tokensOk = { status: 200, body: { access_token: 'a', refresh_token: 'r', trusted_device_token: 'dev' } };

describe('auth store', () => {
  it('đăng nhập thành công: lưu token + device token, giữ ở màn chào mừng tới khi bấm vào', async () => {
    const { store, tokens } = setup({ '/auth/login': () => tokensOk, '/users/me': () => ({ status: 200, body: ME }) });
    const outcome = await store.getState().login('kho@optipack.vn', '123456');
    expect(outcome).toEqual({ kind: 'success', mustChangePassword: false });
    expect(store.getState().status).toBe('signedOut');
    expect(store.getState().pendingUser?.name).toBe('Kho A');
    expect(await tokens.readRefreshToken()).toBe('r');
    expect(await tokens.readDeviceToken()).toBe('dev');

    store.getState().enterWorkspace();
    expect(store.getState().status).toBe('signedIn');
    expect(store.getState().user?.role).toBe(1);
  });

  it('tài khoản bật MFA: trả bước nhập mã, gửi lại kèm mã và device token', async () => {
    const { store, tokens, calls } = setup({
      '/auth/login': (b) => (b.mfa_token === '123456' ? tokensOk : { status: 200, body: { mfa_required: true } }),
      '/users/me': () => ({ status: 200, body: ME }),
    });
    await tokens.saveDeviceToken('old-device');
    expect(await store.getState().login('kho@optipack.vn', '123456')).toEqual({ kind: 'mfa', challenge: null });
    await store.getState().login('kho@optipack.vn', '123456', { mfaToken: '123456' });
    expect(calls[1].body).toMatchObject({ mfa_token: '123456', device_token: 'old-device' });
    expect(store.getState().pendingUser).not.toBeNull();
  });

  it('Google + MFA: nhận challenge rồi gửi POST /auth/google/mfa', async () => {
    const { store, calls } = setup({
      '/auth/google/mobile': () => ({ status: 200, body: { mfa_required: true, mfa_challenge: 'ch-1' } }),
      '/auth/google/mfa': () => tokensOk,
      '/users/me': () => ({ status: 200, body: ME }),
    });
    expect(await store.getState().loginWithGoogle()).toEqual({ kind: 'mfa', challenge: 'ch-1' });
    expect(calls[0].body).toEqual({ id_token: 'google-id-token' });
    await store.getState().loginWithGoogleMfa('ch-1', { backupCode: 'B-1' });
    expect(calls[1]).toEqual({ path: '/auth/google/mfa', body: { mfa_challenge: 'ch-1', backup_code: 'B-1' } });
  });

  it('người dùng đóng hộp chọn Google: ném GoogleSignInCanceled, không gọi BE', async () => {
    const { store, calls } = setup(
      {},
      {
        idToken: async () => {
          throw new GoogleSignInCanceled();
        },
      },
    );
    await expect(store.getState().loginWithGoogle()).rejects.toBeInstanceOf(GoogleSignInCanceled);
    expect(calls).toHaveLength(0);
  });

  it('mở app khi mất mạng: vẫn vào bằng hồ sơ đã lưu', async () => {
    const { store, tokens } = setup({ '/users/me': () => 'network' });
    await tokens.saveTokens('a', 'r');
    await tokens.saveProfile(JSON.stringify(ME));
    await store.getState().restore();
    expect(store.getState().status).toBe('signedIn');
    expect(store.getState().user?.email).toBe('kho@optipack.vn');
  });

  it('không có phiên: về màn đăng nhập', async () => {
    const { store } = setup({});
    await store.getState().restore();
    expect(store.getState().status).toBe('signedOut');
  });

  it('refresh bị từ chối: về đăng nhập kèm cờ hết phiên', async () => {
    const { store, tokens } = setup({
      '/users/me': () => ({ status: 401 }),
      '/auth/refresh': () => ({ status: 401 }),
    });
    await tokens.saveTokens('a', 'r');
    await tokens.saveProfile(JSON.stringify(ME));
    await store.getState().restore();
    expect(store.getState().status).toBe('signedOut');
    expect(store.getState().sessionExpired).toBe(true);
  });

  it('quyền trang: lấy từ BE, lỗi thì dùng mặc định của vai trò', async () => {
    const ok = setup({
      '/auth/login': () => tokensOk,
      '/users/me': () => ({ status: 200, body: ME }),
      '/role-permissions/me': () => ({ status: 200, body: { role: 1, features: ['picking'] } }),
    });
    await ok.store.getState().login('kho@optipack.vn', '123456');
    ok.store.getState().enterWorkspace();
    await ok.store.getState().loadFeatures();
    expect(ok.store.getState().features).toEqual(new Set(['picking']));

    const failing = setup({ '/auth/login': () => tokensOk, '/users/me': () => ({ status: 200, body: ME }) });
    await failing.store.getState().login('kho@optipack.vn', '123456');
    failing.store.getState().enterWorkspace();
    await failing.store.getState().loadFeatures();
    expect(failing.store.getState().features).toEqual(new Set(['picking', 'inventory', 'packaging_materials', 'history']));
  });

  it('đăng xuất: báo BE, xoá phiên nhưng giữ email đã ghi nhớ', async () => {
    const { store, tokens, calls } = setup({ '/auth/logout': () => ({ status: 200, body: {} }) });
    await tokens.saveTokens('a', 'r');
    await tokens.saveRememberedEmail('kho@optipack.vn');
    await store.getState().logout();
    expect(calls[0]).toEqual({ path: '/auth/logout', body: { refresh_token: 'r' } });
    expect(await tokens.readRefreshToken()).toBeNull();
    expect(await tokens.readRememberedEmail()).toBe('kho@optipack.vn');
    expect(store.getState().status).toBe('signedOut');
  });
});
