import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { noticeTones, type NoticeTone } from './tone-styles'

/** B21 — thông báo trong trang; có `onClose` thì đóng được. */
export function Alert({
  tone = 'info',
  title,
  children,
  actions,
  onClose,
  className,
}: {
  tone?: NoticeTone
  title?: ReactNode
  children?: ReactNode
  actions?: ReactNode
  onClose?: () => void
  className?: string
}) {
  const { icon: Icon, box, accent } = noticeTones[tone]
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-lg border px-3 py-2.5 text-sm text-ink', box, className)}
    >
      <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', accent)} />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className="text-ink-muted">{children}</div> : null}
        {actions ? <div className="mt-2 flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông báo"
          className="cursor-pointer rounded-md p-0.5 text-ink-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  )
}
