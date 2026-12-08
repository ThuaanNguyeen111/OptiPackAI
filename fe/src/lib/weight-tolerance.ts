import { kgToG, parseDecimal } from '../utils/units'

export type WeightRangeG = { min: number; max: number }

const clean = (value: number): number => Math.round(value * 1000) / 1000

/**
 * Chỉ dùng để XEM TRƯỚC khi Admin đang sửa cài đặt (chưa lưu). Khoảng của kiện thật luôn lấy từ
 * `allowedWeightG` BE trả về. Công thức khớp `be/src/modules/packing/utils/weight-tolerance.util.ts`.
 */
export function previewWeightRangeG(
  estimatedG: number,
  ratio: number,
  minG: number | null,
  maxG: number | null,
): WeightRangeG {
  let allowed = estimatedG * ratio
  if (minG !== null) allowed = Math.max(allowed, minG)
  if (maxG !== null) allowed = Math.min(allowed, maxG)
  return {
    min: Math.max(0, Math.ceil(clean(estimatedG - allowed))),
    max: Math.floor(clean(estimatedG + allowed)),
  }
}

/** "3,1 – 3,7 kg". Giữ tới gam để số ở biên không bị làm tròn thành sai. */
export function formatWeightRange(range: WeightRangeG): string {
  const format = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 })
  return `${format.format(range.min / 1000)} – ${format.format(range.max / 1000)} kg`
}

export function isOutsideRange(weightKg: number, range: WeightRangeG): boolean {
  const grams = clean(weightKg * 1000)
  return grams < range.min || grams > range.max
}

/** Ô kg để trống = không đặt (null); chữ không phải số hoặc ngoài giới hạn → 'invalid'. */
export function parseToleranceKg(raw: string, minG: number, maxG: number): number | null | 'invalid' {
  if (raw.trim() === '') return null
  const kg = parseDecimal(raw)
  if (kg === null) return 'invalid'
  const grams = kgToG(kg)
  return grams >= minG && grams <= maxG ? grams : 'invalid'
}

export type ToleranceCheck = {
  minG: number | null
  maxG: number | null
  minError: string | null
  maxError: string | null
}

/** Giới hạn khớp DTO của BE: ít nhất 0–0,5 kg, nhiều nhất 0,001–100 kg, và ít nhất ≤ nhiều nhất. */
export function checkTolerance(minKg: string, maxKg: string, vi: boolean): ToleranceCheck {
  const min = parseToleranceKg(minKg, 0, 500)
  const max = parseToleranceKg(maxKg, 1, 100000)
  const minError = min === 'invalid' ? (vi ? 'Nhập từ 0 đến 0,5 kg.' : 'Enter 0–0.5 kg.') : null
  let maxError = max === 'invalid' ? (vi ? 'Nhập từ 0,001 đến 100 kg.' : 'Enter 0.001–100 kg.') : null
  const minG = min === 'invalid' ? null : min
  const maxG = max === 'invalid' ? null : max
  if (!maxError && minG !== null && maxG !== null && minG > maxG) {
    maxError = vi ? 'Phải lớn hơn hoặc bằng mức ít nhất.' : 'Must be at least the minimum.'
  }
  return { minG, maxG, minError, maxError }
}
