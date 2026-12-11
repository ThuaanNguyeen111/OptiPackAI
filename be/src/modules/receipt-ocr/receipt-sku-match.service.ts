import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { describeError } from '../../common/utils/log-error.util';
import { normalizeSellerSku } from '../master-skus/seller-sku.util';
import { Color, type ColorDocument } from '../master-skus/schemas/color.schema';
import { MarketplaceSkuMapping, type MarketplaceSkuMappingDocument } from '../master-skus/schemas/marketplace-sku-mapping.schema';
import { MasterSku, type MasterSkuDocument } from '../master-skus/schemas/master-sku.schema';
import { ACTIVE_SELLER_SKU_FILTER, ProductMaster, type ProductMasterDocument } from '../product-master/schemas/product-master.schema';
import { BinLocation, type BinLocationDocument } from '../warehouse/schemas/bin-location.schema';
import { SkuBinAssignment, type SkuBinAssignmentDocument } from '../warehouse/schemas/sku-bin-assignment.schema';
import { buildSkuMatcher, type SkuCandidate, type SkuLineMatch } from './receipt-sku-match.util';

export interface ReceiptLineSkuBin {
  assignmentId: string;
  binLocationId: string;
  binCode: string;
  quantityOnHand: number;
}

export interface ReceiptLineSkuMatch {
  kind: 'master' | 'seller';
  masterSku: string | null;
  sellerSku: string | null;
  platform: string | null;
  shopId: string | null;
  name: string;
  matchedBy: 'code' | 'name';
  score: number;
  /** Ô đang chứa mã này ở kho đã chọn (rỗng nếu chưa gán ô hoặc không gửi kho). */
  bins: ReceiptLineSkuBin[];
}

/**
 * 11/12/2026 — dò SKU cho các dòng phiếu NCC vừa đọc, trên MỌI SKU của hệ thống:
 * SKU nội bộ (master_skus) + SKU sàn đang bán (product_master). Chỉ đọc DB.
 * Lỗi DB không làm hỏng lần đọc phiếu: trả mọi dòng `null` (nhân viên chọn tay).
 */
@Injectable()
export class ReceiptSkuMatchService {
  private readonly logger = new Logger(ReceiptSkuMatchService.name);

  constructor(
    @InjectModel(MasterSku.name) private readonly masterSkuModel: Model<MasterSkuDocument>,
    @InjectModel(Color.name) private readonly colorModel: Model<ColorDocument>,
    @InjectModel(ProductMaster.name) private readonly productMasterModel: Model<ProductMasterDocument>,
    @InjectModel(MarketplaceSkuMapping.name) private readonly mappingModel: Model<MarketplaceSkuMappingDocument>,
    @InjectModel(SkuBinAssignment.name) private readonly assignmentModel: Model<SkuBinAssignmentDocument>,
    @InjectModel(BinLocation.name) private readonly binModel: Model<BinLocationDocument>,
  ) {}

  async matchLines(lines: { text: string; code: string | null }[], warehouseId?: string): Promise<(ReceiptLineSkuMatch | null)[]> {
    if (lines.length === 0) return [];
    try {
      const matcher = buildSkuMatcher(await this.loadCandidates());
      const hits = lines.map((l) => matcher.match(l));
      const bins = warehouseId && Types.ObjectId.isValid(warehouseId) ? await this.loadBins(new Types.ObjectId(warehouseId), hits) : new Map<string, ReceiptLineSkuBin[]>();
      return hits.map((hit) => (hit ? this.toView(hit, bins.get(binKey(hit.candidate)) ?? []) : null));
    } catch (error: unknown) {
      this.logger.warn(`Không dò được SKU cho phiếu NCC: ${describeError(error)}`);
      return lines.map(() => null);
    }
  }

  private async loadCandidates(): Promise<SkuCandidate[]> {
    const [masters, colors, sellers, mappings] = await Promise.all([
      this.masterSkuModel.find({ is_active: { $ne: false }, replaced_by: null }).select('master_sku name color_code size').lean(),
      this.colorModel.find().select('code name').lean(),
      this.productMasterModel.find(ACTIVE_SELLER_SKU_FILTER).select('platform shop_id seller_sku product_name').lean(),
      this.mappingModel.find().select('platform shop_id seller_sku_normalized master_sku').lean(),
    ]);
    const colorName = new Map(colors.map((c) => [c.code, c.name]));
    const mapped = new Map(mappings.map((m) => [`${m.platform}|${m.shop_id}|${m.seller_sku_normalized}`, m.master_sku]));
    const out: SkuCandidate[] = masters.map((m) => ({
      kind: 'master',
      master_sku: m.master_sku,
      seller_sku: null,
      platform: null,
      shop_id: null,
      code: m.master_sku,
      name: m.name,
      match_text: [m.name, colorName.get(m.color_code) ?? '', m.size].join(' '),
    }));
    for (const p of sellers) {
      const name = p.product_name ?? p.seller_sku;
      out.push({
        kind: 'seller',
        master_sku: mapped.get(`${p.platform}|${p.shop_id}|${normalizeSellerSku(p.seller_sku)}`) ?? null,
        seller_sku: p.seller_sku,
        platform: p.platform,
        shop_id: p.shop_id,
        code: p.seller_sku,
        name,
        match_text: name,
      });
    }
    return out;
  }

  private async loadBins(warehouseId: Types.ObjectId, hits: (SkuLineMatch | null)[]): Promise<Map<string, ReceiptLineSkuBin[]>> {
    const masters = new Set<string>();
    const sellers: { platform: string; shop_id: string; seller_sku_normalized: string }[] = [];
    for (const h of hits) {
      if (!h) continue;
      const c = h.candidate;
      if (c.master_sku) masters.add(c.master_sku);
      else if (c.seller_sku && c.platform && c.shop_id) {
        sellers.push({ platform: c.platform, shop_id: c.shop_id, seller_sku_normalized: normalizeSellerSku(c.seller_sku) });
      }
    }
    const or: Record<string, unknown>[] = [];
    if (masters.size > 0) or.push({ master_sku: { $in: [...masters] } });
    for (const s of sellers) or.push({ ...s, master_sku: null });
    if (or.length === 0) return new Map();
    const rows = await this.assignmentModel
      .find({ warehouse_id: warehouseId, $or: or })
      .select('bin_location_id quantity_on_hand master_sku platform shop_id seller_sku')
      .lean();
    const binIds = [...new Set(rows.map((r) => r.bin_location_id.toString()))].map((id) => new Types.ObjectId(id));
    const bins = await this.binModel
      .find({ _id: { $in: binIds }, is_active: { $ne: false } })
      .select('bin_code')
      .lean();
    const code = new Map(bins.map((b) => [b._id.toString(), b.bin_code]));
    const out = new Map<string, ReceiptLineSkuBin[]>();
    for (const r of rows) {
      const binCode = code.get(r.bin_location_id.toString());
      if (!binCode) continue;
      const key = r.master_sku ? `M:${r.master_sku}` : `S:${r.platform}|${r.shop_id}|${normalizeSellerSku(r.seller_sku)}`;
      const list = out.get(key) ?? [];
      list.push({ assignmentId: r._id.toString(), binLocationId: r.bin_location_id.toString(), binCode, quantityOnHand: r.quantity_on_hand });
      out.set(key, list);
    }
    for (const list of out.values()) list.sort((a, b) => a.binCode.localeCompare(b.binCode));
    return out;
  }

  private toView(hit: SkuLineMatch, bins: ReceiptLineSkuBin[]): ReceiptLineSkuMatch {
    const c = hit.candidate;
    return {
      kind: c.kind,
      masterSku: c.master_sku,
      sellerSku: c.seller_sku,
      platform: c.platform,
      shopId: c.shop_id,
      name: c.name,
      matchedBy: hit.matched_by,
      score: hit.score,
      bins,
    };
  }
}

function binKey(c: SkuCandidate): string {
  if (c.master_sku) return `M:${c.master_sku}`;
  return `S:${c.platform ?? ''}|${c.shop_id ?? ''}|${normalizeSellerSku(c.seller_sku ?? '')}`;
}
