import { act, cleanup, render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { PackingPage } from '../pages/PackingPage'
import { UserRole } from '../types/auth'

// Hàng đợi Đóng gói tự tải lại khi máy chủ báo «nhóm vừa đổi» (VD kho vừa bấm Hoàn tất lấy hàng).
const server = vi.hoisted(() => ({ onGroup: null as null | ((id: string) => void), mainCalls: 0 }))

vi.mock('../lib/group-events', () => ({
  listenGroupEvents: (cb: (id: string) => void) => {
    server.onGroup = cb
    return () => {}
  },
}))
vi.mock('../api/order-groups.api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/order-groups.api')>()
  return {
    ...real,
    listOrderGroups: (params: Record<string, unknown> = {}) => {
      // Lượt tải hàng đợi chính: không lọc trạng thái, không lọc kẹt, không tìm.
      if (!params.fulfillment_status && !params.packing_blocked && !params.q) server.mainCalls += 1
      return Promise.resolve([])
    },
  }
})

beforeEach(() => {
  server.onGroup = null
  server.mainCalls = 0
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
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

it('nhận tin nhóm đổi → gom trong 1 giây rồi tải lại hàng đợi đúng 1 lần', async () => {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/app/packing']}>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <PackingPage />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
  await waitFor(() => expect(server.mainCalls).toBe(1))
  expect(server.onGroup).not.toBeNull()

  // Hai tin liền nhau (2 nhóm đổi) chỉ gây 1 lần tải lại.
  await act(async () => {
    server.onGroup?.('g1')
    server.onGroup?.('g2')
    await new Promise((r) => setTimeout(r, 300))
  })
  expect(server.mainCalls).toBe(1)

  await act(async () => {
    await new Promise((r) => setTimeout(r, 1000))
  })
  await waitFor(() => expect(server.mainCalls).toBe(2))
})
