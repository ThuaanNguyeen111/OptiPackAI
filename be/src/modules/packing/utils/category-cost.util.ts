import type { PackingPlan, PlanParcel } from '../schemas/packing-plan.schema';
import { packagingCostOf } from './parcels.util';

/** Loại hàng không rõ (kế hoạch cũ không chụp loại, hoặc kiện không ghi món). */
export const UNKNOWN_CATEGORY = 'unknown';

export interface CategoryShare {
  category: string;
  costVnd: number;
  /** Đơn có món loại này trong kiện. */
  orderIds: string[];
}

type ParcelForSplit = Pick<PlanParcel, 'box' | 'materials_cost_vnd' | 'zip_bags' | 'order_id'> & {
  placements?: Pick<PlanParcel['placements'][number], 'sku' | 'dx' | 'dy' | 'dz' | 'order_id'>[];
};

/**
 * AOFP-763 — chia tiền bao bì của MỘT kiện cho các loại hàng trong kiện theo tỷ lệ thể tích món.
 * Phần lẻ do làm tròn dồn vào loại lớn nhất, nên tổng các phần luôn đúng bằng tiền của kiện.
 */
export function splitParcelCostByCategory(
  parcel: ParcelForSplit,
  profiles: readonly Pick<PackingPlan['item_profiles'][number], 'sku' | 'product_category'>[],
): CategoryShare[] {
  const cost = packagingCostOf(parcel);
  const categoryOf = new Map(profiles.map((p) => [p.sku, p.product_category ?? UNKNOWN_CATEGORY]));
  const volume = new Map<string, number>();
  const orders = new Map<string, Set<string>>();
  for (const q of parcel.placements ?? []) {
    const category = categoryOf.get(q.sku) ?? UNKNOWN_CATEGORY;
    volume.set(category, (volume.get(category) ?? 0) + q.dx * q.dy * q.dz);
    const ids = orders.get(category) ?? new Set<string>();
    // Kiện gộp nhiều đơn ghi đơn của từng món; kiện một đơn thì món thuộc đơn của kiện.
    ids.add((q.order_id ?? parcel.order_id).toString());
    orders.set(category, ids);
  }
  if (volume.size === 0) return [{ category: UNKNOWN_CATEGORY, costVnd: cost, orderIds: [parcel.order_id.toString()] }];

  const total = [...volume.values()].reduce((sum, v) => sum + v, 0);
  const ranked = [...volume.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shares = ranked.map(([category, v]): CategoryShare => ({
    category,
    costVnd: total > 0 ? Math.floor((cost * v) / total) : 0,
    orderIds: [...(orders.get(category) ?? [])],
  }));
  const [largest] = shares;
  if (largest) largest.costVnd += cost - shares.reduce((sum, s) => sum + s.costVnd, 0);
  return shares;
}
