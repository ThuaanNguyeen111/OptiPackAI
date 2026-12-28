/** Mã lỗi module packing (kế hoạch đóng gói `packing_plans`, 04/10/2026). */
export const PACKING_ERROR_CODES = {
  INVALID_ID: 'PACKING_INVALID_ID',
  ESTIMATE_PRODUCT_NOT_FOUND: 'PACKING_ESTIMATE_PRODUCT_NOT_FOUND', // AOFP-763 — sản phẩm cần ước tính không tồn tại
  PLAN_NOT_FOUND: 'PACKING_PLAN_NOT_FOUND', // nhóm chưa có kế hoạch đang hoạt động
  PLAN_COMPUTING: 'PACKING_PLAN_COMPUTING', // đang có lần tính khác của cùng nhóm
  WRONG_PLAN_STATUS: 'PACKING_WRONG_PLAN_STATUS', // thao tác không hợp với trạng thái kế hoạch/nhóm
  VERSION_CONFLICT: 'PACKING_VERSION_CONFLICT', // kế hoạch vừa bị người khác/hệ thống đổi — tải lại
  HAS_UNPLACED: 'PACKING_HAS_UNPLACED', // duyệt khi còn đơn chưa xếp hết món
  PARCEL_NOT_FOUND: 'PACKING_PARCEL_NOT_FOUND',
  ITEM_NOT_IN_PARCEL: 'PACKING_ITEM_NOT_IN_PARCEL',
  MOVE_ACROSS_ORDERS: 'PACKING_MOVE_ACROSS_ORDERS', // món của đơn này không được sang kiện của đơn khác
  BOX_DOES_NOT_FIT: 'PACKING_BOX_DOES_NOT_FIT', // chỉnh tay mà validator không chấp nhận
  NOTE_REQUIRED: 'PACKING_NOTE_REQUIRED', // lý do "Khác" phải ghi chú
  PACK_WEIGHTS_MISMATCH: 'PACKING_PACK_WEIGHTS_MISMATCH', // danh sách cân không khớp đúng các kiện
  GUIDE_NOT_AVAILABLE: 'PACKING_GUIDE_NOT_AVAILABLE',
  /** AOFP-490 — góp ý chọn thùng thiếu mã thùng / mã thùng không còn dùng / trùng thùng đang dùng. */
  FEEDBACK_BOX_INVALID: 'PACKING_FEEDBACK_BOX_INVALID',
  // ---- phiên đóng gói (05/10/2026)
  PARCEL_WRONG_STATUS: 'PACKING_PARCEL_WRONG_STATUS', // thao tác không hợp với trạng thái KIỆN
  SCAN_NOT_IN_PLAN: 'PACKING_SCAN_NOT_IN_PLAN', // mã quét không thuộc kế hoạch
  SCAN_WRONG_PARCEL: 'PACKING_SCAN_WRONG_PARCEL', // món thuộc kiện khác
  SCAN_OVER: 'PACKING_SCAN_OVER', // quét nhiều hơn số món của kiện
  SCAN_NOT_FOUND: 'PACKING_SCAN_NOT_FOUND', // gỡ lần quét không tồn tại
  PARCEL_NOT_FULLY_SCANNED: 'PACKING_PARCEL_NOT_FULLY_SCANNED', // niêm phong khi chưa quét đủ
  SCAN_REQUIRED: 'PACKING_SCAN_REQUIRED', // cài đặt bắt buộc quét — lối tắt pack bị chặn
  SLIP_NOT_PRINTED: 'PACKING_SLIP_NOT_PRINTED', // AOFP-474 — niêm phong khi chưa in phiếu đơn hàng của kiện
  SEAL_PHOTO_REQUIRED: 'PACKING_SEAL_PHOTO_REQUIRED', // (13/11/2026) cài đặt bắt buộc ảnh — niêm phong thiếu ảnh
  SEAL_PHOTO_STORAGE_MISSING: 'PACKING_SEAL_PHOTO_STORAGE_MISSING', // bật bắt buộc ảnh khi server chưa có Cloudinary
  WEIGHT_REQUIRED: 'PACKING_WEIGHT_REQUIRED', // cân lại mà không gửi cân
  SELF_REVIEW_FORBIDDEN: 'PACKING_SELF_REVIEW_FORBIDDEN', // tự chấp nhận kiện mình niêm phong
  PLAN_STALE: 'PACKING_PLAN_STALE', // AOFP-338 — hồ sơ hàng / danh mục bao bì đổi sau lúc tính: tính lại rồi mới chấp nhận
  SELF_APPROVE_FORBIDDEN: 'PACKING_SELF_APPROVE_FORBIDDEN', // (09/10/2026) tự duyệt kế hoạch thủ công do mình lập
  NOT_COMPLETE: 'PACKING_NOT_COMPLETE', // hoàn tất khi còn kiện chưa niêm phong/đang giữ
  PARCEL_LIMIT_EXCEEDED: 'PACKING_PARCEL_LIMIT_EXCEEDED', // vượt số kiện tối đa, duyệt thiếu lý do
  ISSUE_HAS_SEALED_PARCELS: 'PACKING_ISSUE_HAS_SEALED_PARCELS', // trả về lấy hàng khi đã có kiện niêm phong
  REPLACEMENT_WAREHOUSE_REQUIRED: 'PACKING_REPLACEMENT_WAREHOUSE_REQUIRED',
  PACKER_INVALID: 'PACKING_PACKER_INVALID', // người được giao không phải Packaging Staff đang hoạt động
  NO_PACKER_AVAILABLE: 'PACKING_NO_PACKER_AVAILABLE',
  PACKER_ON_LEAVE: 'PACKING_PACKER_ON_LEAVE', // 22/10/2026 — 409 người đóng đang nghỉ phép
  SETTINGS_CONFLICT: 'PACKING_SETTINGS_CONFLICT',
  TOLERANCE_ADMIN_ONLY: 'PACKING_TOLERANCE_ADMIN_ONLY', // 01/12/2026 — 403 chỉ Admin chỉnh sai số cân
  TOLERANCE_INVALID: 'PACKING_TOLERANCE_INVALID', // 400 mức lệch ít nhất lớn hơn mức nhiều nhất
  INVALID_DATE_RANGE: 'PACKING_INVALID_DATE_RANGE',
  UNSEAL_NOT_ALLOWED: 'PACKING_UNSEAL_NOT_ALLOWED', // nhóm đã packed: chỉ Admin/Store Owner hoàn tác niêm phong
  UNDO_APPROVE_NOT_ALLOWED: 'PACKING_UNDO_APPROVE_NOT_ALLOWED', // quay lại chờ chấp nhận khi đã niêm phong hoặc có kiện phải tháo
  SAME_BOX: 'PACKING_SAME_BOX', // đổi thùng lúc đóng nhưng chọn đúng thùng đang dùng và khai chưa dùng
  RECONFIGURE_INVALID: 'PACKING_RECONFIGURE_INVALID', // AOFP-772 — cấu hình lại: thiếu / trùng / sai món
  BACK_TO_PICKING_INVALID: 'PACKING_BACK_TO_PICKING_INVALID', // trả về lấy hàng: SKU không thuộc nhóm / vượt số đã lấy
  RECOVER_MATERIAL_INVALID: 'PACKING_RECOVER_MATERIAL_INVALID', // thu hồi vật tư không có trong kiện / vượt số lượng
  // ---- AOFP-772 thứ tự đặt món + đề xuất bước đặt món
  ORDER_INVALID: 'PACKING_ORDER_INVALID', // thứ tự đặt món thiếu / thừa món, hoặc đặt món nằm trên trước món đỡ
  PAD_UNAVAILABLE: 'PACKING_PAD_UNAVAILABLE', // AOFP-881 — không lót đáy được: kho chưa có vật tư loại đó, hoặc kiện đi túi niêm phong
  INSTRUCTION_AI_UNAVAILABLE: 'PACKING_INSTRUCTION_AI_UNAVAILABLE', // AOFP-881 — AI không dịch được câu chỉ dẫn (thiếu key, lỗi, trả sai)
  PROPOSAL_INVALID: 'PACKING_PROPOSAL_INVALID', // đề xuất không có thay đổi, câu thiếu mã SKU, bước không tồn tại
  // ---- AOFP-772 quy trình mẫu
  PROCEDURE_INVALID: 'PACKING_PROCEDURE_INVALID', // quy trình thiếu bước bắt buộc / sai mã bước / thiếu câu
  PROCEDURE_CONFLICT: 'PACKING_PROCEDURE_CONFLICT', // 409 quy trình vừa được người khác lưu
  // ---- nguồn thùng (21/10/2026)
  BOX_SOURCE_REASON_REQUIRED: 'PACKING_BOX_SOURCE_REASON_REQUIRED', // chọn nguồn thùng khác gợi ý mà không có lý do
  BOX_ALREADY_CONSUMED: 'PACKING_BOX_ALREADY_CONSUMED', // chọn nguồn thùng cho kiện đã trừ thùng (mở ra đóng lại)
} as const;
