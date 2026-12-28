import { describe, expect, it } from 'vitest'
import type { OrdersDay } from '../api/dashboard.api'
import type { CarrierWork, Operations } from '../api/operations.api'
import { materialTotals } from '../lib/operations'
import { changeOf, contributions, feeParts, flowBars, highlightsOf, packagingParts, parcelsByWeekday, roundToTotal, shipmentsOf, shippedInOrders, sumOf } from '../lib/report-operations'

const carrier = (code: string, shipments: number, feeVnd: number, hours: number | null = 20): CarrierWork => ({ code, name: code, shipments, feeVnd, delivered: shipments, firstAttempts: shipments, avgDeliveryHours: hours })
const material = (code: string, costVnd: number | null) => ({ code, name: `Vật liệu ${code}`, kind: 'box' as const, used: 3, fresh: 3, reused: 0, costVnd, savedVnd: 0 })
const ops = (over: Partial<Operations> = {}): Operations => ({
  completion: null, materials: [], staff: [], pickMinutes: null, packMinutes: null,
  packing: { parcels: 0, groups: 0, orders: 0, scanRate: null, sealPhotoRate: null, plans: 0, followed: 0, adjusted: 0, rejected: 0, suggestions: [] },
  issues: { damaged: 0, missing: 0, wrongItem: 0 }, trend: [], ...over,
})
const day = (date: string, ordersReceived: number, ordersDelivered: number) => ({ date, ordersReceived, ordersDelivered }) as OrdersDay
const dates = (n: number): string[] => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10))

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

describe('điểm đáng chú ý', () => {
  const quiet = { late: 0, onTime: 5, total: 5 }
  it('không đủ số thì không có câu nào', () => {
    expect(highlightsOf({ stages: null, ops: ops(), packaging: null, express: quiet })).toEqual([])
  })

  it('chặng lâu nhất, hãng đắt nhất, vật liệu tăng nhiều nhất, hỏa tốc trễ', () => {
    const found = highlightsOf({
      stages: [{ key: 'placedToPacked', hours: 9 }, { key: 'packedToShipped', hours: 5 }, { key: 'shippedToDelivered', hours: 26 }],
      ops: ops({ materials: [material('A', 5000), material('B', 9000)], shipping: { trend: [], byCarrier: [carrier('GHN', 10, 200_000, 30), carrier('AHAMOVE', 5, 200_000, 2)] } }),
      packaging: contributions([{ key: 'A', name: 'A', value: 500 }, { key: 'B', name: 'B', value: 900 }], [{ key: 'A', name: 'A', value: 100 }, { key: 'B', name: 'B', value: 950 }]),
      express: { late: 2, onTime: 8, total: 11 },
    })
    expect(found.map((row) => row.kind)).toEqual(['slowest', 'carrier', 'material', 'late'])
    expect(found[0]).toMatchObject({ stage: 'shippedToDelivered', hours: 26, total: 40 })
    expect(found[1]).toMatchObject({ times: 2, hoursFaster: 28 })
    expect(found[2]).toMatchObject({ name: 'A', amount: 400 })
    expect(found[3]).toMatchObject({ late: 2, settled: 10, total: 11 })
  })

  it('hãng chỉ có 1, 2 vận đơn hoặc phí gần bằng nhau thì không so', () => {
    const few = ops({ shipping: { trend: [], byCarrier: [carrier('GHN', 10, 200_000), carrier('AHAMOVE', 2, 200_000)] } })
    const near = ops({ shipping: { trend: [], byCarrier: [carrier('GHN', 10, 200_000), carrier('AHAMOVE', 10, 210_000)] } })
    for (const data of [few, near]) expect(highlightsOf({ stages: null, ops: data, packaging: null, express: quiet })).toEqual([])
  })
})
