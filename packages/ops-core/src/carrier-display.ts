import type { Shipment } from './shipments'

/** AOFP-325 — lỗi hãng lưu dạng "MÃ_MÁY: câu lỗi" → chỉ giữ câu cho người đọc. */
export function humanCarrierError(text: string): string {
  const message = text.replace(/^[A-Z][A-Z0-9_]+:\s*/, '')
  // Hãng báo quá tải / đang xử lý yêu cầu trước: câu tiếng Anh thô không giúp người dùng → ẩn, chỉ giữ phần "Chưa tạo được…".
  if (/too many request|request is processing/i.test(message)) return ''
  return message
}

/** Gắn phần lỗi của hãng vào sau một câu; lỗi đã ẩn (rỗng) thì bỏ luôn dấu phân cách. */
function withReason(sentence: string, reason: string, separator: string): string {
  return reason ? `${sentence}${separator}${reason}` : sentence
}

/** Vận đơn đặt hãng lỗi: đúng cách Tổng quan đếm, cộng lỗi theo từng kiện. */
export function hasBookingError(shipment: Pick<Shipment, 'carrierParcels' | 'carrierName' | 'carrierBookingError'>): boolean {
  return Boolean(shipment.carrierBookingError) || carrierBookingProblems(shipment, true).length > 0
}

/** Kiện chưa có mã hãng hoặc đã bị hãng hủy (AOFP-326) → "Tạo lại ở hãng" / sửa địa chỉ còn tác dụng. */
export function hasUnbookedParcels(shipment: Pick<Shipment, 'carrierParcels'>): boolean {
  return (shipment.carrierParcels ?? []).some((parcel) => !parcel.carrierOrderCode || parcel.carrierStatus === 'cancel')
}

/** Mỗi kiện đặt hãng lỗi → 1 câu "Chưa tạo được vận đơn GHN cho kiện 2: …". */
export function carrierBookingProblems(shipment: Pick<Shipment, 'carrierParcels' | 'carrierName'>, vi: boolean): string[] {
  const carrier = shipment.carrierName ?? (vi ? 'hãng' : 'carrier')
  return (shipment.carrierParcels ?? [])
    .filter((parcel) => !parcel.carrierOrderCode && parcel.bookingError)
    .map((parcel) => {
      const reason = humanCarrierError(parcel.bookingError ?? '')
      return vi
        ? withReason(`Chưa tạo được vận đơn ${carrier} cho kiện ${String(parcel.parcelNo)}`, reason, ': ')
        : withReason(`Could not book parcel ${String(parcel.parcelNo)} with ${carrier}`, reason, ': ')
    })
}
