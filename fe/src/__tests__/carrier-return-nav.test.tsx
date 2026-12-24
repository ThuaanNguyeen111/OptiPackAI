import { describe, expect, it } from 'vitest'
import { resolveNotificationPath } from '../lib/notification-nav'
import { UserRole } from '../types/auth'
import type { AppNotification } from '../types/notifications'

const notif = { type: 'delivery_returning', relatedEntityId: 'abc' } as AppNotification

describe('thông báo hãng báo hoàn hàng', () => {
  it('kho mở thẳng tab Hoàn hàng để nhận hàng', () => {
    expect(resolveNotificationPath(notif, UserRole.WAREHOUSE_STAFF)).toBe('/app/warehouse?tab=returns')
  })

  it('Admin và chủ shop mở tab theo dõi ở trang Trả hàng của mình', () => {
    expect(resolveNotificationPath(notif, UserRole.ADMIN)).toBe('/app/admin/returns?status=carrier_returning')
    expect(resolveNotificationPath(notif, UserRole.STORE_OWNER)).toBe('/app/returns?status=carrier_returning')
  })

  it('điều phối vẫn về trang Giao hàng', () => {
    expect(resolveNotificationPath(notif, UserRole.SHIPPING_COORDINATOR)).toBe('/app/shipping')
    expect(resolveNotificationPath({ ...notif, type: 'pickup_unconfirmed' }, UserRole.SHIPPING_COORDINATOR)).toBe('/app/shipping/schedule')
  })
})
