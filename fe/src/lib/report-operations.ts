import type { OrdersDay } from '../api/dashboard.api'
import type { CarrierWork, Operations } from '../api/operations.api'
import { groupKey, type PlotDay, type PlotStep } from './dashboard-group'

/* Phép tính của trang Báo cáo vận hành. Số tiền chỉ được làm tròn ở bước cuối, và luôn làm tròn sao cho các dòng cộng lại đúng bằng tổng. */

export const sumOf = <T>(rows: readonly T[], pick: (row: T) => number): number => rows.reduce((total, row) => total + pick(row), 0)

/* ——— Đơn qua 4 khâu ——— */

/** Một cột biểu đồ. Mỗi số tính vào ngày làm xong việc đó. */
export type FlowBar = Pick<PlotDay, 'date' | 'until'> & {
  received: number
  packed: number
  /** Số đơn đã gửi; là số vận đơn khi máy chủ chưa trả số đơn. */
  shipped: number
  delivered: number
  shipments: number
  feeVnd: number
  packagingVnd: number
  parcels: number
}

/** Máy chủ đã trả số đơn gửi theo ngày chưa. Chưa thì phải ghi "vận đơn", không được ghi "đơn". */
export const shippedInOrders = (ops: Operations): boolean => Boolean(ops.shipping?.trend.every((day) => day.orders !== undefined))

export function flowBars(days: readonly OrdersDay[], ops: Operations, step: PlotStep): FlowBar[] {
  const packing = new Map(ops.trend.map((day) => [day.date, day]))
  const shipping = new Map((ops.shipping?.trend ?? []).map((day) => [day.date, day]))
  const inOrders = shippedInOrders(ops)
  const dates = [...new Set([...days.map((day) => day.date), ...packing.keys(), ...shipping.keys()])].sort()
  const orders = new Map(days.map((day) => [day.date, day]))
  const bars = new Map<string, FlowBar>()
  for (const date of dates) {
    const order = orders.get(date)
    const packed = packing.get(date)
    const sent = shipping.get(date)
    const key = groupKey(date, step)
    const bar = bars.get(key) ?? { date, received: 0, packed: 0, shipped: 0, delivered: 0, shipments: 0, feeVnd: 0, packagingVnd: 0, parcels: 0 }
    bars.set(key, {
      date: bar.date,
      ...(step === 'day' ? {} : { until: date }),
      received: bar.received + (order?.ordersReceived ?? 0),
      packed: bar.packed + (packed?.orders ?? 0),
      shipped: bar.shipped + (sent ? (inOrders ? (sent.orders ?? 0) : sent.shipments) : 0),
      delivered: bar.delivered + (order?.ordersDelivered ?? 0),
      shipments: bar.shipments + (sent?.shipments ?? 0),
      feeVnd: bar.feeVnd + (sent?.feeVnd ?? 0),
      packagingVnd: bar.packagingVnd + (packed?.costVnd ?? 0),
      parcels: bar.parcels + (packed?.parcels ?? 0),
    })
  }
  return [...bars.values()]
}

/* ——— Chi phí mỗi đơn gồm những gì, thay đổi vì đâu ——— */

/** Phần của một hãng hay vật liệu trong chi phí mỗi đơn, chưa làm tròn. */
export type Part = { key: string; name: string; value: number }
export type Contribution = Part & { before: number; amount: number }

/** Làm tròn từng số rồi dồn phần lẻ vào số lớn nhất, để cộng lại đúng bằng tổng đã làm tròn. */
export function roundToTotal(values: readonly number[], total: number): number[] {
  const rounded = values.map(Math.round)
  if (rounded.length === 0) return rounded
  const largest = rounded.reduce((at, value, i) => (Math.abs(value) > Math.abs(rounded[at] ?? 0) ? i : at), 0)
  rounded[largest] = (rounded[largest] ?? 0) + total - sumOf(rounded, (value) => value)
  return rounded
}

/**
 * Có `before` thì mỗi dòng là mức tăng giảm, cộng lại bằng mức thay đổi của số chung; không có thì mỗi dòng là số tiền đang có.
 * Quá `limit` dòng thì gom các dòng nhỏ nhất vào một dòng khóa `rest`.
 */
export function contributions(now: readonly Part[], before: readonly Part[] | null, limit = 7): Contribution[] {
  const old = new Map((before ?? []).map((part) => [part.key, part]))
  const gone = (before ?? []).filter((part) => !now.some((row) => row.key === part.key)).map((part) => ({ ...part, value: 0 }))
  const rows = [...now, ...gone].map((part) => ({ ...part, before: old.get(part.key)?.value ?? 0 }))
  const total = Math.round(sumOf(rows, (row) => row.value)) - (before ? Math.round(sumOf(rows, (row) => row.before)) : 0)
  const amounts = roundToTotal(rows.map((row) => row.value - (before ? row.before : 0)), total)
  const all = rows.map((row, i) => ({ ...row, amount: amounts[i] ?? 0 })).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
  if (all.length <= limit) return all
  const rest = all.slice(limit - 1)
  return [...all.slice(0, limit - 1), {
    key: 'rest', name: String(rest.length), value: sumOf(rest, (row) => row.value), before: sumOf(rest, (row) => row.before), amount: sumOf(rest, (row) => row.amount),
  }]
}

export const shipmentsOf = (carriers: readonly CarrierWork[]): number => sumOf(carriers, (row) => row.shipments)

/** Phí mỗi vận đơn tách theo hãng: phí của từng hãng chia cho tổng số vận đơn của mọi hãng. */
export function feeParts(carriers: readonly CarrierWork[], unnamed: string): Part[] {
  const shipments = shipmentsOf(carriers)
  return shipments ? carriers.map((row) => ({ key: row.code || 'unnamed', name: row.code ? row.name : unnamed, value: row.feeVnd / shipments })) : []
}

/** Bao bì mỗi đơn đã đóng tách theo vật liệu; loại chưa ghi giá không có tiền nên bỏ qua. */
export function packagingParts(materials: Operations['materials'], ordersPacked: number): Part[] {
  return ordersPacked ? materials.filter((row) => row.costVnd !== null).map((row) => ({ key: row.code || 'unnamed', name: row.name, value: (row.costVnd ?? 0) / ordersPacked })) : []
}

/* ——— So với khoảng ngày trước ——— */

export type Change = { way: 'up' | 'down' | null; amount: number }

/** Mức thay đổi theo phần trăm, hoặc theo điểm phần trăm khi chính số đó đã là tỷ lệ. null: số trước bằng 0 nên không chia được. */
export function changeOf(now: number, before: number, points = false): Change | null {
  if (!points && before === 0) return now === 0 ? { way: null, amount: 0 } : null
  const raw = points ? (now - before) * 100 : (now / before - 1) * 100
  const amount = Math.abs(raw) < 10 ? Math.round(Math.abs(raw) * 10) / 10 : Math.round(Math.abs(raw))
  return { way: amount === 0 ? null : raw > 0 ? 'up' : 'down', amount }
}

/* ——— Kho ——— */

export const issueCount = (issues: Operations['issues']): number => issues.damaged + issues.missing + issues.wrongItem
export const issuesPer100 = (ops: Operations): number | null => (ops.packing.parcels ? (issueCount(ops.issues) / ops.packing.parcels) * 100 : null)

/** Cần đủ 2 tuần để mỗi thứ có ít nhất 2 ngày. */
export const WEEKDAY_MIN_DAYS = 14

/** Trung bình số kiện đóng xong của từng thứ, bắt đầu từ thứ Hai; `date` là một ngày bất kỳ của thứ đó để lấy tên. null khi chưa đủ ngày hoặc thiếu số. */
export function parcelsByWeekday(trend: Operations['trend']): { date: string; average: number }[] | null {
  if (trend.length < WEEKDAY_MIN_DAYS || trend.some((day) => day.parcels === undefined) || !trend.some((day) => day.parcels)) return null
  return [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
    const days = trend.filter((day) => new Date(`${day.date}T00:00:00Z`).getUTCDay() === weekday)
    return { date: days[0]?.date ?? '', average: sumOf(days, (day) => day.parcels ?? 0) / Math.max(1, days.length) }
  })
}

/* ——— Điểm đáng chú ý ——— */

export type Highlight =
  | { kind: 'slowest'; stage: 'placedToPacked' | 'packedToShipped' | 'shippedToDelivered'; hours: number; total: number }
  | { kind: 'carrier'; dear: CarrierWork; cheap: CarrierWork; times: number; hoursFaster: number | null }
  | { kind: 'material'; name: string; amount: number; of: number }
  | { kind: 'materialShare'; name: string; costVnd: number; totalVnd: number }
  | { kind: 'late'; late: number; settled: number; total: number }
  | { kind: 'weekday'; busy: { date: string; average: number }; quiet: { date: string; average: number } }

const feeEach = (row: CarrierWork): number => row.feeVnd / row.shipments

/** Câu rút từ số đang hiện theo luật cố định, không đoán nguyên nhân. Thiếu số để kết luận thì bỏ câu đó. */
export function highlightsOf({ stages, ops, packaging, express }: {
  stages: { key: 'placedToPacked' | 'packedToShipped' | 'shippedToDelivered'; hours: number }[] | null
  ops: Operations
  /** Đã so với khoảng trước; null khi không có gì để so. */
  packaging: Contribution[] | null
  express: { late: number; onTime: number; total: number }
}): Highlight[] {
  const found: Highlight[] = []
  const total = sumOf(stages ?? [], (stage) => stage.hours)
  const slowest = [...(stages ?? [])].sort((a, b) => b.hours - a.hours)[0]
  if (slowest && total > 0) found.push({ kind: 'slowest', stage: slowest.key, hours: slowest.hours, total })

  // Dưới 3 vận đơn thì một đơn đi xa cũng đủ làm lệch, chưa nên so hãng.
  const carriers = (ops.shipping?.byCarrier ?? []).filter((row) => row.code && row.shipments >= 3 && row.feeVnd > 0).sort((a, b) => feeEach(a) - feeEach(b))
  const cheap = carriers[0]
  const dear = carriers.at(-1)
  if (cheap && dear && feeEach(dear) / feeEach(cheap) >= 1.2) {
    const faster = cheap.avgDeliveryHours !== null && dear.avgDeliveryHours !== null ? cheap.avgDeliveryHours - dear.avgDeliveryHours : 0
    found.push({ kind: 'carrier', dear, cheap, times: feeEach(dear) / feeEach(cheap), hoursFaster: faster >= 1 ? faster : null })
  }

  const priced = ops.materials.filter((row) => (row.costVnd ?? 0) > 0)
  if (packaging) {
    const up = packaging.filter((row) => row.key !== 'rest' && row.amount > 0).sort((a, b) => b.amount - a.amount)[0]
    if (up) found.push({ kind: 'material', name: up.name, amount: up.amount, of: priced.length })
  } else if (priced.length > 1) {
    const top = [...priced].sort((a, b) => (b.costVnd ?? 0) - (a.costVnd ?? 0))[0]!
    found.push({ kind: 'materialShare', name: top.name, costVnd: top.costVnd ?? 0, totalVnd: sumOf(priced, (row) => row.costVnd ?? 0) })
  }

  if (express.late > 0) found.push({ kind: 'late', late: express.late, settled: express.late + express.onTime, total: express.total })

  const week = [...(parcelsByWeekday(ops.trend) ?? [])].sort((a, b) => b.average - a.average)
  const busy = week[0]
  const quiet = week.at(-1)
  if (busy && quiet && quiet.average > 0 && busy.average / quiet.average >= 1.2) found.push({ kind: 'weekday', busy, quiet })
  return found
}
