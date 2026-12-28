import type { CachedLoaded } from '../../hooks/useCachedLoad'
import { vnToday } from '../../lib/dashboard-range'
import { Button } from '../ui/Button'
import { Spinner } from '../ui/Spinner'
import { isoDayMonth } from './overview-format'

type Stamped = { range: { generatedAt: string } }

/** Số của hôm nay chỉ ghi giờ; để trang mở qua đêm thì phải thấy cả ngày. */
function clock(at: number): string {
  const time = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }).format(at)
  const seen = new Date(at)
  return vnToday(seen) === vnToday(new Date()) ? time : `${time} ${isoDayMonth(seen.toISOString())}`
}

/** Giờ máy chủ tính số. Các khối tải riêng nên ghi giờ cũ nhất, để không khối nào bị nói mới hơn thật. */
export function UpdatedAt({ vi, stamped, others = [] }: {
  vi: boolean
  stamped: CachedLoaded<Stamped>[]
  /** Kết quả không kèm giờ, vẫn phải báo khi đang tải lại hoặc tải lỗi. */
  others?: CachedLoaded<unknown>[]
}) {
  const times = stamped.map((load) => Date.parse(load.data?.range.generatedAt ?? '')).filter((at) => !Number.isNaN(at))
  if (times.length === 0) return null
  const all = [...stamped, ...others]
  const time = <time className="tabular-nums">{clock(Math.min(...times))}</time>
  const old = all.filter((load) => load.outdated !== null)
  if (old.length > 0) {
    return (
      <span className="ov-updated" data-old role="status">
        {vi ? 'Chưa cập nhật được, đang hiện số lúc ' : 'Could not update, showing figures from '}{time}
        <Button variant="ghost" className="ov-link" onClick={() => old.forEach((load) => load.retry())}>{vi ? 'Thử lại' : 'Try again'}</Button>
      </span>
    )
  }
  return (
    <span className="ov-updated">
      {vi ? 'Cập nhật ' : 'Updated '}{time}
      {all.some((load) => load.refreshing) ? <Spinner label={vi ? 'Đang tải số mới' : 'Getting new figures'} className="size-3.5" /> : null}
    </span>
  )
}
