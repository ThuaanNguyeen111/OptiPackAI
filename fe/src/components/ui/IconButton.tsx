import type { ReactNode } from 'react'

/** Nút phụ trong dòng bảng: chỉ biểu tượng, tên đầy đủ ở tooltip + aria-label. */
export function IconButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: ReactNode
}): ReactNode {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className={ICON_BUTTON}>
      {children}
    </button>
  )
}

/** Dùng lại cho phần tử không phải <button> (VD <label> bọc input file). */
export const ICON_BUTTON =
  'inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-primary-focus/50'
