import { EXPRESS_SHIPPING_FEE, FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from './storefront-pricing';

/**
 * ===================================================================
 * 29/10/2026 — GIAO HỎA TỐC trên website AURELLE (Thuận chốt)
 * ===================================================================
 * - 2 lựa chọn: Tiêu chuẩn 30.000đ (GHN) | Hỏa tốc (Ahamove). Đơn từ 1 triệu miễn phí CẢ HAI.
 * - 🔄 01/12/2026 — bỏ shop tự giao: hỏa tốc giao qua Ahamove. Phí hỏa tốc = cước Ahamove ước tính
 *   (kho → địa chỉ khách) + phí xử lý 10.000đ, làm tròn lên bội 5.000đ, tối đa 100.000đ (phần vượt
 *   shop chịu). Ahamove không báo giá được (lỗi mạng / chưa cấu hình) → dùng mức cố định 45.000đ.
 *   Thời gian Ahamove ước tính + 1 giờ đóng gói vượt 3 giờ → không cho chọn hỏa tốc.
 * - Hỏa tốc chỉ khi phường giao thuộc danh sách (`express-delivery-wards.ts`, Admin sửa được)
 *   VÀ đặt trong 8:00–14:00, thứ 2 – thứ 7 (giờ Việt Nam).
 * - Hẹn khách: giao trước giờ đặt + 3 giờ. Phía kho: đóng gói xong trước giờ đặt + 1 giờ.
 * Hàm thuần (không DB) — dùng chung cho API báo lựa chọn, checkout và test.
 * ===================================================================
 */
export type DeliveryOption = 'standard' | 'express';
export const DELIVERY_OPTIONS: readonly DeliveryOption[] = ['standard', 'express'];

export { EXPRESS_SHIPPING_FEE };
/** 01/12/2026 — phí xử lý cộng vào cước Ahamove (đóng gói gấp, gọi xe). */
export const EXPRESS_HANDLING_FEE = 10_000;
/** 01/12/2026 — trần phí hỏa tốc thu khách; cước Ahamove cao hơn thì shop chịu phần vượt. */
export const EXPRESS_FEE_CAP = 100_000;
const EXPRESS_FEE_STEP = 5_000;
/** Hẹn khách: giao trước giờ đặt + 3 giờ. */
export const EXPRESS_PROMISE_HOURS = 3;
/** Mốc kho: đóng gói xong trước giờ đặt + 1 giờ (còn 2 giờ cho tài xế Ahamove). */
export const EXPRESS_PACK_HOURS = 1;
/** Khung nhận đơn hỏa tốc (giờ VN): [8:00, 14:00), thứ 2 – thứ 7. */
export const EXPRESS_OPEN_HOUR = 8;
export const EXPRESS_CLOSE_HOUR = 14;
export const EXPRESS_PROVINCE = 'Thành phố Hồ Chí Minh';

const HOUR_MS = 60 * 60 * 1000;
// 04/12/2026 — chỉ vnClock dùng → comment theo. Demo: bỏ comment.
// const VN_OFFSET_MS = 7 * HOUR_MS;

/** So khớp tên địa danh: bỏ dấu, chữ thường, gộp khoảng trắng ("Phường  Bến thành" = "Phường Bến Thành"). */
export function normalizePlaceName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** Tỉnh nhận được viết "TP.HCM", "Hồ Chí Minh", "Thành phố Hồ Chí Minh"... đều tính là TP.HCM. */
export function isExpressProvince(province: string): boolean {
  const p = normalizePlaceName(province).replace(/^(thanh pho|tp\.?)\s*/, '');
  return p === 'ho chi minh' || p === 'hcm';
}

export function isExpressWard(province: string, ward: string, wards: readonly string[]): boolean {
  if (!isExpressProvince(province)) return false;
  const target = normalizePlaceName(ward);
  return wards.some((w) => normalizePlaceName(w) === target);
}

// 04/12/2026 — vnClock chỉ hàm gốc dùng → comment theo (tsconfig cấm hàm không dùng). Demo: bỏ comment cùng hàm gốc.
// /** Giờ + thứ theo giờ Việt Nam (0 = Chủ nhật). */
// function vnClock(at: Date): { weekday: number; minutes: number } {
//   const vn = new Date(at.getTime() + VN_OFFSET_MS);
//   return { weekday: vn.getUTCDay(), minutes: vn.getUTCHours() * 60 + vn.getUTCMinutes() };
// }

// 04/12/2026 — TẠM TẮT để test hỏa tốc cả ngày. Khi demo: bỏ comment hàm gốc này, XOÁ hàm test bên dưới
// (và mở lại các test giờ: express-delivery.policy.spec.ts, storefront-express.quote.spec.ts,
// storefront-orders.express.spec.ts — tìm chữ "04/12/2026").
// export function isExpressWindowOpen(at: Date): boolean {
//   const { weekday, minutes } = vnClock(at);
//   if (weekday === 0) return false;
//   return minutes >= EXPRESS_OPEN_HOUR * 60 && minutes < EXPRESS_CLOSE_HOUR * 60;
// }

/** 04/12/2026 — HÀM TEST TẠM: nhận đơn hỏa tốc mọi giờ, mọi ngày (kể cả Chủ nhật). XOÁ trước khi demo. */
export function isExpressWindowOpen(at: Date): boolean {
  void at; // giữ chữ ký như hàm gốc để chỗ gọi không phải sửa
  return true;
}

export function promisedDeliveryAt(placedAt: Date): Date {
  return new Date(placedAt.getTime() + EXPRESS_PROMISE_HOURS * HOUR_MS);
}

export function packingDeadlineFor(placedAt: Date): Date {
  return new Date(placedAt.getTime() + EXPRESS_PACK_HOURS * HOUR_MS);
}

export function shippingFeeFor(option: DeliveryOption, subtotal: number, expressFee = EXPRESS_SHIPPING_FEE): number {
  if (subtotal >= FREE_SHIPPING_THRESHOLD) return 0;
  return option === 'express' ? expressFee : STANDARD_SHIPPING_FEE;
}

/** 01/12/2026 — phí hỏa tốc niêm yết từ cước Ahamove: + phí xử lý, làm tròn lên 5.000đ, tối đa EXPRESS_FEE_CAP. */
export function expressFeeFromCarrier(carrierFeeVnd: number): number {
  const raw = Math.max(0, carrierFeeVnd) + EXPRESS_HANDLING_FEE;
  return Math.min(EXPRESS_FEE_CAP, Math.ceil(raw / EXPRESS_FEE_STEP) * EXPRESS_FEE_STEP);
}

/** 01/12/2026 — Ahamove giao kịp hẹn 3 giờ không: thời gian chạy ước tính + 1 giờ đóng gói ≤ 3 giờ. */
export function fitsExpressPromise(carrierDurationMs: number | null): boolean {
  if (carrierDurationMs === null) return true;
  return carrierDurationMs + EXPRESS_PACK_HOURS * HOUR_MS <= EXPRESS_PROMISE_HOURS * HOUR_MS;
}

export type ExpressUnavailableReason = 'outside_area' | 'outside_hours' | 'missing_address' | 'too_far';

export const EXPRESS_UNAVAILABLE_TEXT: Record<ExpressUnavailableReason, string> = {
  missing_address: 'Chọn tỉnh/thành và phường/xã để xem có giao hỏa tốc không.',
  outside_area: 'Giao hỏa tốc chỉ áp dụng nội thành TP.HCM, Thủ Đức và Thủ Dầu Một, Thuận An, Dĩ An.',
  outside_hours: `Giao hỏa tốc chỉ nhận đơn từ ${String(EXPRESS_OPEN_HOUR)}:00 đến ${String(EXPRESS_CLOSE_HOUR)}:00, thứ 2 – thứ 7.`,
  too_far: `Địa chỉ này quá xa để giao trong ${String(EXPRESS_PROMISE_HOURS)} giờ — vui lòng chọn giao tiêu chuẩn.`,
};

/** Lý do không giao hỏa tốc được (null = được). Địa chỉ xét trước giờ: khách ngoài vùng không cần biết giờ. */
export function expressUnavailableReason(
  province: string | undefined,
  ward: string | undefined,
  at: Date,
  wards: readonly string[],
): ExpressUnavailableReason | null {
  if (!province?.trim() || !ward?.trim()) return 'missing_address';
  if (!isExpressWard(province, ward, wards)) return 'outside_area';
  if (!isExpressWindowOpen(at)) return 'outside_hours';
  return null;
}

export interface DeliveryOptionView {
  code: DeliveryOption;
  label: string;
  feeVnd: number;
  /** Phí niêm yết (trước miễn phí) — để hiện "Miễn phí (45.000đ)". */
  listFeeVnd: number;
  available: boolean;
  unavailableReason: ExpressUnavailableReason | null;
  unavailableText: string | null;
  /** Lời hẹn hiện cho khách. */
  promise: string;
  /** Hỏa tốc: giờ hẹn giao nếu đặt ngay bây giờ. */
  promisedDeliveryAt: Date | null;
}

export function deliveryOptionsFor(input: {
  province?: string;
  ward?: string;
  subtotal: number;
  at: Date;
  wards: readonly string[];
  /** 01/12/2026 — kết quả báo giá Ahamove (đã tính ở service); không có → mức cố định 45.000đ. */
  express?: { listFeeVnd: number; reason: ExpressUnavailableReason | null };
}): { options: DeliveryOptionView[]; freeShippingThreshold: number } {
  const reason = expressUnavailableReason(input.province, input.ward, input.at, input.wards) ?? input.express?.reason ?? null;
  const expressListFee = input.express?.listFeeVnd ?? EXPRESS_SHIPPING_FEE;
  return {
    freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
    options: [
      {
        code: 'standard',
        label: 'Giao tiêu chuẩn',
        feeVnd: shippingFeeFor('standard', input.subtotal),
        listFeeVnd: STANDARD_SHIPPING_FEE,
        available: true,
        unavailableReason: null,
        unavailableText: null,
        promise: 'Giao qua GHN: nội thành thường trong ngày hoặc hôm sau, tỉnh khác 1–3 ngày.',
        promisedDeliveryAt: null,
      },
      {
        code: 'express',
        label: 'Giao hỏa tốc',
        feeVnd: shippingFeeFor('express', input.subtotal, expressListFee),
        listFeeVnd: expressListFee,
        available: reason === null,
        unavailableReason: reason,
        unavailableText: reason ? EXPRESS_UNAVAILABLE_TEXT[reason] : null,
        promise: `Giao qua Ahamove trong ${String(EXPRESS_PROMISE_HOURS)} giờ kể từ lúc đặt (phí theo quãng đường).`,
        promisedDeliveryAt: reason === null ? promisedDeliveryAt(input.at) : null,
      },
    ],
  };
}

/** Đơn hỏa tốc trễ hẹn: chưa giao mà đã quá giờ hẹn, hoặc giao sau giờ hẹn. Đơn hủy không tính. */
export function isExpressLate(order: {
  delivery_option?: DeliveryOption | null;
  promised_delivery_at?: Date | null;
  status: string;
  delivered_at?: Date | null;
}, now: Date): boolean {
  if (order.delivery_option !== 'express' || !order.promised_delivery_at || order.status === 'cancelled') return false;
  const doneAt = order.delivered_at ?? null;
  return doneAt ? doneAt > order.promised_delivery_at : now > order.promised_delivery_at;
}
