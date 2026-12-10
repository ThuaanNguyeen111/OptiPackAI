import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Button } from './Button'
import { Select } from './Select'

// Chữ vẫn còn cho trình đọc màn hình khi bị ẩn.
const narrowLabel = '@max-xs:sr-only'
const narrowButton = '@max-xs:w-8 @max-xs:gap-0 @max-xs:px-0'

/** B22 — "x–y / tổng", chọn số dòng mỗi trang (nếu có), trước / sau. */
export function Pagination({
  rangeStart,
  rangeEnd,
  total,
  page,
  totalPages,
  onPageChange,
  pageSize,
  pageSizes = [10, 20, 50],
  onPageSizeChange,
  locale = 'vi',
  className,
  hasMore = false,
  busy = false,
}: {
  rangeStart: number
  rangeEnd: number
  total: number
  page: number
  totalPages: number
  onPageChange: (page: number) => void
  pageSize?: number
  pageSizes?: number[]
  onPageSizeChange?: (size: number) => void
  locale?: 'vi' | 'en'
  className?: string
  /** Còn dữ liệu phía server: nút Sau vẫn bấm được ở trang cuối đã tải. */
  hasMore?: boolean
  busy?: boolean
}) {
  if (total <= 0) return null
  const vi = locale === 'vi'
  const loadingNext = busy && page >= totalPages
  const rangeText = vi
    ? hasMore
      ? `Hiển thị ${rangeStart}–${rangeEnd} / ${total} đã tải`
      : `Hiển thị ${rangeStart}–${rangeEnd} / ${total} dòng`
    : hasMore
      ? `Showing ${rangeStart}–${rangeEnd} of ${total} loaded`
      : `Showing ${rangeStart}–${rangeEnd} of ${total}`
  return (
    <div className={cn('@container flex w-full min-w-0 flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 text-xs text-ink-subtle', className)}>
      <span aria-live="polite">{rangeText}</span>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {pageSize !== undefined && onPageSizeChange ? (
          <Select
            controlSize="sm"
            className="w-32"
            aria-label={vi ? 'Số dòng mỗi trang' : 'Rows per page'}
            value={String(pageSize)}
            onChange={(v) => onPageSizeChange(Number(v))}
            options={pageSizes.map((n) => ({ value: String(n), label: vi ? `${n} dòng` : `${n} rows` }))}
          />
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          className={narrowButton}
          disabled={page <= 1 || busy}
          onClick={() => onPageChange(page - 1)}
          icon={<ChevronLeft />}
        >
          <span className={narrowLabel}>{vi ? 'Trước' : 'Prev'}</span>
        </Button>
        <span className="min-w-[6rem] text-center font-medium whitespace-nowrap text-ink-muted tabular-nums @max-xs:min-w-0">
          {vi ? 'Trang' : 'Page'} {page}/{totalPages}
        </span>
        <Button
          variant="secondary"
          size="sm"
          className={narrowButton}
          disabled={busy || (page >= totalPages && !hasMore)}
          loading={loadingNext}
          aria-label={
            page >= totalPages && hasMore
              ? vi
                ? 'Tải thêm và sang trang sau'
                : 'Load more and go to next page'
              : undefined
          }
          onClick={() => onPageChange(page + 1)}
        >
          <span className={narrowLabel}>{vi ? 'Sau' : 'Next'}</span>
          {loadingNext ? null : <ChevronRight />}
        </Button>
      </div>
    </div>
  )
}
