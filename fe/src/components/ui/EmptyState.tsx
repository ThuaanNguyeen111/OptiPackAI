import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { EmptyCartonSvg } from '../landing/editorial/PackedCartonIllustration'

/** B20 — danh sách rỗng: hình thùng trống (hoặc icon riêng), tiêu đề, mô tả, nút (tuỳ chọn). */
export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-8 text-center', className)}>
      {icon ? (
        <span aria-hidden className="text-ink-subtle [&_svg]:size-5">
          {icon}
        </span>
      ) : (
        <EmptyCartonSvg className="h-24 w-auto" />
      )}
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description ? <p className="max-w-md text-sm text-ink-muted">{description}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  )
}
