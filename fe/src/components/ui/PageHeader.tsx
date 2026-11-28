import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** B4 — đầu trang: tiêu đề, mô tả, nút hành động bên phải. */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <header className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="flex min-w-0 flex-col gap-1">
        {/* `!`: ghi đè phông Lora mà CSS cũ gán cho mọi h1 trong vỏ app. */}
        <h1 className="font-sans! text-xl font-semibold text-ink">{title}</h1>
        {description ? <p className="text-sm text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}
