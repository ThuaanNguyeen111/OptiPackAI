import type { ReactElement } from 'react'
import { X } from 'lucide-react'
import { Button } from './Button'

/**
 * Một ảnh có nút X ở góc để bỏ riêng ảnh đó. Dùng chung cho mọi chỗ thêm ảnh
 * (niêm phong, sự cố, hoàn hàng, giao hàng, phiếu nhà cung cấp) để cùng một cách bỏ ảnh.
 */
export function RemovablePhoto({
  src,
  href,
  alt,
  imgClassName,
  removeLabel,
  disabled = false,
  onRemove,
}: {
  src: string
  /** Có thì bấm vào ảnh mở ảnh gốc ở tab mới. */
  href?: string
  alt: string
  /** Kích thước và kiểu ảnh, VD "size-16 rounded-md object-cover". */
  imgClassName: string
  removeLabel: string
  disabled?: boolean
  onRemove: () => void
}): ReactElement {
  const image = <img src={src} alt={alt} className={`border border-line ${imgClassName}`} />
  return (
    <div className="relative">
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {image}
        </a>
      ) : (
        image
      )}
      <Button
        variant="secondary"
        iconOnly
        disabled={disabled}
        aria-label={removeLabel}
        onClick={onRemove}
        className="absolute -right-2 -top-2 size-6 rounded-full [&_svg]:size-3"
      >
        <X />
      </Button>
    </div>
  )
}
