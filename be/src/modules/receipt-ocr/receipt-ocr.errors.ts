/** 11/11/2026 — phiếu NCC: ảnh minh chứng + OCR đối chiếu số lượng (STOCK_RECEIPT_OCR_HANDOFF). */
export const RECEIPT_OCR_ERROR_CODES = {
  PHOTO_REQUIRED: 'WH_RECEIPT_PHOTO_REQUIRED', // nhập kho từ NCC không kèm ảnh phiếu
  PURCHASE_PHOTO_REQUIRED: 'PKG_PURCHASE_PHOTO_REQUIRED', // mua vật liệu không kèm ảnh phiếu
  OCR_UNAVAILABLE: 'WH_RECEIPT_OCR_UNAVAILABLE', // 503 — chưa cấu hình AI (AI_API_KEY)
  OCR_FAILED: 'WH_RECEIPT_OCR_FAILED', // 503 — AI lỗi / hết hạn mức / trả sai định dạng (không dùng 502: Cloudflare thay bằng trang lỗi không CORS)
  OCR_SCAN_INVALID: 'WH_RECEIPT_OCR_SCAN_INVALID', // scan không tồn tại / hết hạn / ảnh không thuộc phiếu
  OCR_LINE_INVALID: 'WH_RECEIPT_OCR_LINE_INVALID', // ocr_line_index ngoài phạm vi / 2 dòng cùng 1 dòng phiếu / thiếu scan
  MISMATCH_REASON_REQUIRED: 'WH_RECEIPT_MISMATCH_REASON_REQUIRED', // số nhập khác số trên phiếu mà không ghi lý do
  PARTIAL_REASON_REQUIRED: 'WH_RECEIPT_PARTIAL_REASON_REQUIRED', // 400 (AOFP-328) — phiếu đối chiếu thiếu/thừa dòng mà không ghi lý do
  PHOTO_REUSED: 'WH_RECEIPT_PHOTO_REUSED', // 409 (AOFP-311) — ảnh phiếu (cùng URL hoặc cùng file) đã dùng cho lần nhập khác
  OCR_REQUIRED: 'WH_RECEIPT_OCR_REQUIRED', // 400 (07/12/2026, 10.4) — công tắc bật: phiếu nhập phải thử đọc AI trước khi lưu
  OCR_ATTEMPT_INVALID: 'WH_RECEIPT_OCR_ATTEMPT_INVALID', // 400 (07/12/2026, 10.4) — mã lần thử sai / hết 30 phút / người khác / ảnh khác
  MATERIAL_DOCUMENT_REUSED: 'PKG_SUPPLIER_DOCUMENT_REUSED', // 409 (07/12/2026, 10.6) — vật tư: cùng NCC + cùng số phiếu đã nhập
  MATERIAL_QUANTITY_TOO_LARGE: 'PKG_INTAKE_QUANTITY_TOO_LARGE', // 400 (07/12/2026, 10.6) — vượt trần mỗi lần nhập theo loại
  NOT_A_SLIP: 'WH_RECEIPT_OCR_NOT_A_SLIP', // 422 (AOFP-311) — ảnh không có ngày, NCC, dòng hàng nào
  // 11/12/2026 — phiếu nhập kho: số đếm khác số in trên phiếu (thiếu / dư / thiếu dòng / thừa dòng) → không lưu.
  // Nhân viên chọn "Từ chối lô" (không nhập) hoặc "AI đọc sai" (nhận theo số đếm, báo Admin).
  COUNT_MISMATCH: 'WH_RECEIPT_COUNT_MISMATCH', // 409
  // 11/12/2026 — các ảnh gửi cùng lần đọc là nhiều tờ phiếu khác nhau (khác NCC / số phiếu / ngày / mã lô).
  MIXED_SLIPS: 'WH_RECEIPT_OCR_MIXED_SLIPS', // 422
} as const;
