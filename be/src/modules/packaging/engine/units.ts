import type { PackableItem } from '../../../common/interfaces/packaging.interface';
import { ProductCategory } from '../../../common/enums/product-category.enum';
import { resolveOuterRequirement } from '../../../common/enums/outer-requirement.enum';
import {
  ALL_ORIENTATIONS,
  UPRIGHT_ORIENTATIONS,
  type Orientation,
  type PackingUnit,
} from './types';
import { cmToMmCeil, kgToGCeil } from '../../../common/utils/units';

// Đổi đơn vị SKU cm/kg → mm/g: hàm chung ở common/utils/units.ts (AOFP-357).
export { cmToMmCeil, kgToGCeil } from '../../../common/utils/units';

/** Kích thước sau xoay theo trục x/y/z. */
export function orientedDims(
  unit: Pick<PackingUnit, 'length_mm' | 'width_mm' | 'height_mm'>,
  orientation: Orientation,
): [number, number, number] {
  const { length_mm: l, width_mm: w, height_mm: h } = unit;
  switch (orientation) {
    case 'LWH':
      return [l, w, h];
    case 'WLH':
      return [w, l, h];
    case 'LHW':
      return [l, h, w];
    case 'HLW':
      return [h, l, w];
    case 'WHL':
      return [w, h, l];
    case 'HWL':
      return [h, w, l];
  }
}

/**
 * (22/09/2026) Quần áo LUÔN nằm phẳng: chỉ xoay quanh trục đứng, không dựng
 * gói vải trên cạnh mỏng — áp theo loại sản phẩm, bỏ qua `orientation_rule`
 * đã lưu (kể cả hồ sơ cũ để "xoay tự do"). User chốt 22/09/2026.
 */
export const FLAT_CATEGORIES: ReadonlySet<string> = new Set([
  ProductCategory.T_SHIRT,
  ProductCategory.SHIRT,
  ProductCategory.JACKET,
  ProductCategory.SHORTS,
  ProductCategory.TROUSERS,
  ProductCategory.DRESS,
]);

/**
 * (08/11/2026, user chốt) Quần áo là đồ mềm: chỉ cần được đỡ ≥ 80% diện tích đáy
 * (vải chìa mép chút không sao). Hàng cứng — hộp giày, túi xách, mọi loại khác —
 * vẫn phải đỡ kín 100%. Tính theo phần trăm nguyên để không lệch dấu phẩy động.
 */
export const SOFT_SUPPORT_PCT = 80;

/** Quần áo (đồ mềm) — loại duy nhất được nằm trên hàng dễ vỡ có khai sức chịu đè. */
export const isGarment = (unit: Pick<PackingUnit, 'product_category'>): boolean =>
  FLAT_CATEGORIES.has(unit.product_category ?? '');

export function minSupportPct(unit: Pick<PackingUnit, 'product_category'>): number {
  return isGarment(unit) ? SOFT_SUPPORT_PCT : 100;
}

/**
 * (22/09/2026) Gập đôi 1 món mềm: chia đôi (làm tròn lên) cạnh lớn hơn trong
 * dài/rộng, gấp đôi độ dày, cân giữ nguyên. Số đo do hệ thống tự tính (user
 * chốt), chỉ dùng khi nhờ gập mới vừa thùng nhỏ hơn.
 * (08/11/2026, user chốt) Quần áo đã gập được dựng đứng (xếp dọc kiểu "file fold")
 * nên mở mọi hướng; quần áo chưa gập vẫn nằm phẳng.
 */
export function foldUnit(unit: PackingUnit): PackingUnit {
  const lengthIsLonger = unit.length_mm >= unit.width_mm;
  return {
    ...unit,
    length_mm: lengthIsLonger ? Math.ceil(unit.length_mm / 2) : unit.length_mm,
    width_mm: lengthIsLonger ? unit.width_mm : Math.ceil(unit.width_mm / 2),
    height_mm: unit.height_mm * 2,
    ...(FLAT_CATEGORIES.has(unit.product_category ?? '') && { orientations: ALL_ORIENTATIONS }),
    folded: true,
    fold_count: foldCount(unit) + 1,
  };
}

/**
 * (AOFP-345, 26/11/2026, user chốt) Quần áo được gập tư (gập đôi lần nữa) để nhét
 * vào khe trống cạnh hàng cứng — đo được tổ hợp có thể đạt ≥ 70% lấp đầy tăng
 * 577 → 768/915. Tối đa 2 lần gập.
 */
export const MAX_FOLDS = 2;

export const foldCount = (u: Pick<PackingUnit, 'folded' | 'fold_count'>): number =>
  u.fold_count ?? (u.folded === true ? 1 : 0);

/** Các dạng gập còn được phép của món, từ ít gập tới nhiều gập (rỗng = không gập được nữa). */
export function foldShapes(unit: PackingUnit): PackingUnit[] {
  if (unit.foldable !== true) return [];
  const out: PackingUnit[] = [];
  let cur = unit;
  while (foldCount(cur) < MAX_FOLDS) {
    cur = foldUnit(cur);
    out.push(cur);
  }
  return out;
}

/** Trường gập ghi vào placement: không gập → {}; gập đôi → folded; gập tư → thêm fold_count. */
export function foldFields(u: Pick<PackingUnit, 'folded' | 'fold_count'>): { folded?: true; fold_count?: number } {
  const n = foldCount(u);
  if (n === 0) return {};
  return n > 1 ? { folded: true, fold_count: n } : { folded: true };
}

/** Dạng gập của món khớp ô (dx, dy, dz) — CP-SAT chỉ trả cờ folded nên suy số lần gập từ kích thước. */
export function foldedShapeFor(unit: PackingUnit, dims: [number, number, number]): PackingUnit {
  const key = [...dims].sort((a, b) => a - b).join('x');
  const matches = (s: PackingUnit): boolean =>
    [s.length_mm, s.width_mm, s.height_mm].sort((a, b) => a - b).join('x') === key;
  const shapes = foldShapes(unit);
  return shapes.find(matches) ?? shapes[0] ?? unit;
}

/** Dựng lại món đã gập `count` lần từ món gốc (dùng khi đọc kế hoạch / kết quả CP-SAT). */
export function foldTimes(unit: PackingUnit, count: number): PackingUnit {
  let cur = unit;
  for (let i = foldCount(cur); i < count; i += 1) cur = foldUnit(cur);
  return cur;
}

/**
 * (Bước 2) Khoảng đệm mặc định (mm, MỖI MẶT) chừa quanh món DỄ VỠ cho lớp bọc
 * xốp hơi: món dễ vỡ chiếm chỗ lớn hơn số đo thật 2×5 mm theo mỗi chiều. Trước
 * đây vật tư chỉ là ước lượng ngoài hình học nên engine xếp sát khít rồi mới
 * bảo nhân viên "bọc xốp" — có thể không còn chỗ để bọc.
 */
export const DEFAULT_FRAGILE_CUSHION_MM = 5;

/**
 * (13/11/2026, user chốt) Quần áo để trống sức chịu đè vẫn chồng được — vải gập
 * không bẹp như hộp giày. Số hữu hạn (không phải Infinity) vì bài CP-SAT gửi JSON.
 * Hàng khác (và quần áo đánh dấu dễ vỡ) để trống vẫn = không chịu đè.
 */
export const SOFT_DEFAULT_STACK_LOAD_G = 5000;
/** AOFP-763 — trần % ép của hàng mềm (khớp DTO hồ sơ SKU). */
export const MAX_COMPRESSIBLE_PCT = 60;
/** AOFP-763 — món "dài, mảnh": cạnh dài nhất gấp ngần này lần cạnh kế. Hệ thống tự nhận, kho không phải khai. */
export const LONG_THIN_RATIO = 3;

export interface ExpandOptions {
  /** Đệm quanh món dễ vỡ (mm mỗi mặt); bỏ qua = 0 (số đo thật, dùng cho test hình học thuần). */
  fragileCushionMm?: number;
}

/**
 * Mở `PackableItem` (số lượng gộp theo SKU) thành từng đơn vị vật lý có
 * `item_key` riêng. KHÔNG đổi interface dùng chung — chỉ nở ra trong engine.
 */
export function expandToUnits(
  items: PackableItem[],
  options: ExpandOptions = {},
): PackingUnit[] {
  const cushion = options.fragileCushionMm ?? 0;
  const units: PackingUnit[] = [];
  for (const item of [...items].sort((a, b) => a.sku.localeCompare(b.sku))) {
    const lieFlat = FLAT_CATEGORIES.has(item.product_category ?? '');
    const pad = item.is_fragile ? 2 * cushion : 0;
    const orientations =
      lieFlat || item.orientation_rule === 'upright_only'
        ? UPRIGHT_ORIENTATIONS
        : ALL_ORIENTATIONS;
    const maxStack =
      item.max_stack_load_kg === null || item.max_stack_load_kg === undefined
        ? (lieFlat || (item.compressible_pct ?? 0) > 0) && !item.is_fragile
          ? SOFT_DEFAULT_STACK_LOAD_G
          : null
        : Math.floor(item.max_stack_load_kg * 1000);
    // AOFP-763 — hàng mềm ép được: thể tích giảm theo %, chia đều ba chiều (user chốt 27/12/2026). Hàng dễ vỡ không ép.
    const pct = item.is_fragile ? 0 : Math.min(Math.max(item.compressible_pct ?? 0, 0), MAX_COMPRESSIBLE_PCT);
    const squeeze = Math.cbrt(1 - pct / 100);
    const sides = [item.length_cm, item.width_cm, item.height_cm].sort((a, b) => b - a);
    // Quần áo gập phẳng tự nó đã nằm theo cạnh dài, không tính là hàng dài mảnh.
    const longThin = !lieFlat && (sides[0] ?? 0) >= LONG_THIN_RATIO * (sides[1] ?? 0);
    for (let n = 1; n <= item.quantity; n += 1) {
      units.push({
        item_key: `${item.sku}#${String(n)}`,
        sku: item.sku,
        length_mm: Math.ceil(cmToMmCeil(item.length_cm) * squeeze) + pad,
        width_mm: Math.ceil(cmToMmCeil(item.width_cm) * squeeze) + pad,
        height_mm: Math.ceil(cmToMmCeil(item.height_cm) * squeeze) + pad,
        weight_g: kgToGCeil(item.weight_kg),
        is_fragile: item.is_fragile,
        orientations,
        max_stack_load_g: maxStack,
        // Chỉ quần áo mới gập được (FE chỉ có clip gập cho 6 loại này); chặn cả hồ sơ cũ lỡ đánh dấu.
        // Túi zip đã gập đôi theo quy cách SKU thì kích thước đo là gói đã gập — không gập chồng lần nữa.
        foldable:
          lieFlat &&
          item.can_fold_in_half === true &&
          !(item.zip_bag_code && item.zip_bag_folded === true),
        product_category: item.product_category ?? null,
        mailer_ok: resolveOuterRequirement(item) === 'mailer_ok',
        ...(item.has_brand_box ? { brand_box: true } : {}),
        ...(pct > 0 ? { compressed_pct: pct } : {}),
        ...(item.has_sharp_edges ? { sharp_edges: true } : {}),
        ...(longThin ? { long_thin: true } : {}),
      });
    }
  }
  return units;
}
