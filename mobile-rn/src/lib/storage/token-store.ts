import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/** Nơi giữ token. Bản thật dùng Keystore (Android) / Keychain (iOS), không lưu file thường. */
export interface TokenStore {
  readAccessToken(): Promise<string | null>;
  readRefreshToken(): Promise<string | null>;
  readDeviceToken(): Promise<string | null>;
  saveTokens(access: string, refresh: string): Promise<void>;
  saveDeviceToken(token: string): Promise<void>;
  /** Hồ sơ người dùng (JSON) để app mở được cả khi mất mạng. */
  readProfile(): Promise<string | null>;
  saveProfile(json: string): Promise<void>;
  /** Email đã "Ghi nhớ" ở màn đăng nhập. Không bị xoá khi đăng xuất. */
  readRememberedEmail(): Promise<string | null>;
  saveRememberedEmail(email: string | null): Promise<void>;
  /** Xoá phiên. Giữ device token (thiết bị tin cậy 30 ngày) và email đã ghi nhớ. */
  clearSession(): Promise<void>;
}

const KEYS = {
  access: 'access_token',
  refresh: 'refresh_token',
  device: 'device_token',
  profile: 'profile',
  remembered: 'remembered_email',
} as const;

type Backend = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

const secureBackend: Backend = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v),
  remove: (k) => SecureStore.deleteItemAsync(k),
};

// shortcut: bản web (chỉ để xem giao diện / test) lưu ở localStorage vì SecureStore không chạy trên web; app thật không dùng nhánh này.
const webBackend: Backend = {
  get: async (k) => globalThis.localStorage?.getItem(k) ?? null,
  set: async (k, v) => globalThis.localStorage?.setItem(k, v),
  remove: async (k) => globalThis.localStorage?.removeItem(k),
};

class KeyValueTokenStore implements TokenStore {
  constructor(private readonly kv: Backend) {}

  readAccessToken(): Promise<string | null> {
    return this.kv.get(KEYS.access);
  }
  readRefreshToken(): Promise<string | null> {
    return this.kv.get(KEYS.refresh);
  }
  readDeviceToken(): Promise<string | null> {
    return this.kv.get(KEYS.device);
  }
  async saveTokens(access: string, refresh: string): Promise<void> {
    await this.kv.set(KEYS.access, access);
    await this.kv.set(KEYS.refresh, refresh);
  }
  saveDeviceToken(token: string): Promise<void> {
    return this.kv.set(KEYS.device, token);
  }
  readProfile(): Promise<string | null> {
    return this.kv.get(KEYS.profile);
  }
  saveProfile(json: string): Promise<void> {
    return this.kv.set(KEYS.profile, json);
  }
  readRememberedEmail(): Promise<string | null> {
    return this.kv.get(KEYS.remembered);
  }
  saveRememberedEmail(email: string | null): Promise<void> {
    return email ? this.kv.set(KEYS.remembered, email) : this.kv.remove(KEYS.remembered);
  }
  async clearSession(): Promise<void> {
    await this.kv.remove(KEYS.access);
    await this.kv.remove(KEYS.refresh);
    await this.kv.remove(KEYS.profile);
  }
}

export function createTokenStore(): TokenStore {
  return new KeyValueTokenStore(Platform.OS === 'web' ? webBackend : secureBackend);
}

/** Dùng cho test. */
export function createMemoryTokenStore(): TokenStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  const store = new KeyValueTokenStore({
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => void data.set(k, v),
    remove: async (k) => void data.delete(k),
  });
  return Object.assign(store, { data });
}
