import { useEffect, useState } from 'react'

/** Cập nhật đồng hồ mỗi `intervalMs` để đếm ngược hạn (mặc định 30s). */
export function useDeadlineTick(active: boolean, intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(id)
  }, [active, intervalMs])
  return now
}
