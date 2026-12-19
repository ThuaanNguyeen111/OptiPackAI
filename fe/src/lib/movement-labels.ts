/** Tên loại dòng sổ kho (BE `MOVEMENT_TYPES`), viết bằng lời thường cho nhân viên đọc. */
const MOVEMENT_LABELS: Record<string, [string, string]> = {
  assign_initial: ['Gán lần đầu', 'Initial assign'],
  receive: ['Nhập hàng', 'Receive'],
  pick: ['Lấy hàng', 'Pick'],
  adjust: ['Kiểm kê', 'Count'],
  transfer_out: ['Chuyển đi', 'Moved out'],
  transfer_in: ['Chuyển đến', 'Moved in'],
  return_restock: ['Hàng hoàn nhập lại', 'Return restock'],
  sku_merge: ['Gộp tồn', 'Stock merge'],
  pick_cancel: ['Hủy lượt lấy, trả về ô', 'Pick cancelled, back to bin'],
  pack_replace: ['Lấy món thay khi đóng gói', 'Replacement taken while packing'],
  cancel_unpack: ['Đơn hủy, tháo kiện trả về ô', 'Cancelled order unpacked to bin'],
  cancel_return: ['Đơn hủy, trả hàng về ô', 'Cancelled order returned to bin'],
  reject_return: ['Kế hoạch đóng gói bị từ chối, trả về ô', 'Packing plan rejected, back to bin'],
  receipt_cancel: ['Hủy phiếu nhập', 'Receipt cancelled'],
}

export function movementLabel(type: string, vi: boolean): string {
  const label = MOVEMENT_LABELS[type]
  if (!label) return vi ? 'Thay đổi khác' : 'Other change'
  return vi ? label[0] : label[1]
}
