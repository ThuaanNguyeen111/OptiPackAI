export const sealWeightId = (parcelNo: number): string => `seal-weight-${String(parcelNo)}`
export const sealPhotoId = (parcelNo: number): string => `seal-photo-${String(parcelNo)}`

/** Đưa người dùng tới chỗ đang thiếu: ô cân, hoặc nút chụp ảnh trong khung ảnh. */
export function focusSealField(id: string): void {
  const node = document.getElementById(id)
  if (!node) return
  const target = node.querySelector<HTMLElement>('[data-seal-camera]') ?? node
  node.scrollIntoView?.({ block: 'center' })
  target.focus()
}

/** Mở camera từ hộp nhắc ảnh. */
export function openSealCamera(id: string): void {
  const node = document.getElementById(id)
  node?.scrollIntoView?.({ block: 'center' })
  const camera = node?.querySelector<HTMLButtonElement>('[data-seal-camera]')
  if (camera) camera.click()
  else node?.focus()
}
