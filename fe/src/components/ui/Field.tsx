import { useId, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { HelpTip, type HelpContent } from './HelpTip'

export type FieldControlProps = {
  id: string
  'aria-invalid': true | undefined
  'aria-describedby': string | undefined
}

/** B7 — nhãn + điều khiển + gợi ý hoặc lỗi. Nhận hàm để gắn đúng id và aria cho điều khiển. */
export function Field({
  label,
  help,
  hint,
  error,
  required = false,
  id,
  className,
  children,
}: {
  label?: ReactNode
  /** Dấu "?" cạnh nhãn, cho ô người mới không hiểu. */
  help?: HelpContent
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  id?: string
  className?: string
  children: (control: FieldControlProps) => ReactNode
}) {
  const auto = useId()
  const controlId = id ?? auto
  const note = error ?? hint
  const noteId = note ? `${controlId}-note` : undefined
  const caption = label ? (
    <label htmlFor={controlId} className="text-sm font-medium text-ink">
      {label}
      {required ? <span className="text-danger"> *</span> : null}
    </label>
  ) : null
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      {/* Nút "?" nằm ngoài <label> để bấm vào không nhảy vào ô nhập. */}
      {caption && help ? (
        <div className="flex items-center">
          {caption}
          <HelpTip help={help} />
        </div>
      ) : (
        caption
      )}
      {children({ id: controlId, 'aria-invalid': error ? true : undefined, 'aria-describedby': noteId })}
      {note ? (
        <p id={noteId} className={cn('text-xs', error ? 'text-danger' : 'text-ink-subtle')}>
          {note}
        </p>
      ) : null}
    </div>
  )
}

/** Form 1 cột; `columns={2}` thành 2 cột trên màn rộng. */
export function FormGrid({
  columns = 1,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { columns?: 1 | 2 }) {
  return <div className={cn('grid gap-3', columns === 2 && 'sm:grid-cols-2', className)} {...props} />
}

/** Hàng nút cuối form, căn phải. */
export function FormActions({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-wrap justify-end gap-2', className)} {...props} />
}
