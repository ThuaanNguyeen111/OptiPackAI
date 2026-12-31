export type ShipperAction = { status: string; label: string; tone: 'primary' | 'secondary'; reasonCode?: string }

const FAIL: ShipperAction[] = [
  { status: 'delivery_fail', label: 'Giao thất bại · khách không nghe máy', tone: 'secondary', reasonCode: 'GHN-DFC1A4' },
  { status: 'delivery_fail', label: 'Giao thất bại · khách hẹn ngày khác', tone: 'secondary', reasonCode: 'GHN-DFC1A0' },
  { status: 'delivery_fail', label: 'Giao thất bại · khách từ chối nhận', tone: 'secondary', reasonCode: 'GHN-DCD0A8' },
  { status: 'delivery_fail', label: 'Giao thất bại · sai hoặc thiếu địa chỉ', tone: 'secondary', reasonCode: 'wrong_address' },
  { status: 'delivery_fail', label: 'Giao thất bại · không vào được khu vực', tone: 'secondary', reasonCode: 'area_inaccessible' },
]

/**
 * Nút shipper được bấm tiếp theo trạng thái GHN hiện tại của kiện (chỉ đi tới, khớp canCarrierMove ở BE).
 * Hoàn về shop dừng ở "Đang hoàn": kho nhận lại kiện ở trang Trả hàng mới thành Đã về kho.
 */
export function shipperActions(carrierStatus: string): ShipperAction[] {
  switch (carrierStatus) {
    case 'ready_to_pick':
    case 'picking':
    case 'money_collect_picking':
      return [{ status: 'picked', label: 'Đã lấy hàng', tone: 'primary' }]
    case 'picked':
    case 'storing':
    case 'sorting':
    case 'transporting':
      return [{ status: 'delivering', label: 'Bắt đầu đi giao', tone: 'primary' }]
    case 'delivering':
    case 'money_collect_delivering':
      return [{ status: 'delivered', label: 'Giao thành công', tone: 'primary' }, ...FAIL]
    case 'delivery_fail':
      return [
        { status: 'delivering', label: 'Giao lại', tone: 'primary' },
        { status: 'returning', label: 'Hoàn về shop', tone: 'secondary' },
      ]
    default:
      return []
  }
}
