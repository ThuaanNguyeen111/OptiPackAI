import { useEffect, useState, type ReactNode } from 'react'
import { formatApiError } from '../../lib/api'
import { Button } from '../ui/Button'
import { Drawer } from '../ui/Modal'
import { LoadingSkeleton } from '../ui/Spinner'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../ui/Table'

export const PAGE_SIZE = 20

export type Column<T> = { head: string; cell: (entry: T) => ReactNode; numeric?: boolean; code?: boolean }

type Page<T> = { items: T[]; total: number; totalVnd: number }

/** Ngăn danh sách từng dòng: tải thêm theo trang, dòng cuối là tổng bằng đúng số ở ngoài trang. */
export function EntriesDrawer<T>({
  load,
  columns,
  total: writeTotal,
  title,
  description,
  note,
  vi,
  onClose,
}: {
  /** Hàm cố định (useCallback), nhận số trang. */
  load: (page: number) => Promise<Page<T>>
  columns: Column<T>[]
  total: (vnd: number) => string
  title: string
  description: string
  note?: ReactNode
  vi: boolean
  onClose: () => void
}) {
  const [data, setData] = useState<Page<T> | null>(null)
  const [request, setRequest] = useState({ page: 1 })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)

  useEffect(() => {
    let live = true
    load(request.page)
      .then((next) => {
        if (!live) return
        setData((before) => (request.page === 1 || !before ? next : { ...next, items: [...before.items, ...next.items] }))
        setBusy(false)
      })
      .catch((err: unknown) => {
        if (!live) return
        setError(formatApiError(err))
        setBusy(false)
      })
    return () => {
      live = false
    }
  }, [load, request])

  const open = (page: number): void => {
    setBusy(true)
    setError(null)
    setRequest({ page })
  }

  const left = data ? data.total - data.items.length : 0

  return (
    <Drawer
      open
      onClose={onClose}
      size="lg"
      title={title}
      description={description}
      closeLabel={vi ? 'Đóng' : 'Close'}
    >
      {note ? <p className="mb-3 text-sm text-ink-muted">{note}</p> : null}
      {!data && busy ? <LoadingSkeleton label={vi ? 'Đang tải chi tiết' : 'Loading details'} rows={8} /> : null}
      {data && data.items.length === 0 ? (
        <p className="py-3 text-sm text-ink-subtle">{vi ? 'Không có dòng nào trong khoảng ngày đang chọn' : 'No entries on the selected days'}</p>
      ) : null}
      {data && data.items.length > 0 ? (
        <Table dense className="ov-entries">
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.head} numeric={column.numeric} className="px-2">{column.head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((entry, index) => (
              <TableRow key={index}>
                {columns.map((column) => (
                  <TableCell key={column.head} numeric={column.numeric} className={column.code ? 'px-2 font-mono text-xs' : 'px-2'}>
                    {column.cell(entry)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={columns.length - 1} className="px-2">{vi ? `Tổng ${data.total} dòng` : `Total of ${data.total}`}</TableCell>
              <TableCell numeric className="px-2">{writeTotal(data.totalVnd)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      ) : null}
      {error ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-danger">
          <span>{error}</span>
          <Button size="sm" variant="secondary" onClick={() => open(request.page)}>{vi ? 'Thử lại' : 'Try again'}</Button>
        </div>
      ) : null}
      {data && left > 0 && !error ? (
        <Button size="sm" variant="secondary" loading={busy} className="mt-3" onClick={() => open(request.page + 1)}>
          {vi ? `Xem thêm, còn ${left} dòng` : `Show more, ${left} left`}
        </Button>
      ) : null}
    </Drawer>
  )
}
