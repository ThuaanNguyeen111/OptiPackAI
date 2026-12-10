/** Thời gian đóng: phút nếu dưới 1 giờ, giờ nếu dưới 2 ngày, còn lại là ngày. */
export function formatPackDuration(minutes: number | null, vi: boolean): string {
  if (minutes == null) return '—'
  const abs = Math.abs(minutes)
  if (abs < 60) {
    const n = Math.round(minutes * 10) / 10
    return vi ? `${n} phút` : `${n} min`
  }
  const hours = minutes / 60
  if (hours < 48) {
    const n = Math.round(hours * 10) / 10
    return vi ? `${n} giờ` : `${n} h`
  }
  const n = Math.round((hours / 24) * 10) / 10
  return vi ? `${n} ngày` : `${n} d`
}
