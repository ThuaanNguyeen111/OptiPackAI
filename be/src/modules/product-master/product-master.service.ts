import { HttpStatus, Inject, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { PRODUCT_MASTER_ERROR_CODES } from './product-master.errors';
import type { ProductCategory } from '../../common/enums/product-category.enum';
import { GARMENT_FOLD_CM, suggestProfile, type SuggestedProfile } from './suggest-profile';
import { ConfirmPackagingProfileDto, PackageFitQueryDto } from './dto/confirm-packaging-profile.dto';
import { ACTIVE_SELLER_SKU_FILTER, ProductMaster, ProductMasterDocument } from './schemas/product-master.schema';
import { MasterSkusService } from '../master-skus/master-skus.service';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { PackagingBag, PackagingBagDocument } from '../packaging/schemas/packaging-bag.schema';
import { OrderGroup, OrderGroupDocument } from '../order-groups/schemas/order-group.schema';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { PackingPlan, PackingPlanDocument } from '../packing/schemas/packing-plan.schema';
import { bagFits, suggestSmallestBag } from '../packaging/bag-fit.util';
import { FLAT_CATEGORIES } from '../packaging/engine/units';
import { GARMENT_FABRIC, garmentThicknessCm, thicknessWarning } from './garment-thickness';
import { isStorefrontPlatform, MarketplacePlatform, PLATFORM_LABELS } from '../marketplace-integration/enums/platform.enum';
import { MarketplaceIntegrationService } from '../marketplace-integration';
// 🔄 ĐÃ ĐỔI (29/09/2026, AURELLE_MARKETPLACE_DESIGN.md Mục 9.3 #7) —
// trước đây inject thẳng LazadaAdapter (class cụ thể) vì getProducts()
// chưa nằm trong MarketplaceAdapter interface dùng chung. Giờ interface
// ĐÃ CÓ method này (tùy chọn) — tra qua registry giống orders.service.ts,
// thêm sàn mới không cần sửa gì trong service này nữa.
import {
  MARKETPLACE_ADAPTERS,
  MarketplaceAdapter,
} from '../marketplace-integration/interfaces/marketplace-adapter.interface';
import type { LazadaProductRaw } from '../marketplace-integration/adapters/lazada.adapter';
import { formatDimsCm, formatFlatMmAsCm } from '../../common/utils/measure-format.util';
import { describeError } from '../../common/utils/log-error.util';
import { MarketplaceSkuMapping, MarketplaceSkuMappingDocument } from '../master-skus/schemas/marketplace-sku-mapping.schema';
import { normalizeSellerSku } from '../master-skus/seller-sku.util';
import { ProductModelsService, type ProductModelLean } from '../product-models/product-models.service';
import { findUnusualMeasurement, unusualMeasurementMessage } from './unusual-measurement';

/**
 * 27/11/2026 — các field HỒ SƠ KHO (số đo sau gấp/bọc + quy tắc đóng gói). Cùng 1 hàng thật bán
 * ở nhiều sàn/shop thì dùng chung 1 hồ sơ: đo 1 lần, mọi dòng product_master của hàng đó đều có.
 */
const SHARED_PROFILE_FIELDS = [
  'dimension',
  'fabric_gsm',
  'is_fragile',
  'orientation_rule',
  'max_stack_load_kg',
  'product_category',
  'zip_bag_code',
  'zip_bag_folded',
  'can_fold_in_half',
  'outer_requirement',
  'has_brand_box',
  'compressible_pct',
  'has_sharp_edges',
  'model_id', // AOFP-352 — cùng hàng thì cùng dáng
  'packaging_profile_status',
  'profile_confirmed_by',
  'profile_confirmed_at',
] as const;

type SkuRef = Pick<ProductMaster, 'platform' | 'shop_id' | 'seller_sku'>;

const MODEL_CODES = {
  required: PRODUCT_MASTER_ERROR_CODES.MODEL_REQUIRED,
  mismatch: PRODUCT_MASTER_ERROR_CODES.MODEL_CATEGORY_MISMATCH,
};

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Mã mẫu = phần trước đoạn cuối (size/màu): "TS-BASIC-L" → "TS-BASIC". Không có dấu phân cách → null. */
export function styleCode(sellerSku: string): string | null {
  const trimmed = sellerSku.trim();
  const cut = Math.max(trimmed.lastIndexOf('-'), trimmed.lastIndexOf('_'), trimmed.lastIndexOf(' '));
  return cut > 1 ? trimmed.slice(0, cut) : null;
}

function sharedProfileOf(source: ProductMaster): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of SHARED_PROFILE_FIELDS) out[field] = source[field] ?? null;
  return out;
}

// Batch size Lazada công bố cho sku_seller_list — 50 SKU/lần gọi (AURELLE
// dùng cùng giới hạn, xem AURELLE_MARKETPLACE_DESIGN.md Mục 7.5).
const PRODUCT_BATCH_SIZE = 50;

// Đồng bộ theo catalog (04/10/2026, từ main)
const CATALOG_PAGE_SIZE = 50; // tối đa của GetProducts
const CATALOG_MAX_OFFSET = 10_000; // giới hạn offset của Lazada GetProducts
const CATALOG_SYNC_OVERLAP_MS = 10 * 60 * 1000; // lùi mốc 10 phút để không lọt sản phẩm sửa sát mốc

/** Các sàn đồng bộ catalog/product master định kỳ. */
export const PRODUCT_SYNC_PLATFORMS = [
  MarketplacePlatform.LAZADA,
  MarketplacePlatform.AURELLE,
  MarketplacePlatform.CHOPHIEN,
  MarketplacePlatform.TIKI,
] as const;

export interface CatalogSyncResult {
  platform: MarketplacePlatform;
  shopId: string;
  mode: 'full' | 'incremental';
  since: Date | null;
  products: number;
  synced: number;
  complete: boolean;
  /** 21/12/2026 — số SKU bị ẩn vì sàn không còn trả (chỉ khi đồng bộ toàn bộ). */
  hiddenMissing?: number;
}

/** 21/12/2026 — SKU còn hiện trong OptiPack nhưng lần quét toàn bộ catalog sàn không thấy. */
export interface MissingOnMarketplaceRow {
  id: string;
  seller_sku: string;
  last_synced_at: Date;
}

/**
 * 21/12/2026 — chốt an toàn khi ẩn SKU sàn không còn trả: nếu số SKU sắp ẩn
 * vượt mức này (và vượt một nửa số SKU đang hiện của shop) thì coi như sàn trả
 * thiếu bất thường, không ẩn, chỉ ghi cảnh báo.
 */
const MISSING_HIDE_MIN_GUARD = 20;

export type CatalogSyncShopOutcome =
  | ({ ok: true } & CatalogSyncResult)
  | { ok: false; platform: MarketplacePlatform; shopId: string; error: string };

/** Kết quả xác nhận hồ sơ đóng gói: hồ sơ đã lưu + cảnh báo không chặn (vd độ dày lệch GSM). */
export interface PackageFit {
  /** Độ dày dùng để tính: số đo tay, hoặc tính từ GSM với quần áo; null = hàng này phải đo. */
  heightCm: number | null;
  /** Khác null = số nhập là cỡ trải phẳng; đây là cỡ sau khi gấp theo khuôn, dùng để tính và để lưu. */
  folded: { lengthCm: number; widthCm: number } | null;
  /** Túi đang dùng vừa gói, nhỏ nhất đứng đầu. */
  zipBags: { code: string; widthCm: number; lengthCm: number }[];
}

export interface ConfirmProfileResult {
  product: ProductMasterDocument;
  warnings: string[];
}

@Injectable()
export class ProductMasterService implements OnModuleInit {
  private readonly logger = new Logger(ProductMasterService.name);

  constructor(
    @InjectModel(ProductMaster.name)
    private readonly productMasterModel: Model<ProductMasterDocument>,
    @InjectModel(Order.name)
    private readonly orderModel: Model<OrderDocument>,
    @InjectModel(PackagingBag.name)
    private readonly bagModel: Model<PackagingBagDocument>,
    private readonly marketplaceIntegrationService: MarketplaceIntegrationService,
    @Inject(MARKETPLACE_ADAPTERS)
    private readonly adapters: Partial<Record<MarketplacePlatform, MarketplaceAdapter>>,
    // 22/10/2026 — gỡ cờ kẹt đóng gói khi đo xong SKU. @Optional: test cũ không đăng ký.
    @Optional() @InjectModel(OrderGroup.name) private readonly orderGroupModel?: Model<OrderGroupDocument>,
    @Optional() @InjectModel(PackingPlan.name) private readonly packingPlanModel?: Model<PackingPlanDocument>,
    // 22/10/2026 — SKU sàn trùng mã SKU nội bộ → tự nối khi vừa đồng bộ về. @Optional: test cũ.
    @Optional() private readonly masterSkusService?: MasterSkusService,
    // 27/11/2026 — tìm các dòng cùng 1 hàng thật (cùng SKU nội bộ) để dùng chung hồ sơ kho.
    @Optional() @InjectModel(MarketplaceSkuMapping.name) private readonly mappingModel?: Model<MarketplaceSkuMappingDocument>,
    // AOFP-352 — kiểm tra mô hình 3D khi xác nhận hồ sơ. @Optional: test cũ không đăng ký.
    @Optional() private readonly productModelsService?: ProductModelsService,
  ) {}

  /** 27/11/2026 — dòng đã có từ trước (chưa đo nhưng hàng cùng loại đã đo ở sàn khác) nhận hồ sơ ngay khi khởi động. */
  onModuleInit(): void {
    void this.inheritSharedProfiles({}).catch((error: unknown) => {
      this.logger.warn(`Chép hồ sơ kho dùng chung lúc khởi động thất bại: ${describeError(error)}`);
    });
  }

  /**
   * 27/11/2026 — các dòng product_master KHÁC cùng 1 hàng thật với `product`:
   *  - cùng SKU nội bộ (marketplace_sku_mappings) — kể cả mã sàn khác nhau; hoặc
   *  - chưa nối SKU nội bộ nhưng mã SKU sàn trùng (không phân biệt hoa/thường).
   * Dòng đã nối sang SKU nội bộ KHÁC thì không tính (khác hàng dù trùng mã).
   */
  async findSameProductRows(product: SkuRef & { _id: Types.ObjectId }): Promise<ProductMaster[]> {
    const norm = normalizeSellerSku(product.seller_sku);
    const refKey = (r: { platform: string; shop_id: string; seller_sku: string }): string =>
      `${r.platform}|${r.shop_id}|${normalizeSellerSku(r.seller_sku)}`;
    const own = this.mappingModel
      ? await this.mappingModel
        .findOne({ platform: product.platform, shop_id: product.shop_id, seller_sku_normalized: norm })
        .select('master_sku')
        .lean()
      : null;
    const master = own?.master_sku ?? null;
    const sameMaster = master && this.mappingModel
      ? await this.mappingModel.find({ master_sku: master }).select('platform shop_id seller_sku').lean()
      : [];
    const codes = [...new Set([product.seller_sku.trim(), norm, ...(master ? [master] : []), ...sameMaster.map((m) => m.seller_sku.trim())])];
    const candidates = await this.productMasterModel
      .find({ _id: { $ne: product._id }, seller_sku: { $in: codes } })
      .lean<(ProductMaster & { _id: Types.ObjectId })[]>();
    if (candidates.length === 0) return [];
    const sameMasterKeys = new Set(sameMaster.map(refKey));
    const candidateMappings = this.mappingModel
      ? await this.mappingModel
        .find({ $or: candidates.map((c) => ({ platform: c.platform, shop_id: c.shop_id, seller_sku_normalized: normalizeSellerSku(c.seller_sku) })) })
        .select('platform shop_id seller_sku master_sku')
        .lean()
      : [];
    const masterOf = new Map(candidateMappings.map((m) => [refKey(m), m.master_sku]));
    return candidates.filter((c) => {
      if (sameMasterKeys.has(refKey(c))) return true;
      const cMaster = masterOf.get(refKey(c));
      if (cMaster) return master !== null && cMaster === master;
      // Dòng chưa nối: cùng mã SKU sàn, hoặc mã trùng đúng SKU nội bộ của dòng gốc.
      const cNorm = normalizeSellerSku(c.seller_sku);
      return cNorm === norm || (master !== null && cNorm === normalizeSellerSku(master));
    });
  }

  /** 27/11/2026 — vừa xác nhận số đo 1 dòng → chép hồ sơ sang mọi dòng cùng hàng (best-effort). */
  private async shareProfileToSameProduct(source: ProductMasterDocument): Promise<number> {
    try {
      const rows = await this.findSameProductRows(source);
      if (rows.length === 0) return 0;
      await this.productMasterModel.updateMany(
        { _id: { $in: rows.map((r) => (r as ProductMaster & { _id: Types.ObjectId })._id) } },
        { $set: sharedProfileOf(source) },
      );
      for (const row of rows) await this.releasePackingBlocks(row);
      this.logger.log(
        `Hồ sơ kho SKU ${source.seller_sku} dùng chung cho ${String(rows.length)} dòng cùng hàng: ${rows.map((r) => `${r.platform}/${r.shop_id}/${r.seller_sku}`).join(', ')}.`,
      );
      return rows.length;
    } catch (error: unknown) {
      this.logger.warn(`Chép hồ sơ kho SKU ${source.seller_sku} sang dòng cùng hàng thất bại: ${describeError(error)}`);
      return 0;
    }
  }

  /**
   * 27/11/2026 — dòng CHƯA ĐO mà hàng cùng loại đã đo ở sàn/shop khác → nhận hồ sơ mới nhất.
   * Gọi sau mỗi lần đồng bộ catalog (SKU mới kéo về) và lúc khởi động. Trả số dòng đã nhận.
   */
  async inheritSharedProfiles(filter: Record<string, unknown>): Promise<number> {
    const pending = await this.productMasterModel
      .find({ ...filter, packaging_profile_status: 'needs_measurement', retired: { $ne: true } })
      .select('_id platform shop_id seller_sku')
      .lean<(SkuRef & { _id: Types.ObjectId })[]>();
    let inherited = 0;
    for (const row of pending) {
      const source = (await this.findSameProductRows(row))
        .filter((r) => r.packaging_profile_status === 'ready')
        .sort((a, b) => (b.profile_confirmed_at?.getTime() ?? 0) - (a.profile_confirmed_at?.getTime() ?? 0))[0];
      if (!source) continue;
      await this.productMasterModel.updateOne(
        { _id: row._id, packaging_profile_status: 'needs_measurement' },
        { $set: sharedProfileOf(source) },
      );
      await this.releasePackingBlocks(row);
      inherited += 1;
    }
    if (inherited > 0) this.logger.log(`Đã chép hồ sơ kho dùng chung cho ${String(inherited)} SKU chưa đo (cùng hàng đã đo ở sàn/shop khác).`);
    return inherited;
  }

  /**
   * Convenience wrapper (2026-09-09) — lấy danh sách SKU CẦN đồng bộ
   * TRỰC TIẾP từ đơn hàng thật đã có trong collection `orders`, thay vì
   * đồng bộ TOÀN BỘ catalog của shop (có thể có sản phẩm chưa từng bán
   * qua hệ thống này — không cần tốn quota API cho SKU không liên
   * quan tới bài toán đóng gói thực tế).
   */
  async syncProductsForShopFromOrders(
    platform: MarketplacePlatform,
    shopId: string,
  ): Promise<{ synced: number }> {
    const skus = await this.orderModel.distinct('items.sku', { platform, shop_id: shopId });
    if (skus.length === 0) {
      this.logger.log(`Shop ${shopId} (${platform}) chưa có SKU nào trong đơn hàng — bỏ qua lượt đồng bộ.`);
      return { synced: 0 };
    }
    return this.syncProductsForShop(platform, shopId, skus);
  }

  /**
   * Đồng bộ kích thước/cân nặng sản phẩm cho 1 shop — gọi định kỳ 1
   * lần/ngày (KHÔNG mỗi lần AI tính, xem CLAUDE.md mục Product Master
   * Data), hoặc gọi tay qua endpoint admin khi cần refresh sớm.
   *
   * Chia batch 50 SKU/lần (Rule tối ưu tương tự vòng lặp sync đơn) và
   * ghi bằng bulkWrite() — Rule #14 (CLAUDE.md), KHÔNG lặp N lần
   * updateOne riêng lẻ cho từng SKU.
   */
  async syncProductsForShop(
    platform: MarketplacePlatform,
    shopId: string,
    sellerSkus: string[],
  ): Promise<{ synced: number }> {
    const adapter = this.adapters[platform];
    if (!adapter?.getProducts) {
      throw new AppException(
        PRODUCT_MASTER_ERROR_CODES.UNSUPPORTED_PLATFORM,
        `Sàn ${PLATFORM_LABELS[platform]} chưa hỗ trợ đồng bộ sản phẩm (adapter chưa implement getProducts).`,
        HttpStatus.NOT_IMPLEMENTED,
        { platform },
      );
    }

    // getValidAccessToken tự tra shop + tự refresh nếu token sắp hết
    // hạn — ĐÚNG signature thật (shopId, platform), không cần gọi
    // getConnectedShop() trước như bản nháp đầu (đã verify lại theo
    // đúng code thật của marketplace-integration.service.ts).
    const accessToken = await this.marketplaceIntegrationService.getValidAccessToken(
      shopId,
      platform,
    );

    let synced = 0;
    const now = new Date();

    for (let i = 0; i < sellerSkus.length; i += PRODUCT_BATCH_SIZE) {
      const batch = sellerSkus.slice(i, i + PRODUCT_BATCH_SIZE);
      const rawProducts = await adapter.getProducts(accessToken, batch);
      synced += await this.upsertProducts(platform, shopId, rawProducts, now);
    }

    this.logger.log(`Đồng bộ Product Master (${platform}) cho shop ${shopId}: ${String(synced)} SKU.`);
    return { synced };
  }

  /**
   * 04/10/2026 (từ main) — ĐỒNG BỘ THEO CATALOG CỦA SHOP (không phụ thuộc đơn
   * hàng): SKU mới / vừa đổi mã có trong hệ thống ngay cả khi chưa ai đặt.
   * Mặc định TĂNG DẦN theo `last_product_synced_at` (lùi 10 phút); `full`
   * hoặc chưa từng đồng bộ → lấy toàn bộ. Chỉ ghi mốc khi quét hết trang.
   * Ghi theo cùng quy tắc với đồng bộ theo đơn (`upsertProducts`).
   */
  async syncCatalogForShop(
    platform: MarketplacePlatform,
    shopId: string,
    options: { full?: boolean } = {},
  ): Promise<CatalogSyncResult> {
    const adapter = this.adapters[platform];
    if (!adapter?.listProductsPage) {
      throw new AppException(
        PRODUCT_MASTER_ERROR_CODES.UNSUPPORTED_PLATFORM,
        `Sàn ${PLATFORM_LABELS[platform]} chưa hỗ trợ đồng bộ catalog sản phẩm.`,
        HttpStatus.NOT_IMPLEMENTED,
        { platform },
      );
    }
    const shop = await this.marketplaceIntegrationService.getConnectedShop(shopId, platform);
    const accessToken = await this.marketplaceIntegrationService.getValidAccessToken(
      shopId,
      platform,
    );
    const startedAt = new Date();
    const last = shop.last_product_synced_at;
    const since =
      options.full || !last ? null : new Date(last.getTime() - CATALOG_SYNC_OVERLAP_MS);

    let offset = 0;
    let products = 0;
    let synced = 0;
    let complete = true;
    for (;;) {
      const page = await adapter.listProductsPage(accessToken, {
        updatedAfter: since,
        offset,
        limit: CATALOG_PAGE_SIZE,
      });
      products += page.products.length;
      synced += await this.upsertProducts(platform, shopId, page.products, startedAt);
      if (!(page.hasMore ?? page.products.length >= CATALOG_PAGE_SIZE)) break;
      offset += CATALOG_PAGE_SIZE;
      if (offset >= CATALOG_MAX_OFFSET) {
        complete = false;
        this.logger.warn(
          `Catalog shop ${shopId} (${platform}) vượt giới hạn offset ${String(CATALOG_MAX_OFFSET)} — dừng, giữ mốc cũ để lần sau quét lại.`,
        );
        break;
      }
    }

    if (complete) {
      await this.marketplaceIntegrationService.markShopProductsSynced(shop._id, startedAt);
    }
    // 21/12/2026 — Lazada / Tiki xoá hẳn sản phẩm thì GetProducts không trả nữa (AURELLE
    // vẫn trả `inactive`), nên chỉ lần quét TOÀN BỘ và quét hết trang mới biết SKU nào đã mất.
    const hiddenMissing =
      !since && complete ? await this.hideMissingOnMarketplace(platform, shopId, startedAt, products) : 0;
    this.logger.log(
      `Đồng bộ catalog shop ${shopId} (${platform}, ${since ? 'tăng dần' : 'toàn bộ'}): ${String(products)} sản phẩm, ${String(synced)} SKU ghi mới/cập nhật${hiddenMissing > 0 ? `, ẩn ${String(hiddenMissing)} SKU sàn không còn` : ''}.`,
    );
    return { platform, shopId, mode: since ? 'incremental' : 'full', since, products, synced, complete, hiddenMissing };
  }

  /** SKU đang hiện của shop mà lần quét toàn bộ bắt đầu lúc `seenSince` không chạm tới. */
  private missingFilter(platform: MarketplacePlatform, shopId: string, seenSince: Date): Record<string, unknown> {
    return {
      platform,
      shop_id: shopId,
      marketplace_status: { $ne: 'inactive' },
      $or: [{ last_synced_at: { $lt: seenSince } }, { last_synced_at: null }],
    };
  }

  /**
   * 21/12/2026 — ẩn SKU sàn không còn trên sàn: `marketplace_status` = 'inactive' (cùng
   * cách AURELLE xoá biến thể) + `missing_on_marketplace_at`. Không xoá hồ sơ — đơn cũ,
   * lô, sổ kho vẫn tra được; sàn trả lại SKU thì `upsertProducts` tự hiện lại.
   */
  private async hideMissingOnMarketplace(
    platform: MarketplacePlatform,
    shopId: string,
    seenSince: Date,
    productsFetched: number,
  ): Promise<number> {
    if (productsFetched === 0) {
      this.logger.warn(`Catalog shop ${shopId} (${platform}) trả 0 sản phẩm — không ẩn SKU nào (có thể lỗi quyền / token).`);
      return 0;
    }
    const filter = this.missingFilter(platform, shopId, seenSince);
    const [missing, visible] = await Promise.all([
      this.productMasterModel.countDocuments(filter),
      this.productMasterModel.countDocuments({ platform, shop_id: shopId, marketplace_status: { $ne: 'inactive' } }),
    ]);
    if (missing === 0) return 0;
    if (missing > MISSING_HIDE_MIN_GUARD && missing * 2 > visible) {
      this.logger.warn(
        `Catalog shop ${shopId} (${platform}): ${String(missing)}/${String(visible)} SKU không thấy trên sàn — quá nhiều, không ẩn. Kiểm tra lại rồi chạy scripts/hide-deleted-marketplace-skus.ts.`,
      );
      return 0;
    }
    const result = await this.productMasterModel.updateMany(filter, {
      $set: { marketplace_status: 'inactive', missing_on_marketplace_at: new Date() },
    });
    return result.modifiedCount;
  }

  /**
   * 21/12/2026 — CHỈ ĐỌC: quét toàn bộ catalog sàn (không ghi gì) và trả các SKU đang hiện
   * trong OptiPack mà sàn không còn trả. Dùng cho bước chạy thử của
   * scripts/hide-deleted-marketplace-skus.ts.
   */
  async previewMissingOnMarketplace(
    platform: MarketplacePlatform,
    shopId: string,
  ): Promise<{ products: number; complete: boolean; missing: MissingOnMarketplaceRow[] }> {
    const adapter = this.adapters[platform];
    if (!adapter?.listProductsPage) return { products: 0, complete: false, missing: [] };
    const accessToken = await this.marketplaceIntegrationService.getValidAccessToken(shopId, platform);
    const seen = new Set<string>();
    let offset = 0;
    let products = 0;
    let complete = true;
    for (;;) {
      const page = await adapter.listProductsPage(accessToken, { updatedAfter: null, offset, limit: CATALOG_PAGE_SIZE });
      products += page.products.length;
      for (const product of page.products) {
        for (const sku of product.skus) if (sku.SellerSku) seen.add(sku.SellerSku);
      }
      if (!(page.hasMore ?? page.products.length >= CATALOG_PAGE_SIZE)) break;
      offset += CATALOG_PAGE_SIZE;
      if (offset >= CATALOG_MAX_OFFSET) {
        complete = false;
        break;
      }
    }
    const rows = await this.productMasterModel
      .find({ platform, shop_id: shopId, marketplace_status: { $ne: 'inactive' } })
      .select('seller_sku last_synced_at')
      .lean();
    const missing = rows
      .filter((row) => !seen.has(row.seller_sku))
      .map((row) => ({ id: String(row._id), seller_sku: row.seller_sku, last_synced_at: row.last_synced_at }));
    return { products, complete, missing };
  }

  /** Đồng bộ catalog cho mọi shop đang kết nối của các sàn hỗ trợ; lỗi 1 shop không chặn shop khác. */
  async syncCatalogAllShops(options: { full?: boolean } = {}): Promise<CatalogSyncShopOutcome[]> {
    const results: CatalogSyncShopOutcome[] = [];
    for (const platform of PRODUCT_SYNC_PLATFORMS) {
      if (!this.adapters[platform]?.listProductsPage) continue;
      const shops = await this.marketplaceIntegrationService.listConnectedShops(platform);
      for (const shop of shops) {
        try {
          results.push({ ok: true, ...(await this.syncCatalogForShop(platform, shop.shop_id, options)) });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.error(`Đồng bộ catalog shop ${shop.shop_id} (${platform}) thất bại, bỏ qua, tiếp tục shop khác: ${describeError(error)}`);
          results.push({ ok: false, platform, shopId: shop.shop_id, error: message });
        }
      }
    }
    // 27/11/2026 — bắt cả SKU vừa được nối tay vào SKU nội bộ đã đo (đồng bộ tăng dần không chạm tới).
    await this.inheritSharedProfiles({}).catch((error: unknown) => {
      this.logger.warn(`Chép hồ sơ kho dùng chung sau đồng bộ catalog thất bại: ${describeError(error)}`);
    });
    return results;
  }

  /**
   * Ghi product_master cho danh sách sản phẩm từ sàn (dùng chung cho đồng bộ
   * theo đơn và theo catalog). Số đo sàn chỉ vào `marketplace_dimension` —
   * `dimension` + trạng thái `ready` CHỈ do kho xác nhận
   * (`confirmPackagingProfile`). Quyết định 04/10/2026 khi gộp main: bỏ
   * `manual_override` và mặc định 20 cm/0,5 kg của main.
   */
  private async upsertProducts(
    platform: MarketplacePlatform,
    shopId: string,
    rawProducts: LazadaProductRaw[],
    now: Date,
  ): Promise<number> {
    const skus = rawProducts.flatMap((product) => product.skus).filter((sku) => Boolean(sku.SellerSku));
    const bulkOps = skus
      .map((sku) => ({
        updateOne: {
          filter: { platform, shop_id: shopId, seller_sku: sku.SellerSku },
          update: {
            $set: {
              // 22/10/2026 — sàn báo ngừng bán thì ẩn SKU khỏi các danh sách vận hành.
              marketplace_status: sku.Status === 'inactive' ? ('inactive' as const) : sku.Status === 'active' ? ('active' as const) : null,
              marketplace_dimension: {
                // Sàn trả STRING — parse về number. Thiếu/lỗi giữ undefined để
                // hồ sơ ở needs_measurement thay vì bịa kích thước.
                package_length_cm: this.parseDimension(sku.package_length),
                package_width_cm: this.parseDimension(sku.package_width),
                package_height_cm: this.parseDimension(sku.package_height),
                package_weight_kg: this.parseWeight(sku.package_weight ?? sku.product_weight),
              },
              last_synced_at: now,
              // 21/12/2026 — sàn trả lại SKU → hết đánh dấu "không còn trên sàn".
              missing_on_marketplace_at: null,
            },
            // Chỉ đặt lúc tạo mới — không reset hồ sơ kho đã xác nhận (lỗi 21/09).
            $setOnInsert: { packaging_profile_status: 'needs_measurement' as const },
          },
          upsert: true,
        },
      }));
    if (bulkOps.length === 0) return 0;
    const result = await this.productMasterModel.bulkWrite(bulkOps);
    // 22/10/2026 — AURELLE đặt SKU đúng quy tắc mà OptiPack chưa có SKU nội bộ → tự tạo trước khi nối.
    if (isStorefrontPlatform(platform)) {
      await this.autoCreateMasters(rawProducts);
    }
    await this.autoMap(platform, shopId, skus.filter((sku) => sku.Status !== 'inactive').map((sku) => sku.SellerSku));
    // 27/11/2026 — SKU vừa kéo về mà hàng cùng loại đã đo ở sàn khác → nhận luôn số đo, không bắt đo lại.
    await this.inheritSharedProfiles({ platform, shop_id: shopId, seller_sku: { $in: skus.map((sku) => sku.SellerSku) } }).catch((error: unknown) => {
      this.logger.warn(`Chép hồ sơ kho dùng chung shop ${shopId} (${platform}) thất bại: ${describeError(error)}`);
    });
    return result.upsertedCount + result.modifiedCount;
  }

  private async autoCreateMasters(rawProducts: LazadaProductRaw[]): Promise<void> {
    if (!this.masterSkusService) return;
    try {
      await this.masterSkusService.autoCreateFromSellerSkus(
        rawProducts.flatMap((product) =>
          product.skus
            .filter((sku) => Boolean(sku.SellerSku) && sku.Status !== 'inactive')
            .map((sku) => ({ sellerSku: sku.SellerSku, name: product.attributes?.name ?? null }))),
      );
    } catch (error: unknown) {
      this.logger.warn(`Tự tạo SKU nội bộ từ AURELLE thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** 22/10/2026 — tự nối SKU sàn với SKU nội bộ cùng mã (best-effort, không chặn đồng bộ). */
  private async autoMap(platform: MarketplacePlatform, shopId: string, sellerSkus: string[]): Promise<void> {
    if (!this.masterSkusService || sellerSkus.length === 0) return;
    try {
      await this.masterSkusService.autoMapSellerSkus(platform, shopId, sellerSkus);
    } catch (error: unknown) {
      this.logger.warn(`Tự nối SKU shop ${shopId} (${platform}) thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 22/10/2026 — Admin đánh dấu SKU sàn NGỪNG DÙNG (VD mã cũ của sản phẩm đã xoá/tạo lại):
   * ẩn khỏi "SKU chưa gán", "Chưa đo", "SKU chưa nối", đẩy tồn. Không xoá hồ sơ (đơn cũ
   * vẫn tra được). retired=false để dùng lại.
   */
  async setRetired(id: string, retired: boolean, onlyThis = false): Promise<ProductMasterDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(PRODUCT_MASTER_ERROR_CODES.INVALID_ID, 'Mã không hợp lệ.', HttpStatus.BAD_REQUEST, { id });
    }
    const updated = await this.productMasterModel.findByIdAndUpdate(
      id,
      { $set: { retired, retired_at: retired ? new Date() : null } },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new AppException(PRODUCT_MASTER_ERROR_CODES.NOT_FOUND, `Không tìm thấy hồ sơ sản phẩm "${id}".`, HttpStatus.NOT_FOUND, { id });
    }
    this.logger.log(`SKU ${updated.seller_sku} (shop ${updated.shop_id}) ${retired ? 'ngừng dùng' : 'dùng lại'}.`);
    // 27/11/2026 — màn danh sách gộp 1 dòng/hàng → ngừng dùng / dùng lại áp cho mọi sàn của hàng đó
    // (onlyThis = chỉ dòng này, khi muốn ngừng riêng 1 sàn).
    if (!onlyThis) {
      try {
        const same = await this.findSameProductRows(updated);
        if (same.length > 0) {
          await this.productMasterModel.updateMany(
            { _id: { $in: same.map((r) => (r as ProductMaster & { _id: Types.ObjectId })._id) } },
            { $set: { retired, retired_at: retired ? new Date() : null } },
          );
          this.logger.log(`… áp cho ${String(same.length)} dòng cùng hàng ở sàn/shop khác.`);
        }
      } catch (error: unknown) {
        this.logger.warn(`Áp ngừng dùng/dùng lại cho dòng cùng hàng của SKU ${updated.seller_sku} thất bại: ${describeError(error)}`);
      }
    }
    return updated;
  }

  /**
   * 27/11/2026 — gộp các dòng product_master CÙNG 1 HÀNG (cùng SKU nội bộ, hoặc trùng mã khi chưa
   * nối) thành 1 nhóm cho màn danh sách. Dòng đại diện = dòng đã đo mới nhất, không có thì dòng đầu.
   */
  async groupSameProduct<T extends SkuRef & Partial<ProductMaster>>(rows: T[]): Promise<{ representative: T; members: T[] }[]> {
    if (rows.length === 0) return [];
    const refKey = (r: { platform: string; shop_id: string; seller_sku: string }): string =>
      `${r.platform}|${r.shop_id}|${normalizeSellerSku(r.seller_sku)}`;
    const mappings = this.mappingModel
      ? await this.mappingModel
        .find({ $or: rows.map((r) => ({ platform: r.platform, shop_id: r.shop_id, seller_sku_normalized: normalizeSellerSku(r.seller_sku) })) })
        .select('platform shop_id seller_sku master_sku')
        .lean()
      : [];
    const masterOf = new Map(mappings.map((m) => [refKey(m), m.master_sku]));
    const groups = new Map<string, T[]>();
    for (const row of rows) {
      const key = normalizeSellerSku(masterOf.get(refKey(row)) ?? row.seller_sku);
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    return [...groups.values()].map((members) => {
      const ready = members
        .filter((m) => m.packaging_profile_status === 'ready')
        .sort((a, b) => (b.profile_confirmed_at?.getTime() ?? 0) - (a.profile_confirmed_at?.getTime() ?? 0));
      const representative = ready[0] ?? members[0];
      if (!representative) throw new Error('Nhóm SKU rỗng'); // không xảy ra: mỗi nhóm có ≥ 1 dòng
      return { representative, members };
    });
  }

  /**
   * Danh sách hồ sơ SKU (màn "SKU cần đo" + tra cứu). Gộp 2 phiên bản:
   * lọc trạng thái/shop (thi_dev) + tìm theo SKU (main). `.lean()`, tối đa 200.
   */
  async listProfiles(filter: {
    status?: 'needs_measurement' | 'ready';
    shopId?: string;
    search?: string;
    includeRetired?: boolean;
  }): Promise<ProductMaster[]> {
    // 22/10/2026 — mặc định bỏ SKU sàn đã ngừng bán / ngừng dùng.
    const query: Record<string, unknown> = filter.includeRetired ? {} : { ...ACTIVE_SELLER_SKU_FILTER };
    // Hồ sơ tạo trước khi có mặc định không có trường này (66 SKU ngày 22/11) — engine coi là chưa đo, danh sách "cần đo" cũng phải hiện.
    if (filter.status) query.packaging_profile_status = filter.status === 'ready' ? 'ready' : { $ne: 'ready' };
    if (filter.shopId) query.shop_id = filter.shopId;
    if (filter.search) {
      // escape ký tự đặc biệt regex — tránh lỗi/ReDoS khi user gõ "(" hay "*"
      const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.seller_sku = { $regex: escaped, $options: 'i' };
    }
    return this.productMasterModel.find(query).sort({ seller_sku: 1 }).limit(200).lean();
  }

  async getProduct(id: string): Promise<ProductMasterDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        PRODUCT_MASTER_ERROR_CODES.INVALID_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }
    const doc = await this.productMasterModel.findById(id);
    if (!doc) {
      throw new AppException(
        PRODUCT_MASTER_ERROR_CODES.NOT_FOUND,
        `Không tìm thấy sản phẩm với id "${id}".`,
        HttpStatus.NOT_FOUND,
        { id },
      );
    }
    return doc;
  }

  /**
   * BỔ SUNG (21/09/2026, Bước 0) — kho/Admin xác nhận đã đo SKU sau
   * gấp/bọc (giày đo nguyên hộp). Đây là writer DUY NHẤT của `dimension`
   * và trạng thái `ready`; sync sàn chỉ ghi `marketplace_dimension`.
   */
  async confirmPackagingProfile(
    id: string,
    userId: string,
    dto: ConfirmPackagingProfileDto,
  ): Promise<ConfirmProfileResult> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        PRODUCT_MASTER_ERROR_CODES.INVALID_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }

    if (dto.can_fold_in_half === true && !FLAT_CATEGORIES.has(dto.product_category)) {
      throw new AppException(
        PRODUCT_MASTER_ERROR_CODES.FOLD_NOT_ALLOWED,
        'Chỉ quần áo mới gập đôi được — giày, dép, phụ kiện và hàng khác không gập: bỏ chọn "có thể gập đôi".',
        HttpStatus.UNPROCESSABLE_ENTITY,
        { productCategory: dto.product_category },
      );
    }
    // 07/12/2026 (rà nhập bậy 10.8) — số đo bất thường so với loại hàng (VD áo thun 300 cm, 80 kg do gõ thừa số 0):
    // hỏi lại thay vì lưu thẳng; xác nhận đúng (confirm_unusual_size) thì lưu như thường.
    if (dto.confirm_unusual_size !== true) {
      const unusual = findUnusualMeasurement(dto.product_category, {
        lengthCm: dto.length_cm,
        widthCm: dto.width_cm,
        heightCm: dto.height_cm ?? null,
        weightKg: dto.weight_kg,
      });
      if (unusual) {
        throw new AppException(PRODUCT_MASTER_ERROR_CODES.UNUSUAL_MEASUREMENT, unusualMeasurementMessage(unusual), HttpStatus.UNPROCESSABLE_ENTITY, {
          ...unusual,
        });
      }
    }
    // (13/11/2026) GSM chỉ có nghĩa với quần áo; bỏ trống độ dày thì tính từ GSM (PACKAGING_STANDARD §5.2).
    const fabricGsm = GARMENT_FABRIC[dto.product_category] ? (dto.fabric_gsm ?? null) : null;
    const measuredCm = dto.height_cm ?? null;
    const heightCm = measuredCm ?? garmentThicknessCm(dto.product_category, fabricGsm);
    if (heightCm === null) {
      throw new AppException(
        PRODUCT_MASTER_ERROR_CODES.HEIGHT_REQUIRED,
        'Chỉ quần áo mới được bỏ trống độ dày (hệ thống tính từ GSM) — hàng này phải đo chiều cao.',
        HttpStatus.UNPROCESSABLE_ENTITY,
        { productCategory: dto.product_category },
      );
    }
    const zipBagCode = dto.zip_bag_code ?? null;
    if (zipBagCode !== null) {
      const bag = await this.bagModel.findOne({ code: zipBagCode, is_active: true }).lean();
      if (!bag) {
        throw new AppException(
          PRODUCT_MASTER_ERROR_CODES.ZIP_BAG_NOT_FOUND,
          `Không có túi zip "${zipBagCode}" đang dùng trong danh mục.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          { zipBagCode },
        );
      }
      const pkg = { length_cm: dto.length_cm, width_cm: dto.width_cm, height_cm: heightCm };
      if (!bagFits(pkg, bag)) {
        const suggested = await this.suggestZipBag(pkg);
        throw new AppException(
          PRODUCT_MASTER_ERROR_CODES.ZIP_BAG_TOO_SMALL,
          `Túi "${zipBagCode}" (${formatFlatMmAsCm(bag.width_mm, bag.length_mm)}) không vừa gói ${formatDimsCm(dto.length_cm, dto.width_cm, heightCm)}.` +
            (suggested ? ` Gợi ý: túi "${suggested}".` : ' Không túi nào trong danh mục đủ lớn — thêm túi lớn hơn.'),
          HttpStatus.UNPROCESSABLE_ENTITY,
          { zipBagCode, suggestedZipBagCode: suggested },
        );
      }
    }

    // AOFP-352 (R1, R2) — hồ sơ ready phải có mô hình 3D hợp loại. Mô hình đã ngừng dùng chỉ giữ được nếu SKU đang dùng sẵn.
    // App mobile chưa gửi model_id: giữ mô hình đang gắn nếu còn hợp loại, không thì lấy mô hình theo loại.
    let modelId = dto.model_id ? new Types.ObjectId(dto.model_id) : null;
    if (this.productModelsService) {
      const current = await this.productMasterModel.findById(id).select('model_id').lean();
      modelId = (await this.productModelsService.resolveForConfirm(dto.model_id ?? null, dto.product_category, current?.model_id, MODEL_CODES))._id;
    }

    const updated = await this.productMasterModel.findByIdAndUpdate(
      id,
      {
        $set: {
          ...(modelId ? { model_id: modelId } : {}),
          dimension: {
            package_length_cm: dto.length_cm,
            package_width_cm: dto.width_cm,
            package_height_cm: heightCm,
            package_weight_kg: dto.weight_kg,
          },
          fabric_gsm: fabricGsm,
          is_fragile: dto.is_fragile,
          orientation_rule: dto.orientation_rule,
          max_stack_load_kg: dto.max_stack_load_kg ?? null,
          product_category: dto.product_category,
          zip_bag_code: zipBagCode,
          zip_bag_folded: zipBagCode !== null && dto.zip_bag_folded === true,
          can_fold_in_half: dto.can_fold_in_half === true,
          outer_requirement: dto.outer_requirement ?? null,
          has_brand_box: dto.has_brand_box === true,
          // Hàng dễ vỡ không ép.
          compressible_pct: dto.is_fragile ? null : (dto.compressible_pct ?? null),
          has_sharp_edges: dto.has_sharp_edges === true,
          packaging_profile_status: 'ready',
          profile_confirmed_by: new Types.ObjectId(userId),
          profile_confirmed_at: new Date(),
        },
      },
      { returnDocument: 'after', runValidators: true },
    );

    if (!updated) {
      throw new AppException(
        PRODUCT_MASTER_ERROR_CODES.NOT_FOUND,
        `Không tìm thấy hồ sơ sản phẩm "${id}".`,
        HttpStatus.NOT_FOUND,
        { id },
      );
    }
    this.logger.log(`Xác nhận hồ sơ đóng gói SKU ${updated.seller_sku} (shop ${updated.shop_id}).`);
    await this.releasePackingBlocks(updated);
    // 27/11/2026 — cùng 1 hàng ở sàn/shop khác dùng chung số đo vừa xác nhận.
    await this.shareProfileToSameProduct(updated);
    // Chỉ cảnh báo khi kho tự nhập độ dày; bỏ trống (kể cả null) thì độ dày vừa tính từ GSM.
    const warning = measuredCm === null ? null : thicknessWarning(dto.product_category, fabricGsm, measuredCm);
    return { product: updated, warnings: warning === null ? [] : [warning] };
  }

  /**
   * AOFP-352 (R4) — đổi mô hình 3D cho SKU, không đụng số đo / `profile_confirmed_at` (dáng không ảnh hưởng phép tính).
   * Các dòng cùng hàng ở sàn/shop khác đổi theo, như hồ sơ kho dùng chung.
   */
  async setModel(id: string, modelId: string): Promise<ProductMasterDocument> {
    const product = await this.getProduct(id);
    if (this.productModelsService) {
      await this.productModelsService.assertAttachable(modelId, product.product_category, product.model_id, MODEL_CODES);
    }
    product.model_id = new Types.ObjectId(modelId);
    await product.save();
    const rows = await this.findSameProductRows(product);
    if (rows.length > 0) {
      await this.productMasterModel.updateMany(
        { _id: { $in: rows.map((r) => (r as ProductMaster & { _id: Types.ObjectId })._id) } },
        { $set: { model_id: product.model_id } },
      );
    }
    return product;
  }

  /**
   * AOFP-352 (Q9) — gợi ý mô hình: dòng cùng hàng (cùng SKU nội bộ) → SKU cùng mã mẫu trong shop → mô hình theo loại.
   * Không kế thừa ngầm: người dùng bấm chọn.
   */
  async modelSuggestions(id: string): Promise<{ model: ProductModelLean; reason: 'same_product' | 'same_style' | 'category'; sellerSku: string | null }[]> {
    const models = this.productModelsService;
    if (!models) return [];
    const product = await this.getProduct(id);
    const out: { modelId: string; reason: 'same_product' | 'same_style' | 'category'; sellerSku: string | null }[] = [];
    const seen = new Set<string>();
    const push = (modelId: Types.ObjectId | null | undefined, reason: (typeof out)[number]['reason'], sellerSku: string | null): void => {
      if (!modelId || seen.has(modelId.toString())) return;
      seen.add(modelId.toString());
      out.push({ modelId: modelId.toString(), reason, sellerSku });
    };
    for (const row of await this.findSameProductRows(product)) {
      push(row.model_id, 'same_product', row.seller_sku);
    }
    const style = styleCode(product.seller_sku);
    if (style) {
      const siblings = await this.productMasterModel
        .find({
          _id: { $ne: product._id },
          platform: product.platform,
          shop_id: product.shop_id,
          model_id: { $ne: null },
          seller_sku: { $regex: `^${escapeRegex(style)}[-_ ]`, $options: 'i' },
        })
        .select('seller_sku model_id')
        .limit(20)
        .lean();
      for (const s of siblings) push(s.model_id, 'same_style', s.seller_sku);
    }
    const byCategory = await models.findCategoryModel(product.product_category);
    push(byCategory?._id, 'category', null);
    const snapshots = await Promise.all(
      out.map(async (o) => ({ ...o, model: await models.findById(o.modelId).catch(() => null) })),
    );
    return snapshots
      .filter((o): o is typeof o & { model: ProductModelLean } => o.model !== null && o.model.status === 'active')
      .map(({ model, reason, sellerSku }) => ({ model, reason, sellerSku }));
  }

  /**
   * 22/10/2026 — nhóm đã lấy xong nhưng kẹt đóng gói vì chờ đúng SKU này: gỡ kế hoạch
   * `failed` (thành superseded) + xoá cờ kẹt → cron đóng gói tự tính lại trong ~10 s.
   * Nhóm còn SKU khác chưa đo sẽ kẹt lại với danh sách SKU mới. Best-effort: lỗi chỉ log,
   * KHÔNG làm hỏng việc lưu số đo.
   */
  private async releasePackingBlocks(product: SkuRef): Promise<number> {
    if (!this.orderGroupModel || !this.packingPlanModel) return 0;
    try {
      const groups = await this.orderGroupModel
        .find({
          platform: product.platform,
          shop_id: product.shop_id,
          packing_blocked_skus: product.seller_sku,
          fulfillment_status: GroupFulfillmentStatus.PICKED,
        })
        .select('_id')
        .lean();
      if (groups.length === 0) return 0;
      const ids = groups.map((g) => g._id);
      await this.packingPlanModel.updateMany(
        { order_group_id: { $in: ids }, is_active: true, status: 'failed' },
        { $set: { is_active: false, status: 'superseded' } },
      );
      await this.orderGroupModel.updateMany(
        { _id: { $in: ids } },
        { $set: { packing_blocked_reason: null, packing_blocked_skus: [], packing_blocked_at: null } },
      );
      this.logger.log(
        `SKU ${product.seller_sku} đã đo — gỡ kẹt ${String(ids.length)} nhóm đơn, chờ tính lại kế hoạch đóng gói.`,
      );
      return ids.length;
    } catch (error: unknown) {
      this.logger.warn(
        `Gỡ kẹt đóng gói sau khi đo SKU ${product.seller_sku} thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 0;
    }
  }

  /** Mã túi zip nhỏ nhất (theo diện tích) còn vừa gói đã đo (cm); null nếu không túi nào vừa. */
  async suggestZipBag(pkg: { length_cm: number; width_cm: number; height_cm: number }): Promise<string | null> {
    const bags = await this.bagModel.find({ is_active: true }).select('code width_mm length_mm').lean();
    return suggestSmallestBag(pkg, bags)?.code ?? null;
  }

  /** Hồ sơ điền sẵn cho form từ các SKU đã đo cùng loại hàng — không ghi gì. */
  async profileSuggestion(id: string, category: ProductCategory): Promise<SuggestedProfile | null> {
    const product = await this.getProduct(id);
    const measured = await this.productMasterModel
      .find({ ...ACTIVE_SELLER_SKU_FILTER, packaging_profile_status: 'ready', product_category: category, _id: { $ne: product._id } })
      .select('seller_sku product_category dimension fabric_gsm is_fragile orientation_rule max_stack_load_kg can_fold_in_half outer_requirement')
      .lean();
    return suggestProfile(product.seller_sku, category, measured);
  }

  /** Form hồ sơ hỏi trong lúc gõ số đo: cùng phép tính độ dày và túi zip như lúc lưu, không ghi gì. */
  async packageFit(dto: PackageFitQueryDto): Promise<PackageFit> {
    const thickness = garmentThicknessCm(dto.product_category, dto.fabric_gsm ?? null);
    const measured = dto.height_cm ?? thickness;
    if (measured === null) return { heightCm: null, folded: null, zipBags: [] };
    const bags = await this.bagModel.find({ is_active: true }).select('code width_mm length_mm').lean();
    const fits = (pkg: { length_cm: number; width_cm: number; height_cm: number }): typeof bags => bags.filter((bag) => bagFits(pkg, bag));
    // Quần áo mà không túi nào chứa nổi dài × rộng thì đó là cỡ trải phẳng: gấp theo khuôn (PACKAGING_STANDARD §5.3).
    // Độ dày đo lúc trải phẳng không còn đúng sau khi gấp nên lấy theo GSM.
    const fold = GARMENT_FOLD_CM[dto.product_category];
    const flat =
      fold !== undefined && thickness !== null && fits({ length_cm: dto.length_cm, width_cm: dto.width_cm, height_cm: thickness }).length === 0
        ? { length_cm: fold[0], width_cm: fold[1], height_cm: thickness }
        : null;
    const folded = flat && fits(flat).length > 0 ? flat : null;
    const pkg = folded ?? { length_cm: dto.length_cm, width_cm: dto.width_cm, height_cm: measured };
    return {
      heightCm: pkg.height_cm,
      folded: folded && { lengthCm: folded.length_cm, widthCm: folded.width_cm },
      zipBags: fits(pkg)
        .sort((a, b) => a.width_mm * a.length_mm - b.width_mm * b.length_mm)
        .map((bag) => ({ code: bag.code, widthCm: bag.width_mm / 10, lengthCm: bag.length_mm / 10 })),
    };
  }

  private parseDimension(raw?: string): number | undefined {
    const parsed = raw ? parseFloat(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }

  private parseWeight(raw?: string): number | undefined {
    const parsed = raw ? parseFloat(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
}
