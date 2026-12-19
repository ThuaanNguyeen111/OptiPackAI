import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Spinner } from './Spinner'
import { useTooltip } from './use-tooltip'

/** `tertiary` là tên cũ, giữ cho màn chưa chuyển đổi. */
type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'ghost' | 'danger' | 'link'
type ButtonSize = 'sm' | 'md' | 'lg'

type ButtonProps = ComponentProps<'button'> & {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Đang gửi: hiện vòng xoay, khoá bấm. */
  loading?: boolean
  /** Icon 16 px đứng trước chữ. */
  icon?: ReactNode
  /** Nút chỉ có icon — bắt buộc truyền `aria-label`; nhãn đó (hoặc `title`) thành chú thích. */
  iconOnly?: boolean
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'border border-frame bg-surface text-ink hover:bg-surface-alt',
  tertiary: 'text-ink hover:bg-surface-alt',
  ghost: 'text-ink-muted hover:bg-surface-alt hover:text-ink',
  danger: 'bg-danger text-on-danger hover:opacity-90',
  link: 'text-primary underline underline-offset-4 decoration-primary/40 hover:decoration-current',
}

const sizeClasses: Record<ButtonSize, { box: string; square: string }> = {
  sm: { box: 'h-8 gap-1.5 px-3', square: 'size-8' },
  md: { box: 'h-9 gap-2 px-3.5', square: 'size-9' },
  lg: { box: 'h-10 gap-2 px-4', square: 'size-10' },
}

/** Hộp thoại tự đặt focus vào nút X sau cú bấm chuột; chỉ hiện chú thích khi focus đến từ bàn phím. */
function focusFromKeyboard(el: HTMLElement): boolean {
  try {
    return el.matches(':focus-visible')
  } catch {
    return true
  }
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  iconOnly = false,
  className,
  children,
  disabled,
  title,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  onClick,
  onKeyDown,
  ...props
}: ButtonProps) {
  // B18: nút chỉ có icon luôn có chú thích, thay cho `title` của trình duyệt.
  const hint = iconOnly ? (title ?? props['aria-label']) : undefined
  const tip = useTooltip(hint)
  const button = (
    <button
      type="button"
      className={cn(
        'inline-flex cursor-pointer items-center justify-center rounded-md text-sm font-semibold transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
        'disabled:cursor-not-allowed disabled:opacity-50',
        '[&_svg]:size-4 [&_svg]:shrink-0',
        iconOnly ? sizeClasses[size].square : sizeClasses[size].box,
        variantClasses[variant],
        variant === 'link' && 'h-auto px-0',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
      title={hint ? undefined : title}
      aria-describedby={tip.describedBy ?? props['aria-describedby']}
      onMouseEnter={(e) => {
        onMouseEnter?.(e)
        if (hint) tip.show(e.currentTarget)
      }}
      onMouseLeave={(e) => {
        onMouseLeave?.(e)
        tip.hide()
      }}
      onFocus={(e) => {
        onFocus?.(e)
        if (hint && focusFromKeyboard(e.currentTarget)) tip.show(e.currentTarget)
      }}
      onBlur={(e) => {
        onBlur?.(e)
        tip.hide()
      }}
      onClick={(e) => {
        tip.hide()
        onClick?.(e)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') tip.hide()
        onKeyDown?.(e)
      }}
    >
      {loading ? <Spinner label="" /> : icon}
      {/* Nút chỉ có icon đang tải: vòng xoay thay chỗ icon. */}
      {loading && iconOnly ? null : children}
    </button>
  )
  if (!hint) return button
  return (
    <>
      {button}
      {tip.node}
    </>
  )
}
