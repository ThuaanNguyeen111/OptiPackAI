import { describe, expect, it } from 'vitest'
import { buildNav } from '../lib/nav-config'
import { canAccessPath } from '../lib/rbac'
import { ownWorkPage } from '../pages/order-groups/group-stages'
import { UserRole } from '../types/auth'

describe('trang Nhóm đơn của nhân viên kho / đóng gói', () => {
  it('vào được khi có trang làm việc của mình; tắt trang đó thì mất theo', () => {
    expect(canAccessPath(UserRole.WAREHOUSE_STAFF, '/app/order-groups', ['picking'])).toBe(true)
    expect(canAccessPath(UserRole.PACKAGING_STAFF, '/app/order-groups', ['packing'])).toBe(true)
    expect(canAccessPath(UserRole.PACKAGING_STAFF, '/app/order-groups', ['history'])).toBe(false)
    expect(canAccessPath(UserRole.SHIPPING_COORDINATOR, '/app/order-groups', ['shipping'])).toBe(false)
  })

  it('nút chỉ mở trang làm việc của chính vai trò đó', () => {
    expect(ownWorkPage(UserRole.WAREHOUSE_STAFF, 'picking', 'g1')?.path).toBe('/app/warehouse?groupId=g1')
    expect(ownWorkPage(UserRole.PACKAGING_STAFF, 'approved_for_packing', 'g1')?.path).toBe('/app/packing?group=g1')
    expect(ownWorkPage(UserRole.PACKAGING_STAFF, 'picking', 'g1')).toBeNull()
  })

  it('menu: Nhóm đơn đứng đầu mục Vận hành kho, chỉ một lần', () => {
    const nav = buildNav(UserRole.WAREHOUSE_STAFF, ['picking'])
    const hits = nav.flatMap((group) => group.items.map((item) => ({ group: group.id, to: item.to }))).filter((row) => row.to === '/app/order-groups')
    expect(hits).toEqual([{ group: 'warehouse', to: '/app/order-groups' }])
  })
})
