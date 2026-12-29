// AOFP-361 (issue #240) đợt 3 — một menu bên dùng chung và menu tài khoản ở thanh trên.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountMenu } from '../components/layout/AccountMenu'
import { Sidebar } from '../components/layout/Sidebar'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { usePortal } from '../context/use-portal'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { initialsOf } from '../lib/initials'
import { buildNav } from '../lib/nav-config'
import { FEATURE_VALUES } from '../lib/rbac'
import { UserRole } from '../types/auth'

const paths = (...args: Parameters<typeof buildNav>) => buildNav(...args).flatMap((g) => g.items.map((i) => i.to))

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function shell(role: UserRole, children: React.ReactNode, at = '/app') {
  writeSession({ accessToken: 'a.b.c', refreshToken: 'r', role, mustChangePassword: false })
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[at]}>
        <AuthProvider>
          <PortalProvider>
            <Routes>
              <Route path="/login" element={<p>trang đăng nhập</p>} />
              <Route path="*" element={children} />
            </Routes>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('buildNav', () => {
  it('Admin thấy trang quản trị, không phụ thuộc quyền trang', () => {
    const admin = paths(UserRole.ADMIN, null)
    expect(admin).toContain('/app/admin/roles')
    expect(admin).toContain('/app/packing')
    expect(admin).toContain('/app/inventory/reserve')
    expect(new Set(admin).size).toBe(admin.length)
  })

  it('nhân viên chỉ thấy trang được cấp; nhóm rỗng bị bỏ; không có trang quản trị', () => {
    const groups = buildNav(UserRole.WAREHOUSE_STAFF, ['picking'])
    const list = groups.flatMap((g) => g.items.map((i) => i.to))
    expect(list).toContain('/app/warehouse')
    expect(list).not.toContain('/app/inventory/reserve')
    expect(list).not.toContain('/app/shipping')
    expect(paths(UserRole.WAREHOUSE_STAFF, ['picking', 'inventory'])).toContain('/app/inventory/reserve')
    expect(list.some((p) => p.startsWith('/app/admin'))).toBe(false)
    expect(groups.every((g) => g.items.length > 0)).toBe(true)
  })

  it('Chủ cửa hàng: tên nhóm, tên mục và thứ tự theo menu Admin', () => {
    const owner: (typeof FEATURE_VALUES)[number][] = [
      'dashboard', 'orders', 'order_groups', 'returns', 'order_sync', 'packaging_rules',
      'packaging_materials', 'packaging_costs', 'staff', 'analytics', 'history',
    ]
    expect(buildNav(UserRole.STORE_OWNER, owner).map((g) => [g.label?.vi ?? null, ...g.items.map((i) => i.labelVi)])).toEqual([
      [null, 'Tổng quan', 'Báo cáo vận hành'],
      ['Đơn hàng', 'Đơn hàng', 'Nhóm đơn', 'Trả hàng'],
      // AOFP-847 — có trang Vật liệu đóng gói thì Chi phí bao bì là một tab trong đó, không thành mục riêng.
      ['Vận hành kho', 'Vật liệu đóng gói'],
      ['Thiết lập', 'Nhân viên', 'Đồng bộ đơn', 'Cài đặt đóng gói & AI'],
      [null, 'Lịch sử thao tác'],
    ])
  })
})

describe('nhóm Thiết lập của Admin', () => {
  const toggle = () => screen.getByRole('button', { name: 'Thiết lập' })

  it('mặc định đóng; bấm thì mở và nhớ lựa chọn', () => {
    shell(UserRole.ADMIN, <Sidebar />, '/app/packing')
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Phân quyền' })).toBeNull()

    fireEvent.click(toggle())
    expect(screen.getByRole('link', { name: 'Phân quyền' })).toBeTruthy()
    expect(JSON.parse(localStorage.getItem('optipack-nav-groups') ?? '{}')).toEqual({ setup: true })
  })

  it('đang ở trang trong nhóm thì tự mở', () => {
    shell(UserRole.ADMIN, <Sidebar />, '/app/admin/roles')
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('link', { name: 'Phân quyền' }).getAttribute('aria-current')).toBe('page')
  })

  it('nhóm việc hằng ngày mở sẵn, đóng được như Thiết lập', () => {
    shell(UserRole.ADMIN, <Sidebar />, '/app')
    const orders = screen.getByRole('button', { name: 'Đơn hàng' })
    expect(orders.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('link', { name: 'Trả hàng' })).toBeTruthy()

    fireEvent.click(orders)
    expect(orders.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Trả hàng' })).toBeNull()
  })

  it('cuối menu là Thiết lập rồi tới Lịch sử thao tác', () => {
    const groups = buildNav(UserRole.ADMIN, null)
    expect(groups.slice(-2).map((g) => g.id)).toEqual(['setup', 'history'])
    expect(groups.filter((g) => g.label).every((g) => g.icon)).toBe(true)
  })

  it('menu thu gọn hiện đủ mọi mục, kể cả mục thiết lập', () => {
    shell(UserRole.ADMIN, <Sidebar />, '/app/packing')
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn sidebar' }))
    expect(screen.getByRole('link', { name: 'Phân quyền' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Thiết lập' })).toBeNull()
    expect(localStorage.getItem('optipack-sidebar-collapsed')).toBe('1')
  })
})

describe('icon menu', () => {
  it('không có hai mục trùng icon trong cùng một menu (thu gọn chỉ còn icon)', () => {
    for (const role of [UserRole.ADMIN, UserRole.STORE_OWNER]) {
      const icons = buildNav(role, [...FEATURE_VALUES]).flatMap((g) => g.items.map((i) => i.icon))
      expect(new Set(icons).size).toBe(icons.length)
    }
  })
})

describe('mục Báo cáo', () => {
  it('hiện ngay dưới Tổng quan với Admin và Chủ cửa hàng', () => {
    expect(paths(UserRole.ADMIN, null).slice(0, 2)).toEqual(['/app', '/app/analytics'])
    expect(paths(UserRole.STORE_OWNER, ['dashboard', 'analytics'])).toEqual(['/app', '/app/analytics'])
  })

  it('không được cấp Báo cáo thì không thấy, chỉ được cấp Báo cáo thì vẫn vào được', () => {
    expect(paths(UserRole.STORE_OWNER, ['dashboard'])).toEqual(['/app'])
    expect(paths(UserRole.STORE_OWNER, ['analytics'])).toContain('/app/analytics')
  })
})

describe('initialsOf', () => {
  it('tách theo khoảng trắng, không tách ở chữ "s"', () => {
    expect(initialsOf('Susan Tran')).toBe('ST')
    expect(initialsOf('  Nguyễn   Minh Anh ')).toBe('NA')
    expect(initialsOf('Admin')).toBe('AD')
    expect(initialsOf(null)).toBe('?')
  })
})

describe('Sidebar', () => {
  it('đánh dấu trang đang mở; thu gọn vẫn đọc được tên mục', () => {
    shell(UserRole.ADMIN, <Sidebar />, '/app/packing')
    const current = screen.getByRole('link', { name: 'Đóng gói' })
    expect(current.getAttribute('aria-current')).toBe('page')

    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn sidebar' }))
    expect(screen.getByRole('button', { name: 'Mở rộng sidebar' })).toBeTruthy()
    const collapsed = screen.getByRole('link', { name: 'Đóng gói' })
    expect(collapsed.textContent).toBe('')
  })
})

describe('ngăn menu trên màn hẹp', () => {
  it('kéo rộng cửa sổ khi đang mở thì đóng hẳn, không để trang bị khoá', async () => {
    let wide = false
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return query.includes('min-width') ? wide : false
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      addListener: () => {},
      removeListener: () => {},
    }))
    function Opener() {
      const { setMobileNavOpen } = usePortal()
      return <button type="button" onClick={() => setMobileNavOpen(true)}>mở</button>
    }
    shell(UserRole.ADMIN, <><Opener /><Sidebar /></>)
    fireEvent.click(screen.getByText('mở'))
    expect(await screen.findByRole('dialog')).toBeTruthy()
    act(() => {
      wide = true
      for (const fn of listeners) fn()
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body.style.pointerEvents).not.toBe('none')
  })
})

describe('AccountMenu', () => {
  it('đăng xuất phải xác nhận; hộp xác nhận bấm được sau khi mở từ menu', async () => {
    shell(UserRole.ADMIN, <AccountMenu />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Tài khoản' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Đăng xuất/ }))
    const dialog = await screen.findByRole('dialog')
    expect(document.body.style.pointerEvents === 'none' ? dialog.style.pointerEvents : 'auto').toBe('auto')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Đăng xuất' }).at(-1) as HTMLElement)
    expect(await screen.findByText('trang đăng nhập')).toBeTruthy()
  })
})
