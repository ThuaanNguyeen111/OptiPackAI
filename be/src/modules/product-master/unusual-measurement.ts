import { PRODUCT_CATEGORY_LABELS, ProductCategory } from '../../common/enums/product-category.enum';

/**
 * 07/12/2026 (rà nhập bậy 10.8) — NGƯỠNG BẤT THƯỜNG theo loại hàng cho số đo SAU KHI gấp/bọc.
 * Không phải trần cứng: vượt thì BE hỏi lại (PM_UNUSUAL_MEASUREMENT), gửi lại `confirm_unusual_size: true` thì lưu.
 * Lấy khoảng 2 lần hàng thật lớn nhất, gốc từ mẫu chuẩn scripts/apply-standard-packing-specs.ts
 * (quần áo gấp 30×22 cm, áo 0,18–0,24 kg, khoác 0,45–0,55 kg, dép 29×20×5 cm 0,5 kg, túi 18×6×10 cm 0,5 kg,
 * kính 16×7×6 cm 0,15 kg, mũ 26×19×12 cm 0,12 kg). `other` không có ngưỡng riêng (chỉ trần chung của DTO).
 */
export interface MeasurementLimit {
  maxSideCm: number;
  maxWeightKg: number;
}

export const UNUSUAL_MEASUREMENT_LIMITS: Readonly<Partial<Record<ProductCategory, MeasurementLimit>>> = {
  [ProductCategory.T_SHIRT]: { maxSideCm: 50, maxWeightKg: 1 },
  [ProductCategory.SHIRT]: { maxSideCm: 50, maxWeightKg: 1 },
  [ProductCategory.SHORTS]: { maxSideCm: 40, maxWeightKg: 1 },
  [ProductCategory.TROUSERS]: { maxSideCm: 50, maxWeightKg: 1.5 },
  [ProductCategory.DRESS]: { maxSideCm: 50, maxWeightKg: 1.5 },
  [ProductCategory.JACKET]: { maxSideCm: 60, maxWeightKg: 2.5 },
  [ProductCategory.SHOES]: { maxSideCm: 45, maxWeightKg: 2.5 },
  [ProductCategory.SANDALS]: { maxSideCm: 40, maxWeightKg: 1.5 },
  [ProductCategory.BAG]: { maxSideCm: 60, maxWeightKg: 3 },
  [ProductCategory.ACCESSORY]: { maxSideCm: 40, maxWeightKg: 1 },
  [ProductCategory.PLUSH]: { maxSideCm: 120, maxWeightKg: 3 },
};

export interface UnusualMeasurement {
  productCategory: ProductCategory;
  label: string;
  limits: MeasurementLimit;
  given: { lengthCm: number; widthCm: number; heightCm: number | null; weightKg: number };
  /** Ô vượt ngưỡng: length_cm / width_cm / height_cm / weight_kg. */
  exceeded: string[];
}

/** Trả null nếu số đo bình thường (hoặc loại hàng không có ngưỡng riêng). `heightCm` null = không đo (quần áo tính từ GSM). */
export function findUnusualMeasurement(
  category: ProductCategory,
  m: { lengthCm: number; widthCm: number; heightCm: number | null; weightKg: number },
): UnusualMeasurement | null {
  const limits = UNUSUAL_MEASUREMENT_LIMITS[category];
  if (!limits) return null;
  const exceeded: string[] = [];
  if (m.lengthCm > limits.maxSideCm) exceeded.push('length_cm');
  if (m.widthCm > limits.maxSideCm) exceeded.push('width_cm');
  if (m.heightCm !== null && m.heightCm > limits.maxSideCm) exceeded.push('height_cm');
  if (m.weightKg > limits.maxWeightKg) exceeded.push('weight_kg');
  if (exceeded.length === 0) return null;
  return { productCategory: category, label: PRODUCT_CATEGORY_LABELS[category], limits, given: m, exceeded };
}

/** Câu hỏi lại, VD "Áo thun thường ≤ 50 cm mỗi chiều và ≤ 1 kg. Bạn nhập 300 × 200 × 100 cm, 80 kg — đúng không? …" */
export function unusualMeasurementMessage(u: UnusualMeasurement): string {
  const label = u.label.charAt(0).toUpperCase() + u.label.slice(1);
  const dims = [u.given.lengthCm, u.given.widthCm, ...(u.given.heightCm === null ? [] : [u.given.heightCm])].map(String).join(' × ');
  return `${label} thường ≤ ${String(u.limits.maxSideCm)} cm mỗi chiều và ≤ ${String(u.limits.maxWeightKg)} kg. Bạn nhập ${dims} cm, ${String(u.given.weightKg)} kg — đúng không? Nếu đúng, gửi lại kèm confirm_unusual_size: true.`;
}
