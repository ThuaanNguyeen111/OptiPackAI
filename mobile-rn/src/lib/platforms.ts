/** Mã sàn từ BE → tên hiển thị. Chép từ fe/src/lib/platforms.ts (PLATFORM_NAMES), thêm sàn thì sửa cả hai. */
const PLATFORM_NAMES: Record<string, string> = {
  lazada: 'Lazada',
  aurelle: 'AURELLE',
  chophien: 'Chợ Phiên',
  tiki: 'Tiki',
  tiktok: 'TikTok Shop',
  storefront: 'Website',
};

export function platformName(platform: string): string {
  const code = platform.trim().toLowerCase();
  return PLATFORM_NAMES[code] ?? code.charAt(0).toUpperCase() + code.slice(1);
}
