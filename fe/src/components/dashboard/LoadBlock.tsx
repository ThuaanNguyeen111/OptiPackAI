import { Button } from '../ui/Button'
import { LoadingSkeleton } from '../ui/Spinner'

/** Trạng thái riêng của một khối: đang tải lần đầu, hoặc tải lỗi kèm nút thử lại. Khối khác vẫn dùng được. */
export function LoadBlock({
  vi,
  loading,
  retry,
  title,
  detail,
  rows = 7,
}: {
  vi: boolean
  loading: boolean
  retry: () => void
  title: string
  detail: string | null
  rows?: number
}) {
  if (loading) return <LoadingSkeleton className="mt-4" label={vi ? 'Đang tải số liệu' : 'Loading'} rows={rows} />
  return (
    <div className="ov-state" role="alert">
      <strong>{title}</strong>
      {detail ? <p>{detail}</p> : null}
      <Button variant="secondary" size="sm" onClick={retry}>{vi ? 'Thử lại' : 'Try again'}</Button>
    </div>
  )
}
