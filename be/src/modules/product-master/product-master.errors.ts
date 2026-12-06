export const PRODUCT_MASTER_ERROR_CODES = {
  INVALID_ID: 'PM_INVALID_ID',
  NOT_FOUND: 'PM_NOT_FOUND',
  ZIP_BAG_TOO_SMALL: 'PM_ZIP_BAG_TOO_SMALL', // (08/10/2026) túi chọn không vừa gói đã đo — kèm gợi ý túi nhỏ nhất còn vừa
  ZIP_BAG_NOT_FOUND: 'PM_ZIP_BAG_NOT_FOUND', // (21/09/2026) mã túi zip không có/không còn dùng trong danh mục
  // (13/11/2026) bỏ trống height_cm chỉ được với quần áo (BE tính từ GSM) — hàng khác phải đo
  HEIGHT_REQUIRED: 'PM_HEIGHT_REQUIRED',
  // 07/12/2026 (rà nhập bậy 10.8) — số đo vượt ngưỡng bất thường của loại hàng; gửi lại confirm_unusual_size: true để lưu
  UNUSUAL_MEASUREMENT: 'PM_UNUSUAL_MEASUREMENT',
  FOLD_NOT_ALLOWED: 'PM_FOLD_NOT_ALLOWED', // (22/09/2026) chỉ quần áo mới được đánh dấu gập đôi (giày/dép/phụ kiện/khác thì không)
  // (29/09/2026) sàn chưa implement getProducts trên MarketplaceAdapter (VD TikTok/Tiki)
  UNSUPPORTED_PLATFORM: 'PM_UNSUPPORTED_PLATFORM',
  NOTHING_TO_UPDATE: 'PM_NOTHING_TO_UPDATE',
  // AOFP-352 — hồ sơ ready phải có mô hình 3D hợp loại (docs/specs/PRODUCT_3D_MODELS.md R1, R2)
  MODEL_REQUIRED: 'PM_MODEL_REQUIRED',
  MODEL_CATEGORY_MISMATCH: 'PM_MODEL_CATEGORY_MISMATCH',
} as const;
