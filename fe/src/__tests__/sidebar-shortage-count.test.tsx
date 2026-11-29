// Số đếm nhóm thiếu hàng cạnh mục "Thiếu hàng" ở menu bên (GET /order-groups/shortage-count).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getShortageCount } from '../api/order-groups.api'
import { Sidebar } from '../components/layout/Sidebar'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { UserRole } from '../types/auth'

vi.mock('../api/order-groups.api', () => ({ getShortageCount: vi.fn() }))
const getCount = vi.mocked(getShortageCount)

beforeEach(() => {
  getCount.mockReset()
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function renderSidebar(role: UserRole = UserRole.ADMIN) {
  writeSession({ accessToken: 'a.b.c', refreshToken: 'r', role, mustChangePassword: false })
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/app']}>
        <AuthProvider>
          <PortalProvider>
            <Sidebar />
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
  await act(async () => {})
}

const shortageLink = () => screen.getByRole('link', { name: /^Thiếu hàng/ })

describe('số đếm cạnh mục Thiếu hàng', () => {
  it('hiện số; thu gọn menu vẫn thấy và đọc được', async () => {
    getCount.mockResolvedValue(12)
    await renderSidebar()
    expect(shortageLink().textContent).toBe('Thiếu hàng12')
    expect(shortageLink().getAttribute('aria-label')).toBe('Thiếu hàng, 12 nhóm cần xử lý')

    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn sidebar' }))
    expect(shortageLink().textContent).toBe('12')
    expect(shortageLink().getAttribute('aria-label')).toBe('Thiếu hàng, 12 nhóm cần xử lý')
  })

  it('trên 99 hiện 99+ nhưng vẫn đọc đúng số', async () => {
    getCount.mockResolvedValue(140)
    await renderSidebar()
    expect(shortageLink().textContent).toBe('Thiếu hàng99+')
    expect(shortageLink().getAttribute('aria-label')).toContain('140')
  })

  it.each([
    ['bằng 0', () => getCount.mockResolvedValue(0)],
    ['API lỗi', () => getCount.mockRejectedValue(new Error('403'))],
    ['dữ liệu lạ', () => getCount.mockResolvedValue(null)],
  ])('%s thì không hiện số', async (_, arrange) => {
    arrange()
    await renderSidebar()
    expect(shortageLink().textContent).toBe('Thiếu hàng')
    expect(shortageLink().getAttribute('aria-label')).toBeNull()
  })

  it('lấy lại mỗi phút; một lần lỗi không làm mất số đang có', async () => {
    vi.useFakeTimers()
    getCount.mockResolvedValue(3)
    await renderSidebar()
    expect(getCount).toHaveBeenCalledTimes(1)

    getCount.mockRejectedValueOnce(new Error('offline'))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(shortageLink().textContent).toBe('Thiếu hàng3')

    getCount.mockResolvedValue(5)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(shortageLink().textContent).toBe('Thiếu hàng5')
  })

  it('tài khoản không có trang Nhóm đơn thì không gọi API', async () => {
    await renderSidebar(UserRole.WAREHOUSE_STAFF)
    expect(screen.queryByRole('link', { name: /^Thiếu hàng/ })).toBeNull()
    expect(getCount).not.toHaveBeenCalled()
  })
})
