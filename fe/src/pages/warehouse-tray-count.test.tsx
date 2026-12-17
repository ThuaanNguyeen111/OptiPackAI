import { describe, expect, it } from 'vitest'
import { placedOnTray, unplacedOnTrays } from './warehouse-tray-count'

const oneOrder = [{ order_id: 'order-a', quantity: 1 }]

describe('placedOnTray', () => {
  it('SKU một đơn đã quét trên máy chủ thì khay đủ, dù bộ đếm phiên đã mất', () => {
    expect(placedOnTray(oneOrder, 'order-a', 1, 0)).toBe(1)
  })

  it('SKU một đơn chưa quét hết thì khay còn thiếu', () => {
    expect(placedOnTray([{ order_id: 'order-a', quantity: 2 }], 'order-a', 1, 0)).toBe(1)
  })

  it('không vượt số đơn cần', () => {
    expect(placedOnTray(oneOrder, 'order-a', 3, 0)).toBe(1)
  })

  it('SKU nhiều đơn chỉ tính số đã xếp trong phiên', () => {
    const split = [
      { order_id: 'order-a', quantity: 1 },
      { order_id: 'order-b', quantity: 1 },
    ]
    expect(placedOnTray(split, 'order-a', 1, 0)).toBe(0)
    expect(placedOnTray(split, 'order-a', 1, 1)).toBe(1)
  })

  it('AOFP-535 — SKU nhiều đơn đã lấy đủ cả dòng thì khay nào cũng đủ, dù bộ đếm phiên trống', () => {
    const split = [
      { order_id: 'order-a', quantity: 1 },
      { order_id: 'order-b', quantity: 2 },
    ]
    expect(placedOnTray(split, 'order-a', 3, 0)).toBe(1)
    expect(placedOnTray(split, 'order-b', 3, 0)).toBe(2)
    expect(placedOnTray(split, 'order-b', 2, 0)).toBe(0)
  })

  it('đơn không có trong dòng thì bằng 0', () => {
    expect(placedOnTray(oneOrder, 'order-b', 1, 1)).toBe(0)
  })

  it('unplacedOnTrays — chưa xếp khay nào thì báo số cái đã lấy còn lại', () => {
    const split = [
      { order_id: 'a', quantity: 1 },
      { order_id: 'b', quantity: 1 },
      { order_id: 'c', quantity: 1 },
    ]
    expect(unplacedOnTrays(split, 2, {})).toBe(2)
    expect(unplacedOnTrays(split, 2, { a: 1 })).toBe(1)
    expect(unplacedOnTrays(split, 2, { a: 1, b: 1 })).toBe(0)
    // đã lấy đủ cả dòng → khay nào cũng đủ
    expect(unplacedOnTrays(split, 3, {})).toBe(0)
    // SKU chỉ một đơn hoặc chưa lấy gì → không có khay để xếp
    expect(unplacedOnTrays([{ order_id: 'a', quantity: 2 }], 1, {})).toBe(0)
    expect(unplacedOnTrays(split, 0, {})).toBe(0)
  })
})
