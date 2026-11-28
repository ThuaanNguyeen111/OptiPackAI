import type { HTMLAttributes } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '../../lib/cn'

const SIZES = { sm: 'size-4', md: 'size-5', lg: 'size-6' } as const

/** B19 — vòng xoay cho nút và vùng nhỏ. Bảng / thẻ tải lần đầu thì dùng `Skeleton`. */
export function Spinner({
  size = 'sm',
  label = 'Đang tải',
  className,
}: {
  size?: keyof typeof SIZES
  /** Chữ cho trình đọc màn hình; `''` khi bên cạnh đã có chữ. */
  label?: string
  className?: string
}) {
  return (
    <span className="inline-flex" role={label ? 'status' : undefined}>
      <Loader2 aria-hidden className={cn('animate-spin', SIZES[size], className)} />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  )
}

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn('h-4 animate-pulse rounded-md bg-surface-3', className)} {...props} />
}
