// Ô «Cập nhật trạng thái từ hãng» (mô phỏng): chỉ cho chọn các trạng thái ứng với tab của trang Giao hàng.
// BE có ~20 mã trạng thái thô của hãng; demo chỉ cần đưa vận đơn sang đúng tab.
// Thêm «Thất lạc» để thử luồng mất hàng.
// «Chờ hãng lấy» là trạng thái ngay sau khi tạo vận đơn, «Đã về kho» do kho nhận hàng hoàn, «Đã huỷ» đi qua nút huỷ riêng.

export type SimulationOption = { status: string; label: string }

const TARGETS: { status: string; vi: string; en: string }[] = [
  { status: 'delivering', vi: 'Đang giao', en: 'Out for delivery' },
  { status: 'delivered', vi: 'Đã giao', en: 'Delivered' },
  { status: 'delivery_fail', vi: 'Giao thất bại', en: 'Delivery failed' },
  { status: 'waiting_to_return', vi: 'Đang hoàn về', en: 'Returning' },
  { status: 'lost', vi: 'Thất lạc', en: 'Lost' },
]

/** Các lựa chọn mô phỏng: chỉ mã BE cho phép, bỏ mã trùng trạng thái hãng hiện tại (BE từ chối → 409). */
export function simulationOptions(
  allowed: { status: string }[],
  currentCarrierStatus: string,
  vi: boolean,
): SimulationOption[] {
  const allowedCodes = new Set(allowed.map((row) => row.status))
  return TARGETS.filter((row) => allowedCodes.has(row.status) && row.status !== currentCarrierStatus).map((row) => ({
    status: row.status,
    label: vi ? row.vi : row.en,
  }))
}

/** Bước kế tiếp của luồng thường, tính theo trạng thái vận đơn hiện tại. */
export function defaultSimulationStatus(shipmentStatus: string, options: SimulationOption[]): string {
  const wanted =
    shipmentStatus === 'out_for_delivery'
      ? 'delivered'
      : shipmentStatus === 'delivery_failed'
        ? 'waiting_to_return'
        : 'delivering'
  return (options.find((row) => row.status === wanted) ?? options[0])?.status ?? ''
}
