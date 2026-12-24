import type { TokenStore } from '../storage/token-store';
import { ApiError } from './api-error';

type RefreshResult = 'ok' | 'rejected' | 'network';
type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
type Query = Record<string, string | number | boolean | null | undefined>;

type RequestOptions = {
  query?: Query;
  body?: unknown;
  /** Route công khai (đăng nhập…): không gắn token, không refresh khi 401. */
  isPublic?: boolean;
  /** Việc máy chủ phải gọi hãng từng kiện thì chờ lâu hơn. */
  timeoutMs?: number;
};

const TIMEOUT_MS = 20_000;
/** Gửi ảnh (FormData) qua mạng kho + Cloudinary chậm hơn nhiều so với JSON. */
const UPLOAD_TIMEOUT_MS = 60_000;

/**
 * Gọi API BE: tự gắn token, tự refresh khi 401 và chỉ cho **một** lần refresh chạy cùng lúc.
 * Refresh token có xoay vòng: dùng lại token cũ làm BE thu hồi cả phiên, nên nhiều request 401
 * cùng lúc phải chờ chung một lần refresh. Chép từ mobile/lib/core/network/api_client.dart.
 */
export class ApiClient {
  /** Gọi khi refresh bị BE từ chối (phải đăng nhập lại). Hàng đợi ngoại tuyến **không** bị xoá. */
  onSessionExpired?: () => void;
  private refreshing: Promise<RefreshResult> | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly tokens: TokenStore,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  get<T = unknown>(path: string, opts?: Omit<RequestOptions, 'body'>): Promise<T> {
    return this.request<T>('GET', path, opts);
  }
  post<T = unknown>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'body'>): Promise<T> {
    return this.request<T>('POST', path, { ...opts, body });
  }
  patch<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('PATCH', path, { body });
  }
  put<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('PUT', path, { body });
  }
  delete<T = unknown>(path: string): Promise<T> {
    return this.request<T>('DELETE', path);
  }

  /**
   * Access token cho trang web mở trong WebView. `stale` = token trang web vừa bị 401: nếu app đã có
   * token khác thì đưa luôn, còn trùng thì làm mới (chung một lần refresh với các request khác).
   * null = phiên app cũng hết (đã báo đăng xuất) hoặc mất mạng.
   */
  async accessTokenFor(stale: string | null): Promise<string | null> {
    const current = await this.tokens.readAccessToken();
    if (current && current !== stale) return current;
    const result = await this.refreshOnce();
    if (result === 'ok') return this.tokens.readAccessToken();
    if (result === 'rejected') {
      await this.tokens.clearSession();
      this.onSessionExpired?.();
    }
    return null;
  }

  private async request<T>(method: Method, path: string, opts: RequestOptions = {}): Promise<T> {
    let res = await this.send(method, path, opts);
    if (res.status === 401 && !opts.isPublic) {
      const result = await this.refreshOnce();
      if (result === 'ok') res = await this.send(method, path, opts);
      else if (result === 'network') throw ApiError.network(false); // không đăng xuất, lần sau thử lại
      else {
        await this.tokens.clearSession();
        this.onSessionExpired?.();
      }
    }
    const body = await readBody(res);
    if (!res.ok) throw ApiError.fromResponse(res.status, body);
    return body as T;
  }

  private async send(method: Method, path: string, opts: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    // FormData (ảnh): để fetch tự đặt Content-Type kèm boundary.
    const form = opts.body instanceof FormData;
    if (opts.body !== undefined && !form) headers['Content-Type'] = 'application/json';
    if (!opts.isPublic) {
      const token = await this.tokens.readAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    return this.fetchWithTimeout(this.url(path, opts.query), {
      method,
      headers,
      body: opts.body === undefined ? undefined : form ? (opts.body as FormData) : JSON.stringify(opts.body),
    }, form ? UPLOAD_TIMEOUT_MS : opts.timeoutMs);
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs = TIMEOUT_MS): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (err) {
      throw ApiError.network(err instanceof Error && err.name === 'AbortError');
    } finally {
      clearTimeout(timer);
    }
  }

  private refreshOnce(): Promise<RefreshResult> {
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<RefreshResult> {
    const refresh = await this.tokens.readRefreshToken();
    if (!refresh) return 'rejected';
    let res: Response;
    try {
      res = await this.fetchWithTimeout(this.url('/auth/refresh'), {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      });
    } catch {
      return 'network';
    }
    if (res.status === 408 || res.status === 429 || res.status >= 500) return 'network';
    if (!res.ok) return 'rejected';
    const data = (await readBody(res)) as { access_token?: unknown; refresh_token?: unknown } | null;
    if (typeof data?.access_token !== 'string' || typeof data.refresh_token !== 'string') return 'rejected';
    await this.tokens.saveTokens(data.access_token, data.refresh_token);
    return 'ok';
  }

  private url(path: string, query?: Query): string {
    const params = Object.entries(query ?? {})
      .filter(([, v]) => v !== null && v !== undefined && String(v) !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    return `${this.baseUrl.replace(/\/$/, '')}${path}${params.length ? `?${params.join('&')}` : ''}`;
  }
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
