import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown, Search } from 'lucide-react'
import { cn } from '../../lib/cn'
import { controlClass, controlHeights, type ControlSize } from './control-styles'
import { Field, type FieldControlProps } from './Field'
import type { HelpContent } from './HelpTip'

export type SelectOption = {
  value: string
  label: string
  /** Chữ phụ bên phải, vd tồn kho. */
  hint?: string
  disabled?: boolean
}

/** Danh sách dài hơn ngưỡng này thì có ô tìm. */
const SEARCH_FROM = 8

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase()

/**
 * B8 — thay `<select>` gốc. Dựng trên menu của Radix nên dùng được bàn phím,
 * mở được trong modal và tự đổi phía khi gần mép màn hình.
 */
export function Select({
  value,
  onChange,
  options,
  placeholder = 'Chọn…',
  label,
  help,
  hint,
  error,
  required,
  disabled,
  controlSize = 'md',
  searchable,
  emptyText = 'Không có lựa chọn phù hợp.',
  className,
  wrapperClassName,
  id,
  'aria-label': ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  /** Hiện khi `value` không khớp lựa chọn nào. */
  placeholder?: string
  label?: ReactNode
  /** Dấu "?" cạnh nhãn. */
  help?: HelpContent
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  disabled?: boolean
  controlSize?: ControlSize
  /** Mặc định: tự bật khi nhiều hơn 8 lựa chọn. */
  searchable?: boolean
  emptyText?: string
  className?: string
  wrapperClassName?: string
  id?: string
  'aria-label'?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const withSearch = searchable ?? options.length > SEARCH_FROM
  const selected = options.find((o) => o.value === value)
  const needle = fold(query.trim())
  const shown = needle ? options.filter((o) => fold(`${o.label} ${o.hint ?? ''}`).includes(needle)) : options

  useEffect(() => {
    if (!open || !withSearch) return
    // Radix lấy focus cho menu ngay khi mở — đợi 1 khung rồi chuyển vào ô tìm.
    const frame = requestAnimationFrame(() => searchRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open, withSearch])

  const trigger = (control: Partial<FieldControlProps>) => (
    <Menu.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
    >
      <Menu.Trigger asChild disabled={disabled}>
        <button
          type="button"
          id={id}
          {...control}
          aria-label={ariaLabel}
          aria-required={required || undefined}
          className={cn(
            controlClass,
            controlHeights[controlSize],
            'flex cursor-pointer items-center justify-between gap-2 text-left',
            className,
          )}
        >
          <span className={cn('truncate', !selected && 'text-ink-tertiary')}>{selected?.label ?? placeholder}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-subtle" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          ref={contentRef}
          align="start"
          sideOffset={4}
          className={cn(
            'z-[70] flex max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] w-[var(--radix-dropdown-menu-trigger-width)] flex-col overflow-hidden rounded-lg border border-line bg-surface text-ink shadow-lg',
            // Lựa chọn có chữ phụ (kích thước, tồn) cần chỗ rộng hơn ô chọn hẹp.
            options.some((o) => o.hint) ? 'min-w-72' : 'min-w-44',
          )}
        >
          {withSearch ? (
            <div className="flex items-center gap-2 border-b border-line px-3">
              <Search aria-hidden className="size-4 shrink-0 text-ink-subtle" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' || e.key === 'Tab') return
                  // Chặn menu bắt phím chữ để nhảy mục.
                  e.stopPropagation()
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    contentRef.current?.querySelector<HTMLElement>('[role="menuitemradio"]:not([data-disabled])')?.focus()
                  }
                }}
                aria-label="Tìm trong danh sách"
                placeholder="Tìm…"
                className="h-9 w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-tertiary"
              />
            </div>
          ) : null}
          <Menu.RadioGroup value={value} onValueChange={onChange} className="min-h-0 overflow-y-auto p-1">
            {shown.map((o) => (
              <Menu.RadioItem
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                // Rê chuột không kéo focus ra khỏi ô tìm.
                onPointerMove={withSearch ? (e) => e.preventDefault() : undefined}
                onPointerLeave={withSearch ? (e) => e.preventDefault() : undefined}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none hover:bg-surface-alt focus:bg-surface-alt data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[state=checked]:text-primary"
              >
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.hint ? <span className="shrink-0 text-xs text-ink-subtle">{o.hint}</span> : null}
                <span className="flex size-4 shrink-0 items-center justify-center">
                  <Menu.ItemIndicator>
                    <Check className="size-4" />
                  </Menu.ItemIndicator>
                </span>
              </Menu.RadioItem>
            ))}
            {shown.length === 0 ? <p className="px-2 py-3 text-center text-sm text-ink-subtle">{emptyText}</p> : null}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )

  if (!label && !hint && !error) return trigger({})
  return (
    <Field label={label} help={help} hint={hint} error={error} required={required} id={id} className={wrapperClassName}>
      {trigger}
    </Field>
  )
}
