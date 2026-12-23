const vnClock = (iso: string) => new Date(Date.parse(iso) + 7 * 60 * 60 * 1000)
const hour = (at: Date) =>
  `${String(at.getUTCHours())}h${at.getUTCMinutes() > 0 ? String(at.getUTCMinutes()).padStart(2, '0') : ''}`

/** "12h–18h" theo giờ Việt Nam. */
export function shiftHours(shift: { from: string; to: string }): string {
  return `${hour(vnClock(shift.from))}–${hour(vnClock(shift.to))}`
}

/**
 * "12h–18h · 23/12". Tên ca của hãng quá dài cho cột hẹp; giờ đứng trước để có cắt thì cũng chỉ cắt
 * ngày.
 */
export function shiftLabel(shift: { from: string; to: string }): string {
  const from = vnClock(shift.from)
  return `${shiftHours(shift)} · ${String(from.getUTCDate())}/${String(from.getUTCMonth() + 1)}`
}
