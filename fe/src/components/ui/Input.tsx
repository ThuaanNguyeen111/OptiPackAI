import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { controlClass, controlHeights, type ControlSize } from './control-styles'
import { Field, type FieldControlProps } from './Field'
import type { HelpContent } from './HelpTip'

type FieldProps = {
  label?: ReactNode
  /** Dấu "?" cạnh nhãn. */
  help?: HelpContent
  hint?: ReactNode
  error?: ReactNode
  /** Lớp cho khung ngoài (nhãn + ô). `className` áp vào chính ô nhập. */
  wrapperClassName?: string
}

type InputProps = Omit<ComponentProps<'input'>, 'size' | 'prefix'> &
  FieldProps & {
    controlSize?: ControlSize
    prefix?: ReactNode
    /** Chữ cuối ô, vd đơn vị "cm", "kg". */
    suffix?: ReactNode
  }

/** B6 — ô nhập. Không truyền `label`/`hint`/`error`/`prefix`/`suffix` thì chỉ render `<input>`. */
export function Input({
  className,
  type = 'text',
  controlSize = 'md',
  label,
  help,
  hint,
  error,
  prefix,
  suffix,
  wrapperClassName,
  id,
  required,
  ...props
}: InputProps) {
  const render = (control: Partial<FieldControlProps>) => {
    const input = (
      <input
        type={type}
        required={required}
        id={id}
        {...control}
        className={cn(
          controlClass,
          controlHeights[controlSize],
          Boolean(prefix) && 'pl-9',
          Boolean(suffix) && 'pr-10',
          className,
        )}
        {...props}
      />
    )
    if (!prefix && !suffix) return input
    return (
      <div className="relative">
        {prefix ? (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-ink-subtle [&_svg]:size-4">
            {prefix}
          </span>
        ) : null}
        {input}
        {suffix ? (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">
            {suffix}
          </span>
        ) : null}
      </div>
    )
  }

  if (!label && !hint && !error) {
    // Giữ khung ngoài chỉ khi cần prefix/suffix.
    return render({})
  }
  return (
    <Field label={label} help={help} hint={hint} error={error} required={required} id={id} className={wrapperClassName}>
      {render}
    </Field>
  )
}

/** Ô số: căn phải, chữ số đều nhau. */
export function NumberInput({ className, ...props }: InputProps) {
  return (
    <Input type="number" inputMode="decimal" className={cn('text-right tabular-nums', className)} {...props} />
  )
}

const NON_DIGIT_KEYS = new Set(['.', ',', 'e', 'E', '+', '-'])

/** Phần số nguyên không âm của chuỗi người dùng gõ/dán: "1.5" → "1", "-3" → "3". */
function wholeNumberText(raw: string): string {
  return (raw.split(/[.,eE]/)[0] ?? '').replace(/\D/g, '')
}

/** Ô đếm số cái (hàng, ô, bản in): chỉ nhận số nguyên, chặn dấu thập phân và dấu âm. */
export function CountInput({ className, onKeyDown, onChange, min = 1, ...props }: InputProps) {
  return (
    <Input
      type="number"
      inputMode="numeric"
      step={1}
      min={min}
      className={cn('text-right tabular-nums', className)}
      {...props}
      onKeyDown={(e) => {
        if (NON_DIGIT_KEYS.has(e.key)) e.preventDefault()
        onKeyDown?.(e)
      }}
      onChange={(e) => {
        const clean = wholeNumberText(e.target.value)
        if (clean !== e.target.value) e.target.value = clean
        onChange?.(e)
      }}
    />
  )
}

/** Ô tiền (đồng): số nguyên, tự chấm hàng nghìn để dễ thấy gõ thừa số 0. */
export function MoneyInput({
  value,
  onValueChange,
  className,
  ...props
}: Omit<InputProps, 'value' | 'onChange' | 'type' | 'suffix'> & {
  value: number | undefined
  onValueChange: (value: number | undefined) => void
}) {
  return (
    <Input
      inputMode="numeric"
      autoComplete="off"
      className={cn('text-right tabular-nums', className)}
      {...props}
      suffix="đ"
      value={value === undefined ? '' : value.toLocaleString('vi-VN')}
      onChange={(e) => {
        // Dán "90.000" vẫn ra 90000. Cắt 12 chữ số để không vượt số nguyên an toàn.
        const digits = e.target.value.replace(/\D/g, '').slice(0, 12)
        onValueChange(digits ? Number(digits) : undefined)
      }}
    />
  )
}

export function Textarea({
  className,
  label,
  help,
  hint,
  error,
  wrapperClassName,
  id,
  required,
  rows = 3,
  ...props
}: ComponentProps<'textarea'> & FieldProps) {
  const render = (control: Partial<FieldControlProps>) => (
    <textarea
      rows={rows}
      required={required}
      id={id}
      {...control}
      className={cn(controlClass, 'min-h-16 py-2', className)}
      {...props}
    />
  )
  if (!label && !hint && !error) return render({})
  return (
    <Field label={label} help={help} hint={hint} error={error} required={required} id={id} className={wrapperClassName}>
      {render}
    </Field>
  )
}
