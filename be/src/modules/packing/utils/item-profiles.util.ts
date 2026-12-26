import type { PackableItem } from '../../../common/interfaces/packaging.interface';
import { FLAT_CATEGORIES } from '../../packaging/engine/units';
import { suggestSmallestBag, type BagSize } from '../../packaging/bag-fit.util';
import type { PackingPlan, PlanItemModel } from '../schemas/packing-plan.schema';

export function toItemProfiles(
  items: PackableItem[],
  bags: (BagSize & { code: string; price_vnd?: number | null })[],
  models: ReadonlyMap<string, PlanItemModel> = new Map(),
): PackingPlan['item_profiles'] {
  const seen = new Map<string, PackingPlan['item_profiles'][number]>();
  const priceOf = new Map(bags.map((b) => [b.code, b.price_vnd ?? null]));
  for (const i of items) {
    if (seen.has(i.sku)) continue;
    // (16/11/2026, user chốt) Quần áo luôn vào túi zip (PACKAGING_STANDARD §4); hồ sơ trống túi → túi nhỏ nhất vừa gói.
    const autoBag =
      !i.zip_bag_code && FLAT_CATEGORIES.has(i.product_category ?? '') ? (suggestSmallestBag(i, bags)?.code ?? null) : null;
    const zipCode = i.zip_bag_code ?? autoBag;
    seen.set(i.sku, {
      sku: i.sku,
      product_category: i.product_category ?? null,
      zip_bag_code: zipCode,
      zip_bag_price_vnd: zipCode ? (priceOf.get(zipCode) ?? null) : null,
      has_brand_box: i.has_brand_box === true,
      compressible_pct: i.is_fragile ? null : (i.compressible_pct ?? null),
      has_sharp_edges: i.has_sharp_edges === true,
      zip_bag_folded: i.zip_bag_folded ?? false,
      model: (i.model_id ? models.get(i.model_id.toString()) : undefined) ?? null,
    });
  }
  return [...seen.values()];
}
