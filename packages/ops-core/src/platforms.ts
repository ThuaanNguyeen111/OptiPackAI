/** Sàn kết nối được. Thêm sàn mới: thêm mã ở đây và tên ở PLATFORM_NAMES, mọi màn tự hiện. */
export const MARKETPLACE_PLATFORMS = ['lazada', 'aurelle', 'chophien', 'tiki'] as const
export type MarketplacePlatform = (typeof MARKETPLACE_PLATFORMS)[number]

/** Khớp `PLATFORM_LABELS` ở BE (platform.enum.ts). */
const PLATFORM_NAMES: Record<string, string> = {
  lazada: 'Lazada',
  aurelle: 'AURELLE',
  chophien: 'Chợ Phiên',
  tiki: 'Tiki',
  tiktok: 'TikTok Shop',
  storefront: 'Website',
}

/** Mã sàn từ BE → tên hiển thị. Sàn chưa có tên thì viết hoa chữ đầu của mã. */
export function platformName(platform: string): string {
  const code = platform.trim().toLowerCase()
  return PLATFORM_NAMES[code] ?? code.charAt(0).toUpperCase() + code.slice(1)
}

export const PLATFORM_OPTIONS = MARKETPLACE_PLATFORMS.map((value) => ({ value, label: platformName(value) }))

/** Website tự xây (khớp `STOREFRONT_PLATFORMS` ở BE): người bán hủy đơn được ngay trong OptiPack. */
export function isStorefrontPlatform(platform: string): boolean {
  return platform === 'aurelle' || platform === 'chophien'
}
