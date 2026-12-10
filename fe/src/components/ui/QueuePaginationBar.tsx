import type { ReactNode } from 'react'
import { Pagination } from './Pagination'

type QueuePaginationBarProps = {
  vi: boolean
  rangeStart: number
  rangeEnd: number
  total: number
  page: number
  totalPages: number
  onPrev: () => void
  onNext: () => void
  hasMore?: boolean
  busy?: boolean
  /** Tên cũ, không còn tác dụng: cả ba giờ vẽ giống nhau. */
  variant?: 'ops' | 'pack' | 'plain'
  className?: string
}

/** Giữ cho màn chưa chuyển đổi; code mới dùng thẳng `Pagination`. */
export function QueuePaginationBar(props: QueuePaginationBarProps): ReactNode {
  const { vi, page, onPrev, onNext, rangeStart, rangeEnd, total, totalPages, className, hasMore, busy } = props
  return (
    <Pagination
      rangeStart={rangeStart}
      rangeEnd={rangeEnd}
      total={total}
      page={page}
      totalPages={totalPages}
      className={className}
      locale={vi ? 'vi' : 'en'}
      hasMore={hasMore}
      busy={busy}
      onPageChange={(next) => (next < page ? onPrev() : onNext())}
    />
  )
}
