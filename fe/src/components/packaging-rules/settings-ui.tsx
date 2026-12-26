import type { ReactNode } from 'react'
import { Button } from '../ui/Button'
import { Radio, Switch } from '../ui/Choice'
import { Check } from 'lucide-react'
import { cn } from '../../lib/cn'

/** Ô nhập theo token của app (không dùng màu slate/zinc cứng như ui/input). */
export const fieldClass =
  'h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink tabular-nums placeholder:text-ink-subtle transition-colors focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-60'

export const textareaClass =
  'w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-ink-subtle transition-colors focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-60'

/** Một khối cài đặt: tiêu đề + nội dung, các nhóm bên trong ngăn bằng đường kẻ mảnh. */
export function SettingsCard({
  title,
  description,
  aside,
  children,
  footer,
}: {
  title: string
  description?: string
  aside?: ReactNode
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <section className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-1">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-ink text-balance">{title}</h2>
          {description ? <p className="mt-1 max-w-[65ch] text-sm text-ink-muted">{description}</p> : null}
        </div>
        {aside}
      </header>
      <div className="divide-y divide-line px-5">{children}</div>
      {footer}
    </section>
  )
}

/** Hàng cài đặt: nhãn + giải thích bên trái, ô nhập bên phải (xếp chồng trên điện thoại). */
export function SettingsRow({
  title,
  hint,
  id,
  children,
}: {
  title: string
  hint?: ReactNode
  /** Neo cho mục lục trong trang (SectionNav). */
  id?: string
  children: ReactNode
}) {
  return (
    <div id={id} className="grid scroll-mt-16 gap-3 py-5 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-8">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {hint ? <p className="mt-1 text-xs leading-relaxed text-ink-muted">{hint}</p> : null}
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  )
}

export function FieldLabel({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string
  htmlFor: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-ink-muted">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-ink-subtle">{hint}</p> : null}
    </div>
  )
}

export function Toggle({
  id,
  checked,
  disabled,
  onChange,
  label,
  hint,
}: {
  id: string
  checked: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
  label: string
  hint?: string
}) {
  return (
    <div id={id}>
      <Switch
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        label={
          <span className="min-w-0">
            <span className="block text-sm text-ink">{label}</span>
            {hint ? <span className="mt-0.5 block text-xs text-ink-muted">{hint}</span> : null}
          </span>
        }
      />
    </div>
  )
}

/** Chọn 1 trong ít lựa chọn — hiện hết, không giấu trong dropdown. */
export function Segmented<T extends string>({
  name,
  value,
  options,
  disabled,
  onChange,
  labelledBy,
}: {
  name: string
  labelledBy?: string
  value: T
  options: readonly { value: T; label: string }[]
  disabled?: boolean
  onChange: (next: T) => void
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="inline-flex flex-wrap gap-1 rounded-lg border border-frame bg-surface p-1">
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <label
            key={opt.value}
            className={cn(
              'relative rounded-md px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/30',
              active ? 'bg-primary font-semibold text-on-primary' : 'text-ink-muted hover:text-ink',
              disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
            )}
          >
            <Radio
              name={name}
              value={opt.value}
              checked={active}
              disabled={disabled}
              onChange={() => onChange(opt.value)}
              className="sr-only"
            />
            {opt.label}
          </label>
        )
      })}
    </div>
  )
}

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved'

/** Chân card: trạng thái bên trái, nút lưu bên phải. Nút chỉ bật khi có thay đổi. */
export function SaveBar({
  state,
  error,
  label,
  onSave,
  readOnlyNote,
  vi,
  extra,
}: {
  state: SaveState
  error: string | null
  label: string
  onSave: () => void
  readOnlyNote?: string | null
  vi: boolean
  extra?: ReactNode
}) {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
      <p role="status" aria-live="polite" className="min-h-5 text-xs">
        {readOnlyNote ? (
          <span className="text-ink-subtle">{readOnlyNote}</span>
        ) : error ? (
          <span className="text-danger">{error}</span>
        ) : state === 'dirty' ? (
          <span className="text-warning">{vi ? 'Có thay đổi chưa lưu' : 'Unsaved changes'}</span>
        ) : state === 'saved' ? (
          <span className="inline-flex items-center gap-1 text-success">
            <Check className="h-3.5 w-3.5" aria-hidden />
            {vi ? 'Đã lưu' : 'Saved'}
          </span>
        ) : null}
      </p>
      {readOnlyNote ? null : (
        <div className="flex flex-wrap items-center gap-2">
          {extra}
          <Button onClick={onSave} disabled={state !== 'dirty'} loading={state === 'saving'}>
            {label}
          </Button>
        </div>
      )}
    </footer>
  )
}
