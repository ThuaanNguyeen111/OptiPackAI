import { createStore, useStore } from 'zustand';
import { ApiClient } from '@/lib/api/api-client';
import { ApiError } from '@/lib/api/api-error';
import { env } from '@/lib/env';
import { createTokenStore, type TokenStore } from '@/lib/storage/token-store';
import { UserRole, type CurrentUser, type LoginOutcome } from './auth-models';
import { AuthRepository } from './auth-repository';
import { platformGoogleIdToken, type GoogleIdTokenProvider } from './google-sign-in';
import { ALL_FEATURES, defaultFeaturesFor, parseFeatures } from './role-permissions';
import { PushService } from '@/features/notifications/push-service';

type MfaCode = { mfaToken?: string; backupCode?: string };

export type AuthState = {
  status: 'loading' | 'signedOut' | 'signedIn';
  user: CurrentUser | null;
  mustChangePassword: boolean;
  /** BE từ chối refresh: phải đăng nhập lại. Hàng đợi ngoại tuyến vẫn được giữ. */
  sessionExpired: boolean;
  /** Vừa đăng nhập xong, chưa bấm "Vào trang làm việc" (màn chào mừng như web). */
  pendingUser: CurrentUser | null;
  pendingMustChange: boolean;
  /** Trang Admin bật cho vai trò; null = chưa tải (dùng mặc định của vai trò). */
  features: Set<string> | null;
};

export type AuthActions = {
  restore(): Promise<void>;
  login(email: string, password: string, code?: MfaCode): Promise<LoginOutcome>;
  loginWithGoogle(): Promise<LoginOutcome>;
  loginWithGoogleMfa(challenge: string, code: MfaCode): Promise<LoginOutcome>;
  enterWorkspace(): void;
  loadFeatures(): Promise<void>;
  logout(): Promise<void>;
  expireSession(): void;
};

export type AuthDeps = { api: ApiClient; repo: AuthRepository; google: GoogleIdTokenProvider; push?: Pick<PushService, 'stop'> };

const signedOut = (sessionExpired = false): Partial<AuthState> => ({
  status: 'signedOut',
  user: null,
  mustChangePassword: false,
  sessionExpired,
  pendingUser: null,
  pendingMustChange: false,
  features: null,
});

/** Trạng thái đăng nhập. Chép luồng từ mobile/lib/features/auth/auth_controller.dart. */
export function createAuthStore({ api, repo, google, push }: AuthDeps) {
  const store = createStore<AuthState & AuthActions>()((set, get) => {
    /** Đăng nhập xong: lấy hồ sơ, giữ ở màn "Chào mừng trở lại" chờ người dùng bấm vào. */
    const afterLogin = async (outcome: LoginOutcome): Promise<LoginOutcome> => {
      if (outcome.kind === 'success') {
        const user = await repo.fetchMe();
        set({ ...signedOut(), pendingUser: user, pendingMustChange: outcome.mustChangePassword });
      }
      return outcome;
    };

    return {
      status: 'loading',
      user: null,
      mustChangePassword: false,
      sessionExpired: false,
      pendingUser: null,
      pendingMustChange: false,
      features: null,

      /** Mở app: có phiên + hồ sơ đã lưu thì vào thẳng (kể cả mất mạng), rồi làm mới hồ sơ ở nền. */
      async restore() {
        if (!(await repo.hasSession())) {
          set(signedOut());
          return;
        }
        const cached = await repo.cachedUser();
        if (cached) set({ status: 'signedIn', user: cached });
        try {
          set({ status: 'signedIn', user: await repo.fetchMe() });
        } catch (err) {
          // Mất mạng thì giữ hồ sơ cũ; 401 đã được ApiClient xử lý qua onSessionExpired.
          if (!cached && !(err instanceof ApiError && err.isUnauthorized)) set(signedOut());
        }
      },

      login: async (email, password, code) => afterLogin(await repo.login(email, password, code)),
      loginWithGoogle: async () => afterLogin(await repo.loginWithGoogle(await google.idToken())),
      loginWithGoogleMfa: async (challenge, code) => afterLogin(await repo.loginWithGoogleMfa(challenge, code)),

      enterWorkspace() {
        const { pendingUser, pendingMustChange } = get();
        if (!pendingUser) return;
        set({ status: 'signedIn', user: pendingUser, mustChangePassword: pendingMustChange, pendingUser: null });
      },

      /** Admin luôn đủ quyền. Lỗi / mất mạng → mặc định của vai trò. */
      async loadFeatures() {
        const user = get().user;
        if (!user) return;
        if (user.role === UserRole.ADMIN) {
          set({ features: new Set(ALL_FEATURES) });
          return;
        }
        try {
          set({ features: parseFeatures(await api.get('/role-permissions/me')) ?? defaultFeaturesFor(user.role) });
        } catch {
          set({ features: defaultFeaturesFor(user.role) });
        }
      },

      async logout() {
        await push?.stop();
        await repo.logout();
        await google.signOut();
        set(signedOut());
      },

      expireSession() {
        void push?.stop(false);
        set(signedOut(true));
      },
    };
  });
  api.onSessionExpired = () => store.getState().expireSession();
  return store;
}

const tokens: TokenStore = createTokenStore();
export const api = new ApiClient(env.apiBaseUrl, tokens);
export const authRepository = new AuthRepository(api, tokens);
export const pushService = new PushService(api);
export const authStore = createAuthStore({ api, repo: authRepository, google: platformGoogleIdToken, push: pushService });

export function useAuth<T>(selector: (s: AuthState & AuthActions) => T): T {
  return useStore(authStore, selector);
}
