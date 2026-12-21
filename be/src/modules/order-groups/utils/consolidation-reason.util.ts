import { isUnusablePhone, normalizeAddressFragment, normalizePhoneNumber } from '../../orders/utils/consolidation-key.util';
import { normalizeRecipientName } from './recipient-name.util';

/**
 * "Vì sao các đơn này nằm chung một nhóm". Tính từ các đơn CÒN HIỆU LỰC của nhóm
 * (đơn hủy / sự cố không tính), để màn Nhóm đơn giải thích lý do gộp thay vì để người xem tự đoán.
 * Một trường chỉ được coi là "trùng" khi MỌI đơn đều có giá trị đọc được và giống nhau sau khi chuẩn
 * hoá (bỏ dấu, hoa thường, khoảng trắng; SĐT chỉ giữ số). Giá trị bị sàn che (có `*`) không đọc được.
 * Nhóm còn < 2 đơn hiệu lực → null (không có gì để giải thích).
 */
export interface ConsolidationReason {
  /** Các sàn của đơn còn hiệu lực (không trùng, giữ thứ tự gặp). > 1 sàn = gộp đa sàn. */
  platforms: string[];
  /** Giá trị hiển thị (của đơn đầu tiên) nếu mọi đơn trùng; null nếu khác nhau hoặc bị che. */
  sharedPhone: string | null;
  sharedAddress: string | null;
  sharedCity: string | null;
  /** Mọi đơn cùng tên người nhận (sau chuẩn hoá). */
  sameName: boolean;
}

export interface ConsolidationOrderInput {
  platform?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  name?: string | null;
}

// Chức năng: Kiểm giá trị bị sàn che bằng dấu *.
const isMasked = (value: string): boolean => value.includes('*');

// Chức năng: Lấy giá trị chung của các đơn (đã chuẩn hóa), bỏ qua giá trị bị che.
function shared(
  values: (string | null | undefined)[],
  normalize: (v: string) => string,
  readable: (v: string) => boolean = (v) => !isMasked(v),
): string | null {
  let first: string | null = null;
  let key: string | null = null;
  for (const raw of values) {
    const value = (raw ?? '').trim();
    if (!value || !readable(value)) return null;
    const k = normalize(value);
    if (!k) return null;
    if (key === null) {
      key = k;
      first = value;
    } else if (k !== key) return null;
  }
  return first;
}

// Chức năng: Giải thích vì sao các đơn được gộp (cùng SĐT, cùng địa chỉ, sàn nào) cho khung «Gộp vì…».
export function buildConsolidationReason(orders: readonly ConsolidationOrderInput[]): ConsolidationReason | null {
  if (orders.length < 2) return null;
  const platforms: string[] = [];
  for (const o of orders) {
    const p = (o.platform ?? '').trim();
    if (p && !platforms.includes(p)) platforms.push(p);
  }
  return {
    platforms,
    sharedPhone: shared(
      orders.map((o) => o.phone),
      normalizePhoneNumber,
      (v) => !isUnusablePhone(v),
    ),
    sharedAddress: shared(orders.map((o) => o.address), normalizeAddressFragment),
    sharedCity: shared(orders.map((o) => o.city), normalizeAddressFragment),
    sameName: shared(orders.map((o) => o.name), normalizeRecipientName) !== null,
  };
}
