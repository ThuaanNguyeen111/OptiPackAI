import type { OrdersDay } from '../api/dashboard.api'
import type { BacklogDay, CarrierWork, Operations } from '../api/operations.api'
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

/** Vận đơn cũ và mới có thể ghi mã một hãng khác nhau chữ hoa, chữ thường ("ghn", "GHN"): gộp thành một, tên lấy theo mã viết hoa. */
export function mergeCarriers(rows: readonly CarrierWork[]): CarrierWork[] {
  const merged = new Map<string, CarrierWork[]>()
  for (const row of rows) {
    const code = (row.code ?? '').trim().toUpperCase()
    merged.set(code, [...(merged.get(code) ?? []), row])
  }
  return [...merged].map(([code, same]) => {
    const timed = same.filter((row) => row.avgDeliveryHours !== null && row.delivered > 0)
    const add = (pick: (row: CarrierWork) => number): number => sumOf(same, pick)
    return {
      code, name: same.find((row) => row.code === code && row.name)?.name ?? same.find((row) => row.name)?.name ?? code,
      shipments: add((row) => row.shipments), feeVnd: add((row) => row.feeVnd), delivered: add((row) => row.delivered), firstAttempts: add((row) => row.firstAttempts),
      avgDeliveryHours: timed.length ? sumOf(timed, (row) => (row.avgDeliveryHours ?? 0) * row.delivered) / sumOf(timed, (row) => row.delivered) : null,
    }
  }).sort((a, b) => Number(a.code === '') - Number(b.code === '') || b.shipments - a.shipments || a.code.localeCompare(b.code))
}

/** Hãng mẫu tạo lúc chưa nối hãng thật, đã xóa đầu tháng 12/2026; phí là số tự đặt nên không đem so. */
export const isTrialCarrier = (code: string): boolean => code.startsWith('SAMPLE-')

/** Bảng so các hãng chỉ có nghĩa với hãng có gửi hàng và có phí; phần còn lại chỉ có trong Bảng số đầy đủ. Không còn hãng nào thì giữ nguyên cả bảng. */
export function comparableCarriers(rows: readonly CarrierWork[]): { shown: CarrierWork[]; aside: CarrierWork[] } {
  const shown = rows.filter((row) => row.shipments > 0 && !isTrialCarrier(row.code) && (row.code !== '' || row.feeVnd > 0))
  return shown.length ? { shown, aside: rows.filter((row) => !shown.includes(row)) } : { shown: [...rows], aside: [] }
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

/* ——— Đơn đang nằm ở khâu nào ——— */

export const BACKLOG = ['toPack', 'toShip', 'delivering'] as const
export type BacklogStage = (typeof BACKLOG)[number]
export type BacklogPoint = BacklogDay & Pick<PlotDay, 'until'>

/** Ngày ghi dưới điểm: gộp tuần, tháng thì là ngày cuối của khoảng. */
export const pointDate = (point: BacklogPoint): string => point.until ?? point.date

/** Đây là số đơn còn lại lúc hết ngày nên gộp tuần, tháng thì lấy ngày cuối, không cộng. `date` là ngày đầu của điểm. */
export function backlogPoints(days: readonly BacklogDay[], step: PlotStep): BacklogPoint[] {
  const points = new Map<string, BacklogPoint>()
  for (const day of days) {
    const key = groupKey(day.date, step)
    points.set(key, step === 'day' ? day : { ...day, date: points.get(key)?.date ?? day.date, until: day.date })
  }
  return [...points.values()]
}

/**
 * Khâu trong kho (Chờ đóng, Chờ gửi) đang giữ nhiều đơn hơn hai khâu còn lại cộng lại, từ 5 đơn trở lên.
 * Chỉ xét ngày cuối, nên đổi khoảng ngày thì câu này không đổi. Đang giao nhiều là chuyện thường nên không tính là dồn.
 */
export function piledStage(days: readonly BacklogDay[]): { stage: 'toPack' | 'toShip'; orders: number } | null {
  const last = days.at(-1)
  if (!last) return null
  const stage = last.toPack >= last.toShip ? 'toPack' : 'toShip'
  const orders = last[stage]
  return orders >= 5 && orders * 2 > last.toPack + last.toShip + last.delivering ? { stage, orders } : null
}

/* ——— Hai cột cao bằng nhau ——— */

/**
 * Xếp các khối rời vào hai cột sao cho khối `flex` (biểu đồ, tự co giãn từ `flex.height` tới `flex.most`) bù vừa phần chênh.
 * Chiều cao tính bằng rem, chỉ là ước lượng; phần lệch nhỏ còn lại do danh sách giãn dòng.
 */
export function balance<K extends string>(left: number, right: number, loose: readonly { key: K; height: number }[], flex: { key: K; height: number; most: number } | null): { left: K[]; right: K[]; cost: number } {
  let best: { cost: number; left: K[]; right: K[] } | null = null
  for (let mask = 0; mask < 1 << loose.length; mask++) {
    const sides: [K[], K[]] = [[], []]
    const tall = [left, right]
    loose.forEach((item, i) => { const side = (mask >> i) & 1; sides[side]!.push(item.key); tall[side]! += item.height })
    for (const side of flex ? [0, 1] : [0]) {
      const gap = flex ? tall[1 - side]! - tall[side]! - flex.height : Math.abs(tall[0]! - tall[1]!)
      const cost = gap < 0 ? -gap : flex ? Math.max(0, gap - (flex.most - flex.height)) * 1.5 + gap * 0.05 : gap
      if (best && best.cost <= cost) continue
      const placed: [K[], K[]] = [[...sides[0]], [...sides[1]]]
      if (flex) placed[side as 0 | 1].unshift(flex.key)
      best = { cost, left: placed[0], right: placed[1] }
    }
  }
  return best ?? { left: [], right: [], cost: 0 }
}

/* ——— Điểm đáng chú ý ——— */

export type Highlight =
  | { kind: 'late'; late: number }
  | { kind: 'piled'; stage: 'toPack' | 'toShip'; orders: number }
  | { kind: 'carrier' | 'material'; name: string }

/** Phần làm số chung thay đổi nhiều nhất, bỏ dòng gom và dòng không đổi. */
export const topChanges = (rows: readonly Contribution[], most = 3): Contribution[] => rows.filter((row) => row.key !== 'rest' && row.amount !== 0).slice(0, most)

/** Tối đa 3 câu theo thứ tự: đơn hỏa tốc trễ, khâu đang dồn đơn, hãng hoặc vật liệu làm chi phí tăng nhiều nhất. Câu nào không có thì bỏ. */
export function highlightsOf({ late, days, fee, packaging }: {
  late: number
  days: readonly BacklogDay[]
  /** Đã so với khoảng trước; null khi không có gì để so. */
  fee: readonly Contribution[] | null
  packaging: readonly Contribution[] | null
}): Highlight[] {
  const found: Highlight[] = []
  if (late > 0) found.push({ kind: 'late', late })
  const piled = piledStage(days)
  if (piled) found.push({ kind: 'piled', ...piled })
  // Phí hay bao bì tăng nhiều đồng hơn thì nói về bên đó, rồi mới tìm hãng hoặc vật liệu góp nhiều nhất trong bên đó.
  const sides = [{ kind: 'carrier' as const, rows: fee ?? [] }, { kind: 'material' as const, rows: packaging ?? [] }]
    .map((side) => ({ ...side, rise: sumOf(side.rows, (row) => row.amount) })).filter((side) => side.rise > 0).sort((a, b) => b.rise - a.rise)
  const top = sides[0]?.rows.filter((row) => row.key !== 'rest' && row.amount > 0 && !isTrialCarrier(row.key)).sort((a, b) => b.amount - a.amount)[0]
  if (sides[0] && top) found.push({ kind: sides[0].kind, name: top.name })
  return found
}
