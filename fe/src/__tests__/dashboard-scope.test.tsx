import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrdersDay } from '../api/dashboard.api'
import type { Operations } from '../api/operations.api'
import { ThemeProvider } from '../hooks/theme-provider'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { groupDays, plotStep } from '../lib/dashboard-group'
import { resolveDateRange, vnToday } from '../lib/dashboard-range'
import { materialTotals, perWorkDay, staffName, timeStages } from '../lib/operations'
import { writeSession } from '../lib/auth-storage'
import { clearDashboardCache } from '../lib/dashboard-cache'
import { DashboardPage } from '../pages/DashboardPage'
import { UserRole } from '../types/auth'

const row = (platform: string, ordersCounted: number, receivedVnd: number) => ({ platform, ordersCounted, receivedVnd, ordersReceived: ordersCounted, ordersDelivered: 0, ordersCanceled: 0, deliveredVnd: 0, unitsSold: ordersCounted })
const bucket = (n: number) => ({
  ordersReceived: n, ordersCounted: n, ordersDelivered: 0, ordersPacked: 0, ordersShipped: 0, ordersCanceled: 0, receivedVnd: n * 1000, deliveredVnd: 0, unitsSold: n,
  progress: { received: n, packed: 0, shipped: 0, delivered: 0 }, whereNow: {}, receivedAgo: {}, byPlatform: [row('aurelle', n, n * 1000)],
})
const day = (date: string, n: number): OrdersDay => ({ date, ...bucket(n) }) as unknown as OrdersDay

const OPERATIONS: Operations = {
  completion: { orders: 4, placedToPacked: 480, packedToShipped: 222, shippedToDelivered: 984 },
  materials: [
    { code: 'CTN-103', name: 'Thùng 30', kind: 'box', used: 5, fresh: 3, reused: 2, costVnd: 15_000, savedVnd: 6_000 },
    { code: 'ZIP-25X35', name: 'Túi zip 25 × 35', kind: 'bag', used: 9, fresh: 9, reused: 0, costVnd: null, savedVnd: 0 },
  ],
  staff: [
    { id: 'u1', name: 'Thanh Trúc', units: 20, pickGroups: 4, pickMinutes: 8, pickDays: 2, parcels: 6, packGroups: 5, packMinutes: 5, packDays: 1 },
    { id: 'u2', name: null, units: 10, pickGroups: 2, pickMinutes: 6, pickDays: 1, parcels: 0, packGroups: 0, packMinutes: null, packDays: 0 },
    { id: '', name: null, units: 90, pickGroups: 9, pickMinutes: null, pickDays: 0, parcels: 3, packGroups: 3, packMinutes: null, packDays: 0 },
  ],
  pickMinutes: 7, packMinutes: 5,
  packing: { parcels: 9, groups: 8, orders: 8, scanRate: null, sealPhotoRate: null, plans: 8, followed: 7, adjusted: 1, rejected: 0, suggestions: [] },
  issues: { damaged: 1, missing: 0, wrongItem: 0 }, trend: [],
}

let calls: URL[]
let boundsFail: boolean
let firstOrderDay: string | null

function respond(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input), 'http://localhost')
  calls.push(url)
  const path = url.pathname.replace(/^.*(?=\/dashboard\/)/, '')
  const range = { from: '', to: '', previousFrom: '2026-01-01T00:00:00.000Z', previousTo: '2026-01-08T00:00:00.000Z', platform: null, generatedAt: '2026-12-25T05:00:00.000Z' }
  if (path === '/dashboard/bounds') return Promise.resolve(boundsFail ? Response.json({ message: 'Máy chủ đang bận' }, { status: 500 }) : Response.json({ firstOrderDay }))
  if (path === '/dashboard/operations') return Promise.resolve(Response.json({ operations: OPERATIONS }))
  if (path === '/dashboard/orders-by-day') return Promise.resolve(Response.json({ range, days: [], total: bucket(5), previous: bucket(2), topProducts: [], returns: { closed: 0, rate: null, byType: [] } }))
  if (path === '/dashboard/summary') return Promise.resolve(Response.json({ summary: {
    range, actionQueue: {}, sales: { current: { ordersReceived: 5, ordersDelivered: 4, ordersCanceled: 0 }, previous: { ordersReceived: 2, ordersDelivered: 1 }, change: {}, byPlatform: [], daily: [] },
    delivery: { shipmentsCreated: 4, shipmentsDelivered: 4, firstAttemptSuccessRate: 1, avgDeliveryHours: 16, returnedToWarehouse: 0 },
    costs: { shippingCostVnd: 80_000, packagingCostVnd: 15_000, ordersShipped: 4, ordersPacked: 5 },
    returns: { customerRequests: 0, byType: [], returnRate: null }, express: { total: 0, onTime: 0, late: 0, pending: 0, onTimeRate: null },
    warehouse: { shortageSkus: [], shortageSkuCount: 0, outOfStockSkus: [], outOfStockSkuCount: 0, materialsBelowReorder: [] },
  } }))
  return Promise.resolve(Response.json({ message: 'không dùng tới' }, { status: 500 }))
}

function Address() {
  return <output data-testid="address">{useLocation().search}</output>
}

async function open(path = '/app') {
  render(
    <ThemeProvider><MemoryRouter initialEntries={[path]}><AuthProvider><PortalProvider><ToastProvider>
      <DashboardPage /><Address />
    </ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  await act(async () => { await new Promise((done) => setTimeout(done, 30)) })
}
const last = (path: string): URL | undefined => calls.filter((url) => url.pathname.endsWith(path)).at(-1)
const address = (): string => screen.getByTestId('address').textContent ?? ''

beforeEach(() => {
  calls = []
  boundsFail = false
  firstOrderDay = '2026-01-05'
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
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

describe('gộp cột biểu đồ', () => {
  it('60 ngày vẽ từng ngày, dài hơn thì gộp tuần rồi gộp tháng', () => {
    expect([60, 61, 182, 183].map(plotStep)).toEqual(['day', 'week', 'week', 'month'])
  })
  it('tuần bắt đầu từ thứ Hai, cộng đủ số chung và số của từng sàn', () => {
    const days = [day('2026-12-20', 1), day('2026-12-21', 2), day('2026-12-27', 3)]
    const weeks = groupDays(days, 'week')
    expect(weeks.map((w) => [w.date, w.until, w.ordersReceived])).toEqual([['2026-12-20', '2026-12-20', 1], ['2026-12-21', '2026-12-27', 5]])
    expect(weeks[1]?.byPlatform).toEqual([expect.objectContaining({ platform: 'aurelle', ordersCounted: 5, receivedVnd: 5000 })])
    expect(groupDays(days, 'month').map((m) => m.ordersReceived)).toEqual([6])
  })
})

describe('số vận hành', () => {
  it('đổi phút ra giờ, ba chặng cộng lại đúng tổng', () => {
    expect(timeStages(OPERATIONS.completion)).toEqual({ total: 28.1, stages: [{ key: 'placedToPacked', hours: 8 }, { key: 'packedToShipped', hours: 3.7 }, { key: 'shippedToDelivered', hours: 16.4 }] })
    expect(timeStages(null)).toBeNull()
  })
  it('loại chưa ghi giá không làm hỏng tổng tiền', () => {
    expect(materialTotals(OPERATIONS.materials)).toEqual({ used: 14, fresh: 12, reused: 2, costVnd: 15_000, savedVnd: 6_000 })
  })
  it('phần không rõ người không làm tăng trung bình mỗi ngày', () => {
    expect(perWorkDay(OPERATIONS.staff)).toEqual({ units: 10, parcels: 6 })
    expect(OPERATIONS.staff.map((s) => staffName(s, true))).toEqual(['Thanh Trúc', 'Tài khoản đã xóa', 'Không rõ người'])
  })
})

describe('chọn ngày và sàn', () => {
  it('"Tất cả" tính từ đơn đầu tiên; chưa có đơn nào thì xem hôm nay', () => {
    const now = new Date('2026-12-26T04:26:00.000Z')
    expect(resolveDateRange('all', '', '', now, '2026-09-01')).toMatchObject({ firstDay: '2026-09-01', lastDay: '2026-12-26' })
    expect(resolveDateRange('all', '', '', now, null)?.firstDay).toBe('2026-12-26')
  })
  it('bấm Tất cả: gọi từ ngày đơn đầu tiên và không so với khoảng nào', async () => {
    await open()
    expect(screen.getAllByText(/so với/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('radio', { name: 'Tất cả' }))
    await act(async () => { await new Promise((done) => setTimeout(done, 30)) })
    expect(address()).toBe('?range=all')
    expect(last('/dashboard/summary')?.searchParams.get('from')).toBe('2026-01-04T17:00:00.000Z')
    expect(document.querySelector('main, body')?.textContent).not.toMatch(/so với|tăng \d|giảm \d/i)
  })
  it('chưa biết ngày đơn đầu tiên thì báo và cho thử lại, không tải nhầm khoảng', async () => {
    boundsFail = true
    await open('/app?range=all')
    expect(screen.getByText('Chưa biết ngày của đơn đầu tiên')).toBeTruthy()
    expect(last('/dashboard/summary')).toBeUndefined()
    boundsFail = false
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await act(async () => { await new Promise((done) => setTimeout(done, 30)) })
    expect(last('/dashboard/summary')?.searchParams.get('from')).toBe('2026-01-04T17:00:00.000Z')
  })
  it('chọn sàn bằng phím mũi tên, mọi khối đều gọi theo sàn đó', async () => {
    await open('/app?platform=lazada')
    const group = screen.getByRole('radiogroup', { name: /sàn/i })
    expect(within(group).getByRole('radio', { checked: true }).textContent).toContain('Lazada')
    for (const path of ['summary', 'orders-by-day', 'operations']) expect(last(`/dashboard/${path}`)?.searchParams.get('platform')).toBe('lazada')
    fireEvent.keyDown(within(group).getByRole('radio', { checked: true }), { key: 'ArrowRight' })
    await act(async () => { await new Promise((done) => setTimeout(done, 30)) })
    expect(address()).toBe('?platform=tiki')
  })
  it('hôm nay luôn là ngày Việt Nam', () => {
    expect(vnToday(new Date('2026-12-25T17:00:00.000Z'))).toBe('2026-12-26')
  })
})

describe('khối vận hành trên trang', () => {
  it('chi phí xử lý ghi phạm vi, thời gian ghi giờ, nhân viên không rõ người vẫn hiện', async () => {
    await open()
    const cost = screen.getByRole('heading', { name: /^Tổng chi phí xử lý đơn/ }).closest('section') as HTMLElement
    expect(cost.textContent).toMatch(/Cả 4 sàn.*95\.000/)
    expect(document.body.textContent).toContain('28,1')
    expect(screen.getByText('Không rõ người')).toBeTruthy()
  })
})
