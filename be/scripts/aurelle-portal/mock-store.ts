import { DEFAULT_SELLER_IDS } from '../../src/modules/storefront/aurelle-open-api.mapper';
import { storefrontIdentity } from '../../src/modules/storefront/storefront-identity';

/**
 * 03/12/2026 (AOFP-393) — một mã nguồn mock Open API cho mọi website tự xây; mỗi tiến trình
 * phục vụ MỘT shop (`MOCK_STORE_CODE`, mặc định aurelle). Chợ Phiên:
 *   MOCK_STORE_CODE=chophien npx ts-node -r dotenv/config scripts/aurelle-mock-server.ts   (cổng 4001)
 */
export const MOCK_STORE_CODE = (process.env.MOCK_STORE_CODE ?? '').trim().toLowerCase() || 'aurelle';
const isAurelle = MOCK_STORE_CODE === 'aurelle';
const env = (name: string): string | undefined => {
  const value = process.env[`${MOCK_STORE_CODE.toUpperCase().replace(/-/g, '_')}_${name}`]?.trim();
  return value === '' ? undefined : value; // dòng `X=` để trống trong .env = chưa đặt
};

/** URL callback backend OptiPackAI dùng cho shop này (vd CHOPHIEN_REDIRECT_URI) — điền sẵn ô Redirect URI của console. */
export const MOCK_REDIRECT_URI = env('REDIRECT_URI');
export const MOCK_SELLER_ID = env('SELLER_ID') ?? DEFAULT_SELLER_IDS[MOCK_STORE_CODE] ?? '';
export const MOCK_PORT = Number(process.env.AURELLE_MOCK_PORT ?? (isAurelle ? '4000' : '4001'));
/**
 * Trang Developer Console: AURELLE nằm ở website shop (:3001/developer, prod đặt MOCK_DEVELOPER_URL).
 * AOFP-532 — shop khác (Chợ Phiên) không có trang này trên website: null = mock tự phục vụ console tĩnh.
 */
export const MOCK_DEVELOPER_URL: string | null =
  process.env.MOCK_DEVELOPER_URL?.trim() || (isAurelle ? 'http://localhost:3001/developer' : null);
/** Khoá mặc định của server: OptiPackAI kết nối bằng khoá này (Secret be), sàn luôn chấp nhận. */
export const MOCK_DEFAULT_APP_KEY = process.env.AURELLE_MOCK_APP_KEY ?? '500123';
/** Mỗi shop một file app key riêng, chạy hai mock trên một máy không lẫn khoá. */
export const MOCK_APPS_DIR = isAurelle ? '.aurelle-local' : `.${MOCK_STORE_CODE}-local`;

/**
 * 11/12/2026 — tên + địa chỉ website của shop mock này, dùng cho email gửi khách.
 * 🔄 16/12/2026 — luật đọc biến môi trường chuyển sang storefront-identity.ts (BE gửi email đặt hàng/hủy/trả
 * hàng dùng chung luật này): <MÃ>_STOREFRONT_NAME / <MÃ>_STOREFRONT_URL, AURELLE đọc STOREFRONT_NAME / STOREFRONT_URL.
 */
const identity = storefrontIdentity(MOCK_STORE_CODE);
/** Tên shop: hiện trên console tĩnh và email gửi khách. */
export const MOCK_STORE_NAME = identity.name;
export const MOCK_STORE_URL = identity.url;
