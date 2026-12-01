import type { ApiClient } from '@/lib/api/api-client';
import { ApiError } from '@/lib/api/api-error';
import type { TokenStore } from '@/lib/storage/token-store';
import { parseUser, tryParseUser, type CurrentUser, type LoginOutcome } from './auth-models';

type MfaCode = { mfaToken?: string; backupCode?: string };

/** Gọi các route `/auth/*`. Chép từ mobile/lib/features/auth/auth_repository.dart. */
export class AuthRepository {
  constructor(
    private readonly api: ApiClient,
    private readonly tokens: TokenStore,
  ) {}

  /** `POST /auth/login`. Trả `{ kind: 'mfa' }` khi tài khoản bật MFA: gọi lại kèm mã. */
  async login(email: string, password: string, code: MfaCode = {}): Promise<LoginOutcome> {
    const device = await this.tokens.readDeviceToken();
    const res = await this.api.post(
      '/auth/login',
      {
        email: email.trim(),
        password,
        ...(device ? { device_token: device } : {}),
        ...mfaBody(code),
      },
      { isPublic: true },
    );
    return this.finishLogin(res);
  }

  /** `POST /auth/google/mobile` với id_token Google. Cùng dạng phản hồi như `login`. */
  async loginWithGoogle(idToken: string): Promise<LoginOutcome> {
    return this.finishLogin(await this.api.post('/auth/google/mobile', { id_token: idToken }, { isPublic: true }));
  }

  /** `POST /auth/google/mfa`: bước nhập mã sau Google khi tài khoản bật MFA. */
  async loginWithGoogleMfa(challenge: string, code: MfaCode): Promise<LoginOutcome> {
    const res = await this.api.post('/auth/google/mfa', { mfa_challenge: challenge, ...mfaBody(code) }, { isPublic: true });
    return this.finishLogin(res);
  }

  private async finishLogin(res: unknown): Promise<LoginOutcome> {
    if (!res || typeof res !== 'object') throw new ApiError('Phản hồi đăng nhập không hợp lệ.');
    const d = res as Record<string, unknown>;
    if (d.mfa_required === true) {
      return { kind: 'mfa', challenge: typeof d.mfa_challenge === 'string' ? d.mfa_challenge : null };
    }
    if (typeof d.access_token !== 'string' || typeof d.refresh_token !== 'string') {
      throw new ApiError('Phản hồi đăng nhập thiếu token.');
    }
    await this.tokens.saveTokens(d.access_token, d.refresh_token);
    if (typeof d.trusted_device_token === 'string' && d.trusted_device_token) {
      await this.tokens.saveDeviceToken(d.trusted_device_token);
    }
    return { kind: 'success', mustChangePassword: d.must_change_password === true };
  }

  /** `POST /auth/forgot-password`. BE trả như nhau dù email có tồn tại hay không. */
  async forgotPassword(email: string): Promise<string | null> {
    const res = (await this.api.post('/auth/forgot-password', { email: email.trim() }, { isPublic: true })) as {
      message?: unknown;
    } | null;
    return typeof res?.message === 'string' ? res.message : null;
  }

  /** `POST /auth/change-password`. BE đăng xuất mọi phiên khác; app tự đăng xuất sau đó. */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await this.api.post('/auth/change-password', { current_password: currentPassword, new_password: newPassword });
  }

  /** `GET /users/me`, lưu lại để mở app được khi mất mạng. */
  async fetchMe(): Promise<CurrentUser> {
    const user = parseUser(await this.api.get('/users/me'));
    await this.tokens.saveProfile(JSON.stringify({ ...user, on_leave: user.onLeave }));
    return user;
  }

  async cachedUser(): Promise<CurrentUser | null> {
    return tryParseUser(await this.tokens.readProfile());
  }

  async hasSession(): Promise<boolean> {
    return Boolean(await this.tokens.readRefreshToken());
  }

  rememberedEmail(): Promise<string | null> {
    return this.tokens.readRememberedEmail();
  }

  setRememberedEmail(email: string | null): Promise<void> {
    return this.tokens.saveRememberedEmail(email);
  }

  /** Báo BE (không bắt buộc thành công) rồi xoá phiên trên máy. */
  async logout(): Promise<void> {
    const refresh = await this.tokens.readRefreshToken();
    if (refresh) {
      try {
        await this.api.post('/auth/logout', { refresh_token: refresh });
      } catch (err) {
        if (!(err instanceof ApiError)) throw err; // mất mạng / token hết hạn: vẫn đăng xuất trên máy
      }
    }
    await this.tokens.clearSession();
  }
}

function mfaBody({ mfaToken, backupCode }: MfaCode): Record<string, string> {
  return {
    ...(mfaToken ? { mfa_token: mfaToken } : {}),
    ...(backupCode ? { backup_code: backupCode } : {}),
  };
}
