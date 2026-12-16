/**
 * 16/12/2026 — tên + địa chỉ website của từng shop, dùng cho email gửi khách. Chung một luật cho BE
 * (email đặt hàng, hủy, trả hàng) và mock Open API (email giao hàng, hoàn tiền — scripts/aurelle-portal/mock-store.ts):
 *  - <MÃ>_STOREFRONT_NAME / <MÃ>_STOREFRONT_URL (VD CHOPHIEN_STOREFRONT_URL) nếu có;
 *  - biến chung STOREFRONT_NAME / STOREFRONT_URL: luôn dùng cho AURELLE; shop khác chỉ dùng khi
 *    STOREFRONT_NAME không phải "AURELLE" (pod riêng trên k8s), tránh khách Chợ Phiên nhận tên + link AURELLE
 *    khi máy cá nhân chạy chung một file .env;
 *  - mặc định: AURELLE / Chợ Phiên, http://localhost:3001 (AURELLE) hoặc :3002.
 */
const DEFAULT_STORE_NAMES: Record<string, string> = { aurelle: 'AURELLE', chophien: 'Chợ Phiên' };

const blank = (value: string | undefined): string | undefined => (value?.trim() ? value.trim() : undefined);

export interface StorefrontIdentity {
  name: string;
  /** Không có dấu / ở cuối. */
  url: string;
}

export function storefrontIdentity(storeCode: string, env: NodeJS.ProcessEnv = process.env): StorefrontIdentity {
  const code = storeCode.trim().toLowerCase();
  const isAurelle = code === 'aurelle';
  const own = (name: string): string | undefined => blank(env[`${code.toUpperCase().replace(/-/g, '_')}_${name}`]);
  const genericName = blank(env.STOREFRONT_NAME);
  const useGeneric = isAurelle || (genericName !== undefined && genericName.toLowerCase() !== 'aurelle');
  const name = own('STOREFRONT_NAME') ?? (useGeneric ? genericName : undefined) ?? DEFAULT_STORE_NAMES[code] ?? code.toUpperCase();
  const url = (own('STOREFRONT_URL') ?? (useGeneric ? blank(env.STOREFRONT_URL) : undefined) ?? `http://localhost:${isAurelle ? '3001' : '3002'}`)
    .replace(/\/+$/, '');
  return { name, url };
}

/** Trang chi tiết đơn của khách trên website. */
export const storefrontOrderUrl = (identity: StorefrontIdentity, orderId: string): string => `${identity.url}/account/orders/${orderId}`;
/** Trang chi tiết yêu cầu trả hàng của khách trên website. */
export const storefrontReturnUrl = (identity: StorefrontIdentity, returnId: string): string => `${identity.url}/account/returns/${returnId}`;
