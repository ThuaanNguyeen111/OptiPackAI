/**
 * ===================================================================
 * KIỂU DỮ LIỆU CHUNG CỦA ĐƠN VỊ VẬN CHUYỂN (08/10/2026, C2)
 * ===================================================================
 * Tầng chống "rò rỉ" đặc thù hãng (cùng tinh thần Rule DB #22 / adapter sàn):
 * mọi service của OptiPack chỉ thấy các kiểu dưới đây; hình dạng request/
 * response riêng của GHN nằm gọn trong adapters/ghn.adapter.ts. Thêm hãng mới
 * (GHTK, Viettel Post) = thêm 1 adapter cài đặt CarrierAdapter, không sửa luồng.
 * Tên field snake_case để lưu thẳng vào Mongo (Rule DB #11) khi cần.
 * ===================================================================
 */

export enum CarrierCode {
  GHN = 'ghn',
  MOCK = 'mock',
  AHAMOVE = 'ahamove', // 01/12/2026 — giao hỏa tốc (adapters/ahamove.adapter.ts)
}

/** Kiện hàng sau đóng gói — đơn vị theo chuẩn GHN: gram, cm. */
export interface CarrierParcel {
  weight_g: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
}

/**
 * Địa chỉ người nhận — 2 kiểu (C3, 10/10/2026, kiểm chứng thật trên staging):
 *   - KIỂU MỚI (mặc định): chỉ cần ward_name (phường/xã MỚI sau 07/2025) +
 *     province_name; adapter gửi `is_new_to_address=true`, không cần quận.
 *     Đơn Lazada bị che số nhà vẫn gửi được (GHN nhận phường + tỉnh).
 *   - KIỂU CŨ (dự phòng): có ĐỦ district_id + ward_code (mã GHN cũ) thì gửi
 *     theo mã như trước. Calculate Fee chỉ nhận kiểu này.
 * Lưu ý: GHN đối chiếu số nhà/đường trong `address` với phường — lệch là bị từ
 * chối "To address conflict" (→ CARRIER_ADDRESS_CONFLICT).
 */
export interface CarrierRecipient {
  name: string;
  phone: string;
  address: string; // địa chỉ đầy đủ in trên nhãn
  province_name: string;
  ward_name: string;
  district_name?: string | null;
  district_id?: number | null; // chỉ kiểu cũ
  ward_code?: string | null; // chỉ kiểu cũ — chuỗi, giữ số 0 ở đầu
}

export interface CarrierItem {
  name: string;
  code?: string; // master SKU
  quantity: number;
  price?: number;
}

export interface CarrierFeeBreakdown {
  total: number;
  service_fee: number;
  insurance_fee: number;
  cod_fee: number;
  remote_area_fee: number; // gộp phí vùng xa lấy + giao
  other_fee: number; // phần còn lại = total − 4 khoản trên
}

export interface CalculateFeeInput {
  to_district_id: number;
  to_ward_code: string;
  parcel: CarrierParcel;
  service_type_id?: number;
  insurance_value?: number;
  cod_value?: number;
}

/** 23/12/2026 (AOFP-771) — 1 ca hãng tới kho lấy hàng. Mã ca đổi theo ngày, không ghi cứng. */
export interface CarrierPickShift {
  id: number;
  title: string;
  from: Date;
  to: Date;
}

export interface CreateShipmentInput {
  client_order_code: string; // mã vận đơn nội bộ (SHP-...) — GHN chống tạo trùng theo mã này
  /** AOFP-771 — ca lấy hàng đã chọn; bỏ trống = hãng tự xếp. */
  pick_shift_id?: number;
  recipient: CarrierRecipient;
  parcel: CarrierParcel;
  items: CarrierItem[];
  content: string;
  cod_amount: number;
  insurance_value?: number;
  note?: string;
  required_note?: string;
  service_type_id?: number;
  payment_type_id?: number;
}

export interface CreateShipmentResult {
  carrier_order_code: string; // rỗng khi chỉ xem trước (preview)
  sort_code: string | null;
  fee: CarrierFeeBreakdown;
  expected_delivery_at: Date | null;
}

/** AOFP-769 — ước tính một đơn hãng ghé nhiều điểm giao theo đúng thứ tự gửi vào. */
export interface CarrierTripEstimate {
  /** Thời gian chạy từ kho qua mọi điểm (giây); chưa gồm thời gian chờ tài xế nhận đơn. */
  duration_s: number;
  total_vnd: number;
}

export interface CreateTripResult {
  /** Mã đơn chung ở hãng (dùng để huỷ cả chuyến). */
  trip_order_code: string;
  /** Mã của từng điểm giao, cùng thứ tự gửi vào — mỗi kiện một mã riêng. */
  stop_order_codes: string[];
  total_vnd: number;
}

/** 25/12/2026 — phí hãng ĐÃ TÍNH cho 1 vận đơn (khác báo giá lúc tạo). */
export interface CarrierOrderCharges {
  /** Phí chở hàng về shop khi giao không được, gồm phụ phí vùng xa chiều về. */
  returnFeeVnd: number;
  totalVnd: number;
}

export interface CarrierOrderDetail {
  carrier_order_code: string;
  client_order_code: string | null;
  carrier_status: string; // trạng thái gốc của hãng (VD ready_to_pick)
  converted_weight_g: number | null;
  updated_at: Date | null;
  /** AOFP-771 — ca lấy hàng hãng ĐANG ghi cho đơn (GHN); bỏ trống = hãng không báo. */
  pickup_shift?: { from: Date; to: Date } | null;
  /** 01/12/2026 — Ahamove: lý do huỷ / giao thất bại của hãng (GHN để trống). */
  reason?: string | null;
  /** 01/12/2026 — Ahamove: tài xế đang nhận đơn (GHN để trống). */
  driver_name?: string | null;
  driver_phone?: string | null;
}

export interface CancelShipmentResult {
  carrier_order_code: string;
  cancelled: boolean; // false = trạng thái hiện tại không cho huỷ (đã lấy hàng)
  message: string | null;
}

export interface CarrierLabel {
  url: string;
  expires_at: Date;
}

export interface CarrierService {
  service_id: number;
  service_type_id: number;
  short_name: string;
}
