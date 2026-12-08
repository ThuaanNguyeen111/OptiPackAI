import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

/** B12 — thẻ. `padded` cho thẻ đơn giản; thẻ có đầu/thân/chân thì dùng các phần bên dưới. */
export function Card({
  className,
  padded = false,
  ...props
}: HTMLAttributes<HTMLDivElement> & { padded?: boolean }) {
  return <div className={cn('rounded-lg border-[1.5px] border-frame bg-surface text-ink', padded && 'p-4', className)} {...props} />
}

/** Tiêu đề + mô tả bên trái; nút (nếu có) truyền qua `actions`. */
export function CardHeader({
  className,
  children,
  actions,
  ...props
}: HTMLAttributes<HTMLDivElement> & { actions?: React.ReactNode }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-2 p-4', className)} {...props}>
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  )
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-lg font-bold text-ink', className)} {...props} />
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-ink-muted', className)} {...props} />
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-4 pt-0', className)} {...props} />
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center justify-end gap-2 border-t border-frame p-4', className)} {...props} />
}
