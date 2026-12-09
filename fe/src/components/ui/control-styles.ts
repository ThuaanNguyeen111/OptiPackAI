/** Kiểu chung của ô nhập và ô chọn (A6: 32 / 36 / 40 px). */
export type ControlSize = 'sm' | 'md' | 'lg'

export const controlHeights: Record<ControlSize, string> = { sm: 'h-8', md: 'h-9', lg: 'h-10' }

export const controlClass =
  'w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink transition-colors ' +
  'placeholder:text-ink-tertiary/65 hover:border-frame ' +
  'focus-visible:border-focus focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus/40 ' +
  'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger'
