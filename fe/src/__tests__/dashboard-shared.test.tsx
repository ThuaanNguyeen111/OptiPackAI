import { mapDashboardSummary } from '@optipack/ops-core/dashboard'
import { mapOrdersByDay, operatingCosts, orderSteps, salesTiles } from '@optipack/ops-core/dashboard-money'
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
