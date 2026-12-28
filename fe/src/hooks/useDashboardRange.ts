import { useMemo } from 'react'
import { chartRange, resolveDateRange, type RangePreset } from '../lib/dashboard-range'
import type { DashboardPlatform } from '../api/dashboard.api'

/** Khoảng ngày và các bộ tham số gọi API của trang Tổng quan; chỉ đổi khi lựa chọn đổi. */
export function useDashboardRange(
  preset: RangePreset,
  customFrom: string,
  customTo: string,
  platform: DashboardPlatform | '',
  now: Date,
  /** undefined: chưa biết. Khi đó "Tất cả" phải chờ, các khoảng khác vẫn xem được. */
  firstOrderDay: string | null | undefined,
) {
  return useMemo(() => {
    const range = preset === 'all' && firstOrderDay === undefined ? null : resolveDateRange(preset, customFrom, customTo, now, firstOrderDay ?? null)
    if (!range) return { range: null, singleDay: false, query: null, chartQuery: null, packingQuery: null }
    const singleDay = range.firstDay === range.lastDay
    const wide = chartRange(range)
    const query = { from: range.from, to: range.to, platform }
    return {
      range,
      singleDay,
      query,
      // Chỉ xem một ngày thì biểu đồ vẽ 7 ngày để có trung bình mà so.
      chartQuery: singleDay ? { from: wide.from, to: wide.to, platform } : query,
      packingQuery: { from: range.from, to: range.to },
    }
  }, [preset, customFrom, customTo, platform, now, firstOrderDay])
}
