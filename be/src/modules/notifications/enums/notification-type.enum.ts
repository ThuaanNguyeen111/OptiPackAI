/**
 * Loại thông báo — mở rộng thêm khi có sự kiện mới, không đổi giá
 * trị cũ (FE có thể đã lưu/so sánh theo string này).
 *
 * ĐÃ THAY ĐỔI 2026-09-14: thêm MFA_DISABLED (Admin tắt MFA hộ user).
 */
export enum NotificationType {
  MISSING_ITEM = 'missing_item',
  ABNORMAL_PACKAGE = 'abnormal_package',
  SLA_WARNING = 'sla_warning',
  SLA_BREACH = 'sla_breach',
  CONNECTION_LOST = 'connection_lost',
  PENDING_APPROVAL = 'pending_approval',
  SYNC_FAILED = 'sync_failed',
  // BỔ SUNG (AOFP-XX, 2026-09-15) — O6: buyer yêu cầu hủy đơn, seller có
  // hạn (cancel_trigger_time) để phản hồi trước khi Lazada tự động hủy.
  CANCEL_CONFIRMATION_REQUIRED = 'cancel_confirmation_required',
  // BỔ SUNG (AOFP-16) — Admin tắt MFA của user, báo cho chính user đó.
  MFA_DISABLED = 'mfa_disabled',
  // BỔ SUNG (21/09/2026, báo cáo thật từ FE) — notify Admin khi
  // Packaging Staff Reject gợi ý đóng gói (packaging.service.ts reject()).
  PACKAGING_REJECTED = 'packaging_rejected',
  // BỔ SUNG (22/09/2026) — tồn thùng carton xuống ≤ mức cảnh báo sau khi đóng gói.
  LOW_BOX_STOCK = 'low_box_stock',
  // BỔ SUNG (28/09/2026, P1) — vật tư chèn xuống ≤ mức cảnh báo, hoặc đóng
  // gói khi kho thiếu vật tư (không chặn packed, chỉ ghi nhận + báo).
  LOW_MATERIAL_STOCK = 'low_material_stock',
  // BỔ SUNG (29/09/2026, N1) — nhóm đơn tự động chuyển CANCELED vì mọi đơn
  // bên trong đều không còn fulfill được (order-groups.service.ts,
  // cancelIfAllOrdersUnfulfillable()).
  GROUP_AUTO_CANCELED = 'group_auto_canceled',
  // BỔ SUNG (30/09/2026) — 1 đơn trong nhóm bị hủy sau khi đã có phương án
  // đóng gói: phương án cũ bị vô hiệu, nhóm quay lại `picked` để tính lại.
  PACKAGING_PLAN_INVALIDATED = 'packaging_plan_invalidated',
  // Hoàn thiện giao hàng + trả hàng + chống bán lố (27/09/2026)
  DELIVERY_FAILED = 'delivery_failed',
  DELIVERY_RETURNING = 'delivery_returning',
  // AOFP-338 F-52 — hãng báo sự cố (thất lạc, hư hỏng…) mà vận đơn KHÔNG hoàn về; trước dùng nhầm DELIVERY_RETURNING.
  CARRIER_INCIDENT = 'carrier_incident',
  DELIVERY_OVERDUE = 'delivery_overdue',
  PICKUP_SHIFT_MISSED = 'pickup_shift_missed', // AOFP-771 — qua ca mà hãng chưa lấy hàng
  PICKUP_UNCONFIRMED = 'pickup_unconfirmed', // AOFP-771 — đã bàn giao quá 2 giờ, hãng chưa báo đã lấy
  RETURN_REQUESTED = 'return_requested',
  PARCEL_WAITING_DECISION = 'parcel_waiting_decision', // 31/12/2026 — kiện giao thất bại đã về kho, chờ chọn giao lại hay nhập kho
  STOCK_SHORTAGE = 'stock_shortage',
  // 22/10/2026 — nhóm đã lấy xong nhưng không tính được kế hoạch đóng gói vì SKU chưa đo.
  PACKING_BLOCKED = 'packing_blocked',
  // ---- đóng gói (05/10/2026)
  PACKING_ASSIGNED = 'packing_assigned', // được giao đóng 1 nhóm
  // 10/11/2026 — được giao LẤY HÀNG 1 nhóm (tự động hoặc gán tay) — gửi đích danh, có push.
  PICKING_ASSIGNED = 'picking_assigned',
  PACKING_PARCEL_HELD = 'packing_parcel_held', // kiện lệch cân đang chờ người khác xem lại
  PACKING_ISSUE = 'packing_issue', // báo món hỏng/thiếu/sai lúc đóng
  // AOFP-772 — Admin duyệt / từ chối góp ý hoặc đề xuất bước đặt món: báo người gửi.
  PACKING_PROPOSAL_REVIEWED = 'packing_proposal_reviewed',
  UNPACK_REQUIRED = 'unpack_required', // đơn hủy sau khi đóng — phải tháo kiện trả hàng về kệ
  RETURN_TO_SHELF = 'return_to_shelf', // đơn hủy trước khi đóng — đem hàng đã lấy trả về đúng ô
  // 23/10/2026 — đơn gộp: nhóm có ≥ 2 người nhận KHÁC TÊN (cùng SĐT + địa chỉ)
  CONSOLIDATION_NAME_MISMATCH = 'consolidation_name_mismatch',
  // 31/10/2026 — đơn Tiki sắp hết hạn "xác nhận đủ hàng" mà OptiPack chưa tự xác nhận được.
  MARKETPLACE_CONFIRM_REQUIRED = 'marketplace_confirm_required',
  // 11/11/2026 — phiếu nhập kho / mua vật liệu có số nhập khác số trên phiếu NCC (OCR). Chỉ in-app.
  STOCK_RECEIPT_MISMATCH = 'stock_receipt_mismatch',
  // 19/11/2026 (AOFP-325) — đặt vận đơn ở hãng (GHN) lỗi cho ít nhất 1 kiện — báo Coordinator.
  CARRIER_BOOKING_FAILED = 'carrier_booking_failed',
  // 10/12/2026 (AOFP-518) — nhóm đóng gói xong, đã dán tem mã nhóm — báo Coordinator quét tem để tạo vận đơn + in nhãn.
  GROUP_READY_TO_SHIP = 'group_ready_to_ship',
  // 06/12/2026 — phiếu nhập xếp hàng mềm vượt sức chứa ô (đã xác nhận, tối đa +30%) — báo Store Owner + Admin.
  BIN_OVER_CAPACITY = 'bin_over_capacity',
  // 06/12/2026 — ô lấy hàng xuống ≤ mức tối thiểu mà khu dự trữ còn hàng cùng mã — báo Warehouse Staff bổ sung.
  REPLENISHMENT_NEEDED = 'replenishment_needed',
  // 07/12/2026 (10.1) — kiểm kê làm tồn ô TĂNG (ô, số cũ → số mới, người làm) — báo Store Owner.
  STOCK_COUNT_INCREASED = 'stock_count_increased',
  // 07/12/2026 (10.4) — 1 thông báo/ngày: số phiếu nhập hôm nay chưa đối chiếu AI / số phiếu khác ảnh (chưa "Đã kiểm").
  RECEIPT_REVIEW_SUMMARY = 'receipt_review_summary',
  // 09/12/2026 — AI lỗi / không phân loại được ảnh phiếu: phiếu vẫn lưu + cộng tồn, cờ "Chưa xác minh ảnh" — báo Admin + Store Owner ngay.
  RECEIPT_AI_UNVERIFIED = 'receipt_ai_unverified',
  // 09/12/2026 — Admin / Store Owner yêu cầu chụp lại ảnh phiếu — báo đích danh nhân viên lập phiếu.
  RECEIPT_RETAKE_REQUESTED = 'receipt_retake_requested',
  // 09/12/2026 — nhân viên đã gửi ảnh phiếu mới — báo Admin + Store Owner duyệt.
  RECEIPT_PHOTO_RESUBMITTED = 'receipt_photo_resubmitted',
  // 09/12/2026 — phiếu nhập bị huỷ (đã trừ tồn) — báo đích danh nhân viên lập phiếu để lập lại.
  RECEIPT_CANCELLED = 'receipt_cancelled',
  // 11/12/2026 — nhân viên "Từ chối lô" (hàng giao không khớp phiếu, không nhập kho) — báo Admin + Store Owner.
  RECEIPT_REJECTED = 'receipt_rejected',
  // 11/12/2026 — nhân viên bấm "AI đọc sai": phiếu nhận theo số đếm tay (đã cộng tồn) — báo Admin xem ảnh phiếu.
  RECEIPT_AI_MISREAD = 'receipt_ai_misread',
  // 10/12/2026 — ô lấy hàng dưới ngưỡng (5) mà khu dự trữ hết mã — báo Warehouse Staff + Admin + Store Owner nhập lô mới.
  RESTOCK_NEEDED = 'restock_needed',
  // Giá nhập khác lần trước đã được xác nhận và lưu: chỉ báo Admin, Chủ cửa hàng vì nội dung có giá nhập.
  UNIT_COST_CHANGED = 'unit_cost_changed',
  // 02/01/2027 — nhân viên kho báo khu hết ô cho 1 loại hàng — báo Admin thêm ô / kệ.
  RACK_NEEDED = 'rack_needed',
}
