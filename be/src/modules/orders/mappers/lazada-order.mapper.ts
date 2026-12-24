import { Logger } from '@nestjs/common';
import {
  LazadaOrderRaw,
  LazadaOrderItemRaw,
} from '../../marketplace-integration/adapters/lazada.adapter';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { OrderStatus } from '../enums/order-status.enum';
import { computeConsolidationKey } from '../utils/consolidation-key.util';
import { extractAdministrativeAreas } from '../utils/vn-administrative-area.util';

/**
 * ===================================================================
 * "PHIÊN DỊCH" ĐƠN LAZADA → HÌNH DẠNG NỘI BỘ — CÔ LẬP CHỖ CHƯA CHẮC CHẮN
 * ===================================================================
 * File này TÁCH RIÊNG khỏi orders.service.ts CÓ CHỦ ĐÍCH: đây là NƠI
 * DUY NHẤT trong module orders/ phụ thuộc vào hình dạng response thật
 * của Lazada (LazadaOrderRaw/LazadaOrderItemRaw — xem cảnh báo độ tin
 * cậy ở đầu lazada.adapter.ts). Khi test bằng access_token thật mà phát
 * hiện sai tên field, CHỈ cần sửa 2 file (interface Raw trong adapter +
 * hàm map trong file này) — service/schema/controller không đổi gì.
 * ===================================================================
 */

const logger = new Logger('LazadaOrderMapper');

/**
 * Thứ tự ưu tiên khi 1 đơn có NHIỀU trạng thái khác nhau trong mảng
 * `statuses[]` (đơn nhiều item, mỗi item có thể ở 1 trạng thái riêng —
 * tài liệu Lazada mô tả field này là "mảng trạng thái DUY NHẤT của các
 * item trong đơn"). Không lấy mù `statuses[0]` vì không có gì đảm
 * bảo phần tử đầu là trạng thái ĐÁNG CHÚ Ý NHẤT (VD đơn có 2 item,
 * 1 "delivered" + 1 "shipped_back" — statuses[0] có thể ra "delivered",
 * che mất việc 1 phần đơn đang gặp vấn đề hoàn hàng).
 *
 * Số CÀNG NHỎ = ưu tiên hiển thị CÀNG CAO (sự cố/cần chú ý > đang xử lý
 * bình thường > đã xong xuôi).
 */
const STATUS_PRIORITY: Record<OrderStatus, number> = {
  [OrderStatus.LOST]: 0,
  [OrderStatus.LOST_BY_3PL]: 0,
  [OrderStatus.DAMAGED_BY_3PL]: 0,
  [OrderStatus.PACKAGE_SCRAPPED]: 0,
  [OrderStatus.FAILED_DELIVERY]: 1,
  [OrderStatus.SHIPPED_BACK_FAILED]: 1,
  [OrderStatus.FAILED]: 2,
  [OrderStatus.SHIPPED_BACK]: 3,
  [OrderStatus.CANCELED]: 4,
  [OrderStatus.RETURNED]: 5,
  [OrderStatus.SHIPPED_BACK_SUCCESS]: 5,
  [OrderStatus.DELIVERED]: 6,
  [OrderStatus.SHIPPED]: 7,
  [OrderStatus.READY_TO_SHIP]: 8,
  [OrderStatus.PACKED]: 9,
  [OrderStatus.TO_SHIP]: 10,
  [OrderStatus.TO_PACK]: 11,
  [OrderStatus.PENDING]: 12,
  [OrderStatus.UNPAID]: 13,
};

// Chức năng: Chọn trạng thái đại diện cho cả đơn từ trạng thái từng món (ưu tiên trạng thái cần chú ý nhất).
/**
 * Chọn status ĐẠI DIỆN cho cả Order từ mảng `statuses[]` thô của Lazada
 * — ưu tiên trạng thái "xấu nhất"/cần chú ý nhất nếu có nhiều giá trị
 * khác nhau, thay vì lấy mù phần tử đầu (xem giải thích STATUS_PRIORITY
 * ở trên). Mảng rỗng (đơn chưa có item nào gắn status) -> PENDING, an
 * toàn giống hệt fallback của mapLazadaStatus() cho giá trị lạ.
 */
export function pickRepresentativeStatus(rawStatuses: string[]): OrderStatus {
  if (rawStatuses.length === 0) return OrderStatus.PENDING;

  const mapped = rawStatuses.map((s) => mapLazadaStatus(s));
  return mapped.reduce((best, current) =>
    STATUS_PRIORITY[current] < STATUS_PRIORITY[best] ? current : best,
  );
}

// Chức năng: Đổi trạng thái Lazada sang trạng thái nội bộ (đủ 19 giá trị, lạ thì về pending).
/**
 * Map 1 trạng thái RAW của Lazada → OrderStatus nội bộ. KHÔNG throw khi
 * gặp giá trị lạ — 1 status Lazada thêm mới không báo trước không được
 * phép làm ĐỔ cả job polling đang xử lý hàng chục đơn khác; thay vào đó
 * log cảnh báo + rơi về PENDING (trạng thái AN TOÀN NHẤT: buộc nhân
 * viên phải xem lại tay, không tự động coi là đã xử lý xong).
 */
export function mapLazadaStatus(rawStatus: string): OrderStatus {
  switch (rawStatus) {
    case 'unpaid':
      return OrderStatus.UNPAID;
    case 'pending':
      return OrderStatus.PENDING;
    case 'packed':
      return OrderStatus.PACKED;
    case 'ready_to_ship':
      return OrderStatus.READY_TO_SHIP;
    case 'shipped':
      return OrderStatus.SHIPPED;
    case 'delivered':
      return OrderStatus.DELIVERED;
    case 'canceled':
    case 'cancelled':
      return OrderStatus.CANCELED;
    case 'returned':
      return OrderStatus.RETURNED;
    case 'failed':
      return OrderStatus.FAILED;
    // Map đủ 10 giá trị này để không rơi `default` -> PENDING, che giấu sự cố logistics thật (mất hàng, hư
    // hỏng, giao thất bại...) thành "đang xử lý bình thường".
    case 'topack':
      return OrderStatus.TO_PACK;
    case 'toship':
      return OrderStatus.TO_SHIP;
    case 'lost':
      return OrderStatus.LOST;
    case 'lost_by_3pl':
      return OrderStatus.LOST_BY_3PL;
    case 'damaged_by_3pl':
      return OrderStatus.DAMAGED_BY_3PL;
    case 'failed_delivery':
      return OrderStatus.FAILED_DELIVERY;
    case 'shipped_back':
      return OrderStatus.SHIPPED_BACK;
    case 'shipped_back_success':
      return OrderStatus.SHIPPED_BACK_SUCCESS;
    case 'shipped_back_failed':
      return OrderStatus.SHIPPED_BACK_FAILED;
    case 'package_scrapped':
      return OrderStatus.PACKAGE_SCRAPPED;
    default:
      logger.warn(
        `Gặp raw status Lazada chưa từng biết: "${rawStatus}" — tạm map về PENDING, cần bổ sung case này vào mapLazadaStatus() sau khi xác nhận ý nghĩa thật.`,
      );
      return OrderStatus.PENDING;
  }
}

// Chức năng: Đổi giá tiền dạng chuỗi của Lazada sang số.
/**
 * Lazada trả price/item_price dạng STRING (vd "150000.00") — parseFloat
 * trực tiếp, KHÔNG dùng Number() (Number('') = 0 gây lỗi âm thầm, còn
 * parseFloat('') = NaN dễ phát hiện hơn qua Number.isNaN() bên dưới).
 */
function parseMoneyString(value: string, fieldName: string): number {
  const parsed = parseFloat(value);

  if (Number.isNaN(parsed)) {
    throw new Error(
      `Không parse được giá trị tiền tệ "${fieldName}": "${value}" không phải số hợp lệ.`,
    );
  }

  return parsed;
}

// Hình dạng trung gian — CHƯA gắn platform/shop_id/marketplace_shop
// (3 field đó service tự gắn, vì mapper không nên biết Mongo ObjectId
// của shop nào đang gọi nó — giữ hàm map THUẦN, dễ unit test độc lập).
export interface MappedOrderFields {
  platform_order_id: string;
  platform_order_number?: string;
  status: OrderStatus;
  raw_statuses: string[];
  need_cancel_confirm: boolean;
  is_cancel_pending: boolean;
  cancel_trigger_time: Date | null;
  reverse_order_id: string | null;
  recipient: {
    full_name: string;
    phone: string;
    address_line1: string;
    address_line2?: string;
    city: string;
    postal_code?: string;
    country: string;
    province_name: string | null;
    district_name: string | null;
    ward_name: string | null;
  };
  consolidation_key: string;
  items: {
    platform_order_item_id: string;
    sku: string;
    name: string;
    variation?: string;
    quantity: number;
    unit_price: number;
    status: OrderStatus;
  }[];
  total_amount: number;
  currency: string;
  synced_at: Date;
  /** `payment_method` của Lazada/AURELLE (AURELLE luôn 'COD'). */
  payment_method?: string | null;
  /** Chỉ AURELLE: giao hỏa tốc + giờ hẹn giao (Lazada thật không có → standard/null). */
  delivery_option: 'standard' | 'express';
  promised_delivery_at: Date | null;
  /** Chỉ AURELLE: khách trả lời đề nghị giao thiếu. Vắng = không ghi đè. */
  short_ship_decision?: 'pending' | 'accepted' | null;
  /** Chỉ website tự xây: khách trả lời về kiện mất. Vắng = không ghi đè. */
  lost_decisions?: { loss_id: string; decision: 'resend' | 'decline' }[];
  /** Chỉ Tiki (mapper riêng `tiki-order.mapper.ts`). Lazada/AURELLE không gửi field này. */
  marketplace_meta?: {
    fulfillment_type: string | null;
    warehouse_code: string | null;
    confirmation_status: 'pending' | 'confirmed' | 'canceled' | 'not_required';
    confirm_sla_at: Date | null;
  };
}

// Chức năng: Chuẩn hóa 1 đơn Lazada / website về dạng chung: người nhận, địa chỉ, món hàng, khóa gom.
/**
 * thêm tham số `platform` BẮT BUỘC, truyền cho `computeConsolidationKey`
 * thay vì gắn cứng `MarketplacePlatform.LAZADA`. Tên hàm giữ nguyên
 * `mapLazadaOrder` (không đổi thành tên trung lập) — CÓ CHỦ ĐÍCH: hàm
 * này CHỈ dùng được cho sàn tương thích vỏ response Lazada (Lazada thật
 * + AURELLE), không phải hàm map tổng quát cho MỌI sàn. Sàn không tương
 * thích (VD TikTok/Tiki thật sau này) cần mapper riêng, không gọi hàm
 * này — đổi tên trung lập sẽ ngụy trang sai bản chất "chỉ dùng được cho
 * 2 sàn cụ thể" này.
 */
export function mapLazadaOrder(
  raw: LazadaOrderRaw,
  rawItems: LazadaOrderItemRaw[],
  platform: MarketplacePlatform,
): MappedOrderFields {
  // Lazada address_shipping không có field "country" dạng tên đầy đủ ở
  // mọi trường hợp quan sát được (thường là mã 2 ký tự "VN") — fallback
  // 'VN' nếu rỗng, vì scope hiện tại 100% seller Việt Nam.
  const country = raw.address_shipping.country || 'VN';

  return {
    platform_order_id: String(raw.order_id),
    platform_order_number: raw.order_number,
    status: pickRepresentativeStatus(raw.statuses),
    raw_statuses: raw.statuses,
    // Lazada trả "true"/"false" dạng STRING cho 2 field boolean này (xem
    // ví dụ mẫu response GetOrder/GetOrders) — so sánh chuỗi tường minh,
    // KHÔNG dùng Boolean(raw.x) (Boolean("false") === true, bug kinh điển).
    need_cancel_confirm: raw.need_cancel_confirm === 'true',
    is_cancel_pending: raw.is_cancel_pending === 'true',
    cancel_trigger_time: raw.cancel_trigger_time
      ? new Date(raw.cancel_trigger_time * 1000)
      : null,
    reverse_order_id: raw.reverse_order_id ?? null,
    recipient: {
      full_name:
        `${raw.address_shipping.first_name} ${raw.address_shipping.last_name}`.trim(),
      phone: raw.address_shipping.phone,
      address_line1: raw.address_shipping.address1,
      address_line2: raw.address_shipping.address2,
      city: raw.address_shipping.city,
      postal_code: raw.address_shipping.post_code,
      country,
      // address3/4/5 của Lazada VN = các cấp hành chính rộng → hẹp, NHƯNG dữ liệu
      // thật cho thấy Lazada CHE 3 trường này ("T**h") — chuỗi bị che bị
      // bỏ qua. `city` thật lại chứa tên phường kiểu mới ("Phường Gia Định") → đưa
      // vào làm phần tử thứ 4, chỉ dùng khi nhận ra theo tiền tố.
      ...extractAdministrativeAreas([
        raw.address_shipping.address3,
        raw.address_shipping.address4,
        raw.address_shipping.address5,
        raw.address_shipping.city,
      ]),
    },
    consolidation_key: computeConsolidationKey(
      platform,
      raw.address_shipping.phone,
      raw.address_shipping.address1,
      raw.address_shipping.city,
    ),
    items: rawItems.map((item) => ({
      platform_order_item_id: String(item.order_item_id),
      sku: item.sku,
      name: item.name,
      variation: item.variation,
      // ĐÃ XÁC NHẬN qua field reference đầy đủ của Lazada GetOrderItems
      // (đối chiếu open.lazada.com + tổng hợp cộng đồng, danh sách field
      // KHÔNG hề có "quantity"/"qty" ở bất kỳ đâu): mỗi order_item_id trả
      // về từ GetOrderItems ĐÃ LÀ ĐÚNG 1 ĐƠN VỊ sản phẩm — nếu khách đặt
      // 3 cái cùng SKU, Lazada trả về 3 phần tử RIÊNG BIỆT trong mảng data
      // (3 order_item_id khác nhau, có thể có status/tracking khác nhau
      // từng cái — vd 1 cái bị seller hủy riêng, 2 cái còn lại vẫn giao).
      // → quantity=1 KHÔNG phải giá trị tạm/đoán, mà là ĐÚNG BẢN CHẤT dữ
      // liệu Lazada trả — KHÔNG được "sửa" thành gộp số lượng ở tầng này.
      // Muốn hiển thị "SKU X × 2" cho FE, dùng aggregateOrderItems() ở
      // orders/utils/aggregate-order-items.util.ts (gộp ở tầng RESPONSE,
      // không gộp ở tầng LƯU TRỮ — giữ nguyên khả năng theo dõi trạng thái
      // TỪNG ĐƠN VỊ riêng lẻ, vì Package 4 (fulfillment) sẽ cần thao tác
      // theo đúng order_item_id gốc của Lazada, không phải theo dòng đã gộp).
      quantity: 1,
      unit_price: parseMoneyString(
        item.item_price,
        `items[${item.sku}].item_price`,
      ),
      status: mapLazadaStatus(item.status),
    })),
    total_amount: parseMoneyString(raw.price, 'price'),
    payment_method: raw.payment_method?.trim() ? raw.payment_method.trim() : null,
    ...deliveryOptionOf(raw),
    ...(raw.short_ship_decision === 'pending' || raw.short_ship_decision === 'accepted'
      ? { short_ship_decision: raw.short_ship_decision }
      : {}),
    ...(raw.lost_parcel_decisions?.length
      ? {
          lost_decisions: raw.lost_parcel_decisions.flatMap((d) =>
            d.decision === 'resend' || d.decision === 'decline' ? [{ loss_id: d.id, decision: d.decision }] : []),
        }
      : {}),
    currency: 'VND',
    synced_at: new Date(),
  };
}

// Chức năng: Đọc cách giao của đơn website (hỏa tốc + giờ hẹn); thiếu giờ hẹn thì coi là giao thường.
/**
 * Cách giao của đơn (phần mở rộng Open API AURELLE). Hỏa tốc mà thiếu / sai giờ hẹn →
 * coi như giao thường (không tự đặt hạn khi không biết khách được hẹn mấy giờ).
 */
export function deliveryOptionOf(raw: Pick<LazadaOrderRaw, 'delivery_option' | 'promised_delivery_time'>): {
  delivery_option: 'standard' | 'express';
  promised_delivery_at: Date | null;
} {
  const promised = raw.promised_delivery_time ? new Date(raw.promised_delivery_time) : null;
  if (raw.delivery_option === 'express' && promised && !Number.isNaN(promised.getTime())) {
    return { delivery_option: 'express', promised_delivery_at: promised };
  }
  return { delivery_option: 'standard', promised_delivery_at: null };
}
