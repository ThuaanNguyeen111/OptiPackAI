import type { HandoverMissingReason, PickupSchedule, ScheduleRow, UnbookedRow } from '../api/pickup-schedule.api'

/** AOFP-771 — quy tắc bố cục và màu của màn Lịch bàn giao (hàm thuần). */

export type ExpressTone = 'ok' | 'warning' | 'danger'

export type ShiftSlot = { carrierCode: string; id: number; title: string; from: string; to: string }

export type ScheduleColumn = {
  key: string
  carrierCode: string | null
  carrierName: string
  /** null = vận đơn không theo ca. */
  shift: ShiftSlot | null
  rows: ScheduleRow[]
}

export type ExpressEntry = {
  key: string
  orderGroupId: string
  groupCode: string
  deadline: string
  etaTo: string | null
  row: ScheduleRow | null
  unbooked: UnbookedRow | null
}

export const hasWaiting = (row: ScheduleRow): boolean => row.parcels.some((p) => p.waiting)

/** Đơn hỏa tốc còn chờ hãng lấy nằm ở làn riêng, không nằm trong cột ca. */
export const inExpressLane = (row: ScheduleRow): boolean =>
  row.express && row.status === 'awaiting_pickup' && row.deliveryDeadline !== null

/** Còn kiện chưa bàn giao mà ca đã qua, hoặc hẹn từ ngày trước. */
export function isLate(row: ScheduleRow, nowMs: number): boolean {
  if (row.status !== 'awaiting_pickup' || !hasWaiting(row)) return false
  return row.previousDay || (row.pickupShift !== null && Date.parse(row.pickupShift.to) <= nowMs)
}

export function expressTone(deadline: string, etaTo: string | null, nowMs: number, warnMinutes: number): ExpressTone {
  const end = Date.parse(deadline)
  if (nowMs >= end || (etaTo !== null && Date.parse(etaTo) > end)) return 'danger'
  return end - nowMs <= warnMinutes * 60_000 ? 'warning' : 'ok'
}

export function countdownLabel(deadline: string, nowMs: number, vi: boolean): string {
  const minutes = Math.round((Date.parse(deadline) - nowMs) / 60_000)
  const abs = Math.abs(minutes)
  const span = abs >= 60 ? `${String(Math.floor(abs / 60))}h${String(abs % 60).padStart(2, '0')}` : `${String(abs)} ${vi ? 'phút' : 'min'}`
  if (minutes >= 0) return vi ? `còn ${span}` : `${span} left`
  return vi ? `quá ${span}` : `${span} over`
}

/** Làn hỏa tốc: đơn chưa bàn giao xong, sắp theo hạn gần nhất. */
export function expressEntries(schedule: PickupSchedule): ExpressEntry[] {
  const booked = schedule.rows
    .filter(inExpressLane)
    .map((row) => ({
      key: row.shipmentId,
      orderGroupId: row.orderGroupId,
      groupCode: row.groupCode,
      deadline: row.deliveryDeadline ?? '',
      etaTo: row.etaTo,
      row,
      unbooked: null,
    }))
  const waiting = schedule.unbooked
    .filter((group) => group.express && group.handoverDeadline !== null)
    .map((group) => ({
      key: group.orderGroupId,
      orderGroupId: group.orderGroupId,
      groupCode: group.groupCode,
      deadline: group.handoverDeadline ?? '',
      etaTo: null,
      row: null,
      unbooked: group,
    }))
  return [...booked, ...waiting].sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline))
}

/**
 * Cột theo hãng × giờ bắt đầu ca (mã ca của hãng đổi theo ngày). Ca còn nhận của ngày đang xem luôn có
 * cột để kéo thả vào. Đơn hỏa tốc nằm ở làn riêng; vận đơn quá ca nằm ở mục đầu trang.
 */
export function scheduleColumns(rows: ScheduleRow[], openShifts: ShiftSlot[], nowMs: number): ScheduleColumn[] {
  const columns = new Map<string, ScheduleColumn>()
  const names = new Map(rows.map((row) => [row.carrierCode, row.carrierName ?? row.carrierCode ?? '—']))
  for (const shift of openShifts) {
    const key = `${shift.carrierCode}|${String(Date.parse(shift.from))}`
    columns.set(key, { key, carrierCode: shift.carrierCode, carrierName: names.get(shift.carrierCode) ?? shift.carrierCode, shift, rows: [] })
  }
  for (const row of rows) {
    if (inExpressLane(row) || isLate(row, nowMs)) continue
    const shift = row.pickupShift
    const key = `${row.carrierCode ?? ''}|${shift ? String(Date.parse(shift.from)) : 'none'}`
    const column = columns.get(key) ?? {
      key,
      carrierCode: row.carrierCode,
      carrierName: names.get(row.carrierCode) ?? '—',
      shift: shift && row.carrierCode ? { carrierCode: row.carrierCode, ...shift } : null,
      rows: [],
    }
    column.rows.push(row)
    columns.set(key, column)
  }
  const order = (column: ScheduleColumn) => (column.shift ? Date.parse(column.shift.from) : Number.MAX_SAFE_INTEGER)
  return [...columns.values()].sort((a, b) => a.carrierName.localeCompare(b.carrierName) || order(a) - order(b))
}

export function columnTotals(rows: ScheduleRow[]): { parcels: number; weightG: number } {
  const parcels = rows.flatMap((row) => row.parcels)
  return { parcels: parcels.length, weightG: parcels.reduce((sum, p) => sum + (p.weightG ?? 0), 0) }
}

export const MISSING_REASON_LABELS: Record<HandoverMissingReason, { vi: string; en: string }> = {
  not_found: { vi: 'không tìm thấy', en: 'not found' },
  label_damaged: { vi: 'hỏng nhãn', en: 'damaged label' },
  carrier_refused: { vi: 'hãng từ chối', en: 'refused by carrier' },
}

export const parcelKey = (shipmentId: string, parcelNo: number): string => `${shipmentId}:${String(parcelNo)}`

/** Chuẩn hoá mã để tìm: viết hoa, bỏ gạch và khoảng trắng, nên gõ đuôi mã hay dán cả mã đều khớp. */
export const searchKey = (value: string): string => value.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Từ khoá rỗng = khớp hết. */
export const codeMatches = (key: string, codes: (string | null)[]): boolean =>
  key === '' || codes.some((code) => code !== null && searchKey(code).includes(key))

/** Mã vận đơn, mã nhóm và mã hãng in trên nhãn từng kiện. */
export const rowCodes = (row: ScheduleRow): (string | null)[] => [
  row.shipmentCode,
  row.groupCode,
  ...row.parcels.map((parcel) => parcel.carrierOrderCode),
]
