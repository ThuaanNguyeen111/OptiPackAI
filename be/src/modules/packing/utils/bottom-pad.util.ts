import { UPRIGHT_ORIENTATIONS, type BoxSpec, type MaterialLine, type MaterialSpec, type PackingUnit, type Placement } from '../../packaging/engine/types';
import { DEFAULT_FEE_ESTIMATE, billableWeightG, estimateFeeVnd, type ChargeRule } from '../solver/objective';
import type { SolvedParcel } from '../solver/types';

/**
 * AOFP-881 — LỚP LÓT ĐÁY THÙNG do người đóng yêu cầu khi cấu hình lại ("lót một lớp chống sốc dưới đáy").
 * Lớp lót chiếm chiều cao thật: kiện được xếp trong lòng thùng đã HẠ đi độ dày lớp lót, toạ độ z của món tính từ
 * MẶT TRÊN lớp lót (z = 0 vẫn nghĩa là "tựa lên sàn", mọi luật đỡ đáy giữ nguyên); hình 3D vẽ tấm lót rồi nâng món lên.
 */
export const PAD_MATERIAL_TYPES = ['bubble_wrap', 'kraft_paper', 'air_pillow', 'tissue_paper'] as const;
export type PadMaterialType = (typeof PAD_MATERIAL_TYPES)[number];

/** Độ dày mỗi lớp khi danh mục CHƯA khai độ dày của vật tư đó (trang Vật liệu đóng gói → Sửa → Độ dày). */
export const PAD_LAYER_MM: Record<PadMaterialType, number> = { bubble_wrap: 5, kraft_paper: 2, air_pillow: 20, tissue_paper: 1 };
export const MAX_PAD_LAYERS = 3;

/** Độ dày một lớp lót (mm): số khai ở danh mục, chưa khai thì mặc định theo loại. */
export function padLayerMm(type: PadMaterialType, spec: Pick<MaterialSpec, 'thickness_mm'> | undefined): number {
  return spec?.thickness_mm != null && spec.thickness_mm > 0 ? spec.thickness_mm : PAD_LAYER_MM[type];
}

export const PAD_MATERIAL_LABELS: Record<PadMaterialType, string> = {
  bubble_wrap: 'xốp hơi',
  kraft_paper: 'giấy kraft',
  air_pillow: 'gối hơi',
  tissue_paper: 'giấy pelure',
};

export interface BottomPad {
  material_type: PadMaterialType;
  code: string;
  name: string;
  layers: number;
  thickness_mm: number;
  /** Phần đệm phía dưới của món dễ vỡ mà lớp lót làm thay (mm); 0 / thiếu = không thay. Xem `easeOnPad`. */
  cushion_credit_mm?: number;
}

/** Lòng thùng sau khi lót `mm` (âm = trả lại chiều cao thật). */
export function lowerBox(box: BoxSpec, mm: number): BoxSpec {
  return { ...box, inner: { ...box.inner, height_mm: box.inner.height_mm - mm } };
}

/**
 * Kiện đã xếp trong lòng thùng hạ → trả kiện về thùng thật (`box`) và cộng vật tư lót vào danh sách vật tư, cân, tiền.
 * Vật tư lót nằm chung `materials` để niêm phong trừ tồn và tính tiền như mọi vật tư khác.
 * Tỉ lệ lấp đầy đổi sang THÙNG THẬT và tính cả lớp lót: (thể tích hàng + thể tích lớp lót) / lòng thùng. Lớp lót là
 * thứ chiếm chỗ thật nên được coi là phần đã đầy (quyết định của user 29/12/2026); phần trống còn lại không đổi.
 */
export function withBottomPad(parcel: SolvedParcel, box: BoxSpec, spec: MaterialSpec, layers: number, charge: ChargeRule): SolvedParcel {
  const weight = layers * spec.weight_g_per_unit;
  const cost = layers * spec.price_vnd_per_unit;
  const same = parcel.materials.find((m) => m.code === spec.code);
  const line: MaterialLine = same
    ? { ...same, quantity: same.quantity + layers, weight_g: same.weight_g + weight, cost_vnd: same.cost_vnd + cost }
    : { code: spec.code, type: spec.type, name: spec.name, unit: spec.unit, quantity: layers, weight_g: weight, cost_vnd: cost };
  // `parcel.box` là lòng đã hạ (cao h), `box` là thùng thật (cao H): hàng chiếm fill × h, lớp lót chiếm H − h.
  const usable = parcel.box.inner.height_mm;
  const full = box.inner.height_mm;
  const fill = full > 0 ? (parcel.fill_ratio * usable + (full - usable)) / full : parcel.fill_ratio;
  const packageWeight = parcel.estimated_package_weight_g + weight;
  const billable = billableWeightG(packageWeight, parcel.volumetric_weight_g, charge.billingStepG);
  return {
    ...parcel,
    box,
    fill_ratio: fill,
    materials: same ? parcel.materials.map((m) => (m === same ? line : m)) : [...parcel.materials, line],
    materials_weight_g: parcel.materials_weight_g + weight,
    materials_cost_vnd: parcel.materials_cost_vnd + cost,
    estimated_package_weight_g: packageWeight,
    billable_weight_g: billable,
    estimated_fee_vnd: estimateFeeVnd(billable, charge.billingStepG, DEFAULT_FEE_ESTIMATE),
  };
}

/**
 * AOFP-881 — LỚP LÓT LÀM THAY ĐỆM PHÍA DƯỚI. Món dễ vỡ được cộng sẵn đệm ở mọi phía (kính 60 mm thành 70 mm). Khi món đó
 * nằm NGAY TRÊN lớp lót thì đệm phía dưới của nó và lớp lót làm cùng một việc: tính cả hai là đếm đệm hai lần, khiến kiện
 * mới đầy 80% thể tích mà không lót nổi một lớp mỏng (ca thật NG-261221-E96EA10576, phản hồi của user 29/12/2026).
 * Vì vậy món dễ vỡ ĐẶT ĐỨNG (chiều cao luôn là trục đứng) được bớt chiều cao đi phần lớp lót thay được, tối đa bằng đệm
 * một phía. Chỉ đúng khi món nằm trên sàn (z = 0): nơi gọi phải kiểm `allOnPad`, không đạt thì xếp lại không bớt.
 */
export function padCreditMm(padMm: number, cushionMm: number): number {
  return Math.max(0, Math.min(padMm, cushionMm));
}

/** Món được lớp lót làm thay đệm dưới: dễ vỡ và chỉ đặt đứng (bớt chiều cao không lẫn sang cạnh bên). */
export function canRestOnPad(u: Pick<PackingUnit, 'is_fragile' | 'orientations'>): boolean {
  return u.is_fragile && u.orientations.every((o) => UPRIGHT_ORIENTATIONS.includes(o));
}

/** Các món của kiện có lót: món `canRestOnPad` bớt `creditMm` chiều cao; món khác giữ nguyên. */
export function easeOnPad<T extends PackingUnit>(units: T[], creditMm: number): T[] {
  return creditMm > 0 ? units.map((u) => (canRestOnPad(u) ? { ...u, height_mm: u.height_mm - creditMm } : u)) : units;
}

/** Mọi món đã được bớt đệm dưới đều nằm ngay trên lớp lót (z = 0)? */
export function allOnPad(units: PackingUnit[], placements: Pick<Placement, 'item_key' | 'z'>[]): boolean {
  const eased = new Set(units.filter(canRestOnPad).map((u) => u.item_key));
  return placements.every((q) => !eased.has(q.item_key) || q.z === 0);
}

/**
 * AOFP-881 — VẬT TƯ NGƯỜI ĐÓNG TỰ CHỌN cho một kiện (thay danh sách luật tính). `chosen` = mã + số lượng; số lượng 0
 * hoặc mã không có trong danh mục thì bỏ qua (nơi gọi đã kiểm mã). Cân, tiền vật tư, cân tính cước tính lại theo
 * danh sách mới. Lớp lót đáy KHÔNG nằm ở đây: `withBottomPad` cộng sau.
 */
export function withMaterials(parcel: SolvedParcel, chosen: { code: string; quantity: number }[], catalog: MaterialSpec[], charge: ChargeRule): SolvedParcel {
  const lines: MaterialLine[] = chosen.flatMap(({ code, quantity }) => {
    const spec = catalog.find((m) => m.code === code);
    return spec && quantity > 0
      ? [{ code: spec.code, type: spec.type, name: spec.name, unit: spec.unit, quantity, weight_g: quantity * spec.weight_g_per_unit, cost_vnd: quantity * spec.price_vnd_per_unit }]
      : [];
  });
  const weight = lines.reduce((sum, m) => sum + m.weight_g, 0);
  const packageWeight = parcel.estimated_package_weight_g - parcel.materials_weight_g + weight;
  const billable = billableWeightG(packageWeight, parcel.volumetric_weight_g, charge.billingStepG);
  return {
    ...parcel,
    materials: lines,
    materials_weight_g: weight,
    materials_cost_vnd: lines.reduce((sum, m) => sum + m.cost_vnd, 0),
    estimated_package_weight_g: packageWeight,
    billable_weight_g: billable,
    estimated_fee_vnd: estimateFeeVnd(billable, charge.billingStepG, DEFAULT_FEE_ESTIMATE),
  };
}

/** Vật tư của kiện KHÔNG tính phần lót đáy (lớp lót nằm chung danh sách để trừ tồn): thứ người đóng thấy và sửa. */
export function materialsWithoutPad<T extends { code: string | null; quantity: number }>(materials: T[], pad: Pick<BottomPad, 'code' | 'layers'> | null | undefined): T[] {
  if (!pad) return materials;
  return materials.flatMap((m) => {
    if (m.code !== pad.code) return [m];
    const left = m.quantity - pad.layers;
    return left > 0 ? [{ ...m, quantity: left }] : [];
  });
}

