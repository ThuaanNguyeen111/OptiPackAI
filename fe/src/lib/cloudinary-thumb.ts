/** Ảnh thu nhỏ do Cloudinary cắt sẵn. Ảnh gốc ~180 KB, ô nhỏ chỉ cần vài KB. */
export function cloudinaryThumb(url: string, transformation = 'c_fill,w_160,h_160,q_auto'): string {
  return url.replace('/image/upload/', `/image/upload/${transformation}/`)
}
