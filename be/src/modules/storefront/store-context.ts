import { BadRequestException, createParamDecorator, type ExecutionContext } from '@nestjs/common';

/**
 * 03/12/2026 (AOFP-392) — một module storefront phục vụ nhiều shop. Mỗi web bán hàng gửi
 * header `x-store-code`; thiếu header = AURELLE (web cũ không phải sửa). Shop được phép lấy từ
 * `STOREFRONT_STORE_CODES` (danh sách cách nhau dấu phẩy), AURELLE luôn có.
 */
export const DEFAULT_STORE_CODE = 'aurelle';
export const STORE_HEADER = 'x-store-code';
const STORE_CODE_PATTERN = /^[a-z0-9-]{2,30}$/;

export function storeCodes(env: NodeJS.ProcessEnv = process.env): string[] {
  const extra = (env.STOREFRONT_STORE_CODES ?? '').split(',').map((code) => code.trim().toLowerCase())
    .filter((code) => STORE_CODE_PATTERN.test(code));
  return [...new Set([DEFAULT_STORE_CODE, ...extra])];
}

/** Shop của request; null = header có nhưng không phải shop đã cấu hình. */
export function storeCodeOf(request: { headers?: Record<string, string | string[] | undefined> }, env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = request.headers?.[STORE_HEADER];
  const sent = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
  const code = sent === undefined || sent === '' ? DEFAULT_STORE_CODE : sent; // header rỗng cũng tính là AURELLE
  return storeCodes(env).includes(code) ? code : null;
}

export function requireStoreCode(request: { headers?: Record<string, string | string[] | undefined> }): string {
  const code = storeCodeOf(request);
  if (!code) throw new BadRequestException('Cửa hàng không hợp lệ');
  return code;
}

/** `@StoreCode() store: string` trong controller. */
export const StoreCode = createParamDecorator((_data: unknown, context: ExecutionContext): string =>
  requireStoreCode(context.switchToHttp().getRequest()));

// Hai shop cùng gọi một host API nên trình duyệt gửi chung cookie: tên cookie phải khác nhau
// theo shop, nếu không đăng nhập shop này sẽ đá phiên của shop kia. AURELLE giữ tên cũ.
const suffix = (store: string) => (store === DEFAULT_STORE_CODE ? '' : `_${store}`);
export const customerCookieName = (store: string) => `storefront_access_token${suffix(store)}`;
export const adminCookieName = (store: string) => `storefront_admin_access_token${suffix(store)}`;
/** Khoá document `storefront_settings`; AURELLE giữ khoá cũ để khỏi migrate. */
export const settingId = (store: string, key: string) => (store === DEFAULT_STORE_CODE ? key : `${store}:${key}`);

export function readCookie(cookieHeader: string | undefined, name: string): string | null {
  const entry = cookieHeader?.split(';').map((value) => value.trim()).find((value) => value.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}
