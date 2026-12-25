import { addDays } from './dashboard-range'

/** 0 giờ Việt Nam của ngày "2026-12-25", dạng ISO để gửi API. */
export const vnDayStart = (day: string): string => new Date(`${day}T00:00:00+07:00`).toISOString()

/** 0 giờ ngày kế sau: mốc cuối khi API không tính chính mốc đó. */
export const vnNextDayStart = (day: string): string => vnDayStart(addDays(day, 1))

const HOUR_MS = 60 * 60 * 1000

/** "17:06 24/12/2026" theo giờ Việt Nam. */
export function vnDateTime(iso: string): string {
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return ''
  const t = new Date(at + 7 * HOUR_MS).toISOString()
  return `${t.slice(11, 16)} ${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}`
}
