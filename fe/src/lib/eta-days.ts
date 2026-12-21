/** Thời gian giao ước tính: hai số bằng nhau thì ghi «2 ngày», khác nhau thì «2–3 ngày». */
export function formatEtaDays(minDays: number, maxDays: number, vi: boolean): string {
  const unit = vi ? 'ngày' : maxDays === 1 && minDays === 1 ? 'day' : 'days'
  return minDays === maxDays ? `${String(minDays)} ${unit}` : `${String(minDays)}–${String(maxDays)} ${unit}`
}
