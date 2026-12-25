import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { AdminOrdersPage } from '../pages/AdminOrdersPage'
import { OrdersPage } from '../pages/OrdersPage'
import { PackingPage } from '../pages/PackingPage'
import { ReturnsPage } from '../pages/ReturnsPage'
import { ShippingPage } from '../pages/ShippingPage'
import { UserRole } from '../types/auth'

/** AOFP-762: bấm một dòng ở Tổng quan thì trang đích phải mở đúng bộ lọc, không rơi về danh sách chung. */
const shipment = (code: string, carrierBookingError: string | null) => ({
  id: code, shipmentCode: code, orderGroupId: `g-${code}`, status: 'awaiting_pickup', carrierName: 'GHN',
  carrierManaged: true, carrierBookingError, carrierParcels: [], version: 0,
})
let calls: URL[] = []

beforeEach(() => {
  calls = []
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  localStorage.setItem('optipack-locale', 'vi')
  vi.stubGlobal('fetch', vi.fn((input: string) => {
    const url = new URL(input, 'http://localhost')
    calls.push(url)
    const path = url.pathname.replace(/^\/api/, '')
    if (path === '/shipments') return Promise.resolve(Response.json({ items: [shipment('SHP-LOI', 'GHN_ERR: sai địa chỉ'), shipment('SHP-TOT', null)], total: 2, page: 1, limit: 100 }))
    if (path === '/orders') return Promise.resolve(Response.json({ orders: [], nextCursor: null }))
    if (path === '/returns') return Promise.resolve(Response.json({ items: [], total: 0, page: 1, limit: 100 }))
    if (path === '/order-groups') return Promise.resolve(Response.json({ orderGroups: [] }))
    return Promise.resolve(Response.json({}))
  }))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function Address() {
  return <output data-testid="address">{useLocation().search}</output>
}
const settle = () => act(async () => {
  await new Promise((done) => setTimeout(done, 60))
})
async function open(path: string, Page: ComponentType) {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <Page />
              <Address />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
  await settle()
}
const chosenTab = (): string => screen.getAllByRole('tab', { selected: true })[0]?.textContent ?? ''

it('Vận chuyển: ?tab= mở đúng tab, mã lạ thì về tab đầu', async () => {
  await open('/app/shipping?tab=delivery_failed', ShippingPage)
  expect(chosenTab()).toContain('Giao thất bại')
  cleanup()
  await open('/app/shipping?tab=la-lung', ShippingPage)
  expect(chosenTab()).toContain('Chờ tạo vận đơn')
})

it('Vận chuyển: ?issue=booking chỉ hiện vận đơn đặt hãng lỗi, bỏ lọc thì thấy đủ', async () => {
  await open('/app/shipping?tab=awaiting_pickup&issue=booking', ShippingPage)
  expect(screen.getByText('Đang lọc: Lỗi đặt vận đơn')).toBeTruthy()
  expect(screen.getAllByText('SHP-LOI').length).toBeGreaterThan(0)
  expect(screen.queryByText('SHP-TOT')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ lọc' }))
  await settle()
  expect(screen.getAllByText('SHP-TOT').length).toBeGreaterThan(0)
  expect(screen.getByTestId('address').textContent).toBe('')
  expect(chosenTab()).toContain('Chờ hãng lấy')
})

it('Đóng gói: ?tab= mở đúng tab và không bị tự nhảy sang tab khác', async () => {
  await open('/app/packing?tab=approved_for_packing', PackingPage)
  expect(chosenTab()).toContain('Đang đóng gói')
})

it.each([['Chủ cửa hàng', OrdersPage], ['Admin', AdminOrdersPage]] as [string, ComponentType][])('Đơn hàng (%s): lọc đơn chờ xác nhận hủy, bỏ được', async (_name, Page) => {
  await open('/app/orders?need_cancel_confirm=true', Page)
  const last = () => calls.filter((url) => url.pathname.endsWith('/orders')).at(-1)
  expect(last()?.searchParams.get('need_cancel_confirm')).toBe('true')
  expect(screen.getByText('Không có đơn nào chờ xác nhận hủy.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ lọc chờ xác nhận hủy' }))
  await settle()
  expect(last()?.searchParams.has('need_cancel_confirm')).toBe(false)
})

it.each(['requested', 'awaiting_receipt', 'received'])('Trả hàng: ?status=%s hỏi đúng trạng thái', async (status) => {
  await open(`/app/returns?status=${status}`, ReturnsPage)
  expect(calls.filter((url) => url.pathname.endsWith('/returns')).some((url) => url.searchParams.get('status') === status)).toBe(true)
})
