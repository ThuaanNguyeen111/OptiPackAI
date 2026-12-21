export const PACKAGING_MATERIAL_ERROR_CODES = {
  NOT_FOUND: 'PKG_MATERIAL_NOT_FOUND',
  CODE_IN_USE: 'PKG_MATERIAL_CODE_IN_USE',
  INVALID_DEFINITION: 'PKG_MATERIAL_INVALID_DEFINITION', // thùng thiếu kích thước / đệm thiếu match_material_type
  INACTIVE: 'PKG_MATERIAL_INACTIVE',
  NOTHING_TO_UPDATE: 'PKG_MATERIAL_NOTHING_TO_UPDATE',
  HAS_STOCK: 'PKG_MATERIAL_HAS_STOCK', // vô hiệu hóa khi còn tồn
  OLD_LABEL_NOT_REMOVED: 'PKG_OLD_LABEL_NOT_REMOVED', // xếp hạng A mà chưa gỡ nhãn cũ
  NOT_REUSABLE: 'PKG_MATERIAL_NOT_REUSABLE', // xếp hạng A cho vật liệu không tái sử dụng được
  INSUFFICIENT_INTERNAL: 'PKG_INSUFFICIENT_INTERNAL', // xuất dùng nội bộ vượt tồn hạng B
  INVALID_QUERY: 'PKG_INVALID_QUERY', // 11/11/2026 — ?ocr_status= sai giá trị
  MODEL_NOT_USABLE: 'PKG_MATERIAL_MODEL_NOT_USABLE', // 27/11/2026 — gắn mô hình 3D không tồn tại / đã ngừng dùng
  INSUFFICIENT_STOCK: 'PKG_MATERIAL_INSUFFICIENT_STOCK', // (04/10/2026) không đủ thùng khi xác nhận đóng gói
  WAREHOUSE_REQUIRED: 'PKG_WAREHOUSE_REQUIRED', // AOFP-373 — nhiều kho mà thao tác vật tư không chọn kho
  SAME_WAREHOUSE: 'PKG_TRANSFER_SAME_WAREHOUSE', // AOFP-373 — chuyển kho mà kho đi = kho đến
  STOCK_TOTAL_MISMATCH: 'PKG_STOCK_TOTAL_MISMATCH', // AOFP-678 — tổng tồn danh mục < tồn 1 kho (dữ liệu lệch), cần Admin cân lại
} as const;
