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
