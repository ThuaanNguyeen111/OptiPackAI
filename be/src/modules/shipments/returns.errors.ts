export const RETURN_ERROR_CODES = {
  NOT_FOUND: 'RMA_NOT_FOUND',
  INVALID_ID: 'RMA_INVALID_ID',
  ORDER_NOT_DELIVERED: 'RMA_ORDER_NOT_DELIVERED', // chỉ trả hàng khi nhóm đơn đã giao thành công
  OPEN_EXISTS: 'RMA_OPEN_EXISTS', // nhóm đơn đang có phiếu trả chưa đóng
  WINDOW_EXPIRED: 'RMA_WINDOW_EXPIRED', // quá hạn trả hàng
  INVALID_ITEMS: 'RMA_INVALID_ITEMS', // SKU không thuộc nhóm đơn / vượt số lượng đã mua / trùng dòng
  INVALID_STATUS: 'RMA_INVALID_STATUS', // bấm nút sai thứ tự
  STATE_CONFLICT: 'RMA_STATE_CONFLICT', // version không khớp
  SELF_APPROVAL: 'RMA_SELF_APPROVAL', // người tạo phiếu không được tự duyệt
  NOTE_REQUIRED: 'RMA_NOTE_REQUIRED', // từ chối phải có lý do
  INSPECTION_MISMATCH: 'RMA_INSPECTION_MISMATCH', // tổng kiểm hàng != số lượng trả
  BIN_REQUIRED: 'RMA_BIN_REQUIRED', // nhập lại kho phải chọn ô
  EXCHANGE_ITEMS_REQUIRED: 'RMA_EXCHANGE_ITEMS_REQUIRED', // phiếu đổi hàng phải khai hàng đổi sang
  INVALID_EXCHANGE_ITEMS: 'RMA_INVALID_EXCHANGE_ITEMS', // hàng đổi sang không có trong danh mục sản phẩm của shop
  NOT_EXCHANGE: 'RMA_NOT_EXCHANGE', // tạo đơn thay thế cho phiếu không phải đổi hàng / chưa kiểm hàng xong
  REPLACEMENT_EXISTS: 'RMA_REPLACEMENT_EXISTS', // đã tạo đơn thay thế rồi
  MARKETPLACE_MANAGED: 'RMA_MARKETPLACE_MANAGED', // 21/10/2026 — đơn AURELLE: khách tự yêu cầu trên website, không giả lập
  COST_NOT_APPLICABLE: 'RMA_COST_NOT_APPLICABLE', // 25/12/2026 — phiếu không có chuyến về phải trả phí (sàn khác, hoàn tiền không trả hàng, đã từ chối / hủy)
  BOX_STATE_MISMATCH: 'RMA_BOX_STATE_MISMATCH', // 25/12/2026 — chọn "thùng còn tốt" mà không nhập lại thùng, hoặc ngược lại
  // 31/12/2026 — kiện giao thất bại đã về kho
  PARCEL_NOT_WAITING: 'RMA_PARCEL_NOT_WAITING', // kiện không còn ở kho chờ quyết định
  REDELIVER_TOTAL_CHANGED: 'RMA_REDELIVER_TOTAL_CHANGED', // số tiền thu khách trên màn đã cũ
  CUSTOMER_NOT_AGREED: 'RMA_CUSTOMER_NOT_AGREED', // khách trả thêm phí thì phải gọi khách trước
  ADDRESS_REQUIRED: 'RMA_ADDRESS_REQUIRED', // sai địa chỉ mà không sửa địa chỉ
  RENEW_NOT_ALLOWED: 'RMA_RENEW_NOT_ALLOWED', // chỉ tạo đơn mới từ kiện đã nhập kho xong
  RENEW_OUT_OF_STOCK: 'RMA_RENEW_OUT_OF_STOCK', // kho không đủ hàng
  SIMULATION_DISABLED: 'RMA_SIMULATION_DISABLED', // 22/10/2026 — 410: bỏ giả lập trả hàng cho MỌI sàn, chỉ nhận phiếu khách gửi trên AURELLE
} as const;
