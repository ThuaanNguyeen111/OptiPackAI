import { describe, expect, it } from 'vitest'
import { UserRole } from '../types/auth'
import type { AppNotification } from '../types/notifications'
import { resolveNotificationPath } from './notification-nav'

const notif = (type: string, relatedEntityId: string | null = null) =>
  ({ id: 'n', type, severity: 'info', title: '', message: '', relatedEntityType: null, relatedEntityId, isRead: false, createdAt: null }) as AppNotification

describe('thông báo kho mới', () => {
  it('mở đúng tab ở trang tồn kho', () => {
    expect(resolveNotificationPath(notif('rack_needed', 'z1'), UserRole.ADMIN)).toBe('/app/admin/warehouse?area=warehouse&warehouse=layout&zone=z1')
    expect(resolveNotificationPath(notif('replenishment_needed', 'w1'), UserRole.WAREHOUSE_STAFF)).toBe('/app/inventory?view=replenish')
    expect(resolveNotificationPath(notif('receipt_review_summary'), UserRole.ADMIN)).toBe('/app/inventory?view=receipts&flagged=true')
    expect(resolveNotificationPath(notif('stock_count_increased', 'a1'), UserRole.ADMIN)).toBe('/app/inventory?assignment=a1')
  })

  it('Chủ cửa hàng vào phiếu / lô, không vào màn theo ô', () => {
    expect(resolveNotificationPath(notif('bin_over_capacity', 'r1'), UserRole.STORE_OWNER)).toBe('/app/inventory?view=receipts')
    expect(resolveNotificationPath(notif('stock_count_increased', 'a1'), UserRole.STORE_OWNER)).toBe('/app/inventory?view=lots')
  })

  it('sự cố: Admin mở trang Sự cố đúng nhóm, kho vẫn vào lấy hàng', () => {
    expect(resolveNotificationPath(notif('packing_issue', 'g1'), UserRole.ADMIN)).toBe('/app/admin/incidents?group=g1')
    expect(resolveNotificationPath(notif('packing_issue', 'g1'), UserRole.WAREHOUSE_STAFF)).toBe('/app/warehouse?groupId=g1')
  })

  it('vượt sức chứa do kiểm kê mở đúng ô', () => {
    const fromCount = { ...notif('bin_over_capacity', 'a1'), relatedEntityType: 'sku_bin_assignment' }
    expect(resolveNotificationPath(fromCount, UserRole.ADMIN)).toBe('/app/inventory?assignment=a1')
  })
})
