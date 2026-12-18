import type { ClientSession, Connection, Types } from 'mongoose';
import { MarketplacePlatform, PLATFORM_LABELS, STOREFRONT_PLATFORMS } from '../marketplace-integration/enums/platform.enum';
import type { StorefrontProductVariant, StorefrontCartItem } from '../storefront/schemas/storefront.schema';
import { storeModel } from '../storefront/store-collections';
import { storeCodes } from '../storefront/store-context';
import { normalizeSellerSku } from './seller-sku.util';

/**
 * 18/12/2026 — "Thay thế SKU" đồng bộ mã mới sang website bán hàng của mình (AURELLE, Chợ Phiên).
 *
 * Kho đổi nhãn tồn/lô/giữ chỗ trong transaction của `replace()`. Mã trên WEBSITE nằm ở collection khác
 * nên trước đây không đổi theo: kho thấy mã mới, khách thấy mã cũ. Nay `replace()`:
 *   1. LẬP KẾ HOẠCH trước (`planWebsiteSync`) — chưa ghi gì: biến thể website nào tự đổi được, chỗ nào
 *      phải sửa tay, có gì chặn (mã mới đã tồn tại trên website).
 *   2. ÁP DỤNG (`applyWebsiteRenames`) cùng session với phần kho: hoặc cả kho lẫn website, hoặc không gì.
 *
 * Lazada / Tiki: OptiPack không ghi mã người bán lên sàn (và không ghi ngược Lazada) → liệt kê "phải sửa tay".
 * Chỉ tự đổi khi giữ nguyên danh mục + số mẫu (chỉ đổi màu / size): đổi danh mục hay số mẫu ảnh hưởng cả sản
 * phẩm website (mọi biến thể chung mã mẫu), để Admin sửa trên website.
 */
export interface WebsiteSyncInput {
  oldCode: string;
  oldCategoryCode: string;
  oldModelNo: number;
  next: { category_code: string; model_no: number; color_code: string; size: string };
  newCode: string;
  /** Tên màu mới (danh mục màu OptiPack); null khi không đổi màu. */
  newColorName: string | null;
  colorChanged: boolean;
  sizeChanged: boolean;
}

export interface MappingRef {
  _id: Types.ObjectId;
  platform: MarketplacePlatform;
  shop_id: string;
  seller_sku: string;
}

export interface PlannedRename {
  mappingId: Types.ObjectId;
  platform: MarketplacePlatform;
  shopId: string;
  oldSellerSku: string;
  newSellerSku: string;
  variantId: Types.ObjectId;
}

export interface ManualStep {
  platform: MarketplacePlatform;
  shopId: string;
  sellerSku: string;
  reason: string;
}

export interface WebsiteSyncPlan {
  newCode: string;
  renames: PlannedRename[];
  manual: ManualStep[];
  /** Có phần tử = KHÔNG được thay (vd mã mới đã có trên website). */
  blockers: string[];
}

const MANUAL_SELL_ON_MARKET =
  'OptiPack không ghi mã người bán lên sàn — sửa mã trên sàn, đồng bộ lại rồi nối SKU sàn mới vào SKU nội bộ mới.';

type VariantLike = StorefrontProductVariant & { _id: Types.ObjectId };

export async function planWebsiteSync(
  connection: Connection,
  mappings: MappingRef[],
  input: WebsiteSyncInput,
  session?: ClientSession,
): Promise<WebsiteSyncPlan> {
  const plan: WebsiteSyncPlan = { newCode: input.newCode, renames: [], manual: [], blockers: [] };
  const stores = storeCodes();
  const categoryOrModelChanged = input.next.category_code !== input.oldCategoryCode || input.next.model_no !== input.oldModelNo;

  for (const m of mappings) {
    const base = { platform: m.platform, shopId: m.shop_id, sellerSku: m.seller_sku };
    if (!STOREFRONT_PLATFORMS.includes(m.platform)) {
      plan.manual.push({ ...base, reason: MANUAL_SELL_ON_MARKET });
      continue;
    }
    if (!stores.includes(m.platform)) {
      plan.manual.push({ ...base, reason: `Shop ${PLATFORM_LABELS[m.platform]} chưa bật trong STOREFRONT_STORE_CODES — sửa mã trên website.` });
      continue;
    }
    if (normalizeSellerSku(m.seller_sku) !== input.oldCode) {
      plan.manual.push({ ...base, reason: 'Mã trên website khác mã SKU nội bộ cũ (biến thể không theo quy tắc) — sửa mã trên website.' });
      continue;
    }
    if (categoryOrModelChanged) {
      plan.manual.push({ ...base, reason: 'Đổi danh mục hoặc số mẫu ảnh hưởng cả sản phẩm trên website — sửa trên Admin website.' });
      continue;
    }
    const variants = storeModel<StorefrontProductVariant>(connection, m.platform, 'StorefrontProductVariant');
    const variant = (await variants.findOne({ sku: input.oldCode }).session(session ?? null).lean()) as VariantLike | null;
    if (!variant) {
      plan.manual.push({ ...base, reason: `Không tìm thấy biến thể ${input.oldCode} trên website ${PLATFORM_LABELS[m.platform]}.` });
      continue;
    }
    const taken = await variants.exists({ sku: input.newCode }).session(session ?? null);
    if (taken) {
      plan.blockers.push(`Website ${PLATFORM_LABELS[m.platform]} đã có biến thể mã ${input.newCode} — đổi sang màu/size khác hoặc sửa biến thể đó trước.`);
      continue;
    }
    plan.renames.push({
      mappingId: m._id,
      platform: m.platform,
      shopId: m.shop_id,
      oldSellerSku: m.seller_sku,
      newSellerSku: input.newCode,
      variantId: variant._id,
    });
  }
  return plan;
}

/**
 * Đổi mã biến thể + liên kết + dòng sản phẩm sàn trong CÙNG session với phần kho.
 * Lịch sử đặt hàng (dòng đơn, phiếu trả) giữ mã cũ — là bản ghi lúc đặt.
 */
export async function applyWebsiteRenames(
  connection: Connection,
  plan: WebsiteSyncPlan,
  input: WebsiteSyncInput,
  session: ClientSession,
  deps: {
    updateMapping: (mappingId: Types.ObjectId, sellerSku: string, normalized: string) => Promise<void>;
    renameProductMaster: (platform: MarketplacePlatform, shopId: string, from: string, to: string) => Promise<void>;
  },
): Promise<void> {
  for (const r of plan.renames) {
    const variants = storeModel<StorefrontProductVariant>(connection, r.platform, 'StorefrontProductVariant');
    const carts = storeModel<StorefrontCartItem>(connection, r.platform, 'StorefrontCartItem');
    const current = (await variants.findById(r.variantId).session(session).lean()) as { color: string | null; size: string | null } | null;
    if (!current) continue;
    const color = input.colorChanged && input.newColorName ? input.newColorName : current.color;
    const size = input.sizeChanged ? input.next.size : current.size;
    const set: Record<string, unknown> = {
      sku: input.newCode,
      color,
      size,
      variant_name: [color, size].filter(Boolean).join(' / ') || 'Mặc định',
    };
    if (input.colorChanged) set.sku_color_code = input.next.color_code;
    await variants.updateOne({ _id: r.variantId }, { $set: set }, { session });
    // Giỏ đang giữ mã cũ (khách chưa thanh toán) theo kịp mã mới, không thì bị coi là biến thể biến mất.
    await carts.updateMany({ variant_id: r.variantId }, { $set: { sku: input.newCode } }, { session });
    await deps.updateMapping(r.mappingId, input.newCode, normalizeSellerSku(input.newCode));
    await deps.renameProductMaster(r.platform, r.shopId, r.oldSellerSku, input.newCode);
  }
}
