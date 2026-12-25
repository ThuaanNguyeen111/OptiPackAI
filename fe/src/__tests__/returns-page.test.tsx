import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { ReturnsPage } from '../pages/ReturnsPage'
import { UserRole } from '../types/auth'

const fee = (amountVnd: number) => ({ amountVnd, source: 'carrier', note: null, edits: [] })
const slip = (over: Record<string, unknown>) => ({
  id: 'r1', rmaCode: 'RMA-1', orderGroupId: 'g1', orderGroupCode: 'NG-1', status: 'closed', tab: 'done', type: 'return_refund', platform: 'aurelle',
  items: [{ sellerSku: 'AO-1', name: 'Áo thun', quantity: 1, reasonCode: 'damaged', reasonLabel: 'Hỏng' }],
  refundAmount: 100000, refundState: 'refunded', version: 0, createdAt: '2026-12-20T03:00:00Z', closedAt: '2026-12-21T03:00:00Z',
  ...over,
})
const counts = { all: 7, byTab: { need_action: 2, warehouse: 1, done: 4 }, byStatus: { requested: 2, awaiting_receipt: 1, received: 0, closed: 4, rejected: 0, canceled: 0 } }

function renderPage(role: UserRole, items: unknown[], totals?: unknown) {
  writeSession({ accessToken: 't', refreshToken: 'r', role, mustChangePassword: false })
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const path = String(url)
    calls.push(path)
    const body = /\/returns\/r\d/.test(path)
      ? { ...(items.find((row) => path.includes((row as { id: string }).id)) as object), timeline: [{ step: 'created', at: '2026-12-20T03:00:00Z', byName: 'Lan' }, { step: 'inspected', at: null, byName: null }], orderCodes: ['KA-1'] }
      : path.includes('/returns?') ? { items, total: items.length, page: 1, limit: 20, counts, totals } : {}
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  }))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  render(
    <ThemeProvider><MemoryRouter><AuthProvider><PortalProvider><ToastProvider><ReturnsPage /></ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  return calls
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const tabText = (name: RegExp) => screen.getByRole('tab', { name }).textContent

describe('Trang Trả hàng', () => {
  it('số trên tab lấy từ counts của máy chủ, không đếm phiếu đang hiện', async () => {
    renderPage(UserRole.ADMIN, [slip({})])
    await screen.findByRole('button', { name: 'Áo thun' })
    expect(tabText(/^Tất cả/)).toBe('Tất cả7')
    expect(tabText(/^Cần xử lý/)).toBe('Cần xử lý2')
    expect(tabText(/^Kho đang xử lý/)).toBe('Kho đang xử lý1')
    expect(tabText(/^Đã xong/)).toBe('Đã xong4')
  })

  it.each([UserRole.WAREHOUSE_STAFF, UserRole.SHIPPING_COORDINATOR])('vai trò %s: không có cột, ô, tab nào về tiền lỗ', async (role) => {
    const calls = renderPage(role, [slip({})])
    await screen.findByRole('button', { name: 'Áo thun' })
    expect(screen.queryByText(/Tổng lỗ/)).toBeNull()
    expect(screen.queryByRole('tab', { name: /Kiện mất/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sắp xếp' })).toBeNull()
    expect(calls.some((url) => url.includes('loss_'))).toBe(false)
  })

  it('Chưa tính không hiện thành 0, và dòng tổng lấy số của máy chủ', async () => {
    const cost = { status: 'pending', outbound: null, returnShipping: null, exchangeShipping: null, packaging: null, exchangePackaging: null, totalVnd: null, estimated: false }
    renderPage(UserRole.STORE_OWNER, [slip({ status: 'requested', tab: 'need_action', refundState: 'expected', cost })], { lossVnd: 48000, countedCount: 3, notCountedCount: 1, notApplicableCount: 0, refundedVnd: 100000 })
    const row = (await screen.findByRole('button', { name: 'Áo thun' })).closest('tr') as HTMLElement
    expect(within(row).getByText('Chưa tính')).toBeTruthy()
    expect(within(row).queryByText('0')).toBeNull()
    expect(screen.getByText('Tổng lỗ của 3 phiếu').parentElement?.textContent).toContain('48.000')
  })

  it('mở phiếu: có dòng thời gian, giờ không có thì ghi "Không ghi giờ"; Esc đóng và trả về đúng dòng', async () => {
    renderPage(UserRole.ADMIN, [slip({}), slip({ id: 'r2', rmaCode: 'RMA-2', items: [{ sellerSku: 'QUAN-1', name: 'Quần tây', quantity: 1, reasonCode: 'damaged', reasonLabel: 'Hỏng' }], cost: { status: 'ready', outbound: fee(16000), returnShipping: fee(16000), exchangeShipping: null, packaging: null, exchangePackaging: null, totalVnd: 32000, estimated: false } })])
    fireEvent.click(await screen.findByRole('button', { name: 'Áo thun' }))
    const drawer = await screen.findByRole('dialog', { name: 'Áo thun' })
    expect(await within(drawer).findByText('Không ghi giờ')).toBeTruthy()
    expect(within(drawer).getByText('10:00 20/12/2026, Lan')).toBeTruthy()
    fireEvent.keyDown(within(drawer).getByRole('button', { name: 'Phiếu sau' }), { key: 'ArrowRight' })
    const next = await screen.findByRole('dialog', { name: 'Quần tây' })
    fireEvent.keyDown(next, { key: 'Escape' })
    await waitFor(() => expect(document.activeElement?.getAttribute('data-slip')).toBe('r2'))
  })
})
