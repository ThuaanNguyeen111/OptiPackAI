export const SHIPMENT_ERROR_CODES = {
  NOT_FOUND: 'SHP_NOT_FOUND',
  INVALID_ID: 'SHP_INVALID_ID',
  ALREADY_EXISTS: 'SHP_ALREADY_EXISTS', // nhóm đơn đã có vận đơn
  GROUP_NOT_READY: 'SHP_GROUP_NOT_READY', // nhóm đơn chưa đóng gói xong
  PARCELS_TO_UNPACK: 'SHP_PARCELS_TO_UNPACK', // (05/10/2026) còn kiện của đơn hủy chưa tháo — không giao
  INVALID_TRANSITION: 'SHP_INVALID_TRANSITION',
  STATE_CONFLICT: 'SHP_STATE_CONFLICT', // version không khớp
  NOTE_REQUIRED: 'SHP_NOTE_REQUIRED', // lý do "other" phải có ghi chú
  RETRY_TOO_EARLY: 'SHP_RETRY_TOO_EARLY', // giao lại trước giờ cho phép mà không nêu lý do
  INVALID_RESCHEDULE: 'SHP_INVALID_RESCHEDULE', // giờ hẹn giao lại ở quá khứ
  // Gộp từ thi_dev (04/10/2026) — giao chung chuyến + chọn hãng
  EMPTY_GROUP_LIST: 'SHP_EMPTY_GROUP_LIST', // POST /shipments/batch không có nhóm nào
  RECIPIENT_MISMATCH: 'SHP_RECIPIENT_MISMATCH', // ≥2 nhóm khác người nhận (recipient_key)
  PICKUP_IN_PAST: 'SHP_PICKUP_IN_PAST', // lịch hãng đến lấy hàng ở quá khứ
  CARRIER_REQUIRED: 'SHP_CARRIER_REQUIRED', // gửi carrier_code mà thiếu service_code (hoặc ngược lại); 01/12/2026 — bỏ shop tự giao: tạo vận đơn không chọn hãng (19/12/2026: cả Tiki)
  // C4/C5 (14/10/2026) — vận đơn giao qua hãng thật (GHN)
  MANAGED_BY_CARRIER: 'SHP_MANAGED_BY_CARRIER', // nút G1 (giao/thất bại/giao lại) không dùng cho vận đơn do hãng quản lý
  NOT_CARRIER_SHIPMENT: 'SHP_NOT_CARRIER_SHIPMENT', // thao tác hãng trên vận đơn không qua hãng API (hãng mẫu / Tiki tới lấy)
  CARRIER_NOT_BOOKED: 'SHP_CARRIER_NOT_BOOKED', // chưa kiện nào có mã hãng (in nhãn / đồng bộ)
  CARRIER_CANCEL_NOT_ALLOWED: 'SHP_CARRIER_CANCEL_NOT_ALLOWED', // chỉ huỷ khi vận đơn còn "chờ lấy hàng"
  CARRIER_CANCEL_REJECTED: 'SHP_CARRIER_CANCEL_REJECTED', // hãng từ chối huỷ (đã lấy hàng)
  CARRIER_SIMULATION_DISABLED: 'SHP_CARRIER_SIMULATION_DISABLED', // CARRIER_MANUAL_STATUS_ENABLED khác true
  CARRIER_STATUS_INVALID: 'SHP_CARRIER_STATUS_INVALID', // trạng thái mô phỏng không hợp lệ
  TO_LOCATION_LOCKED: 'SHP_TO_LOCATION_LOCKED', // mọi kiện đã có mã hãng — không sửa địa chỉ được nữa
  WEBHOOK_UNAUTHORIZED: 'SHP_WEBHOOK_UNAUTHORIZED', // webhook hãng sai khoá bí mật / sai shop
  // 01/12/2026 — hỏa tốc giao qua Ahamove (bỏ shop tự giao)
  EXPRESS_HANDOVER_EXPIRED: 'SHP_EXPRESS_HANDOVER_EXPIRED', // 21/12/2026 — 409 hỏa tốc quá 4 giờ kể từ lúc đặt mà chưa bàn giao: không tạo vận đơn nữa
  PICKUP_SHIFT_UNAVAILABLE: 'SHP_PICKUP_SHIFT_UNAVAILABLE', // AOFP-771 — 409 ca đã chọn / đã hẹn không còn, chọn ca khác
  PICKUP_ALREADY_BOOKED: 'SHP_PICKUP_ALREADY_BOOKED', // AOFP-771 — 409 đã hẹn ca với hãng, không đổi giờ riêng trong OptiPack
  PICKUP_SHIFT_LOCKED: 'SHP_PICKUP_SHIFT_LOCKED', // AOFP-771 — 409 hãng đã lấy hàng, không đổi ca được
  PICKUP_CHANGE_FAILED: 'SHP_PICKUP_CHANGE_FAILED', // AOFP-771 — 502 hãng từ chối đổi ca ở ít nhất 1 kiện
  PICKUP_ALREADY_HANDED_OVER: 'SHP_PICKUP_ALREADY_HANDED_OVER', // AOFP-771 — 409 kiện đã được bàn giao
  HANDOVER_NOT_ALLOWED: 'SHP_HANDOVER_NOT_ALLOWED', // AOFP-771 — kiện / vận đơn không ở bước chờ bàn giao
  LOST_NOT_ALLOWED: 'SHP_LOST_NOT_ALLOWED', // 409 hãng chưa báo mất / hỏng kiện này, hoặc đã xác nhận rồi
  COMPENSATION_NOT_ALLOWED: 'SHP_COMPENSATION_NOT_ALLOWED', // 25/12/2026 — 409 chỉ ghi bồi thường cho kiện đã xác nhận mất / hỏng
  LOST_ALREADY_ANSWERED: 'SHP_LOST_ALREADY_ANSWERED', // 409 phần mất này đã có câu trả lời
  EXPRESS_CARRIER_REQUIRED: 'SHP_EXPRESS_CARRIER_REQUIRED', // 409 nhóm hỏa tốc chỉ đi Ahamove, tạo vận đơn riêng (không gộp chuyến)
  AHAMOVE_EXPRESS_ONLY: 'SHP_AHAMOVE_EXPRESS_ONLY', // 409 Ahamove chỉ dành cho nhóm hỏa tốc
  // AOFP-769 — chuyến hỏa tốc nhiều điểm giao (một đơn Ahamove ghé nhiều khách)
  EXPRESS_TRIP_EXPRESS_ONLY: 'SHP_EXPRESS_TRIP_EXPRESS_ONLY', // 409 chuyến hỏa tốc chỉ nhận nhóm hỏa tốc
  EXPRESS_TRIP_TOO_SMALL: 'SHP_EXPRESS_TRIP_TOO_SMALL', // 400 cần từ 2 nhóm
  EXPRESS_TRIP_OVER_LIMIT: 'SHP_EXPRESS_TRIP_OVER_LIMIT', // 409 quá số điểm / đi thêm quá lâu / có điểm trễ hạn (details.problems)
  EXPRESS_TRIP_CANCEL_TOGETHER: 'SHP_EXPRESS_TRIP_CANCEL_TOGETHER', // 409 vận đơn nằm trong chuyến: huỷ cả chuyến, không huỷ lẻ
  EXPRESS_TRIP_NOT_FOUND: 'SHP_EXPRESS_TRIP_NOT_FOUND', // 404
  // 31/10/2026 — đơn Tiki dropship: shipper Tiki tới lấy. 19/12/2026: đã bỏ (Tiki chọn hãng như mọi đơn), giữ mã cho dữ liệu cũ
  MARKETPLACE_PICKUP: 'SHP_MARKETPLACE_PICKUP', // 409
} as const;
