import { describe, expect, it } from 'vitest'
import { UserRole } from '../types/auth'
import type { AppNotification } from '../types/notifications'
import { resolveNotificationPath } from './notification-nav'

const notif = (type: string, relatedEntityId: string | null = null) =>
  ({ id: 'n', type, severity: 'info', title: '', message: '', relatedEntityType: null, relatedEntityId, isRead: false, createdAt: null }) as AppNotification

describe('thông báo kho mới', () => {
  it('mở đúng tab ở trang tồn kho', () => {
    expect(resolveNotificationPath(notif('replenishment_needed', 'w1'), UserRole.WAREHOUSE_STAFF)).toBe('/app/inventory?view=replenish')
    expect(resolveNotificationPath(notif('receipt_review_summary'), UserRole.ADMIN)).toBe('/app/inventory?view=receipts&flagged=true')
    expect(resolveNotificationPath(notif('stock_count_increased', 'a1'), UserRole.ADMIN)).toBe('/app/inventory?assignment=a1')
  })

  it('Chủ cửa hàng chưa vào được trang tồn kho (BE chưa mở danh sách kho)', () => {
    expect(resolveNotificationPath(notif('bin_over_capacity', 'r1'), UserRole.STORE_OWNER)).toBe('/app')
  })
})
