import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentType } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { clearDashboardCache } from '../lib/dashboard-cache'
import { DashboardPage } from '../pages/DashboardPage'
import { OrderGroupsPage } from '../pages/OrderGroupsPage'
import { PackingPage } from '../pages/PackingPage'
import { ShippingPage } from '../pages/ShippingPage'
import { WarehousePage } from '../pages/WarehousePage'
import { UserRole } from '../types/auth'

/**
 * AOFP-317 — smoke test: mỗi màn chính render được với phiên Admin, kể cả khi API lỗi
 * (fetch luôn hỏng mạng), không ném lỗi và không trắng màn hình.
 * shortcut: chưa giả lập dữ liệu thật từng API; muốn kiểm luồng có dữ liệu thì thêm MSW + fixture.
 */
const PAGES: [string, string, ComponentType][] = [
  ['PackingPage', '/app/packing', PackingPage],
  ['WarehousePage', '/app/warehouse', WarehousePage],
  ['ShippingPage', '/app/shipping', ShippingPage],
  ['OrderGroupsPage', '/app/order-groups', OrderGroupsPage],
  ['DashboardPage', '/app', DashboardPage],
]

beforeEach(() => {
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
  // jsdom không có matchMedia / ResizeObserver (giao diện sáng-tối, khung 3D cần).
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
})

afterEach(() => {
  cleanup()
  clearDashboardCache()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function renderPage(path: string, Page: ComponentType) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <Page />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('smoke: các màn chính render được', () => {
  it.each(PAGES)('%s', async (_name, path, Page) => {
    const errors: unknown[] = []
    const onError = (e: ErrorEvent): void => {
      errors.push(e.error)
    }
    window.addEventListener('error', onError)
    const { container } = renderPage(path, Page)
    // Chờ các request (đều lỗi) xử lý xong và màn hình vẽ lại trạng thái lỗi / rỗng.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    window.removeEventListener('error', onError)
    expect(errors).toEqual([])
    expect(container.textContent?.trim()).not.toBe('')
  })
})

it('xác nhận giao chuyển đúng vận đơn sang Đã giao mà không tải lại hàng đợi', async () => {
  const shipment = { id: 's1', shipmentCode: 'SHP-1', orderGroupId: 'g1', status: 'out_for_delivery', version: 1 }
  const people = { recipientName: 'Lan Anh', products: [{ name: 'Túi vải', variation: null, quantity: 3 }] }
  const listShipments = vi.fn(() => Response.json([{ ...shipment, ...people }]))
  vi.stubGlobal('fetch', vi.fn((input: string) => {
    const path = new URL(input, 'http://localhost').pathname
    if (path.endsWith('/shipments')) return Promise.resolve(listShipments())
    if (path.endsWith('/shipments/s1/deliver')) {
      return Promise.resolve(Response.json({ ...shipment, status: 'delivered', version: 2 }))
    }
    return Promise.resolve(Response.json([]))
  }))
  renderPage('/app/shipping', ShippingPage)
  fireEvent.mouseDown(await screen.findByRole('tab', { name: /Đang giao\s*1/ }), { button: 0 })
  fireEvent.click(await screen.findByRole('button', { name: /Giao thành công/ }))
  const dialog = screen.getByRole('dialog', { name: 'Xác nhận đã giao' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }))

  const result = await screen.findByRole('alertdialog', { name: 'Giao hàng thành công' })
  expect(result.textContent).toContain('SHP-1')
  fireEvent.click(within(result).getByText('Đóng', { selector: 'button' }))
  expect(screen.getByRole('tab', { name: /Đã giao/ }).getAttribute('aria-selected')).toBe('true')
  expect(listShipments).toHaveBeenCalledTimes(1)
  // Kết quả thao tác không trả người nhận / sản phẩm: dòng vẫn giữ tên đã có.
  expect(screen.getAllByText('Lan Anh').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Túi vải').length).toBeGreaterThan(0)
})

it('hiện hàng đợi đóng gói khi request tóm tắt còn chờ', async () => {
  const summary = vi.fn(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', vi.fn((input: string) => {
    const url = new URL(input, 'http://localhost')
    if (url.pathname.endsWith('/packing-plans/summary')) return summary()
    const group = { id: 'g1', groupCode: 'GRP-323', orderCount: 1, fulfillmentStatus: 'pending_approval' }
    if (url.pathname.endsWith('/order-groups') && !url.search) return Promise.resolve(Response.json([group]))
    return Promise.resolve(Response.json([]))
  }))
  renderPage('/app/packing', PackingPage)
  expect((await screen.findAllByText('GRP-323')).length).toBeGreaterThan(0)
  expect(summary).toHaveBeenCalledOnce()
})

it('23/12/2026 — trang Giao hàng hiện tên người nhận và tên sản phẩm ở hàng đợi và ô Giao tới', async () => {
  const group = { id: 'g1', groupCode: 'NG-SHIP-1', orderCount: 1, fulfillmentStatus: 'packed', recipientNames: ['Thuận Minh'],
    products: [{ name: 'Áo thun ulzzang', variation: 'Be / S', quantity: 1 }, { name: 'Quần jean', variation: null, quantity: 2 }] }
  const shipment = { id: 's1', shipmentCode: 'SHP-1', orderGroupId: 'g2', status: 'delivered', version: 1, recipientName: 'Lan Anh', recipientAddress: '12 Lê Lợi',
    products: [{ name: 'Túi vải', variation: null, quantity: 3 }] }
  vi.stubGlobal('fetch', vi.fn((input: string) => {
    const path = new URL(input, 'http://localhost').pathname
    if (path.endsWith('/shipments')) return Promise.resolve(Response.json([shipment]))
    if (path.endsWith('/order-groups')) return Promise.resolve(Response.json([group]))
    return Promise.resolve(Response.json([]))
  }))
  renderPage('/app/shipping', ShippingPage)
  expect((await screen.findAllByText('Thuận Minh')).length).toBeGreaterThan(0)
  expect(screen.getAllByText('Áo thun ulzzang').length).toBeGreaterThan(0)
  expect(screen.getByText('+1 món')).toBeTruthy()
  expect(screen.getByText('Quần jean')).toBeTruthy()
  fireEvent.mouseDown(await screen.findByRole('tab', { name: /Đã giao\s*1/ }), { button: 0 })
  expect((await screen.findAllByText('Lan Anh')).length).toBeGreaterThan(0)
  expect(screen.getAllByText('Túi vải').length).toBeGreaterThan(0)
})
