import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

/** B11 — bảng. Dòng cao 44 px; `dense` còn 36 px. Cột số: `numeric` (căn phải, chữ số đều). */
export function Table({
  className,
  containerClassName,
  dense = false,
  stickyHeader = false,
  ...props
}: HTMLAttributes<HTMLTableElement> & {
  /** Khung bọc quanh <table>. Mặc định cuộn ngang. */
  containerClassName?: string
  dense?: boolean
  /** Đầu bảng dính khi cuộn — `containerClassName` cần giới hạn chiều cao. */
  stickyHeader?: boolean
}) {
  return (
    <div className={cn('relative w-full', containerClassName ?? 'overflow-x-auto')}>
      <table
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
