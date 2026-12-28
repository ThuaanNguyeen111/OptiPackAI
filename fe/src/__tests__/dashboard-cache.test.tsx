import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Button } from '../components/ui/Button'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { useAuth } from '../context/use-auth'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { cacheKey, clearDashboardCache, openCache, readCache } from '../lib/dashboard-cache'
import { DashboardPage } from '../pages/DashboardPage'
import { ReportPage } from '../pages/ReportPage'
import { UserRole } from '../types/auth'

const token = (sub: string): string => `x.${btoa(JSON.stringify({ sub }))}.x`
const signIn = (sub = 'an', role: UserRole = UserRole.ADMIN): void => writeSession({ accessToken: token(sub), refreshToken: 'r', role, mustChangePassword: false })
const range = (from: string, to: string, platform = '') => ({ from, to, platform })

describe('bộ nhớ tạm của Tổng quan và Báo cáo', () => {
  beforeEach(() => signIn())
  afterEach(() => {
    clearDashboardCache()
    localStorage.clear()
  })
  const week = range('2026-12-21T17:00:00.000Z', '2026-12-28T07:05:00.000Z')
  const keep = (query = week, data: unknown = 'số'): void => openCache(cacheKey('money', query))(data)

  it('mở lại ở phút khác vẫn trúng; khác ngày, khác sàn, khác lệnh, trọn ngày thì không', () => {
    keep()
    expect(readCache(cacheKey('money', { ...week, to: '2026-12-28T09:41:00.000Z' }))).toBe('số')
    expect(readCache(cacheKey('money', { ...week, from: '2026-12-20T17:00:00.000Z' }))).toBeUndefined()
    expect(readCache(cacheKey('money', { ...week, platform: 'tiki' }))).toBeUndefined()
    expect(readCache(cacheKey('summary', week))).toBeUndefined()
    expect(readCache(cacheKey('money', { ...week, to: '2026-12-28T17:00:00.000Z' }))).toBeUndefined()
  })

  it('giữ 20 khoảng ngày, bỏ cái cũ nhất', () => {
    const day = (n: number) => range(new Date(Date.UTC(2026, 0, n)).toISOString(), new Date(Date.UTC(2026, 0, n + 1)).toISOString())
    for (let n = 1; n <= 21; n += 1) keep(day(n), n)
    expect([1, 2, 21].map((n) => readCache(cacheKey('money', day(n))))).toEqual([undefined, 2, 21])
  })

  it('đổi tài khoản hoặc đổi vai trò thì không còn số cũ, quay lại cũng không', () => {
    for (const change of [() => signIn('binh'), () => signIn('an', UserRole.STORE_OWNER)]) {
      signIn()
      keep()
      change()
      expect(readCache(cacheKey('money', week))).toBeUndefined()
      signIn()
      expect(readCache(cacheKey('money', week))).toBeUndefined()
    }
  })

  it('kết quả về sau khi đã đăng xuất hoặc đổi người thì không được ghi', () => {
    const late = openCache(cacheKey('money', week))
    clearDashboardCache()
    late('tiền của người trước')
    expect(readCache(cacheKey('money', week))).toBeUndefined()
    const other = openCache(cacheKey('money', week))
    signIn('binh')
    other('tiền của người trước')
    expect(readCache(cacheKey('money', week))).toBeUndefined()
  })
})

const row = (n: number) => ({ platform: 'aurelle', ordersCounted: n, receivedVnd: n * 1000, ordersReceived: n, ordersDelivered: 0, ordersCanceled: 0, unitsSold: n, revenueNetVnd: 0 })
const bucket = (n: number) => ({ ordersReceived: n, ordersCounted: n, ordersDelivered: 0, ordersCanceled: 0, receivedVnd: n * 1000, unitsSold: n, progress: {}, whereNow: {}, receivedAgo: {}, byPlatform: [row(n)] })

let units: number
let status: number
/** Lệnh đang được giữ lại chưa trả lời. */
let held: ((path: string) => boolean) | null
let release: (() => void)[]
let asked: string[]

function answer(url: URL): Response {
  const path = url.pathname.replace(/^.*(?=\/dashboard\/)/, '')
  const days = { from: '', to: '', previousFrom: '2026-01-01T00:00:00.000Z', previousTo: '2026-01-08T00:00:00.000Z', platform: null, generatedAt: new Date(new Date().setHours(new Date().getHours(), 5, 0, 0)).toISOString() }
  if (status !== 200 && path.startsWith('/dashboard')) return Response.json({ message: 'Không được' }, { status })
  if (path === '/dashboard/bounds') return Response.json({ firstOrderDay: '2026-01-05' })
  if (path === '/dashboard/orders-by-day') return Response.json({ range: days, days: [], total: bucket(units), previous: bucket(2), topProducts: [], returns: { closed: 0, rate: null, byType: [] } })
  if (path === '/dashboard/operations') return Response.json({ operations: { completion: null, materials: [], staff: [], pickMinutes: null, packMinutes: null, packing: { parcels: 9, groups: 8, orders: 8, scanRate: null, sealPhotoRate: null, plans: 8, followed: 7, adjusted: 1, rejected: 0, suggestions: [] }, issues: { damaged: 0, missing: 0, wrongItem: 0 }, trend: [], byCategory: [] } })
  if (path === '/dashboard/summary') return Response.json({ summary: { range: days } })
  return Response.json({})
}

function respond(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input), 'http://localhost')
  asked.push(url.pathname)
  if (!held?.(url.pathname)) return Promise.resolve(answer(url))
  return new Promise((done) => release.push(() => done(answer(url))))
}

function Doors() {
  const go = useNavigate()
  const { logout } = useAuth()
  return (
    <>
      <Button onClick={() => go('/khac')}>Rời trang</Button>
      <Button onClick={() => go('/app')}>Về Tổng quan</Button>
      <Button onClick={() => go('/app/analytics')}>Sang Báo cáo</Button>
      <Button onClick={() => void logout()}>Đăng xuất</Button>
    </>
  )
}
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 30)) })
const press = (name: string): void => { fireEvent.click(screen.getByRole('button', { name })) }
const sold = (): string => document.querySelector('.ov-sales .ov-sale:last-child strong')?.textContent ?? 'chưa có số'
const updated = (): string => document.querySelector('.ov-updated')?.textContent ?? ''

async function open() {
  render(
    <ThemeProvider><MemoryRouter initialEntries={['/app']}><AuthProvider><PortalProvider><ToastProvider>
      <Routes>
        <Route path="/app" element={<DashboardPage />} />
        <Route path="/app/analytics" element={<ReportPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Doors />
    </ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  await settle()
}

describe('mở lại trang', () => {
  beforeEach(() => {
    units = 5
    status = 200
    held = null
    release = []
    asked = []
    signIn()
    localStorage.setItem('optipack-locale', 'vi')
    vi.stubGlobal('fetch', vi.fn(respond))
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }))
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
  })
  afterEach(() => {
    cleanup()
    clearDashboardCache()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('có số ngay ở lần vẽ đầu, số mới về thì thay tại chỗ', async () => {
    await open()
    expect(sold()).toBe('5')
    press('Rời trang')
    held = (path) => path.includes('/dashboard/')
    units = 7
    press('Về Tổng quan')
    expect(sold()).toBe('5')
    expect(updated()).toMatch(/^Cập nhật \d{2}:05/)
    expect(updated()).toContain('Đang tải số mới')
    release.forEach((done) => done())
    await settle()
    expect(sold()).toBe('7')
    expect(updated()).not.toContain('Đang tải số mới')
  })

  it('xem Tổng quan rồi sang Báo cáo thì có số liền', async () => {
    await open()
    held = (path) => path.includes('/dashboard/')
    press('Sang Báo cáo')
    expect(document.querySelector('.rp-body')).toBeTruthy()
  })

  it('rời trang khi chưa tải xong thì kết quả vẫn được nhớ', async () => {
    held = (path) => path.endsWith('/orders-by-day')
    await open()
    expect(sold()).toBe('chưa có số')
    press('Rời trang')
    release.forEach((done) => done())
    await settle()
    press('Về Tổng quan')
    expect(sold()).toBe('5')
  })

  it('đổi sang khoảng chưa có số thì chờ, không để số cũ dưới tên khoảng mới', async () => {
    await open()
    held = (path) => path.includes('/dashboard/')
    units = 90
    asked = []
    fireEvent.click(screen.getByRole('radio', { name: '30 ngày' }))
    expect(sold()).toBe('chưa có số')
    expect(asked.filter((path) => path.endsWith('/orders-by-day'))).toHaveLength(1)
    release.forEach((done) => done())
    await settle()
    expect(sold()).toBe('90')
    fireEvent.click(screen.getByRole('radio', { name: '7 ngày' }))
    expect(sold()).toBe('5')
  })

  it('tải ngầm lỗi thì giữ số cũ, nói rõ giờ, bấm Thử lại thì hết', async () => {
    await open()
    press('Rời trang')
    status = 500
    press('Về Tổng quan')
    await settle()
    expect(sold()).toBe('5')
    expect(updated()).toMatch(/^Chưa cập nhật được, đang hiện số lúc \d{2}:05/)
    status = 200
    units = 8
    press('Thử lại')
    await settle()
    expect(sold()).toBe('8')
    expect(updated()).toMatch(/^Cập nhật/)
  })

  it('máy chủ trả 403 thì bỏ số cũ', async () => {
    await open()
    press('Rời trang')
    status = 403
    press('Về Tổng quan')
    await settle()
    expect(sold()).toBe('chưa có số')
    expect(updated()).toBe('')
    expect(screen.getByText('Chưa tải được doanh thu và số món')).toBeTruthy()
  })

  it('đăng xuất thì bộ nhớ trống', async () => {
    await open()
    press('Rời trang')
    await act(async () => press('Đăng xuất'))
    await settle()
    signIn()
    held = (path) => path.includes('/dashboard/')
    press('Về Tổng quan')
    expect(sold()).toBe('chưa có số')
  })

  it('mỗi khối chỉ chờ lệnh của nó', async () => {
    held = (path) => path.endsWith('/summary')
    await open()
    expect(sold()).toBe('5')
    expect(screen.getByRole('heading', { name: /^10 sản phẩm/ })).toBeTruthy()
    expect(screen.getByText('Kho và vật tư')).toBeTruthy()
  })
})
