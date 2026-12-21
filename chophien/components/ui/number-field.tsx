'use client'

import { useEffect, useState, type KeyboardEvent } from 'react'
import { formatThousands } from '@optipack/storefront-core/product-pricing'

/**
 * ===================================================================
 * 21/12/2026 (Thuận chốt) — Ô NHẬP SỐ GÕ THOẢI MÁI
 * ===================================================================
 * - Bấm vào xoá được hết, gõ số mới đè lên (không còn giữ số 1 ở đầu như input type=number cũ).
 * - Chỉ nhận chữ số (và 1 dấu chấm khi `decimals` > 0); dấu phẩy ngăn nghìn tự chèn khi `thousands`.
 * - Kiểm hợp lệ khi RỜI Ô (hoặc Enter): trống / nhỏ hơn `min` → `min` (hoặc null khi `allowEmpty`),
 *   lớn hơn `max` → `max`, làm tròn theo `decimals`. Lúc đang gõ chưa đẩy số ra ngoài.
 * Dùng chung (cùng nội dung) ở storefront/ (AURELLE) và chophien/ (Chợ Phiên).
 * ===================================================================
 */
interface NumberFieldProps {
  value: number | null | undefined
  onChange: (value: number | null) => void
  min?: number
  max?: number
  /** Số chữ số sau dấu chấm được phép (0 = số nguyên). */
  decimals?: number
  /** Hiện dấu phẩy ngăn hàng nghìn (giá, tồn). */
  thousands?: boolean
  /** Cho phép để trống (trả null) — VD kích thước chưa đo. */
  allowEmpty?: boolean
  disabled?: boolean
  required?: boolean
  placeholder?: string
  title?: string
  className?: string
  'aria-label'?: string
}

function display(value: number | null | undefined, thousands: boolean): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return ''
  return thousands ? formatThousands(value) : String(value)
}

function sanitize(raw: string, decimals: number, thousands: boolean): string {
  const [intRaw = '', ...rest] = raw.replace(/,/g, '').split('.')
  const intDigits = intRaw.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  const intPart = thousands && intDigits ? Number(intDigits).toLocaleString('en-US') : intDigits
  if (decimals <= 0 || rest.length === 0) return intPart
  return `${intPart || '0'}.${rest.join('').replace(/\D/g, '').slice(0, decimals)}`
}

export function NumberField({
  value,
  onChange,
  min,
  max,
  decimals = 0,
  thousands = false,
  allowEmpty = false,
  disabled,
  required,
  placeholder,
  title,
  className,
  'aria-label': ariaLabel,
}: NumberFieldProps) {
  const [draft, setDraft] = useState(() => display(value, thousands))
  const [focused, setFocused] = useState(false)

  // Giá trị bên ngoài đổi (nút +/−, nạp lại form) khi không gõ → hiện theo.
  useEffect(() => {
    if (!focused) setDraft(display(value, thousands))
  }, [value, thousands, focused])

  function commit() {
    const text = draft.replace(/,/g, '').trim()
    let next: number | null = text === '' || text === '.' ? null : Number(text)
    if (next !== null && !Number.isFinite(next)) next = null
    if (next === null && !allowEmpty) next = min ?? 0
    if (next !== null) {
      if (min !== undefined && next < min) next = min
      if (max !== undefined && next > max) next = max
      const factor = 10 ** decimals
      next = Math.round(next * factor) / factor
    }
    setDraft(display(next, thousands))
    if (next !== value) onChange(next)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') event.currentTarget.blur()
  }

  return (
    <input
      type="text"
      inputMode={decimals > 0 ? 'decimal' : 'numeric'}
      autoComplete="off"
      className={className}
      aria-label={ariaLabel}
      title={title}
      placeholder={placeholder}
      disabled={disabled}
      required={required}
      value={draft}
      onFocus={(event) => { setFocused(true); event.currentTarget.select() }}
      onChange={(event) => setDraft(sanitize(event.target.value, decimals, thousands))}
      onBlur={() => { setFocused(false); commit() }}
      onKeyDown={onKeyDown}
    />
  )
}
