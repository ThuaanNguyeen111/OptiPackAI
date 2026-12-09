// Số đếm nhóm thiếu hàng cạnh mục "Nhóm đơn" ở menu bên (GET /order-groups/shortage-count).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getIncidentCount, getShortageCount } from '../api/order-groups.api'
import { Sidebar } from '../components/layout/Sidebar'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { UserRole } from '../types/auth'

vi.mock('../api/order-groups.api', () => ({ getShortageCount: vi.fn(), getIncidentCount: vi.fn() }))
const getCount = vi.mocked(getShortageCount)
const getIncidents = vi.mocked(getIncidentCount)

beforeEach(() => {
  getCount.mockReset()
  getIncidents.mockReset()
  getIncidents.mockResolvedValue(0)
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

const shortageLink = () => screen.getByRole('link', { name: /^Nhóm đơn/ })

describe('số nhóm thiếu hàng cạnh mục Nhóm đơn', () => {
  it('hiện số; thu gọn menu vẫn thấy và đọc được', async () => {
    getCount.mockResolvedValue(12)
    await renderSidebar()
    expect(shortageLink().textContent).toBe('Nhóm đơn12')
    expect(shortageLink().getAttribute('aria-label')).toBe('Nhóm đơn, 12 nhóm thiếu hàng')

    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn sidebar' }))
    expect(shortageLink().textContent).toBe('12')
    expect(shortageLink().getAttribute('aria-label')).toBe('Nhóm đơn, 12 nhóm thiếu hàng')
  })

  it('mục Sự cố có số riêng, không lẫn với Nhóm đơn', async () => {
    getCount.mockResolvedValue(6)
    getIncidents.mockResolvedValue(3)
    await renderSidebar()
    const incidents = screen.getByRole('link', { name: /^Sự cố/ })
    expect(incidents.textContent).toBe('Sự cố3')
    expect(incidents.getAttribute('aria-label')).toBe('Sự cố, 3 sự cố chờ xử lý')
    expect(shortageLink().textContent).toBe('Nhóm đơn6')
  })

  it('trên 99 hiện 99+ nhưng vẫn đọc đúng số', async () => {
    getCount.mockResolvedValue(140)
    await renderSidebar()
    expect(shortageLink().textContent).toBe('Nhóm đơn99+')
    expect(shortageLink().getAttribute('aria-label')).toContain('140')
  })

  it.each([
    ['bằng 0', () => getCount.mockResolvedValue(0)],
    ['API lỗi', () => getCount.mockRejectedValue(new Error('403'))],
    ['dữ liệu lạ', () => getCount.mockResolvedValue(null)],
  ])('%s thì không hiện số', async (_, arrange) => {
    arrange()
    await renderSidebar()
    expect(shortageLink().textContent).toBe('Nhóm đơn')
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
    expect(shortageLink().textContent).toBe('Nhóm đơn3')

    getCount.mockResolvedValue(5)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(shortageLink().textContent).toBe('Nhóm đơn5')
  })

  it('tài khoản không có trang Nhóm đơn thì không gọi API', async () => {
    await renderSidebar(UserRole.WAREHOUSE_STAFF)
    expect(screen.queryByRole('link', { name: /^Nhóm đơn/ })).toBeNull()
    expect(getCount).not.toHaveBeenCalled()
  })
})
