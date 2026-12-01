export const SHIPMENT_ERROR_CODES = {
  NOT_FOUND: 'SHP_NOT_FOUND',
  INVALID_ID: 'SHP_INVALID_ID',
  ALREADY_EXISTS: 'SHP_ALREADY_EXISTS', // nhóm đơn đã có vận đơn
  GROUP_NOT_READY: 'SHP_GROUP_NOT_READY', // nhóm đơn chưa đóng gói xong
  PARCELS_TO_UNPACK: 'SHP_PARCELS_TO_UNPACK', // (05/10/2026) còn kiện của đơn hủy chưa tháo — không giao
  INVALID_TRANSITION: 'SHP_INVALID_TRANSITION',
  STATE_CONFLICT: 'SHP_STATE_CONFLICT', // version không khớp
  NOTE_REQUIRED: 'SHP_NOTE_REQUIRED', // lý do "other" phải có ghi chú
  PROOF_PHOTO_REQUIRED: 'SHP_PROOF_PHOTO_REQUIRED', // 10/11/2026 — shop tự giao thành công phải có ≥ 1 ảnh
  LABEL_SCAN_REQUIRED: 'SHP_LABEL_SCAN_REQUIRED', // AOFP-315 — shop tự giao: quét QR nhãn kiện hoặc nêu lý do bỏ quét
  LABEL_SCAN_MISMATCH: 'SHP_LABEL_SCAN_MISMATCH', // AOFP-315 — mã quét không thuộc vận đơn đang giao (422)
  RETRY_TOO_EARLY: 'SHP_RETRY_TOO_EARLY', // giao lại trước giờ cho phép mà không nêu lý do
  INVALID_RESCHEDULE: 'SHP_INVALID_RESCHEDULE', // giờ hẹn giao lại ở quá khứ
  // Gộp từ thi_dev (04/10/2026) — giao chung chuyến + chọn hãng
  EMPTY_GROUP_LIST: 'SHP_EMPTY_GROUP_LIST', // POST /shipments/batch không có nhóm nào
  RECIPIENT_MISMATCH: 'SHP_RECIPIENT_MISMATCH', // ≥2 nhóm khác người nhận (recipient_key)
  PICKUP_IN_PAST: 'SHP_PICKUP_IN_PAST', // lịch hãng đến lấy hàng ở quá khứ
  CARRIER_REQUIRED: 'SHP_CARRIER_REQUIRED', // gửi carrier_code mà thiếu service_code (hoặc ngược lại)
  // C4/C5 (14/10/2026) — vận đơn giao qua hãng thật (GHN)
  MANAGED_BY_CARRIER: 'SHP_MANAGED_BY_CARRIER', // nút G1 (giao/thất bại/giao lại) không dùng cho vận đơn do hãng quản lý
  NOT_CARRIER_SHIPMENT: 'SHP_NOT_CARRIER_SHIPMENT', // thao tác hãng trên vận đơn tự giao / hãng mẫu
  CARRIER_NOT_BOOKED: 'SHP_CARRIER_NOT_BOOKED', // chưa kiện nào có mã hãng (in nhãn / đồng bộ)
  CARRIER_CANCEL_NOT_ALLOWED: 'SHP_CARRIER_CANCEL_NOT_ALLOWED', // chỉ huỷ khi vận đơn còn "chờ lấy hàng"
  CARRIER_CANCEL_REJECTED: 'SHP_CARRIER_CANCEL_REJECTED', // hãng từ chối huỷ (đã lấy hàng)
  CARRIER_SIMULATION_DISABLED: 'SHP_CARRIER_SIMULATION_DISABLED', // CARRIER_MANUAL_STATUS_ENABLED khác true
  CARRIER_STATUS_INVALID: 'SHP_CARRIER_STATUS_INVALID', // trạng thái mô phỏng không hợp lệ
  TO_LOCATION_LOCKED: 'SHP_TO_LOCATION_LOCKED', // mọi kiện đã có mã hãng — không sửa địa chỉ được nữa
  WEBHOOK_UNAUTHORIZED: 'SHP_WEBHOOK_UNAUTHORIZED', // webhook hãng sai khoá bí mật / sai shop
  // 29/10/2026 — giao hỏa tốc (AURELLE): shop tự giao bằng 1 shipper (tài khoản Shipping Coordinator)
  // 01/12/2026 — hỏa tốc giao qua Ahamove (bỏ shop tự giao)
  EXPRESS_CARRIER_REQUIRED: 'SHP_EXPRESS_CARRIER_REQUIRED', // 409 nhóm hỏa tốc chỉ đi Ahamove, tạo vận đơn riêng (không gộp chuyến)
  AHAMOVE_EXPRESS_ONLY: 'SHP_AHAMOVE_EXPRESS_ONLY', // 409 Ahamove chỉ dành cho nhóm hỏa tốc
  SHIPPER_INVALID: 'SHP_SHIPPER_INVALID', // 422 shipper không phải Shipping Coordinator đang làm việc
  NOT_ASSIGNED_SHIPPER: 'SHP_NOT_ASSIGNED_SHIPPER',
  // 31/10/2026 — đơn Tiki dropship: shipper TIKI tới kho lấy hàng → không đặt hãng / không gộp chuyến
  MARKETPLACE_PICKUP: 'SHP_MARKETPLACE_PICKUP', // 409 // 403 vận đơn đã giao cho shipper khác — chỉ shipper đó hoặc Admin bấm
} as const;
