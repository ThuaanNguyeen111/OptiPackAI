import { describe, expect, it } from 'vitest'
import type { OrdersDay } from '../api/dashboard.api'
import type { CarrierWork, Operations } from '../api/operations.api'
import { materialTotals } from '../lib/operations'
import { backlogPoints, balance, changeOf, comparableCarriers, contributions, feeParts, flowBars, highlightsOf, mergeCarriers, packagingParts, parcelsByWeekday, piledStage, pointDate, roundToTotal, shipmentsOf, shippedInOrders, sumOf, topChanges } from '../lib/report-operations'

const carrier = (code: string, shipments: number, feeVnd: number, hours: number | null = 20): CarrierWork => ({ code, name: code, shipments, feeVnd, delivered: shipments, firstAttempts: shipments, avgDeliveryHours: hours })
const material = (code: string, costVnd: number | null) => ({ code, name: `Vật liệu ${code}`, kind: 'box' as const, used: 3, fresh: 3, reused: 0, costVnd, savedVnd: 0 })
const ops = (over: Partial<Operations> = {}): Operations => ({
  completion: null, materials: [], staff: [], pickMinutes: null, packMinutes: null,
  packing: { parcels: 0, groups: 0, orders: 0, scanRate: null, sealPhotoRate: null, plans: 0, followed: 0, adjusted: 0, rejected: 0, suggestions: [] },
  issues: { damaged: 0, missing: 0, wrongItem: 0 }, trend: [], ...over,
})
const day = (date: string, ordersReceived: number, ordersDelivered: number) => ({ date, ordersReceived, ordersDelivered }) as OrdersDay
const dates = (n: number): string[] => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10))

describe('so các hãng', () => {
  const real = [
    { ...carrier('ghn', 192, 4_334_000, 50.5), name: 'GHN' }, { ...carrier('GHN', 48, 1_775_424, 15.9), name: 'Giao Hàng Nhanh (GHN)', firstAttempts: 46 },
    carrier('AHAMOVE', 3, 384_999, 0.1), { ...carrier('CU', 0, 0, 393.3), delivered: 1, firstAttempts: 1 }, { ...carrier('', 2, 0, 0.1), name: null as unknown as string },
  ]

  it('mã chữ hoa và chữ thường là một hãng, cộng đủ số, thời gian tính theo số vận đơn đã giao', () => {
    const merged = mergeCarriers(real)
    expect(merged.map((row) => row.code)).toEqual(['GHN', 'AHAMOVE', 'CU', ''])
    expect(merged[0]).toMatchObject({ name: 'Giao Hàng Nhanh (GHN)', shipments: 240, feeVnd: 6_109_424, delivered: 240, firstAttempts: 238 })
    expect(merged[0]?.avgDeliveryHours).toBeCloseTo((192 * 50.5 + 48 * 15.9) / 240)
    expect(shipmentsOf(merged)).toBe(shipmentsOf(real))
    expect(mergeCarriers([carrier('ghn', 1, 1_000, null)])[0]?.avgDeliveryHours).toBeNull()
  })

  it('hãng không gửi hàng và vận đơn không hãng, không phí thì không nằm trong bảng; có phí thì vẫn so', () => {
    const { shown, aside } = comparableCarriers(mergeCarriers(real))
    expect([shown.map((row) => row.code), aside.map((row) => row.code)]).toEqual([['GHN', 'AHAMOVE'], ['CU', '']])
    expect(comparableCarriers([carrier('GHN', 1, 9), carrier('', 1, 9)]).aside).toEqual([])
  })

  it('hãng mẫu không đem so, cũng không được nhắc là hãng làm phí tăng', () => {
    expect(comparableCarriers([carrier('GHN', 9, 9), carrier('SAMPLE-ECONOMY', 3, 211_500)]).aside.map((row) => row.code)).toEqual(['SAMPLE-ECONOMY'])
    const fee = contributions([{ key: 'SAMPLE-ECONOMY', name: 'Hãng mẫu', value: 900 }, { key: 'GHN', name: 'GHN', value: 300 }], [{ key: 'GHN', name: 'GHN', value: 200 }])
    expect(highlightsOf({ late: 0, days: [], fee, packaging: null })).toEqual([{ kind: 'carrier', name: 'GHN' }])
  })

  it('không còn hãng nào để so thì giữ nguyên bảng', () => {
    expect(comparableCarriers([carrier('', 2, 0)])).toMatchObject({ shown: [{ code: '' }], aside: [] })
  })
})

describe('tách chi phí mỗi đơn', () => {
  const now = [carrier('GHN', 7, 7 * 23_333), carrier('AHAMOVE', 3, 3 * 44_777)]
  const before = [carrier('GHN', 8, 8 * 24_111), carrier('AHAMOVE', 1, 40_001)]

  it('các dòng cộng lại đúng bằng mức thay đổi của phí mỗi vận đơn', () => {
    const each = (rows: CarrierWork[]): number => Math.round(sumOf(rows, (row) => row.feeVnd) / shipmentsOf(rows))
    const rows = contributions(feeParts(now, ''), feeParts(before, ''))
    expect(sumOf(rows, (row) => row.amount)).toBe(each(now) - each(before))
  })

  it('không có khoảng trước thì các dòng cộng lại đúng bằng chính số đang hiện', () => {
    const rows = contributions(feeParts(now, ''), null)
    expect(sumOf(rows, (row) => row.amount)).toBe(Math.round((7 * 23_333 + 3 * 44_777) / 10))
  })

  it('phần chỉ có ở khoảng trước vẫn tính là giảm, phần dư gom một dòng mà tổng không đổi', () => {
    const many = Array.from({ length: 11 }, (_, i) => material(`M${i}`, 10_000 + i * 777))
    const old = [...many.slice(3), material('CU', 90_000)]
    const rows = contributions(packagingParts(many, 13), packagingParts(old, 9))
    expect(rows).toHaveLength(7)
    expect(rows.at(-1)?.key).toBe('rest')
    expect(rows.find((row) => row.key === 'CU')?.amount).toBeLessThan(0)
    expect(sumOf(rows, (row) => row.amount)).toBe(Math.round(materialTotals(many).costVnd / 13) - Math.round(materialTotals(old).costVnd / 9))
  })

  it('làm tròn dồn phần lẻ vào số lớn nhất', () => {
    expect(roundToTotal([0.4, 0.4, 5.4], 6)).toEqual([0, 0, 6])
    expect(roundToTotal([], 0)).toEqual([])
  })
})

describe('đơn qua 4 khâu', () => {
  const list = [day('2026-12-07', 5, 1), day('2026-12-08', 4, 3)]
  const data = ops({
    trend: [{ date: '2026-12-07', costVnd: 9000, orders: 3, parcels: 2 }, { date: '2026-12-08', costVnd: 6000, orders: 2, parcels: 2 }],
    shipping: { byCarrier: [], trend: [{ date: '2026-12-08', shipments: 2, orders: 4, feeVnd: 50_000, delivered: 1 }] },
  })

  it('đếm bằng đơn, ngày thiếu số coi là 0', () => {
    expect(shippedInOrders(data)).toBe(true)
    expect(flowBars(list, data, 'day').map((bar) => [bar.received, bar.packed, bar.shipped, bar.delivered])).toEqual([[5, 3, 0, 1], [4, 2, 4, 3]])
  })

  it('máy chủ chưa trả số đơn gửi thì dùng số vận đơn và báo để đổi đơn vị', () => {
    const old = { ...data, shipping: { byCarrier: [], trend: [{ date: '2026-12-08', shipments: 2, feeVnd: 50_000, delivered: 1 }] } }
    expect(shippedInOrders(old)).toBe(false)
    expect(flowBars(list, old, 'day')[1]?.shipped).toBe(2)
  })

  it('gộp tuần giữ nguyên tổng', () => {
    const [week, ...none] = flowBars(list, data, 'week')
    expect(none).toEqual([])
    expect([week?.received, week?.shipped, week?.feeVnd, week?.packagingVnd, week?.date, week?.until]).toEqual([9, 4, 50_000, 15_000, '2026-12-07', '2026-12-08'])
  })
})

describe('so với khoảng trước', () => {
  it('phần trăm, điểm phần trăm, không đổi, trước bằng 0', () => {
    expect(changeOf(120, 100)).toEqual({ way: 'up', amount: 20 })
    expect(changeOf(0.955, 0.93, true)).toEqual({ way: 'up', amount: 2.5 })
    expect(changeOf(100.01, 100)).toEqual({ way: null, amount: 0 })
    expect(changeOf(3, 0)).toBeNull()
  })
})

describe('kho bận vào thứ mấy', () => {
  const trend = (n: number) => dates(n).map((date) => ({ date, costVnd: 0, orders: 0, parcels: new Date(date).getUTCDay() === 2 ? 9 : 3 }))
  it('dưới 14 ngày thì chưa hiện', () => {
    expect(parcelsByWeekday(trend(13))).toBeNull()
    expect(parcelsByWeekday(trend(14))?.map((row) => row.average)).toEqual([3, 9, 3, 3, 3, 3, 3])
  })
  it('máy chủ chưa trả số kiện theo ngày thì không hiện số 0', () => {
    expect(parcelsByWeekday(dates(20).map((date) => ({ date, costVnd: 0, orders: 1 })))).toBeNull()
  })
})

describe('đơn đang nằm ở khâu nào', () => {
  const at = (date: string, toPack: number, toShip: number, delivering: number) => ({ date, toPack, toShip, delivering })

  it('gộp tuần lấy số của ngày cuối, không cộng các ngày với nhau', () => {
    const days = [at('2026-12-07', 5, 1, 2), at('2026-12-08', 7, 2, 4), at('2026-12-14', 3, 0, 6)]
    const weeks = backlogPoints(days, 'week')
    expect(weeks.map((point) => [point.toPack, point.toShip, point.delivering])).toEqual([[7, 2, 4], [3, 0, 6]])
    expect(weeks.map((point) => [point.date, pointDate(point)])).toEqual([['2026-12-07', '2026-12-08'], ['2026-12-14', '2026-12-14']])
    expect(backlogPoints(days, 'day')).toEqual(days)
  })

  it('chỉ báo dồn khi khâu trong kho giữ từ 5 đơn và nhiều hơn hai khâu còn lại cộng lại, xét ngày cuối', () => {
    expect(piledStage([at('a', 0, 0, 0), at('b', 22, 5, 8)])).toEqual({ stage: 'toPack', orders: 22 })
    expect(piledStage([at('a', 2, 9, 3)])).toEqual({ stage: 'toShip', orders: 9 })
    expect(piledStage([at('a', 30, 0, 0), at('b', 4, 0, 0)])).toBeNull()
    expect(piledStage([at('a', 6, 3, 3)])).toBeNull()
    expect(piledStage([at('a', 1, 0, 40)])).toBeNull()
    expect(piledStage([])).toBeNull()
  })
})

describe('hai cột cao bằng nhau', () => {
  it('khối co giãn đứng ở cột thấp hơn, không khối nào bị bỏ', () => {
    const placed = balance(30, 12, [{ key: 'nhỏ', height: 6 }], { key: 'biểu đồ', height: 11, most: 17 })
    expect(placed.right).toContain('biểu đồ')
    expect([...placed.left, ...placed.right].sort()).toEqual(['biểu đồ', 'nhỏ'])
  })
})

describe('điểm đáng chú ý', () => {
  const part = (key: string, value: number) => ({ key, name: key, value })
  const busy = [{ date: '2026-12-26', toPack: 22, toShip: 5, delivering: 8 }]

  it('không có gì đáng nói thì không có câu nào', () => {
    expect(highlightsOf({ late: 0, days: [], fee: null, packaging: null })).toEqual([])
  })

  it('tối đa 3 câu: đơn hỏa tốc trễ, khâu dồn đơn, bên làm chi phí tăng nhiều nhất', () => {
    const fee = contributions([part('GHN', 900), part('AHAMOVE', 300)], [part('GHN', 200), part('AHAMOVE', 280)])
    const packaging = contributions([part('Thùng', 500)], [part('Thùng', 100)])
    expect(highlightsOf({ late: 2, days: busy, fee, packaging })).toEqual([
      { kind: 'late', late: 2 }, { kind: 'piled', stage: 'toPack', orders: 22 }, { kind: 'carrier', name: 'GHN' },
    ])
    expect(highlightsOf({ late: 0, days: [], fee: contributions([part('GHN', 150)], [part('GHN', 100)]), packaging })).toEqual([{ kind: 'material', name: 'Thùng' }])
  })

  it('chi phí giảm hoặc không có khoảng trước thì không nói về chi phí', () => {
    expect(highlightsOf({ late: 0, days: [], fee: contributions([part('GHN', 100)], [part('GHN', 200)]), packaging: null })).toEqual([])
  })

  it('mức thay đổi nhiều nhất bỏ dòng gom và dòng không đổi', () => {
    const rows = [{ ...part('rest', 0), before: 0, amount: 90 }, { ...part('A', 0), before: 0, amount: 0 }, { ...part('B', 0), before: 0, amount: -7 }]
    expect(topChanges(rows).map((row) => row.key)).toEqual(['B'])
  })
})
