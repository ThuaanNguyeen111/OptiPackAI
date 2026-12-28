import { useEffect, useRef, type HTMLAttributes, type TdHTMLAttributes, type ThHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

/** Bảng có từ ngần này cột trở lên: trên điện thoại mỗi dòng thành một thẻ (CSS `table[data-stack]` ở stages.css). */
const STACK_MIN_COLUMNS = 4

/**
 * Gắn tên cột vào từng ô (`data-label`) để thẻ trên điện thoại vẫn biết ô nào là cột nào.
 * Bảng tự lo bố cục điện thoại (đầu bảng `max-sm:hidden` / `max-md:hidden`) thì để nguyên.
 */
function labelTableCells(table: HTMLTableElement): void {
  const head = table.tHead
  const heads = Array.from(head?.rows[0]?.cells ?? []).map((th) => th.textContent?.trim() ?? '')
  const ownLayout = /\bmax-(sm|md):hidden\b/.test(head?.className ?? '')
  table.toggleAttribute('data-stack', !ownLayout && heads.length >= STACK_MIN_COLUMNS)
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      if (row.cells.length !== heads.length) continue
      Array.from(row.cells).forEach((cell, i) => {
        if (cell.dataset.label !== heads[i]) cell.dataset.label = heads[i]
      })
    }
  }
}

/** B11 — bảng. Dòng cao 44 px; `dense` còn 36 px. Cột số: `numeric` (căn phải, chữ số đều). */
export function Table({
  className,
  containerClassName,
  dense = false,
  stickyHeader = false,
  stack = true,
  ...props
}: HTMLAttributes<HTMLTableElement> & {
  /** `false`: bảng ít chữ, giữ nguyên dạng bảng trên điện thoại. */
  stack?: boolean
  /** Khung bọc quanh <table>. Mặc định cuộn ngang. */
  containerClassName?: string
  dense?: boolean
  /** Đầu bảng dính khi cuộn — `containerClassName` cần giới hạn chiều cao. */
  stickyHeader?: boolean
}) {
  const ref = useRef<HTMLTableElement>(null)
  useEffect(() => {
    const table = ref.current
    if (!table || !stack) return
    labelTableCells(table)
    // Dòng do component con vẽ lại (tải thêm, lọc) không làm Table vẽ lại — theo dõi để gắn nhãn cho dòng mới.
    const observer = new MutationObserver(() => labelTableCells(table))
    observer.observe(table, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [stack])
  return (
    <div className={cn('relative w-full', containerClassName ?? 'overflow-x-auto')}>
      <table
        ref={ref}
        className={cn(
          'w-full border-collapse caption-bottom text-sm text-ink',
          dense && '[&_td]:h-9 [&_td]:py-1.5',
          stickyHeader && '[&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10',
          className,
        )}
        {...props}
      />
    </div>
  )
}

export function TableHeader({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn('[&_tr]:border-b [&_tr]:border-frame', className)} {...props} />
}

export function TableBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />
}

export function TableFooter({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tfoot className={cn('border-t border-frame bg-surface-alt font-medium', className)} {...props} />
}

export function TableRow({
  className,
  selected,
  ...props
}: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return (
    <tr
      aria-selected={selected}
      className={cn('border-b border-line transition-colors hover:bg-surface-alt', selected && 'bg-primary-soft', className)}
      {...props}
    />
  )
}

export function TableHead({
  className,
  numeric = false,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      className={cn(
        'h-9 bg-surface-alt px-4 text-left align-middle text-xs font-semibold whitespace-nowrap text-ink',
        numeric && 'text-right',
        className,
      )}
      {...props}
    />
  )
}

export function TableCell({
  className,
  numeric = false,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <td
      className={cn('h-11 px-4 py-2 align-middle text-sm', numeric && 'text-right tabular-nums', className)}
      {...props}
    />
  )
}
