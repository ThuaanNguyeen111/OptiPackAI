import { mapDashboardSummary } from '@optipack/ops-core/dashboard'
import {
  mapDashboardMoney, mapGroupMoney, mapLossEntries, mapOrdersByDay, mapProfitEntries, operatingCosts, orderSteps, salesTiles,
} from '@optipack/ops-core/dashboard-money'
import { describe, expect, it } from 'vitest'

/** Phép tính dùng chung cho Tổng quan web và app (AOFP-762). */
const row = (platform: string, ordersCounted: number, receivedVnd: number, unitsSold: number, revenueNetVnd: number) =>
  ({ platform, ordersReceived: ordersCounted, ordersCounted, receivedVnd, unitsSold, revenueNetVnd })

const orders = mapOrdersByDay({
  total: {
    ordersReceived: 20, ordersCounted: 10, receivedVnd: 4_000_000, unitsSold: 25, revenueNetVnd: 3_000_000,
    progress: { packed: 10, shipped: 8, delivered: 4 },
    byPlatform: [row('aurelle', 4, 2_000_000, 12, 1_500_000), row('chophien', 4, 1_000_000, 8, 700_000), row('tiki', 2, 1_000_000, 5, 800_000)],
  },
  previous: { ordersCounted: 5, receivedVnd: 1_000_000, unitsSold: 9, revenueNetVnd: 0 },
  topProducts: [{ sku: 'AO-M', name: 'Áo', variation: '', quantity: 9, revenueVnd: 900_000, orders: 5 }],
  returns: { closed: 1, rate: 0.25, byType: [{ type: 'exchange', count: 1 }] },
})

describe('4 ô đầu trang', () => {
  const tiles = Object.fromEntries(salesTiles(orders).map((tile) => [tile.key, tile]))

  it('hai phần cộng lại bằng số lớn của ô', () => {
    expect(tiles.placed).toEqual({ key: 'placed', value: 4_000_000, before: 1_000_000, ownStores: 3_000_000, marketplaces: 1_000_000 })
    expect(tiles.delivered).toEqual({ key: 'delivered', value: 3_000_000, before: 0, ownStores: 2_200_000, marketplaces: 800_000 })
    expect(tiles.units).toEqual({ key: 'units', value: 25, before: 9, ownStores: 20, marketplaces: 5 })
  })
  it('trung bình mỗi đơn chia cho đơn hợp lệ, không chia cho đơn hủy', () => {
    expect(tiles.average).toEqual({ key: 'average', value: 400_000, before: 200_000, ownStores: 375_000, marketplaces: 500_000 })
  })
  it('chỉ tính AURELLE, Chợ Phiên: số lớn và kỳ trước cùng bỏ Lazada, Tiki', () => {
    const both = mapOrdersByDay({
      total: { ordersCounted: 6, receivedVnd: 3_000_000, unitsSold: 0, revenueNetVnd: 0, byPlatform: [row('aurelle', 4, 2_000_000, 0, 0), row('tiki', 2, 1_000_000, 0, 0)] },
      previous: { ordersCounted: 3, receivedVnd: 900_000, unitsSold: 0, revenueNetVnd: 0, byPlatform: [row('aurelle', 2, 400_000, 0, 0), row('lazada', 1, 500_000, 0, 0)] },
    })
    const own = Object.fromEntries(salesTiles(both, { ownStoresOnly: true }).map((tile) => [tile.key, tile]))
    expect(own.placed).toMatchObject({ value: 2_000_000, before: 400_000, marketplaces: 1_000_000 })
    expect(own.average).toMatchObject({ value: 500_000, before: 200_000 })
  })
  it('chưa có đơn thì ra 0, không chia cho 0', () => {
    expect(salesTiles(mapOrdersByDay({})).map((tile) => tile.value)).toEqual([0, 0, 0, 0])
  })
})

it('tỷ lệ giữa các bước: theo bước liền trước, bước trước bằng 0 thì không chia', () => {
  expect(orderSteps(orders.total).map((step) => [step.count, step.ofPrevious])).toEqual([[20, null], [10, 0.5], [8, 0.8], [4, 0.5]])
  expect(orderSteps(orders.previous).every((step) => step.ofPrevious === null)).toBe(true)
})

it('chi phí vận hành chia cho đúng doanh thu đặt hàng đang hiện', () => {
  const { costs } = mapDashboardSummary({
    costs: {
      shippingCostVnd: 300_000, packagingCostVnd: 100_000, shippingCostPerOrderVnd: 30_000, packagingCostPerOrderVnd: 10_000,
      previous: { shippingCostVnd: 150_000, packagingCostVnd: 50_000, shippingCostPerOrderVnd: 25_000 },
    },
  })
  expect(operatingCosts(costs, orders)).toEqual({
    shippingPerOrder: { value: 30_000, before: 25_000 },
    packagingPerOrder: { value: 10_000, before: null },
    rate: { value: 0.1, before: 0.2 },
  })
})

it('đọc sản phẩm bán chạy và phiếu trả theo loại', () => {
  expect(orders.topProducts).toEqual([{ sku: 'AO-M', name: 'Áo', variation: null, quantity: 9, revenueVnd: 900_000, orders: 5 }])
  expect(orders.returns).toEqual({ closed: 1, rate: 0.25, byType: [{ type: 'exchange', count: 1 }] })
})

describe('giá vốn, tiền lời, dự kiến (AOFP-845)', () => {
  const profit = { goodsCostVnd: -450_000, goodsRestockedVnd: 90_000, warehouseLossVnd: -90_000, totalVnd: 520_000, estimatedCostVnd: -120_000, unitsWithoutCost: 2, groupsWithoutGoodsCost: 1 }

  it('đọc đủ các khối mới, giữ null cho số chưa có', () => {
    const money = mapDashboardMoney({
      current: {
        totals: { remaining: 970_000 }, profit, shippingEstimated: true,
        loss: { totalVnd: 30_000, estimated: true, byKind: [{ kind: 'return_shipping', lossVnd: 30_000, count: 1 }] },
        operating: { deliveredOrders: 0, shippingPerOrderVnd: null, rate: null },
      },
      expected: { ordersPlaced: 10, profit: { doneVnd: 840_000, ifAllDeliveredVnd: 1_269_000 }, estimate: { packagingPerOrderVnd: null, ordersWithoutPacking: 1 } },
    })
    expect(money.current.profit).toEqual(profit)
    expect(money.current.totals.remaining + profit.goodsCostVnd + profit.goodsRestockedVnd + profit.warehouseLossVnd).toBe(money.current.profit.totalVnd)
    expect(money.current.loss.byKind).toHaveLength(6)
    expect(money.current.loss.byKind.find((row) => row.kind === 'return_shipping')).toEqual({ kind: 'return_shipping', lossVnd: 30_000, count: 1 })
    expect(money.current.operating.perOrderVnd).toBeNull()
    expect(money.expected.profit.ifAllDeliveredVnd).toBe(1_269_000)
    expect(money.expected.estimate.packagingPerOrderVnd).toBeNull()
  })

  it('máy chủ bản cũ chưa có khối mới: mọi số là 0, không lỗi', () => {
    expect(mapDashboardMoney({ current: {} }).current).toMatchObject({ profit: { totalVnd: 0 }, loss: { totalVnd: 0 }, shippingEstimated: false })
  })

  it('dòng chi tiết: món chưa có giá là null, không phải 0', () => {
    const item = { sku: 'AO-M', quantity: 2, unitCostVnd: null, unitsWithoutCost: 2, lotCodes: ['L1'], amountVnd: 0, orders: [] }
    expect(mapProfitEntries({ items: [item], total: 1 }).items[0]).toMatchObject({ sku: 'AO-M', unitCostVnd: null, unitsWithoutCost: 2, lotCodes: ['L1'] })
    expect(mapLossEntries({ items: [{ kind: 'lost_goods', lossVnd: 45_000 }], totalVnd: 45_000 })).toMatchObject({ totalVnd: 45_000, items: [{ kind: 'lost_goods', lossVnd: 45_000 }] })
    const group = mapGroupMoney({ applicable: true, profit, entries: [{ line: 'revenue', amountVnd: 1 }], profitEntries: [{ ...item, line: 'goods_cost' }] })
    expect(group.entries.map((e) => e.line)).toEqual(['revenue'])
    expect(group.profitEntries[0]).toMatchObject({ line: 'goods_cost', sku: 'AO-M' })
  })
})
