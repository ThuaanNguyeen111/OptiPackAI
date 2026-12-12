import { describe, expect, it } from 'vitest'
import {
  expressWaitUrgent,
  formatExpressWaitRemaining,
  formatShortItemLine,
  isWaitingCustomer,
  isWaitingExpressCustomer,
  lineCompleteEnough,
  shortAllowedQty,
} from '../lib/express-shortage'
import { mapOrderGroup } from '../api/order-groups.api'

describe('express-shortage helpers', () => {
  it('chờ khách thường vs hỏa tốc (chỉ express đếm ngược)', () => {
    expect(isWaitingExpressCustomer({ express: true })).toBe(true)
    expect(isWaitingExpressCustomer({ express: false })).toBe(false)
    expect(isWaitingCustomer({ deadlineAt: '2026-12-12T08:00:00.000Z', requestedAt: null, express: false, shortItems: [], orderIds: [] })).toBe(true)
    expect(isWaitingCustomer(null)).toBe(false)
    expect(isWaitingExpressCustomer(null)).toBe(false)
  })

  it('dưới 5 phút tới hạn → urgent; formatShortItemLine ghép đơn/người nhận', () => {
    const now = Date.parse('2026-12-12T08:00:00.000Z')
    expect(expressWaitUrgent('2026-12-12T08:04:00.000Z', now)).toBe(true)
    expect(expressWaitUrgent('2026-12-12T08:10:00.000Z', now)).toBe(false)
    expect(
      formatShortItemLine(
        { orderId: 'o1', sku: 'SKU-1', quantity: 2 },
        [{ id: 'o1', platformOrderId: 'KA-1', recipientName: 'An' }],
      ),
    ).toBe('SKU-1 × 2 · KA-1 · An')
  })

  it('Hoàn tất lấy hàng: picked >= quantity − short_allowed', () => {
    expect(lineCompleteEnough({ quantity: 3, qtyPicked: 2, short_allowed_quantity: 1 })).toBe(true)
    expect(lineCompleteEnough({ quantity: 3, qtyPicked: 1, short_allowed_quantity: 1 })).toBe(false)
    expect(lineCompleteEnough({ quantity: 2, picked_quantity: 2 })).toBe(true)
    expect(shortAllowedQty({ short_allowed_quantity: 0 })).toBe(0)
  })

  it('đếm ngược còn phút / hết hạn', () => {
    const now = Date.parse('2026-12-12T08:00:00.000Z')
    expect(formatExpressWaitRemaining('2026-12-12T08:12:00.000Z', true, now)).toBe('còn 12 phút')
    expect(formatExpressWaitRemaining('2026-12-12T07:59:00.000Z', true, now)).toBe('đã hết hạn')
  })
})

describe('mapOrderGroup AOFP-563', () => {
  it('map express, shortItems, shortAllowance từ camelCase', () => {
    const group = mapOrderGroup({
      id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      platform: 'aurelle',
      shopId: 's1',
      orderCount: 1,
      fulfillmentStatus: 'partial_needs_review',
      createdAt: '2026-12-12T07:00:00.000Z',
      updatedAt: '2026-12-12T07:00:00.000Z',
      customerConfirmation: {
        deadlineAt: '2026-12-12T07:30:00.000Z',
        requestedAt: '2026-12-12T07:00:00.000Z',
        express: true,
        shortItems: [{ orderId: 'o1', sku: 'SKU-1', quantity: 1 }],
        orderIds: ['o1'],
      },
      shortAllowance: {
        pickRound: 1,
        items: [{ orderId: 'o1', sku: 'SKU-1', quantity: 1 }],
      },
    })
    expect(group?.customerConfirmation).toEqual({
      deadlineAt: '2026-12-12T07:30:00.000Z',
      requestedAt: '2026-12-12T07:00:00.000Z',
      express: true,
      shortItems: [{ orderId: 'o1', sku: 'SKU-1', quantity: 1 }],
      orderIds: ['o1'],
    })
    expect(group?.shortAllowance).toEqual({
      pickRound: 1,
      items: [{ orderId: 'o1', sku: 'SKU-1', quantity: 1 }],
    })
  })

  it('BE cũ chỉ có deadlineAt → express false, không vỡ trang', () => {
    const group = mapOrderGroup({
      id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      platform: 'lazada',
      shopId: 's1',
      orderCount: 1,
      fulfillmentStatus: 'picking',
      createdAt: '2026-12-12T07:00:00.000Z',
      customerConfirmation: { deadline_at: '2026-12-12T08:00:00.000Z' },
    })
    expect(group?.customerConfirmation?.express).toBe(false)
    expect(group?.customerConfirmation?.shortItems).toEqual([])
    expect(group?.shortAllowance).toBeNull()
  })
})
