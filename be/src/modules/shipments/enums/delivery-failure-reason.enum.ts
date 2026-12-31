/**
 * Lý do giao thất bại — DANH SÁCH CỐ ĐỊNH (không cho gõ tự do) để thống kê
 * được tỷ lệ theo từng lý do. Lý do chung chung kiểu "không có nhà" không
 * phân tích được -> tách rõ.
 */
export enum DeliveryFailureReason {
  CUSTOMER_UNREACHABLE = 'customer_unreachable',
  CUSTOMER_RESCHEDULED = 'customer_rescheduled',
  WRONG_ADDRESS = 'wrong_address',
  AREA_INACCESSIBLE = 'area_inaccessible',
  CUSTOMER_REFUSED = 'customer_refused', // -> hoàn về NGAY, không giao lại
  OTHER = 'other', // -> bắt buộc ghi chú
}

export const DELIVERY_FAILURE_REASON_LABELS: Record<DeliveryFailureReason, string> = {
  [DeliveryFailureReason.CUSTOMER_UNREACHABLE]: 'Khách không nghe máy',
  [DeliveryFailureReason.CUSTOMER_RESCHEDULED]: 'Khách hẹn ngày khác',
  [DeliveryFailureReason.WRONG_ADDRESS]: 'Sai hoặc thiếu địa chỉ',
  [DeliveryFailureReason.AREA_INACCESSIBLE]: 'Hãng không vào được khu vực',
  [DeliveryFailureReason.CUSTOMER_REFUSED]: 'Khách từ chối nhận',
  [DeliveryFailureReason.OTHER]: 'Lý do khác, lỗi của hãng',
};
