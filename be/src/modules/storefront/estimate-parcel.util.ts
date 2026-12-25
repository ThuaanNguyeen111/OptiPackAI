/**
 * 25/12/2026 — kiện ƯỚC TÍNH của giỏ hàng để hỏi giá ship trước khi khách đặt. Lúc này chưa đóng gói nên chưa có
 * thùng thật: cộng cân, cộng thể tích rồi chừa thêm chỗ trống trong thùng. Hàm thuần.
 */
export interface EstimateItem {
  quantity: number;
  weightKg: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
}

export interface EstimatedParcel {
  weight_g: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
}

/** Món chưa khai cân, kích thước: lấy cỡ một chiếc áo gấp gọn trong túi. */
const DEFAULT_ITEM = { weightKg: 0.3, lengthCm: 30, widthCm: 25, heightCm: 4 };
/** Thùng, bịch, băng keo. */
const PACKAGING_G = 150;
/** Phần thể tích thùng thật sự chứa hàng. */
const FILL_RATIO = 0.8;

const known = (value: number | null, fallback: number): number => (value !== null && value > 0 ? value : fallback);

export function estimateParcel(items: readonly EstimateItem[]): EstimatedParcel {
  const lines = items.length > 0 ? items : [{ quantity: 1, weightKg: null, lengthCm: null, widthCm: null, heightCm: null }];
  let grams = PACKAGING_G;
  let volume = 0;
  let length = 0;
  let width = 0;
  let tallest = 0;
  for (const item of lines) {
    // Xếp nằm: cạnh nhỏ nhất làm chiều cao.
    const [low = 0, mid = 0, long = 0] = [
      known(item.lengthCm, DEFAULT_ITEM.lengthCm),
      known(item.widthCm, DEFAULT_ITEM.widthCm),
      known(item.heightCm, DEFAULT_ITEM.heightCm),
    ].sort((a, b) => a - b);
    grams += known(item.weightKg, DEFAULT_ITEM.weightKg) * 1000 * item.quantity;
    volume += low * mid * long * item.quantity;
    length = Math.max(length, long);
    width = Math.max(width, mid);
    tallest = Math.max(tallest, low);
  }
  const height = lines.length === 1 && lines[0]?.quantity === 1 ? tallest : Math.max(tallest, volume / FILL_RATIO / (length * width));
  return { weight_g: Math.ceil(grams), length_cm: Math.ceil(length), width_cm: Math.ceil(width), height_cm: Math.ceil(height) };
}
