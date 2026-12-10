import { useMemo, useState } from 'react'

/** Số dòng mỗi trang cho hàng đợi dài (phân trang cục bộ FE). */
export const QUEUE_PAGE_SIZE = 10

export type LocalQueuePagination<T> = {
  pagedItems: T[]
  page: number
  totalPages: number
  setPage: (page: number | ((prev: number) => number)) => void
  rangeStart: number
  rangeEnd: number
  total: number
}

/** Cắt danh sách đã lọc thành trang — không gọi API. */
export function useLocalQueuePagination<T>(
  items: T[],
  pageSize: number = QUEUE_PAGE_SIZE,
): LocalQueuePagination<T> {
  const [page, setPage] = useState(1)

  // Danh sách đổi thì quay về trang 1 — trừ khi chỉ nối thêm (Xem thêm / Sau ở trang cuối).
  const [seenItems, setSeenItems] = useState(items)
  if (seenItems !== items) {
    const appended =
      items.length >= seenItems.length &&
      seenItems.every((item, index) => items[index] === item)
    setSeenItems(items)
    if (!appended) setPage(1)
  }

  const total = items.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const currentPage = Math.min(page, totalPages)

  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return items.slice(start, start + pageSize)
  }, [items, currentPage, pageSize])

  const rangeStart = total === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const rangeEnd = Math.min(currentPage * pageSize, total)

  return {
    pagedItems,
    page: currentPage,
    totalPages,
    setPage,
    rangeStart,
    rangeEnd,
    total,
  }
}

export type PagedTable<T> = LocalQueuePagination<T> & {
  pageSize: number
  setPageSize: (size: number) => void
}

/** Phân trang cục bộ kèm chọn số dòng mỗi trang (màn kho). */
export function usePagedTable<T>(items: T[], defaultSize: number = QUEUE_PAGE_SIZE): PagedTable<T> {
  const [pageSize, setPageSize] = useState(defaultSize)
  const paging = useLocalQueuePagination(items, pageSize)
  return {
    ...paging,
    pageSize,
    setPageSize: (size: number) => {
      setPageSize(size)
      paging.setPage(1)
    },
  }
}
