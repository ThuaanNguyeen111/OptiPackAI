import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { DashboardPlatform } from '../api/dashboard.api'
import { getDashboardBounds } from '../api/operations.api'
import { addDays, RANGE_PRESETS, vnToday, type RangePreset } from '../lib/dashboard-range'
import { isStorefrontPlatform, MARKETPLACE_PLATFORMS } from '../lib/platforms'
import { useDashboardRange } from './useDashboardRange'
import { useLoad, type Loaded } from './useLoad'

/** Website của shop đứng trước, cùng thứ tự với bảng theo sàn. */
export const SCOPE_PLATFORMS = [...MARKETPLACE_PLATFORMS].sort((a, b) => Number(isStorefrontPlatform(b)) - Number(isStorefrontPlatform(a)))

const BOUNDS_QUERY = {}

/** Xem "Tất cả" thì không có khoảng ngày nào để so: bỏ mốc so sánh, các khối tự ẩn phần tăng giảm. */
export function withoutBefore<T extends { range: { previousFrom: string } }>(loaded: Loaded<T>): Loaded<T> {
  return loaded.data ? { ...loaded, data: { ...loaded.data, range: { ...loaded.data.range, previousFrom: '' } } } : loaded
}

/** Khoảng ngày và sàn nằm trên địa chỉ, nên sang trang Báo cáo hay gửi link vẫn giữ nguyên. */
export function useScope() {
  const [params, setParams] = useSearchParams()
  // Mốc "bây giờ" của lần tải; đổi khoảng ngày thì lấy lại để số luôn mới.
  const [now, setNow] = useState(() => new Date())
  const today = vnToday(now)
  const preset: RangePreset = RANGE_PRESETS.find((id) => id === params.get('range')) ?? '7'
  const customFrom = params.get('from') ?? addDays(today, -13)
  const customTo = params.get('to') ?? today
  const platform: DashboardPlatform | '' = MARKETPLACE_PLATFORMS.find((id) => id === params.get('platform')) ?? ''
  const bounds = useLoad(getDashboardBounds, BOUNDS_QUERY)
  const resolved = useDashboardRange(preset, customFrom, customTo, platform, now, bounds.data ? bounds.data.firstOrderDay : undefined)

  const update = (changes: Record<string, string | null>): void => {
    setParams(
      (before) => {
        const next = new URLSearchParams(before)
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value)
          else next.delete(key)
        }
        return next
      },
      { replace: true },
    )
  }
  /** Chỉ phần khoảng ngày và sàn, để gắn vào link sang trang khác. */
  const carried = new URLSearchParams(['range', 'from', 'to', 'platform'].flatMap((key) => (params.has(key) ? [[key, params.get(key) ?? '']] : []))).toString()

  return {
    params, update, now, today, preset, customFrom, customTo, platform,
    firstOrderDay: bounds.data?.firstOrderDay ?? null,
    /** Khác null khi đang xem "Tất cả" mà chưa biết ngày của đơn đầu tiên. */
    waiting: preset === 'all' && !bounds.data ? bounds : null,
    carried: carried ? `?${carried}` : '',
    ...resolved,
    pickPreset: (next: RangePreset): void => {
      setNow(new Date())
      update({ range: next, day: null, from: null, to: null })
    },
    pickCustom: (from: string, to: string): void => {
      setNow(new Date())
      update({ range: 'custom', day: null, from, to })
    },
    setPlatform: (next: DashboardPlatform | ''): void => update({ platform: next }),
  }
}
