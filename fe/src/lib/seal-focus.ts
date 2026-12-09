export const sealWeightId = (parcelNo: number): string => `seal-weight-${String(parcelNo)}`
export const sealPhotoId = (parcelNo: number): string => `seal-photo-${String(parcelNo)}`
/** AOFP-474 — khung in phiếu đơn hàng (chứa nút in). */
export const sealSlipId = (parcelNo: number): string => `seal-slip-${String(parcelNo)}`

/** Đưa người dùng tới chỗ đang thiếu: ô cân, hoặc nút chụp ảnh trong khung ảnh. */
export function focusSealField(id: string): void {
  const node = document.getElementById(id)
  if (!node) return
  const target = node.matches('input') ? node : node.querySelector<HTMLElement>('button')
  node.scrollIntoView?.({ block: 'center' })
  target?.focus()
}

/** Mở thẳng máy ảnh / chọn tệp. Phải gọi ngay trong sự kiện bấm, không thì trình duyệt chặn. */
export function openPhotoPicker(id: string): void {
  const node = document.getElementById(id)
  node?.scrollIntoView?.({ block: 'center' })
  node?.querySelector<HTMLInputElement>('input[type="file"]')?.click()
}
