/**
 * Sai số cân cho phép khi niêm phong / cân lại. Luật giữ kiện và khoảng trả cho màn hình
 * dùng chung file này nên số nhân viên thấy luôn khớp số BE dùng để giữ kiện.
 *
 * Được lệch = ước tính × tỷ lệ, nâng lên mức sàn rồi hạ xuống mức trần (null = không đặt).
 */
export interface WeightTolerance {
  abnormalWeightThreshold: number;
  weightToleranceMinG: number | null;
  weightToleranceMaxG: number | null;
}

export interface WeightRangeG {
  min: number;
  max: number;
}

/**
 * 07/12/2026 (rà nhập bậy 10.12) — trần cài đặt cân. "Lệch nhiều nhất" không cần trần: nó chỉ siết lại.
 * DTO chặn khi lưu; bản đã lưu trước đó vượt trần vẫn nằm nguyên trong DB nhưng khi TÍNH thì áp trần
 * (`capToleranceSettings`), nên cân có tác dụng ngay mà không sửa dữ liệu.
 */
export const PACKING_SETTINGS_CAPS = {
  abnormalWeightThreshold: 0.5,
  weightToleranceMinG: 500,
  maxParcelsPerOrder: 20,
} as const;

export function capToleranceSettings<T extends { abnormalWeightThreshold: number; weightToleranceMinG: number | null; maxParcelsPerOrder: number | null }>(s: T): T {
  return {
    ...s,
    abnormalWeightThreshold: Math.min(s.abnormalWeightThreshold, PACKING_SETTINGS_CAPS.abnormalWeightThreshold),
    weightToleranceMinG: s.weightToleranceMinG === null ? null : Math.min(s.weightToleranceMinG, PACKING_SETTINGS_CAPS.weightToleranceMinG),
    maxParcelsPerOrder: s.maxParcelsPerOrder === null ? null : Math.min(s.maxParcelsPerOrder, PACKING_SETTINGS_CAPS.maxParcelsPerOrder),
  };
}

/** Bỏ sai số dấu phẩy động (540 × 0.2 = 108.00000000000001) trước khi làm tròn. */
const clean = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * Khoảng cân được cho qua, gam nguyên và làm tròn VÀO TRONG.
 * null khi kiện không có cân ước tính (không có gì để đối chiếu).
 */
export function allowedWeightRangeG(estimatedG: number, tolerance: WeightTolerance): WeightRangeG | null {
  if (estimatedG <= 0) return null;
  let allowed = estimatedG * tolerance.abnormalWeightThreshold;
  if (tolerance.weightToleranceMinG !== null) allowed = Math.max(allowed, tolerance.weightToleranceMinG);
  if (tolerance.weightToleranceMaxG !== null) allowed = Math.min(allowed, tolerance.weightToleranceMaxG);
  return {
    min: Math.max(0, Math.ceil(clean(estimatedG - allowed))),
    max: Math.floor(clean(estimatedG + allowed)),
  };
}

export function isWeightOutOfRange(estimatedG: number, actualKg: number, tolerance: WeightTolerance): boolean {
  const range = allowedWeightRangeG(estimatedG, tolerance);
  // AOFP-338 F-46 — không có cân ước tính (SKU thiếu cân nặng) thì không so được: giữ để người khác xem lại.
  if (range === null) return true;
  const actualG = clean(actualKg * 1000);
  return actualG < range.min || actualG > range.max;
}
