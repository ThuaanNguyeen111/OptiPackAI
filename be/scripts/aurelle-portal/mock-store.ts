import { DEFAULT_SELLER_IDS } from '../../src/modules/storefront/aurelle-open-api.mapper';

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

export const MOCK_SELLER_ID = env('SELLER_ID') ?? DEFAULT_SELLER_IDS[MOCK_STORE_CODE] ?? '';
export const MOCK_PORT = Number(process.env.AURELLE_MOCK_PORT ?? (isAurelle ? '4000' : '4001'));
/** Trang Developer Console nằm ở website của shop (AURELLE :3001, Chợ Phiên :3002). */
export const MOCK_DEVELOPER_URL = process.env.MOCK_DEVELOPER_URL ?? `http://localhost:${isAurelle ? '3001' : '3002'}/developer`;
/** Mỗi shop một file app key riêng, chạy hai mock trên một máy không lẫn khoá. */
export const MOCK_APPS_DIR = isAurelle ? '.aurelle-local' : `.${MOCK_STORE_CODE}-local`;
