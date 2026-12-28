/**
 * Hợp đồng interface CỐ ĐỊNH giữa Product Master/Order Groups (Thuận)
 * và thuật toán AI Packaging (thành viên khác trong nhóm). File dùng
 * chung — cả 2 phía cùng import, không ai tự định nghĩa lại shape
 * riêng (tránh lệch nhau giữa chừng khi code song song).
 */
export interface PackableItem {
  sku: string;
  quantity: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  weight_kg: number;
  is_fragile: boolean;
  // BỔ SUNG (21/09/2026, engine 3D) — CHỈ thêm field optional, không đổi
  // field cũ (warehouse/picking-list vẫn dùng interface này).
  /** 'upright_only' = chỉ xoay quanh trục đứng; thiếu = 'any'. */
  orientation_rule?: 'any' | 'upright_only';
  /** Tải tối đa được đặt lên trên (kg); null/thiếu = không cho đặt gì lên. */
  max_stack_load_kg?: number | null;
  // BỔ SUNG (21/09/2026) — chỉ dùng cho hướng dẫn/hình 3D, engine bỏ qua.
  /** Giá trị của enum ProductCategory (common/enums). */
  product_category?: string | null;
  /** AOFP-352 — mô hình 3D của SKU (ObjectId trong product_models); chỉ để chụp vào kế hoạch, engine bỏ qua. */
  model_id?: { toString(): string } | null;
  /** Mã túi zip bọc món này; null = không dùng túi. */
  zip_bag_code?: string | null;
  zip_bag_folded?: boolean;
  /** (22/09/2026) Hàng mềm được gập đôi thêm khi cần — engine tự tính số đo gập. */
  can_fold_in_half?: boolean;
  /** AOFP-224 — lớp vận chuyển kho đặt cho SKU; null/thiếu = theo loại (resolveOuterRequirement). */
  outer_requirement?: 'mailer_ok' | 'box_required' | null;
  /** AOFP-763 — có hộp hãng: luôn đóng kiện riêng, bọc thùng ngoài. */
  has_brand_box?: boolean;
  /** AOFP-763 — hàng mềm ép được bao nhiêu % thể tích (1–60); null/thiếu = không ép. Hàng dễ vỡ thì bỏ qua. */
  compressible_pct?: number | null;
  /** AOFP-763 — có cạnh sắc / nhô góc: bọc xốp hơi riêng để không rách đồ bên cạnh. */
  has_sharp_edges?: boolean;
}

/**
 * BỔ SUNG (21/09/2026) — 1 dòng trong danh sách LẤY HÀNG. Khác
 * PackableItem: KHÔNG bắt buộc hồ sơ đóng gói (lấy hàng trước, đo/đóng
 * gói sau) — số đo null khi SKU chưa được kho xác nhận.
 */
export interface PickableItem {
  sku: string;
  /** 27/12/2026 — tên hàng và phân loại trên đơn (đơn đặt trước đứng trước), để kho nhận ra món. null = đơn không ghi. */
  name?: string | null;
  variation?: string | null;
  /** Số lượng ĐẶT còn phải giao (đơn còn hiệu lực, item chưa hủy). */
  quantity: number;
  /** Đã quét trong LƯỢT LẤY hiện tại. */
  picked_quantity: number;
  /**
   * 12/12/2026 — số cái khách ĐÃ ĐỒNG Ý THIẾU trong lượt hiện tại (đơn hỏa tốc, `short_allowance`): "Hoàn tất lấy hàng"
   * chỉ cần quét tới `quantity - short_allowed_quantity`. 0 / vắng = không cho thiếu.
   */
  short_allowed_quantity?: number;
  packaging_profile_ready: boolean;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  weight_kg: number | null;
  is_fragile: boolean | null;
  /**
   * 23/10/2026 — "Chia theo đơn": SKU này thuộc những đơn nào trong nhóm gộp, mỗi đơn bao
   * nhiêu cái, người nhận là ai (để chia rổ ngay lúc lấy). Tổng quantity = `quantity` ở trên.
   * Optional để các chỗ dựng PickableItem cũ (test, picking list liên kết) không phải đổi.
   */
  order_allocations?: {
    order_id: string;
    platform_order_id: string;
    recipient_name: string | null;
    quantity: number;
  }[];
  /**
   * 23/12/2026 — các ô ĐÃ LẤY trong lượt hiện tại: số lấy, tồn ô trước và sau khi lấy (từ `pick_events`).
   * VD ô có 30, quét 1 → { quantity: 1, stock_before: 30, stock_after: 29 }. Rỗng khi chưa quét.
   */
  picked_bins?: PickedBinStock[];
}

export interface PickedBinStock {
  bin_location_id: string;
  quantity: number;
  stock_before: number;
  stock_after: number;
}

export interface OrderGroupForPicking {
  order_group_id: string;
  items: PickableItem[];
}

export interface OrderGroupForPackaging {
  order_group_id: string;
  items: PackableItem[];
}

// `PackagingRecommendation` (hợp đồng phương án cũ, cm + 1 hộp) đã gỡ 04/10/2026 —
// kế hoạch đóng gói hiện là `packing_plans` (modules/packing).
