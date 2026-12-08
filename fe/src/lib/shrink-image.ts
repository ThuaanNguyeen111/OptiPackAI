/** Cùng cỡ BE lưu trên Cloudinary (`c_limit,w_1600,h_1600`): gửi lớn hơn chỉ tốn thời gian tải. */
const MAX_SIDE = 1600
const SMALL_ENOUGH_BYTES = 400 * 1024

/** Thu ảnh về ≤ 1600 px, JPG. Trình duyệt không đọc được (HEIC trên Chrome) hoặc không nhỏ hơn thì trả file gốc. */
export async function shrinkImage(file: File): Promise<File> {
  if (file.size <= SMALL_ENOUGH_BYTES || typeof createImageBitmap !== 'function') return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    // PNG trong suốt: JPG không có kênh alpha, không tô nền thì ra nền đen.
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' })
  } catch {
    return file
  }
}
