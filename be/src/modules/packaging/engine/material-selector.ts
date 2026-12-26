import { ProductCategory } from '../../../common/enums/product-category.enum';
import type {
  MaterialLine,
  MaterialPlanning,
  MaterialRule,
  MaterialSpec,
  MaterialType,
  PackingUnit,
} from './types';

/**
 * ===================================================================
 * Chọn vật tư chèn theo luật (28/09/2026, P1) — hàm thuần
 * ===================================================================
 * KẾT QUẢ LÀ ƯỚC LƯỢNG THEO LUẬT, không phải lượng đệm tính từ hình học:
 * vật tư không chiếm thể tích trong validator (xem ghi chú ở types.ts).
 *
 * Luật là dữ liệu (DB, có version) — bộ mặc định dưới đây dùng khi DB chưa
 * có luật nào, và là nội dung seed ban đầu. Catalog thiếu loại vật tư mà
 * luật yêu cầu → bỏ qua luật đó (không lỗi), nhân viên tự bổ sung danh mục.
 * ===================================================================
 */
/**
 * AOFP-763 — hàng có hộp hãng (PACKAGING_STANDARD §12): hộp hãng bọc thùng ngoài, 4 góc xốp giữ hộp không móp,
 * miệng thùng dán băng keo chống bóc. Tách riêng để luật đã lưu trước khi có phạm vi `brand_box` vẫn được bù (xem withBrandBoxRules).
 */
export const BRAND_BOX_MATERIAL_RULES: MaterialRule[] = [
  { material_type: 'foam_corner', applies_to: 'brand_box', basis: 'per_unit', quantity: 4 },
  { material_type: 'tamper_tape', applies_to: 'brand_box', basis: 'per_carton', quantity: 1 },
];

/** AOFP-763 — món có cạnh sắc / nhô góc: bọc xốp hơi riêng từng món để không làm rách đồ bên cạnh. */
export const SHARP_EDGE_MATERIAL_RULES: MaterialRule[] = [{ material_type: 'bubble_wrap', applies_to: 'sharp_edge', basis: 'per_unit', quantity: 1 }];

/**
 * Bộ luật Admin đã lưu chưa có dòng nào cho một phạm vi mới (hộp hãng, cạnh sắc) thì bù luật mặc định của phạm vi đó;
 * đã có thì giữ nguyên của Admin. Trả lại đúng mảng cũ khi không phải bù gì.
 */
export function withBrandBoxRules(rules: MaterialRule[]): MaterialRule[] {
  const missing = [BRAND_BOX_MATERIAL_RULES, SHARP_EDGE_MATERIAL_RULES].filter((defaults) => !rules.some((r) => r.applies_to === defaults[0]?.applies_to));
  return missing.length === 0 ? rules : [...rules, ...missing.flat()];
}

export const DEFAULT_MATERIAL_RULES: MaterialRule[] = [
  // Giày trong hộp cứng: góc xốp bảo vệ góc hộp, mỗi hộp 4 góc.
  {
    material_type: 'foam_corner',
    applies_to: 'shoes',
    basis: 'per_unit',
    quantity: 4,
  },
  // ≥ 2 hộp giày chung thùng: tấm ngăn giữa các hộp.
  {
    material_type: 'corrugated_divider',
    applies_to: 'shoes',
    min_units: 2,
    basis: 'per_extra_unit',
    quantity: 1,
  },
  // Hàng dễ vỡ: bọc xốp hơi mỗi món.
  {
    material_type: 'bubble_wrap',
    applies_to: 'fragile',
    basis: 'per_unit',
    quantity: 1,
  },
  // AOFP-344 (26/11/2026, user chốt): gối hơi lấp đến khi hàng + chèn kín 90% lòng thùng.
  // AOFP-345: chỉ kiện có hàng dễ vỡ mới chèn. 800 ml/gối là giả định, kho đo gối thật rồi sửa luật.
  {
    material_type: 'air_pillow',
    applies_to: 'fragile',
    basis: 'void_fill',
    target_fill_ratio: 0.9,
    unit_fill_ml: 800,
  },
  // Túi xách: nhồi giấy kraft bên trong giữ form.
  {
    material_type: 'kraft_paper',
    applies_to: 'bag',
    basis: 'per_unit',
    quantity: 1,
  },
  // Đầm, túi xách: lót/bọc giấy pelure chống nhăn, chống trầy (lớp sản phẩm — áp cả trong túi niêm phong).
  {
    material_type: 'tissue_paper',
    applies_to: 'dress_or_bag',
    basis: 'per_unit',
    quantity: 1,
  },
  // Kiện có hộp giày hoặc hàng dễ vỡ: dán tem cảnh báo bên ngoài.
  {
    material_type: 'fragile_tape',
    applies_to: 'fragile_or_shoes',
    basis: 'per_carton',
    quantity: 1,
  },
  ...BRAND_BOX_MATERIAL_RULES,
  ...SHARP_EDGE_MATERIAL_RULES,
];

function inScope(
  unit: PackingUnit,
  scope: MaterialRule['applies_to'],
): boolean {
  const isShoes = unit.product_category === ProductCategory.SHOES;
  const isBag = unit.product_category === ProductCategory.BAG;
  switch (scope) {
    case 'bag':
      return isBag;
    case 'dress_or_bag':
      return isBag || unit.product_category === ProductCategory.DRESS;
    case 'fragile':
      return unit.is_fragile;
    case 'shoes':
      // AOFP-763 — hộp giày có hộp hãng đi theo luật hộp hãng (đã có 4 góc xốp), không cộng thêm 4 góc của luật giày.
      return isShoes && unit.brand_box !== true;
    case 'fragile_or_shoes':
      return unit.is_fragile || isShoes;
    case 'brand_box':
      return unit.brand_box === true;
    case 'sharp_edge':
      // Hàng dễ vỡ đã được bọc xốp hơi theo luật `fragile`: không bọc hai lần.
      return unit.sharp_edges === true && !unit.is_fragile;
    case 'any':
      return true;
  }
}

function ruleQuantity(
  rule: MaterialRule,
  scopedCount: number,
  fillRatio: number,
  innerVolumeMm3: number,
): number {
  const minUnits = rule.min_units ?? 1;
  if (scopedCount < minUnits || scopedCount === 0) return 0;
  const factor = rule.quantity ?? 0;
  switch (rule.basis) {
    case 'per_unit':
      return factor * scopedCount;
    case 'per_extra_unit':
      return factor * (scopedCount - 1);
    case 'per_carton':
      return factor;
    case 'void_band': {
      const voidRatio = 1 - fillRatio;
      const matching = (rule.void_bands ?? []).filter(
        (band) => voidRatio >= band.min_void_ratio,
      );
      return matching.reduce((best, band) => Math.max(best, band.quantity), 0);
    }
    case 'void_fill': {
      const target = rule.target_fill_ratio ?? 0;
      const unitMm3 = (rule.unit_fill_ml ?? 0) * 1000;
      if (unitMm3 <= 0) return 0;
      const missingMm3 = Math.max(0, target - fillRatio) * innerVolumeMm3;
      // −1e-9: thiếu đúng bằng N đơn vị thì không làm tròn lên N + 1 do sai số dấu phẩy động.
      return Math.ceil(missingMm3 / unitMm3 - 1e-9);
    }
  }
}

/** Vật tư đại diện cho 1 loại: mã nhỏ nhất theo thứ tự chữ cái (xác định, không phụ thuộc thứ tự DB). */
function catalogByType(
  catalog: MaterialSpec[],
): Map<MaterialType, MaterialSpec> {
  const byType = new Map<MaterialType, MaterialSpec>();
  for (const spec of [...catalog].sort((a, b) =>
    a.code.localeCompare(b.code),
  )) {
    if (!byType.has(spec.type)) byType.set(spec.type, spec);
  }
  return byType;
}

/**
 * Tính vật tư cho MỘT kiện. `fillRatio` = thể tích hàng / lòng thùng (0..1).
 * `innerVolumeMm3` = thể tích lòng thùng — luật `void_fill` cần; 0 = bỏ qua luật đó.
 * Cùng loại vật tư do nhiều luật sinh ra được cộng dồn thành 1 dòng.
 */
export function selectMaterials(
  units: PackingUnit[],
  fillRatio: number,
  planning: MaterialPlanning,
  innerVolumeMm3 = 0,
): MaterialLine[] {
  const specs = catalogByType(planning.catalog);
  const totals = new Map<MaterialType, number>();
  for (const rule of planning.rules) {
    if (!specs.has(rule.material_type)) continue;
    const scopedCount = units.filter((u) => inScope(u, rule.applies_to)).length;
    const quantity = ruleQuantity(rule, scopedCount, fillRatio, innerVolumeMm3);
    if (quantity > 0)
      totals.set(
        rule.material_type,
        (totals.get(rule.material_type) ?? 0) + quantity,
      );
  }
  const lines: MaterialLine[] = [];
  for (const [type, quantity] of totals) {
    const spec = specs.get(type);
    if (!spec) continue;
    lines.push({
      code: spec.code,
      type,
      name: spec.name,
      unit: spec.unit,
      quantity,
      weight_g: quantity * spec.weight_g_per_unit,
      cost_vnd: quantity * spec.price_vnd_per_unit,
    });
  }
  return lines.sort((a, b) => a.code.localeCompare(b.code));
}
