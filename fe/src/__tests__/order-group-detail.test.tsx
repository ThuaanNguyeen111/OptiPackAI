import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { OrderGroupsPage } from '../pages/OrderGroupsPage'
import { UserRole } from '../types/auth'
import type { OrderGroup } from '../types/order-groups'

const DEADLINE = '2026-12-26T03:44:00.000Z'
let current: OrderGroup

vi.mock('../api/order-groups.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/order-groups.api')>()),
  listOrderGroups: () => Promise.resolve([current]),
  getOrderGroupById: () => Promise.resolve(current),
}))
vi.mock('../hooks/useShortageCount', () => ({ useShortageCount: () => 0 }))

const order = (id: string, platform: string, recipientName: string) => ({
  id, platform, platformOrderId: id, status: 'pending', recipientName, recipientPhone: '0377111124', recipientCity: 'HCM',
  items: [{ sku: 'AO-1', name: 'Áo thun', variation: null, quantity: 1, status: 'pending' }],
})

function group(over: object = {}): OrderGroup {
  return {
    id: 'aaaaaaaaaaaaaaaaaaaa0001', groupCode: 'NG-261226-5E6166CA25', platform: 'aurelle', shopId: 'shop', version: 1,
    fulfillmentStatus: 'picking', orderPriority: 'normal', isOverdue: false, stockShortage: false, stockShortageItems: [],
    packagingDeadline: null, updatedAt: null, orderCount: 2, activeOrderCount: 2, canceledOrderCount: 0,
    assignedStaffId: 'u1', assignedStaffName: 'Viet_Staff', assignedPackerId: null, assignedPackerName: null,
    recipientNames: ['Thuận Minh', 'Thuận Anh'], recipientNamesDiffer: true, hasMaskedRecipientName: false,
    consolidation: { platforms: ['aurelle', 'chophien'], sharedPhone: '0377111124', sharedAddress: '47/24 Nguyễn Văn Đậu', sharedCity: 'HCM', sameName: false },
    orders: [order('KA-1', 'aurelle', 'Thuận Minh'), order('KA-2', 'chophien', 'Thuận Anh')],
    ...over,
  } as unknown as OrderGroup
}

async function open(over: object = {}): Promise<HTMLElement> {
  current = group(over)
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/app/order-groups']}>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <OrderGroupsPage />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
  await screen.findByText('KA-1')
  return document.querySelector('.nt-detail') as HTMLElement
}

beforeEach(() => {
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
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

const step = (box: HTMLElement, name: string) =>
  [...box.querySelectorAll<HTMLElement>('.nt-steps > li')].find((item) => item.textContent?.startsWith(name)) as HTMLElement

describe('Khung chi tiết Nhóm đơn', () => {
  it('người đóng gói trống ghi Chưa phân công, không ghi Chưa giao', async () => {
    const box = await open()
    expect(step(box, 'Lấy hàng').textContent).toContain('Viet_Staff')
    expect(step(box, 'Lấy hàng').getAttribute('aria-current')).toBe('step')
    expect(step(box, 'Đóng gói').textContent).toContain('Chưa phân công')
    expect(box.textContent).not.toContain('Chưa giao')
  })

  it('giờ hiện ra là hạn đóng gói thì cảnh báo ghi Đã quá hạn đóng gói', async () => {
    const box = await open({ isOverdue: true, orderPriority: 'express', packagingDeadline: DEADLINE })
    expect(await screen.findByText('Đã quá hạn đóng gói')).toBeTruthy()
    expect(box.textContent).not.toContain('Đã quá hạn giao')
  })

  it('nhóm gộp: Vì sao gộp nằm ngay dưới các đơn, khung tách đang đóng', async () => {
    const box = await open()
    const reason = screen.getByRole('heading', { name: /^Vì sao gộp/ })
    const last = screen.getByText('KA-2')
    expect(last.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(box.querySelector('.nt-orders')?.closest('section')?.nextElementSibling?.contains(reason)).toBe(true)
    expect(screen.queryByLabelText('Lý do tách')).toBeNull()
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Tách đơn này' })).toHaveLength(2))
  })
})
