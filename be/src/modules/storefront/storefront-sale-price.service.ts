import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';
import { MarketplaceSkuMapping, MarketplaceSkuMappingDocument } from '../master-skus/schemas/marketplace-sku-mapping.schema';
import { normalizeSellerSku } from '../master-skus/seller-sku.util';
import { StockLot, StockLotDocument } from '../warehouse/schemas/stock-lot.schema';
import { InjectStoreCode } from './store-collections';
import { StorefrontSetting, StorefrontSettingDocument } from './schemas/storefront.schema';

const SETTINGS_ID = 'sale_price';
/** Giá bán gợi ý làm tròn lên bậc này. */
const PRICE_STEP_VND = 1_000;

export interface SalePriceSettings {
  /** % lời chung của shop; null = chưa đặt, chưa có gợi ý. */
  markupPercent: number | null;
}

export interface ImportCost {
  unitCostVnd: number;
  estimated: boolean;
  receivedAt: Date;
}

/** Giá nhập × (1 + % lời), làm tròn lên 1.000đ. Thiếu giá nhập hoặc thiếu % thì chưa gợi ý được. */
export function suggestedPrice(unitCostVnd: number | null, markupPercent: number | null): number | null {
  if (unitCostVnd === null || markupPercent === null) return null;
  // Tính bằng số nguyên trước rồi mới chia, để 200.000 × 15% không thành 230.000,00000001 và bị đẩy lên 231.000.
  return Math.ceil(Math.round(unitCostVnd * (1_000 + markupPercent * 10)) / 1_000 / PRICE_STEP_VND) * PRICE_STEP_VND;
}

/**
 * GỢI Ý GIÁ BÁN cho Admin website (AURELLE, Chợ Phiên): giá nhập của lô mới nhất bên kho OptiPack cộng % lời.
 * Chỉ là gợi ý: hệ thống không tự đổi giá, Admin bấm dùng rồi lưu mới đổi, đơn đã đặt giữ nguyên giá cũ.
 * Giá nhập chỉ được trả ở API quản trị, KHÔNG đưa vào API khách xem hàng.
 */
@Injectable()
export class StorefrontSalePriceService {
  constructor(
    @InjectModel(StorefrontSetting.name) private readonly settingModel: Model<StorefrontSettingDocument>,
    @InjectModel(StockLot.name) private readonly lotModel: Model<StockLotDocument>,
    @InjectModel(MarketplaceSkuMapping.name) private readonly mappingModel: Model<MarketplaceSkuMappingDocument>,
    @InjectStoreCode() private readonly store: string,
  ) {}

  async settings(): Promise<SalePriceSettings> {
    const doc = await this.settingModel.findById(SETTINGS_ID).lean();
    return { markupPercent: doc?.markup_percent ?? null };
  }

  async update(markupPercent: number | null): Promise<SalePriceSettings> {
    await this.settingModel.updateOne({ _id: SETTINGS_ID }, { $set: { markup_percent: markupPercent } }, { upsert: true });
    return { markupPercent };
  }

  /** Giá nhập của lô nhập gần nhất theo mã SKU của website. Mã chưa nhập lô nào có giá thì không có trong kết quả. */
  async latestCosts(skus: readonly string[]): Promise<Map<string, ImportCost>> {
    const out = new Map<string, ImportCost>();
    if (skus.length === 0) return out;
    const mappings = await this.mappingModel
      .find({ platform: this.store as MarketplacePlatform, seller_sku_normalized: { $in: skus.map(normalizeSellerSku) } })
      .select('seller_sku_normalized master_sku')
      .lean();
    // Chưa nối thì SKU website đúng quy tắc trùng luôn SKU nội bộ.
    const masters = new Map(mappings.map((m) => [m.seller_sku_normalized, m.master_sku]));
    const masterOf = (sku: string): string => masters.get(normalizeSellerSku(sku)) ?? normalizeSellerSku(sku);
    const rows = await this.lotModel.aggregate<{ _id: string; cost: number; source: string | null; at: Date }>([
      // Hàng hoàn không phải một lần nhập mới.
      { $match: { master_sku: { $in: [...new Set(skus.map(masterOf))] }, unit_cost_vnd: { $ne: null }, source: { $ne: 'return' } } },
      { $sort: { received_at: -1, _id: -1 } },
      { $group: { _id: '$master_sku', cost: { $first: '$unit_cost_vnd' }, source: { $first: '$unit_cost_source' }, at: { $first: '$received_at' } } },
    ]);
    const costs = new Map(rows.map((r) => [r._id, { unitCostVnd: r.cost, estimated: r.source === 'estimated', receivedAt: r.at }]));
    for (const sku of skus) {
      const cost = costs.get(masterOf(sku));
      if (cost) out.set(sku, cost);
    }
    return out;
  }
}
