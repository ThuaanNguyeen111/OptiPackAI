export enum MarketplacePlatform {
  TIKTOK = 'tiktok',
  LAZADA = 'lazada',
  TIKI = 'tiki',
  STOREFRONT = 'storefront',
  // BỔ SUNG (29/09/2026) — AURELLE_MARKETPLACE_DESIGN.md: sàn thứ 2 tự
  // xây, Open API tương thích Lazada (xem lazada-protocol.client.ts).
  AURELLE = 'aurelle',
  // 03/12/2026 (AOFP-393) — Chợ Phiên: shop thứ 2 chạy cùng code website AURELLE
  // (mã shop 'chophien'), cùng Open API + webhook, adapter dùng chung AurelleAdapter.
  CHOPHIEN = 'chophien',
}

/**
 * Sàn là website tự xây (module storefront): có webhook, ghi trạng thái/tồn ngược,
 * khách tự gửi trả hàng, người bán hủy được. Mã sàn = mã shop của website (store-context.ts).
 */
export const STOREFRONT_PLATFORMS: readonly MarketplacePlatform[] = [MarketplacePlatform.AURELLE, MarketplacePlatform.CHOPHIEN];

export const isStorefrontPlatform = (platform: string | null | undefined): boolean =>
  STOREFRONT_PLATFORMS.includes(platform as MarketplacePlatform);

/** Tên sàn hiển thị cho người dùng (danh sách chọn sàn ở cấu hình). */
export const PLATFORM_LABELS: Record<MarketplacePlatform, string> = {
  [MarketplacePlatform.TIKTOK]: 'TikTok Shop',
  [MarketplacePlatform.LAZADA]: 'Lazada',
  [MarketplacePlatform.TIKI]: 'Tiki',
  [MarketplacePlatform.STOREFRONT]: 'Website',
  [MarketplacePlatform.AURELLE]: 'AURELLE',
  [MarketplacePlatform.CHOPHIEN]: 'Chợ Phiên',
};
