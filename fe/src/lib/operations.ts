import type { Operations } from '../api/operations.api'

export type TimeStage = { key: 'placedToPacked' | 'packedToShipped' | 'shippedToDelivered'; hours: number }

/** Làm tròn từng chặng tới 0,1 giờ rồi mới cộng, để ba chặng cộng tay cũng ra đúng tổng. */
export function timeStages(completion: Operations['completion']): { stages: TimeStage[]; total: number } | null {
  if (!completion) return null
  const stages = (['placedToPacked', 'packedToShipped', 'shippedToDelivered'] as const).map((key) => ({
    key, hours: Math.round(completion[key] / 6) / 10,
  }))
  return { stages, total: Math.round(stages.reduce((sum, stage) => sum + stage.hours * 10, 0)) / 10 }
}

/** `costVnd` bỏ qua các loại chưa ghi giá, nên luôn bằng tiền bao bì ở khối chi phí. */
export type MaterialTotals = { used: number; fresh: number; reused: number; costVnd: number; savedVnd: number }
export const materialTotals = (rows: Operations['materials']): MaterialTotals =>
  rows.reduce((sum, row) => ({
    used: sum.used + row.used,
    fresh: sum.fresh + row.fresh,
    reused: sum.reused + row.reused,
    costVnd: sum.costVnd + (row.costVnd ?? 0),
    savedVnd: sum.savedVnd + row.savedVnd,
  }), { used: 0, fresh: 0, reused: 0, costVnd: 0, savedVnd: 0 })

/** Số món, số kiện chia cho số ngày người đó có làm việc; null khi chưa làm ngày nào. Phần không rõ người không có ngày làm nên không tính. */
export function perWorkDay(staff: Operations['staff']): { units: number | null; parcels: number | null } {
  const sum = (key: 'units' | 'parcels' | 'pickDays' | 'packDays'): number => staff.reduce((total, row) => (row.id ? total + row[key] : total), 0)
  const rate = (value: number, days: number): number | null => (days ? value / days : null)
  return { units: rate(sum('units'), sum('pickDays')), parcels: rate(sum('parcels'), sum('packDays')) }
}

/** Tên người làm; dòng gom phần không ghi được ai làm thì nói rõ là không rõ. */
export const staffName = (row: Pick<Operations['staff'][number], 'id' | 'name'>, vi: boolean): string =>
  !row.id ? (vi ? 'Không rõ người' : 'Unknown person') : (row.name ?? (vi ? 'Tài khoản đã xóa' : 'Deleted account'))
