import {
  IN_PARCEL_ORDER_STATUSES,
  NOT_PACKABLE_ORDER_STATUSES,
  OrderStatus,
  UNFULFILLED_ORDER_STATUSES,
} from './enums/order-status.enum';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';

/**
 * ===================================================================
 * TIÊU CHÍ ĐỒNG BỘ & GOM ĐƠN — Admin cấu hình
 * ===================================================================
 * Các giá trị dưới đây lưu ở `order_sync_settings` (nhiều phiên bản), Admin sửa qua
 * `PUT /order-sync-settings`. Chưa ai lưu thì dùng giá trị MẶC ĐỊNH dưới đây.
 *
 * Bản đang hiệu lực được giữ ở biến cấp module dưới đây (OrderSyncSettingsService
 * nạp lúc khởi động, sau mỗi lần lưu và định kỳ 30 giây). Các module khác
 * (order-groups, packing, documents, shipping) đọc qua hàm `orderSyncPolicy()`
 * — không phải inject service, không vòng phụ thuộc module.
 * ===================================================================
 */

export const CONSOLIDATION_KEY_FIELDS = ['phone', 'address_line1', 'city', 'full_name'] as const;
export type ConsolidationKeyField = (typeof CONSOLIDATION_KEY_FIELDS)[number];

/** Trạng thái nhóm được phép nhận thêm đơn gộp đến muộn. */
export const OPEN_GROUP_STATUS_CHOICES = ['awaiting_packaging', 'picking'] as const;
export type OpenGroupStatus = (typeof OPEN_GROUP_STATUS_CHOICES)[number];

/** Trạng thái thuộc luồng giao hàng bình thường — không được coi là "không đóng gói được". */
export const NORMAL_FLOW_ORDER_STATUSES: OrderStatus[] = [
  ...UNFULFILLED_ORDER_STATUSES,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

// Thêm Tiki (bật/tắt tự đồng bộ như 2 sàn kia).
export const SYNC_PLATFORMS = [MarketplacePlatform.LAZADA, MarketplacePlatform.AURELLE, MarketplacePlatform.CHOPHIEN, MarketplacePlatform.TIKI] as const;

/**
 * QUY TẮC GỘP ĐƠN BỔ SUNG (GUIDE_DOC/CONSOLIDATION_RULES_DESIGN.md).
 * Mỗi quy tắc sinh thêm 1 khoá trong `orders.consolidation_keys`; đơn gộp được khi
 * trùng khoá cơ bản HOẶC trùng khoá của bất kỳ quy tắc đang bật nào. Thứ tự trong
 * mảng dưới đây là thứ tự ghép khoá (cố định, không theo thứ tự Admin chọn).
 */
export const CONSOLIDATION_RULE_FIELDS = [
  'phone',
  'full_name',
  'address_line1',
  'city',
  'province_name',
  'district_name',
  'ward_name',
] as const;
export type ConsolidationRuleField = (typeof CONSOLIDATION_RULE_FIELDS)[number];

/** normalized = bỏ dấu + chữ thường + gộp khoảng trắng; exact = chỉ trim. SĐT luôn chuẩn hoá số. */
export const CONSOLIDATION_RULE_MATCHES = ['normalized', 'exact'] as const;
export type ConsolidationRuleMatch = (typeof CONSOLIDATION_RULE_MATCHES)[number];

export const MAX_CONSOLIDATION_RULES = 10;

export interface ConsolidationRuleFieldMatch {
  field: ConsolidationRuleField;
  match: ConsolidationRuleMatch;
}

export interface ConsolidationRule {
  id: string;
  name: string;
  sourceText: string | null;
  fields: ConsolidationRuleFieldMatch[];
  /** Rỗng = mọi sàn. */
  platforms: string[];
  /** null = dùng consolidation.timeWindowHours chung. */
  maxWindowHours: number | null;
  enabled: boolean;
}

export interface OrderSyncPolicy {
  /** null = đang dùng mặc định trong code (chưa ai lưu). */
  version: number | null;
  sync: {
    autoSyncEnabled: Record<string, boolean>;
    intervalMinutes: number;
    firstSyncLookbackDays: number;
    syncFailedCooldownMinutes: number;
  };
  consolidation: {
    enabled: boolean;
    keyFields: ConsolidationKeyField[];
    timeWindowHours: number | null;
    openGroupStatuses: OpenGroupStatus[];
    rules: ConsolidationRule[];
  };
  statuses: {
    consolidatable: OrderStatus[];
    notPackable: OrderStatus[];
  };
  updatedBy: string | null;
  updatedAt: Date | null;
}

export const DEFAULT_ORDER_SYNC_POLICY: OrderSyncPolicy = {
  version: null,
  sync: {
    autoSyncEnabled: { [MarketplacePlatform.LAZADA]: true, [MarketplacePlatform.AURELLE]: true, [MarketplacePlatform.CHOPHIEN]: true, [MarketplacePlatform.TIKI]: true },
    intervalMinutes: 5,
    firstSyncLookbackDays: 30,
    syncFailedCooldownMinutes: 20,
  },
  consolidation: {
    enabled: true,
    keyFields: ['phone', 'address_line1', 'city'],
    timeWindowHours: null,
    openGroupStatuses: ['awaiting_packaging', 'picking'],
    rules: [],
  },
  statuses: {
    consolidatable: [...UNFULFILLED_ORDER_STATUSES],
    notPackable: [...NOT_PACKABLE_ORDER_STATUSES],
  },
  updatedBy: null,
  updatedAt: null,
};

let current: OrderSyncPolicy = DEFAULT_ORDER_SYNC_POLICY;

// Chức năng: Lấy bản tiêu chí đồng bộ / gom đơn đang hiệu lực (không gọi DB).
/** Bản tiêu chí đang hiệu lực (đồng bộ, không gọi DB). */
export function orderSyncPolicy(): OrderSyncPolicy {
  return current;
}

// Chức năng: Danh sách trạng thái đơn không còn lấy hàng / đóng gói (hủy, thất lạc, hư hỏng…).
/** Trạng thái đơn KHÔNG còn lấy hàng / đóng gói (hủy, thất lạc, hư hỏng...). */
export function notPackableStatuses(): OrderStatus[] {
  return current.statuses.notPackable;
}

/** Đơn, món không nằm trong kiện nào. Giao thất bại, thất lạc xảy ra sau khi rời kho nên vẫn tính là có trong kiện. */
export function notInParcelStatuses(): OrderStatus[] {
  return current.statuses.notPackable.filter((s) => !IN_PARCEL_ORDER_STATUSES.includes(s));
}

// Chức năng: Thay bản tiêu chí đang hiệu lực (chỉ service tiêu chí gọi).
/** Chỉ OrderSyncSettingsService gọi (và test). */
export function setOrderSyncPolicy(policy: OrderSyncPolicy): void {
  current = policy;
}
