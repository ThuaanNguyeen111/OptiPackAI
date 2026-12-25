import { useState, type ReactElement } from 'react'
import { cloudinaryThumb } from '../../lib/cloudinary-thumb'

/** Ảnh bằng chứng dạng ô nhỏ; bấm mở ảnh gốc ở tab mới. Ảnh không tải được thì không hiện khung. */
export function PhotoThumbs({ urls, alt, size = 'h-16 w-16' }: { urls: string[]; alt: string; size?: string }): ReactElement | null {
  const [broken, setBroken] = useState<readonly string[]>([])
  const shown = urls.filter((url) => !broken.includes(url))
  if (shown.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2">
      {shown.map((url, i) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" title={`${alt} ${String(i + 1)}`}>
          <img
            src={cloudinaryThumb(url)}
            alt={`${alt} ${String(i + 1)}`}
            loading="lazy"
            onError={() => setBroken((list) => [...list, url])}
            className={`${size} rounded border border-line object-cover`}
          />
        </a>
      ))}
    </div>
  )
}
