/**
 * AOFP-356/357 — điểm đổi đơn vị DUY NHẤT của BE (quy ước: docs/PACKAGING_STANDARD.md §0).
 * Hiển thị / nhập liệu: cm, kg. Tính toán (engine, bộ giải, packer, 3D): mm, g số nguyên.
 * DB giữ nguyên đơn vị theo nguồn, tên trường luôn có hậu tố _mm / _cm / _g / _kg.
 * Chỉ đổi ở ranh giới (đọc SKU, nhận DTO, gửi hãng) — không đổi giữa chừng.
 * Định dạng chuỗi hiển thị: measure-format.util.ts (re-export bên dưới).
 */
export { formatCm, formatDimsMmAsCm, formatGAsKg, formatKg, formatMmAsCm } from './measure-format.util';

export const cmToMm = (cm: number): number => Math.round(cm * 10);
export const mmToCm = (mm: number): number => mm / 10;
export const kgToG = (kg: number): number => Math.round(kg * 1000);
export const gToKg = (g: number): number => g / 1000;

/**
 * cm → mm làm tròn LÊN: kích thước món hàng không được nhỏ hơn thật.
 * Làm tròn trước 3 chữ số để tránh lỗi dấu phẩy động (28.1 * 10 = 281.00000000000006).
 */
export const cmToMmCeil = (cm: number): number => Math.ceil(Math.round(cm * 10 * 1000) / 1000);
/** kg → g làm tròn LÊN (cân món / cân kiện không được nhẹ hơn thật). */
export const kgToGCeil = (kg: number): number => Math.ceil(Math.round(kg * 1000 * 1000) / 1000);

/** Hệ số chia khối mặc định (cm³/kg) theo GHN — hằng số duy nhất; hãng có hệ số riêng ở shipping_carriers. */
export const DEFAULT_VOLUMETRIC_DIVISOR = 5000;

export interface OuterDimensionsMm {
  length_mm: number;
  width_mm: number;
  height_mm: number;
}

/** Cân quy đổi (g) = thể tích NGOÀI (cm³) ÷ hệ số (cm³/kg), làm tròn lên gram — một công thức duy nhất. */
export const volumetricWeightG = (outer: OuterDimensionsMm, divisor: number): number =>
  Math.ceil(((outer.length_mm * outer.width_mm * outer.height_mm) / 1000 / divisor) * 1000);
