import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** B4 — đầu trang: tiêu đề, mô tả, nút hành động bên phải. */
export function PageHeader({
  title,
  description,
  eyebrow,
  titleExtra,
  actions,
  className,
  actionsClassName,
}: {
  title: ReactNode
  description?: ReactNode
  /** Dòng nhỏ phía trên tiêu đề, vd ngày hôm nay. */
  eyebrow?: ReactNode
  /** Đứng cạnh tiêu đề: nhãn trạng thái, nút tải lại. */
  titleExtra?: ReactNode
  actions?: ReactNode
  className?: string
  actionsClassName?: string
}) {
  return (
    <header className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="flex min-w-0 flex-col gap-1">
        {eyebrow ? <p className="text-sm font-medium text-primary">{eyebrow}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
          {titleExtra}
        </div>
        {description ? <p className="text-sm text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className={cn('flex flex-wrap items-center gap-2', actionsClassName)}>{actions}</div> : null}
    </header>
  )
}
