export const WAREHOUSE_ERROR_CODES = {
  WAREHOUSE_NOT_FOUND: 'WH_WAREHOUSE_NOT_FOUND',
  ZONE_NOT_FOUND: 'WH_ZONE_NOT_FOUND',
  INVALID_BIN_RANGE: 'WH_INVALID_BIN_RANGE',
  // BỔ SUNG (16/09/2026) — báo cáo thật: tạo trùng warehouse_code/zone_code
  // trước đây rơi thẳng lỗi MongoDB thô (E11000, 500) thay vì lỗi nghiệp
  // vụ rõ ràng cho FE bắt riêng.
  WAREHOUSE_CODE_IN_USE: 'WH_WAREHOUSE_CODE_IN_USE',
  ZONE_CODE_IN_USE: 'WH_ZONE_CODE_IN_USE',
  // BỔ SUNG (29/09/2026, Mục 9.5) — Picking List gộp nhiều group
  // (GET :warehouseId/picking-list?group_ids=...): tham số group_ids rỗng
  // hoặc chứa ObjectId sai định dạng.
  INVALID_GROUP_IDS: 'WH_INVALID_GROUP_IDS',
  // BỔ SUNG (26/09/2026, K1) — vòng đời kho/khu/kệ
  WAREHOUSE_INACTIVE: 'WH_WAREHOUSE_INACTIVE', // thao tác trên kho đã vô hiệu hóa
  ZONE_INACTIVE: 'WH_ZONE_INACTIVE',
  BIN_NOT_FOUND: 'WH_BIN_NOT_FOUND',
  BIN_INACTIVE: 'WH_BIN_INACTIVE',
  INVALID_OCCUPANCY: 'WH_INVALID_OCCUPANCY', // AOFP-359 — ?occupancy= không phải empty | in_use | full
  NO_PHOTO_REASON_REQUIRED: 'WH_NO_PHOTO_REASON_REQUIRED', // 400 (AOFP-328) — Admin nhập thêm không ảnh phiếu mà không ghi lý do
  BIN_NOT_IN_WAREHOUSE: 'WH_BIN_NOT_IN_WAREHOUSE', // gán SKU vào kệ của kho KHÁC
  HAS_STOCK: 'WH_HAS_STOCK', // chặn vô hiệu hóa khi còn hàng tồn
  NOTHING_TO_UPDATE: 'WH_NOTHING_TO_UPDATE',
  // K2 (26/09/2026) — bố cục kho mới
  ZONE_LEGACY_FORMAT: 'WH_ZONE_LEGACY_FORMAT', // tạo kệ chuẩn mới trong khu mã cũ (VD "A")
  RACK_EXISTS: 'WH_RACK_EXISTS', // kệ (dãy+bên+số kệ) đã tồn tại
  INVALID_RACK_LAYOUT: 'WH_INVALID_RACK_LAYOUT', // tầng trùng, số màu != số ô...
  SIZE_NOT_IN_SCALE: 'WH_SIZE_NOT_IN_SCALE', // size không thuộc thang size của danh mục
  BIN_OVER_CAPACITY: 'WH_BIN_OVER_CAPACITY', // vượt sức chứa ô (gửi force=true để bỏ qua)
  // AOFP-368 — hàng cứng (danh mục allow_over_capacity=false: giày, dép, túi) vượt sức chứa: chặn, force KHÔNG có tác dụng
  BIN_OVER_CAPACITY_HARD: 'WH_BIN_OVER_CAPACITY_HARD', // 409
  // AOFP-368 — 1 ô chỉ chứa 1 mã SKU: ô đang có hàng của mã khác (không có force)
  BIN_HAS_OTHER_SKU: 'WH_BIN_HAS_OTHER_SKU', // 409
  // K2 rà soát (26/09/2026)
  ZONE_V2_USE_RACKS: 'WH_ZONE_V2_USE_RACKS', // (không còn dùng từ AOFP-427) gọi generate kiểu cũ trong khu chuẩn mới
  BIN_HAS_STOCK_DESIGNATION: 'WH_BIN_HAS_STOCK_DESIGNATION', // đổi danh mục/size/màu của ô đang có hàng
  // K3 (27/09/2026) — sổ cái, kiểm kê, chuyển ô
  ASSIGNMENT_NOT_FOUND: 'WH_ASSIGNMENT_NOT_FOUND',
  ASSIGNMENT_HAS_STOCK: 'WH_ASSIGNMENT_HAS_STOCK', // bỏ gán khi ô còn hàng
  STOCK_CHANGED: 'WH_STOCK_CHANGED', // tồn vừa bị người khác đổi trong lúc kiểm kê
  INSUFFICIENT_STOCK: 'WH_INSUFFICIENT_STOCK', // chuyển nhiều hơn số đang có
  SAME_BIN: 'WH_SAME_BIN', // chuyển sang chính ô đang đứng
  NOTE_REQUIRED: 'WH_NOTE_REQUIRED', // lý do "other" phải có ghi chú
  ADJUST_REASON_DIRECTION: 'WH_ADJUST_REASON_DIRECTION', // 07/12/2026 (10.1) — Hư/Mất phải giảm, Tìm thấy phải tăng
  // 10/10/2026 — xoá hẳn mục tạo nhầm (báo cáo Hải Phượng)
  HAS_HISTORY: 'WH_HAS_HISTORY', // đã có nhập–xuất → chỉ vô hiệu hoá được, không xoá hẳn
  // 15/10/2026 — phiếu nhập theo lô (FIFO theo ngày nhập)
  RECEIPT_DATE_IN_FUTURE: 'WH_RECEIPT_DATE_IN_FUTURE', // ngày nhập ở tương lai
  RECEIPT_DATE_TOO_OLD: 'WH_RECEIPT_DATE_TOO_OLD', // 07/12/2026 (10.3) — ngày nhập cũ hơn 30 ngày (không phải Admin)
  BACKDATE_REASON_REQUIRED: 'WH_BACKDATE_REASON_REQUIRED', // 07/12/2026 (10.3) — Admin chọn ngày cũ hơn 30 ngày mà không chọn lý do
  RECEIPT_LINE_INVALID: 'WH_RECEIPT_LINE_INVALID', // dòng thiếu assignment_id lẫn (ô + sàn + shop + SKU)
  RECEIPT_LINE_NOT_ASSIGNED: 'WH_RECEIPT_LINE_NOT_ASSIGNED', // SKU chưa được gán vào ô đó
  RECEIPT_PRICE_CONFLICT: 'WH_RECEIPT_PRICE_CONFLICT', // 1 mã có 2 giá nhập khác nhau trên cùng 1 phiếu
  UNIT_COST_CHANGED: 'WH_UNIT_COST_CHANGED', // 409: giá nhập khác lần nhập trước, gửi confirm_cost_change=true để xác nhận
  RECEIPT_NOT_FOUND: 'WH_RECEIPT_NOT_FOUND',
  LOT_NOT_FOUND: 'WH_LOT_NOT_FOUND',
  // 22/10/2026 — mã đã nằm ở ô khác trong kho: phải xác nhận (confirm_other_bin=true) mới gán/nhập thêm ô mới
  SKU_IN_OTHER_BIN: 'WH_SKU_IN_OTHER_BIN', // 409
  // 08/11/2026 — client_event_id đã dùng cho 1 thao tác kho KHÁC (khác loại hoặc khác dòng tồn)
  CLIENT_EVENT_REUSED: 'WH_CLIENT_EVENT_REUSED', // 409
  // 06/12/2026 — số phiếu NCC (cùng NCC) đã dùng cho phiếu nhập khác → chặn nhập khống bằng phiếu cũ
  RECEIPT_DOCUMENT_REUSED: 'WH_RECEIPT_DOCUMENT_REUSED', // 409
  // 06/12/2026 — hàng mềm xếp vượt sức chứa ô quá 30% (force cũng không qua)
  BIN_OVER_CAPACITY_LIMIT: 'WH_BIN_OVER_CAPACITY_LIMIT', // 409
  // 02/01/2027 — hàng khác loại với ô (ô đã khai loại) hoặc khác khu (ô chưa khai loại); không có xác nhận để bỏ qua
  RACK_NOT_FOUND: 'WH_RACK_NOT_FOUND', // 404 — thêm ô vào kệ chưa có
  TIER_FULL: 'WH_TIER_FULL', // 409 — tầng không còn chỗ cho số ô muốn thêm
  BIN_WRONG_CATEGORY: 'WH_BIN_WRONG_CATEGORY', // 409
  // 06/12/2026 — mỗi lúc chỉ 1 kho hoạt động: bật kho khi kho khác đang bật
  ANOTHER_WAREHOUSE_ACTIVE: 'WH_ANOTHER_WAREHOUSE_ACTIVE', // 409
  // 06/12/2026 — tắt kho khi còn nhóm đơn chưa xuất kho
  HAS_OPEN_GROUPS: 'WH_HAS_OPEN_GROUPS', // 409
  // 06/12/2026 — nhập lô MỚI vào ô lấy hàng trong khi khu dự trữ còn cùng mã: phải xác nhận (confirm_new_stock=true)
  RESERVE_HAS_SAME_SKU: 'WH_RESERVE_HAS_SAME_SKU', // 409
  // 07/12/2026 (10.14) — route tạo ô hàng loạt kiểu cũ đã khoá
  LEGACY_BIN_GENERATE_RETIRED: 'WH_LEGACY_BIN_GENERATE_RETIRED', // 410
  // 07/12/2026 (10.7) — luật mức tối thiểu ↔ sức chứa ô
  MIN_NEEDS_CAPACITY: 'WH_MIN_NEEDS_CAPACITY', // 409 — ô chưa có sức chứa
  MIN_NOT_BELOW_CAPACITY: 'WH_MIN_NOT_BELOW_CAPACITY', // 400 — mức ≥ sức chứa
  MIN_IN_RESERVE_ZONE: 'WH_MIN_IN_RESERVE_ZONE', // 409 — ô khu dự trữ
  CAPACITY_NOT_ABOVE_MIN: 'WH_CAPACITY_NOT_ABOVE_MIN', // 409 — hạ/xoá sức chứa khi ô còn mức
  ZONE_HAS_MIN_LEVELS: 'WH_ZONE_HAS_MIN_LEVELS', // 409 — đổi khu sang dự trữ khi còn ô đặt mức
  // 07/12/2026 (10.15 d) — nhập / nhập thêm / gán kèm tồn / chuyển vào ô chưa có sức chứa
  BIN_CAPACITY_MISSING: 'WH_BIN_CAPACITY_MISSING', // 409
  // 07/12/2026 (10.4 a) — số phiếu gõ khác số AI đọc mà không chọn lý do
  DOCUMENT_NO_MISMATCH_REASON_REQUIRED: 'WH_DOCUMENT_NO_MISMATCH_REASON_REQUIRED', // 400
  // 09/12/2026 — luật khu dự trữ: mỗi mã tối đa 500 ở khu dự trữ; phiếu nhập đổ đầy ô lấy hàng rồi phần dư vào khu dự trữ
  RESERVE_LIMIT: 'WH_RESERVE_LIMIT', // 409 — khu dự trữ của mã vượt 500
  RESERVE_NEEDS_PICK_LEVELS: 'WH_RESERVE_NEEDS_PICK_LEVELS', // 409 — phần dư vào dự trữ nhưng ô lấy hàng chưa có sức chứa / ngưỡng bổ sung
  RESERVE_NO_FREE_BIN: 'WH_RESERVE_NO_FREE_BIN', // 409 — khu dự trữ hết ô trống cho mã mới
  RESERVE_SKU_HAS_BIN: 'WH_RESERVE_SKU_HAS_BIN', // 409 — mã đã có hàng ở 1 ô dự trữ khác (mỗi mã chỉ 1 ô dự trữ, 10/12/2026)
  BIN_CAPACITY_LIMIT: 'WH_BIN_CAPACITY_LIMIT', // 400 — sức chứa ô vượt mức tối đa (khu lấy hàng 30, khu dự trữ 500) (10/12/2026)
  RESERVE_ZONE_RETIRED: 'WH_RESERVE_ZONE_RETIRED', // 400 — không tạo / đổi sang khu dự trữ nữa: Khu lưu trữ nằm ngoài kệ (10/12/2026)
  STORAGE_ZONE_LOCKED: 'WH_STORAGE_ZONE_LOCKED', // 409 — khu / ô hệ thống của Khu lưu trữ không sửa, tắt, xoá, tạo kệ (10/12/2026)
  ZONE_BINS_OVER_PICK_CAP: 'WH_ZONE_BINS_OVER_PICK_CAP', // 409 — đổi khu sang lấy hàng khi còn ô sức chứa trên 30 (10/12/2026)
  MIN_QUANTITY_FIXED: 'WH_MIN_QUANTITY_FIXED', // 400 — ngưỡng bổ sung cố định 5, không đặt từng ô nữa (10/12/2026)
  NOTHING_TO_REPLENISH: 'WH_NOTHING_TO_REPLENISH', // 409 — bấm bổ sung nhưng ô đã đủ / dự trữ hết
  // 09/12/2026 — tạo kho theo Tỉnh/TP → Quận/Huyện, mã kho WH-{viết tắt}-{số}
  INVALID_LOCATION: 'WH_INVALID_LOCATION', // 400 — mã tỉnh/quận không có hoặc quận không thuộc tỉnh
  WAREHOUSE_CODE_PROVINCE_MISMATCH: 'WH_WAREHOUSE_CODE_PROVINCE_MISMATCH', // 400 — mã kho gửi lên không đúng viết tắt tỉnh
  // 09/12/2026 — xử lý phiếu "Chưa xác minh ảnh"
  RECEIPT_CANCELLED: 'WH_RECEIPT_CANCELLED', // 409 — phiếu đã huỷ
  RECEIPT_REJECTED: 'WH_RECEIPT_REJECTED', // 409 (11/12/2026) — phiếu "Từ chối nhận": không cộng tồn, không duyệt / huỷ / chụp lại được
  RECEIPT_STOCK_ALREADY_OUT: 'WH_RECEIPT_STOCK_ALREADY_OUT', // 409 — hàng của phiếu đã lấy / chuyển / xuất khỏi ô → không huỷ được
  RECEIPT_RETAKE_NOT_REQUESTED: 'WH_RECEIPT_RETAKE_NOT_REQUESTED', // 409 — gửi ảnh mới khi chưa ai yêu cầu chụp lại
} as const;
