export enum ShipmentEventType {
  START_DELIVERY = 'start_delivery',
  DELIVERED = 'delivered',
  DELIVERY_FAILED = 'delivery_failed',
  RETRY = 'retry',
  AUTO_RETURN = 'auto_return', // hệ thống tự chuyển hoàn về (lần 2 / khách từ chối)
  RETURN_RECEIVED = 'return_received',
  LEGACY_BACKFILL = 'legacy_backfill', // tạo bù cho nhóm đơn đã "shipped" trước G1
  LEGACY_RETURN = 'legacy_return', // hoàn qua route cũ POST .../fulfillment/return
  // C4/C5 (14/10/2026) — vận đơn giao qua hãng thật (GHN)
  CARRIER_BOOKED = 'carrier_booked', // đã tạo (đủ) vận đơn ở hãng cho mọi kiện
  CARRIER_STATUS = 'carrier_status', // hãng báo đổi trạng thái (webhook / đồng bộ / nút mô phỏng)
  CARRIER_CANCELLED = 'carrier_cancelled', // đã huỷ vận đơn ở hãng
  CARRIER_INCIDENT = 'carrier_incident', // hãng báo sự cố: mất / hư hỏng / ngoại lệ / tiêu huỷ
  PICKUP_SHIFT_CHANGED = 'pickup_shift_changed', // AOFP-771 — đổi ca hãng tới lấy
  HANDED_OVER = 'handed_over', // AOFP-771 — kho bàn giao kiện cho tài xế (ghi ở nhà mình)
  PARCEL_LOST = 'parcel_lost', // Điều phối xác nhận hãng đã làm mất / hỏng kiện
  LOST_ANSWERED = 'lost_answered', // khách chọn gửi lại hay không nhận nữa
  REDELIVERY_CREATED = 'redelivery_created', // giao lại nguyên kiện đã quay về kho
  REDELIVERY_CANCELLED = 'redelivery_cancelled', // hủy lần giao lại, kiện vẫn ở kho chờ quyết định
  RESTOCK_CHOSEN = 'restock_chosen', // kiện về kho chuyển sang kiểm hàng, nhập lại kho
}
