import { ProductCategory } from '../../common/enums/product-category.enum';
import type { OuterRequirement } from '../../common/enums/outer-requirement.enum';
import type { ProductMaster } from './schemas/product-master.schema';

/** Khuôn gấp [dài, rộng] cm của quần áo — docs/PACKAGING_STANDARD.md §5.3. */
export const GARMENT_FOLD_CM: Readonly<Partial<Record<ProductCategory, [number, number]>>> = {
  [ProductCategory.T_SHIRT]: [30, 22],
  [ProductCategory.SHIRT]: [30, 22],
  [ProductCategory.JACKET]: [30, 22],
  [ProductCategory.DRESS]: [30, 22],
  [ProductCategory.TROUSERS]: [30, 22],
  [ProductCategory.SHORTS]: [22, 15],
};

export interface SuggestedProfile {
  /** SKU đã đo được lấy làm mẫu; null = chỉ có khuôn gấp chuẩn của loại. */
  fromSku: string | null;
  lengthCm: number | null;
  widthCm: number | null;
  /** Quần áo luôn null: độ dày tính từ GSM. */
  heightCm: number | null;
  weightKg: number | null;
  fabricGsm: number | null;
  isFragile: boolean;
  orientationRule: 'any' | 'upright_only';
  maxStackLoadKg: number | null;
  canFoldInHalf: boolean;
  outerRequirement: OuterRequirement | null;
}

const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];

/** "DAM-004-XANHLA-S" → loại mã DAM, mẫu DAM-004, size S. */
function parseSku(sku: string): { prefix: string; style: string; size: string } {
  const parts = sku.trim().toUpperCase().split(/[-_ ]+/);
  const prefix = parts[0] ?? '';
  return { prefix, style: parts.length > 1 ? `${prefix}-${parts[1] ?? ''}` : prefix, size: parts.length > 2 ? (parts[parts.length - 1] ?? '') : '' };
}

/** Khoảng cách size: S–M = 1, 27–28 = 1; không so được (chữ với số) thì xếp sau cùng. */
function sizeDistance(a: string, b: string): number {
  if (a === b) return 0;
  const [x, y] = [LETTER_SIZES.indexOf(a), LETTER_SIZES.indexOf(b)];
  if (x >= 0 && y >= 0) return Math.abs(x - y);
  const gap = Math.abs(Number(a || NaN) - Number(b || NaN));
  return Number.isFinite(gap) ? gap : 1000;
}

/**
 * Hồ sơ điền sẵn cho SKU chưa đo, lấy từ SKU ĐÃ ĐO cùng loại hàng: cùng mẫu → cùng loại mã → (chỉ quần áo)
 * bất kỳ SKU cùng loại, trong mỗi bậc lấy size gần nhất. Chỉ là gợi ý, kho kiểm rồi mới lưu.
 */
export function suggestProfile(sellerSku: string, category: ProductCategory, measured: ProductMaster[]): SuggestedProfile | null {
  const me = parseSku(sellerSku);
  const fold = GARMENT_FOLD_CM[category];
  const ranked = measured
    .filter((p) => p.product_category === category && p.dimension)
    .map((p) => {
      const other = parseSku(p.seller_sku);
      const tier = other.style === me.style ? 0 : other.prefix === me.prefix ? 1 : 2;
      return { p, tier, gap: sizeDistance(me.size, other.size) };
    })
    // Phụ kiện khác loại mã (mũ với kính) không cùng cỡ: không lấy làm mẫu.
    .filter((r) => r.tier < 2 || fold !== undefined)
    .sort((a, b) => a.tier - b.tier || a.gap - b.gap || a.p.seller_sku.localeCompare(b.p.seller_sku));
  const best = ranked[0];
  if (!best && !fold) return null;
  const p = best?.p;
  // Mẫu khác mã: quần áo theo khuôn gấp chuẩn, không theo số đo riêng của mẫu đó.
  const ownSize = best !== undefined && (best.tier < 2 || fold === undefined);
  return {
    fromSku: p?.seller_sku ?? null,
    lengthCm: (ownSize ? p?.dimension?.package_length_cm : fold?.[0]) ?? null,
    widthCm: (ownSize ? p?.dimension?.package_width_cm : fold?.[1]) ?? null,
    heightCm: fold ? null : (p?.dimension?.package_height_cm ?? null),
    weightKg: p?.dimension?.package_weight_kg ?? null,
    fabricGsm: ownSize ? (p?.fabric_gsm ?? null) : null,
    isFragile: p?.is_fragile ?? false,
    orientationRule: p?.orientation_rule ?? 'any',
    maxStackLoadKg: p?.max_stack_load_kg ?? null,
    canFoldInHalf: p?.can_fold_in_half ?? fold !== undefined,
    outerRequirement: p?.outer_requirement ?? null,
  };
}
