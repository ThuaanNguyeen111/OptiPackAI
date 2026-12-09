import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MarketplaceIntegrationService } from '../marketplace-integration/marketplace-integration.service';
import { MarketplacePlatform, STOREFRONT_PLATFORMS } from '../marketplace-integration/enums/platform.enum';
import {
  MARKETPLACE_ADAPTERS,
  MarketplaceAdapter,
} from '../marketplace-integration/interfaces/marketplace-adapter.interface';
import { ACTIVE_SELLER_SKU_FILTER, ProductMaster, ProductMasterDocument } from '../product-master/schemas/product-master.schema';
import { StockReservationService } from '../order-groups/stock-reservation.service';
import { MasterSku, MasterSkuDocument } from '../master-skus/schemas/master-sku.schema';

/** Số SKU mỗi lần gọi `/product/stock/sellable/update` (Lazada khuyến nghị ≤ 20). */
const PUSH_CHUNK = 20;

/** Website tự xây + Tiki. Lazada không đẩy (quyết định cũ). */
const STOCK_PUSH_PLATFORMS: readonly MarketplacePlatform[] = [...STOREFRONT_PLATFORMS, MarketplacePlatform.TIKI];

export interface StockPushResult {
  checked: number;
  pushed: number;
  unchanged: number;
  unmanaged: number;
  failed: number;
}

/**
 * ===================================================================
 * Đẩy tồn bán được OptiPack → AURELLE (21/10/2026, phương án A)
 * ===================================================================
 * Kho OptiPack là nguồn tồn duy nhất cho SKU nào đã có ô trong kho:
 *   bán được trên website = tồn thực OptiPack − đang giữ chỗ (mọi kênh).
 * Website đặt `quantity_on_hand = số đẩy + giữ chỗ của website` nên đơn mới
 * đặt giữa 2 lượt đẩy vẫn bị trừ đúng 1 lần.
 *
 * - Chỉ SKU `managed` (kho đã từng nhập) — SKU kho chưa nhập để website tự quản.
 * - Chỉ đẩy khi số đổi so với lần đẩy thành công trước (nhớ trong bộ nhớ;
 *   khởi động lại thì đẩy lại 1 lượt — an toàn vì là ghi đè).
 * - Lazada KHÔNG đẩy (quyết định cũ: OptiPack không ghi ngược Lazada).
 * - Tiki (10/12/2026): cùng số bán được, ghi vào kho nhà bán. Không kéo số Tiki về kệ.
 * - Không bao giờ ném lỗi ra ngoài; lỗi 1 shop không chặn shop khác.
 * ===================================================================
 */
@Injectable()
export class MarketplaceStockPushService {
  private readonly logger = new Logger(MarketplaceStockPushService.name);
  /** `platform|shopId|sellerSku` → số đã đẩy thành công gần nhất. */
  private readonly lastPushed = new Map<string, number>();

  constructor(
    @InjectModel(ProductMaster.name) private readonly productMasterModel: Model<ProductMasterDocument>,
    @Inject(MARKETPLACE_ADAPTERS)
    private readonly adapters: Partial<Record<MarketplacePlatform, MarketplaceAdapter>>,
    private readonly marketplaceIntegrationService: MarketplaceIntegrationService,
    private readonly stockReservationService: StockReservationService,
    // 22/10/2026 — SKU nội bộ bị vô hiệu → đẩy 0 để website ngừng bán. @Optional cho spec cũ.
    @Optional() @InjectModel(MasterSku.name) private readonly masterSkuModel?: Model<MasterSkuDocument>,
  ) {}

  /**
   * `force` = bỏ qua bộ nhớ "đã đẩy", gửi lại mọi SKU managed (nút đồng bộ ngay).
   * AOFP-393 — đẩy cho mọi website tự xây (AURELLE, Chợ Phiên); tên hàm giữ nguyên.
   */
  async pushAurelle(options: { force?: boolean } = {}): Promise<StockPushResult> {
    const result: StockPushResult = { checked: 0, pushed: 0, unchanged: 0, unmanaged: 0, failed: 0 };
    const inactiveMasters = new Set(
      this.masterSkuModel
        ? (await this.masterSkuModel.find({ is_active: false }).select('master_sku').lean()).map((m) => m.master_sku)
        : [],
    );
    for (const platform of STOCK_PUSH_PLATFORMS) {
      const adapter = this.adapters[platform];
      if (!adapter?.updateSellableQuantity) continue;
      const shops = await this.marketplaceIntegrationService.listConnectedShops(platform);
      for (const shop of shops) {
        await this.pushShop(platform, shop.shop_id, adapter, inactiveMasters, options, result);
      }
    }
    if (result.pushed > 0 || result.failed > 0) {
      this.logger.log(`Đẩy tồn sàn: ${String(result.pushed)} SKU đã đẩy, ${String(result.failed)} lỗi, ${String(result.unchanged)} không đổi, ${String(result.unmanaged)} kho chưa quản.`);
    }
    return result;
  }

  private async pushShop(
    platform: MarketplacePlatform,
    shopId: string,
    adapter: MarketplaceAdapter,
    inactiveMasters: Set<string>,
    options: { force?: boolean },
    result: StockPushResult,
  ): Promise<void> {
    if (!adapter.updateSellableQuantity) return;
    try {
      const skus = await this.productMasterModel
        .find({ platform, shop_id: shopId, ...ACTIVE_SELLER_SKU_FILTER }) // 22/10 bỏ SKU ngừng bán
        .select('seller_sku')
        .lean();
      const changes: { sellerSku: string; quantity: number }[] = [];
      for (const { seller_sku: sellerSku } of skus) {
        result.checked += 1;
        const stock = await this.stockReservationService.availability(platform, shopId, sellerSku);
        if (!stock.managed) {
          result.unmanaged += 1;
          continue;
        }
        // 22/10/2026 — SKU nội bộ đã vô hiệu (ngừng kinh doanh) → website bán được 0.
        const quantity = stock.masterSku && inactiveMasters.has(stock.masterSku) ? 0 : stock.available;
        if (!options.force && this.lastPushed.get(`${platform}|${shopId}|${sellerSku}`) === quantity) {
          result.unchanged += 1;
          continue;
        }
        changes.push({ sellerSku, quantity });
      }
      if (changes.length === 0) return;

      const token = await this.marketplaceIntegrationService.getValidAccessToken(shopId, platform);
      for (let i = 0; i < changes.length; i += PUSH_CHUNK) {
        const chunk = changes.slice(i, i + PUSH_CHUNK);
        try {
          const results = await adapter.updateSellableQuantity(
            token,
            chunk.map((c) => ({ itemId: '', skuId: '', sellerSku: c.sellerSku, sellableQuantity: c.quantity })),
          );
          const ok = new Set(results.filter((r) => r.success).map((r) => r.sellerSku));
          for (const c of chunk) {
            if (ok.has(c.sellerSku)) {
              this.lastPushed.set(`${platform}|${shopId}|${c.sellerSku}`, c.quantity);
              result.pushed += 1;
            } else {
              result.failed += 1;
            }
          }
        } catch (error: unknown) {
          result.failed += chunk.length;
          this.logger.warn(`Đẩy tồn ${platform} shop ${shopId} lỗi (${String(chunk.length)} SKU): ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } catch (error: unknown) {
      this.logger.warn(`Đẩy tồn ${platform} shop ${shopId} lỗi: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
