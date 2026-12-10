/**
 * Màn cảm ứng (điện thoại, máy tính bảng, app OptiPack): bấm chụp là mở thẳng ứng dụng camera của máy.
 * Cách này cho ảnh nét hơn, có lấy nét và đèn flash, và dùng được cả khi trang không gọi được webcam.
 */
export function usesPhoneCamera(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true
}

/** Có cách chụp ảnh trực tiếp không: camera của điện thoại, hoặc webcam (cần HTTPS hoặc localhost). */
export function canUseCamera(): boolean {
  return usesPhoneCamera() || (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function')
}

/** Nút "Chụp" nổi hơn nút "Chọn ảnh có sẵn", và đủ to cho ngón tay trên điện thoại. Dùng chung để mọi chỗ chụp ảnh giống nhau. */
export const CAMERA_BUTTON_CLASS = 'border-primary/70 text-primary hover:bg-primary-soft max-sm:h-11 max-sm:flex-1'
export const PICK_BUTTON_CLASS = 'max-sm:h-11 max-sm:flex-1'

/** Thu ảnh camera điện thoại (thường 4–8 MB) về JPG ≤ 1600 px cạnh dài — cùng cỡ ảnh chụp bằng webcam. Không đọc được (VD HEIC) thì giữ ảnh gốc. */
export async function shrinkPhoto(file: File, maxSide = 1600): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
    return blob ? new File([blob], `anh-${Date.now()}.jpg`, { type: 'image/jpeg' }) : file
  } catch {
    return file
  }
}
