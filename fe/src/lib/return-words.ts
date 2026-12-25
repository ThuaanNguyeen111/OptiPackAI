/** Kết quả kiểm và "khách gửi về bằng": cùng một chữ ở Trả hàng và Lịch sử. */
export const INSPECTION_LABELS: Record<string, { vi: string; en: string }> = {
  restock: { vi: 'Đạt, nhập lại ô bán', en: 'Passed, back to stock' },
  discard: { vi: 'Không đạt, loại bỏ', en: 'Failed, discarded' },
  quarantine: { vi: 'Cách ly', en: 'Quarantined' },
}

export const BOX_STATE_LABELS: Record<string, { vi: string; en: string }> = {
  own_reusable: { vi: 'Thùng của shop, còn tốt', en: 'Our carton, still good' },
  own_damaged: { vi: 'Thùng của shop, đã hỏng', en: 'Our carton, damaged' },
  other_packaging: { vi: 'Bao bì khác', en: 'Other packaging' },
}
