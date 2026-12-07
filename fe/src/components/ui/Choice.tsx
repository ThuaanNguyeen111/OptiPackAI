import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** B10 — ô tick, nút chọn một, công tắc. Nhãn bấm được. */
type ChoiceProps = Omit<ComponentProps<'input'>, 'type'> & { label?: ReactNode }

function NativeChoice({ type, label, className, disabled, ...props }: ChoiceProps & { type: 'checkbox' | 'radio' }) {
  const input = (
    <input
      type={type}
      disabled={disabled}
      className={cn(
        'size-4 shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed',
        // Nền tối: ô chưa chọn mặc định của trình duyệt là khối xám đặc, trông như bị khoá.
        type === 'checkbox'
          ? 'not-checked:not-indeterminate:appearance-none not-checked:not-indeterminate:rounded-xs not-checked:not-indeterminate:border not-checked:not-indeterminate:border-ink-muted not-checked:not-indeterminate:disabled:opacity-40'
          : 'not-checked:appearance-none not-checked:rounded-full not-checked:border not-checked:border-ink-muted not-checked:disabled:opacity-40',
        className,
      )}
      {...props}
    />
  )
  if (!label) return input
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-sm text-ink', disabled && 'cursor-not-allowed opacity-50')}>
      {input}
      <span>{label}</span>
    </label>
  )
}

export function Checkbox(props: ChoiceProps) {
  return <NativeChoice type="checkbox" {...props} />
}

export function Radio(props: ChoiceProps) {
  return <NativeChoice type="radio" {...props} />
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  'aria-label': ariaLabel,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: ReactNode
  disabled?: boolean
  'aria-label'?: string
}) {
  const control = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-line-strong',
      )}
    >
      <span
        aria-hidden
        className={cn('absolute top-0.5 left-0.5 size-4 rounded-full bg-surface shadow-sm transition-transform', checked && 'translate-x-4')}
      />
    </button>
  )
  if (!label) return control
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink">
      {control}
      <span>{label}</span>
    </label>
  )
}
