import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Operations } from '../api/operations.api'
import { filenameOf } from '../api/report.api'
import { ThemeProvider } from '../hooks/theme-provider'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { writeSession } from '../lib/auth-storage'
import { clearDashboardCache } from '../lib/dashboard-cache'
import { DashboardPage } from '../pages/DashboardPage'
import { ReportPage } from '../pages/ReportPage'
import { UserRole } from '../types/auth'

const row = (platform: string, ordersCounted: number, receivedVnd: number) => ({ platform, ordersCounted, receivedVnd, ordersReceived: ordersCounted, ordersDelivered: 0, ordersCanceled: 0, deliveredVnd: 0, unitsSold: ordersCounted })
const bucket = (n: number) => ({
  ordersReceived: n, ordersCounted: n, ordersDelivered: 0, ordersPacked: 0, ordersShipped: 0, ordersCanceled: 0, receivedVnd: n * 1000, deliveredVnd: 0, unitsSold: n,
  progress: { received: n, packed: 0, shipped: 0, delivered: 0 }, whereNow: {}, receivedAgo: {}, byPlatform: [row('aurelle', n, n * 1000)],
})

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
  issues: { damaged: 1, missing: 0, wrongItem: 0 },
  trend: [{ date: '2026-12-21', costVnd: 9_000, orders: 3, parcels: 5, units: 9 }, { date: '2026-12-22', costVnd: 6_000, orders: 2, parcels: 4, units: 7 }],
  shipping: {
    byCarrier: [
      { code: 'GHN', name: 'GHN', shipments: 3, feeVnd: 45_000, delivered: 3, firstAttempts: 3, avgDeliveryHours: 20 },
      { code: 'AHAMOVE', name: 'Ahamove', shipments: 1, feeVnd: 35_000, delivered: 1, firstAttempts: 1, avgDeliveryHours: 2 },
    ],
    trend: [{ date: '2026-12-21', shipments: 2, orders: 3, feeVnd: 50_000, delivered: 1 }, { date: '2026-12-22', shipments: 2, orders: 3, feeVnd: 30_000, delivered: 3 }],
  },
}
const PREVIOUS = '2026-01-01T00:00:00.000Z'
/** Khoảng trước: bao bì mỗi đơn 2.000 ₫, phí mỗi vận đơn 15.000 ₫, 3 kiện quay về kho. */
const OLD_OPERATIONS: Operations = {
  ...OPERATIONS,
  materials: [{ ...OPERATIONS.materials[0]!, costVnd: 8_000 }, { code: 'BANG', name: 'Băng keo', kind: 'cushioning', used: 4, fresh: 4, reused: 0, costVnd: 2_000, savedVnd: 0 }],
  shipping: { trend: [], byCarrier: [{ code: 'GHN', name: 'GHN', shipments: 4, feeVnd: 60_000, delivered: 4, firstAttempts: 3, avgDeliveryHours: 22 }] },
}

let calls: URL[]
let operations: Operations
let ordersShipped: number
let exported: () => Response
let saved: string[]

function respond(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input), 'http://localhost')
  calls.push(url)
  const path = url.pathname.replace(/^.*(?=\/dashboard\/)/, '')
  const range = { from: '', to: '', previousFrom: PREVIOUS, previousTo: '2026-01-08T00:00:00.000Z', platform: null, generatedAt: '2026-12-25T05:00:00.000Z' }
  if (path === '/dashboard/bounds') return Promise.resolve(Response.json({ firstOrderDay: '2026-01-05' }))
  if (path === '/dashboard/report/export') return Promise.resolve(exported())
  if (path === '/dashboard/operations') return Promise.resolve(Response.json({ operations: url.searchParams.get('from') === PREVIOUS ? OLD_OPERATIONS : operations }))
  if (path === '/dashboard/orders-by-day') return Promise.resolve(Response.json({ range, days: [{ date: '2026-12-21', ...bucket(3) }, { date: '2026-12-22', ...bucket(2) }], total: bucket(5), previous: bucket(2), topProducts: [], returns: { closed: 0, rate: null, byType: [] } }))
  if (path.endsWith('/packing/reports/summary')) return Promise.resolve(Response.json({ report: { byCategory: [{ category: 'tshirt', orders: 4, parcels: 4, packagingCostVnd: 8_000, avgPerOrderVnd: 2_000, mailerRate: 0.5 }] } }))
  if (path === '/dashboard/summary') return Promise.resolve(Response.json({ summary: {
    range, actionQueue: {}, sales: { current: { ordersReceived: 5, ordersDelivered: 4, ordersCanceled: 0 }, previous: { ordersReceived: 2, ordersDelivered: 1 }, change: {}, byPlatform: [], daily: [] },
    delivery: { shipmentsCreated: 4, shipmentsDelivered: 4, firstAttemptSuccessRate: 1, avgDeliveryHours: 16, returnedToWarehouse: url.searchParams.get('from') === PREVIOUS ? 3 : 1 },
    costs: { ...(url.searchParams.get('from') === PREVIOUS ? { shippingCostVnd: 60_000, packagingCostVnd: 10_000 } : { shippingCostVnd: 80_000, packagingCostVnd: 15_000 }), shippingCostPerOrderVnd: 20_000, packagingCostPerOrderVnd: 3_000, ordersShipped, ordersPacked: 5 },
    returns: { customerRequests: 0, byType: [], returnRate: null }, express: { total: 0, onTime: 0, late: 0, pending: 0, onTimeRate: null },
    warehouse: { shortageSkus: [], shortageSkuCount: 0, outOfStockSkus: [], outOfStockSkuCount: 0, materialsBelowReorder: [] },
  } }))
  return Promise.resolve(Response.json({ message: 'không dùng tới' }, { status: 500 }))
}

function Address() {
  const { pathname, search } = useLocation()
  return <output data-testid="address">{pathname + search}</output>
}

async function open(path = '/app/analytics') {
  render(
    <ThemeProvider><MemoryRouter initialEntries={[path]}><AuthProvider><PortalProvider><ToastProvider>
      <Routes><Route path="/app" element={<DashboardPage />} /><Route path="/app/analytics" element={<ReportPage />} /></Routes><Address />
    </ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  await act(async () => { await new Promise((done) => setTimeout(done, 30)) })
}
const last = (path: string): URL | undefined => calls.filter((url) => url.pathname.endsWith(path)).at(-1)
const address = (): string => screen.getByTestId('address').textContent ?? ''

beforeEach(() => {
  calls = []
  saved = []
  operations = OPERATIONS
  ordersShipped = 6
  exported = () => new Response('noi dung', { headers: { 'Content-Disposition': 'attachment; filename="bao-cao_2026-12-20_2026-12-26.zip"' } })
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download) })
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
  vi.restoreAllMocks()
  localStorage.clear()
})

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 30)) })
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const section = (name: string): HTMLElement => screen.getByRole('region', { name: new RegExp(`^${name}`) })
const VIEWS = ['Xử lý đơn', 'Vận chuyển', 'Bao bì', 'Kho']

describe('trang Báo cáo vận hành', () => {
  it('link cũ của tab Báo cáo đóng gói mở sang mục Kho, giữ khoảng ngày và sàn', async () => {
    await open('/app?tab=report&range=30&platform=tiki')
    expect(address()).toBe('/app/analytics?range=30&platform=tiki&muc=warehouse')
    expect(screen.getByRole('button', { name: 'Kho', current: true })).toBeTruthy()
  })

  it('4 mục cùng nằm trên trang, bấm tên mục thì ghi vào địa chỉ, không có doanh thu', async () => {
    await open()
    for (const name of VIEWS) expect(section(name)).toBeTruthy()
    expect(within(screen.getByRole('navigation', { name: 'Các mục của báo cáo' })).getAllByRole('button').map((button) => button.textContent)).toEqual(VIEWS)
    await press('Bao bì')
    expect(address()).toContain('muc=packaging')
    expect(screen.getByRole('main').textContent).not.toMatch(/doanh thu|tiền lời/i)
  })

  it('link cũ tới mục Kênh bán mở đầu trang, không báo lỗi', async () => {
    await open('/app/analytics?muc=channels')
    expect(screen.getByRole('button', { name: 'Xử lý đơn', current: true })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('tổng phí và tổng bao bì bằng khung Tổng chi phí xử lý đơn ở Tổng quan', async () => {
    await open()
    expect(section('Vận chuyển').textContent).toContain('hãng thu 80.000 ₫')
    expect(section('Bao bì').textContent).toContain('15.000 ₫ cho 5 đơn đã đóng')
    const carriers = within(section('Vận chuyển')).getByRole('table', { name: 'Từng hãng vận chuyển' })
    expect(within(carriers).getByText('Tất cả').closest('tr')?.textContent).toContain('80.000')
    const materials = within(section('Bao bì')).getByRole('table', { name: 'Từng vật liệu' })
    expect(within(materials).getByText('Tổng').closest('tr')?.textContent).toContain('15.000')
  })

  it('so với đúng khoảng ngày máy chủ trả về, các dòng cộng lại bằng mức thay đổi', async () => {
    await open()
    expect(calls.filter((url) => url.pathname.endsWith('/dashboard/operations')).at(-1)?.searchParams.get('from')).toBe(PREVIOUS)
    const why = screen.getByRole('heading', { name: /thay đổi vì đâu/ }).closest('section') as HTMLElement
    // Phí mỗi vận đơn 15.000 → 20.000; bao bì mỗi đơn 2.000 → 3.000.
    const amounts = within(why).getAllByText(/^[+−][\d.]+ ₫$/).map((node) => Number((node.textContent ?? '').replace('−', '-').replace(/[^\d-]/g, '')))
    expect(amounts.reduce((sum, n) => sum + n, 0)).toBe(5_000 + 1_000)
    expect(section('Vận chuyển').textContent).toMatch(/Kiện quay về kho.*trước 3/)
  })

  it('Tất cả: không gọi khoảng trước, không còn phần so sánh, đổi tên thành gồm những gì', async () => {
    await open('/app/analytics?range=all')
    expect(calls.some((url) => url.searchParams.get('from') === PREVIOUS)).toBe(false)
    expect(screen.getByRole('heading', { name: /gồm những gì/ })).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: /Khoảng trước|Thay đổi/ })).toBeNull()
    expect(document.querySelector('.rp-delta')).toBeNull()
    expect(screen.getByRole('main').textContent).not.toMatch(/so với \d|khoảng trước/i)
  })

  it('máy chủ chưa trả số đơn gửi thì ghi vận đơn, không ghi đơn', async () => {
    const day = { ...OPERATIONS.shipping!.trend[0]!, orders: undefined }
    operations = { ...OPERATIONS, shipping: { ...OPERATIONS.shipping!, trend: [day] } }
    await open()
    const sent = within(section('Xử lý đơn')).getByText('Gửi đi', { selector: 'p b' }).closest('p') as HTMLElement
    expect(sent.textContent).toContain('4 vận đơn')
  })

  it('máy chủ cũ chưa có phần theo hãng thì trang vẫn mở, ghi chờ máy chủ', async () => {
    operations = { ...OPERATIONS, shipping: undefined }
    await open()
    expect(screen.getAllByText(/chờ máy chủ cập nhật/).length).toBeGreaterThan(0)
    expect(section('Vận chuyển').textContent).toContain('80.000 ₫')
  })

  it('mọi dấu "?" bấm là mở, có nội dung, không quá 3 câu', async () => {
    await open()
    const names = new Set<string>()
    for (const tip of within(screen.getByRole('main')).getAllByRole('button', { name: /^Giải thích: / })) {
      const name = tip.getAttribute('aria-label') ?? ''
      if (names.has(name)) continue
      names.add(name)
      fireEvent.click(tip)
      const text = [...screen.getByRole('tooltip').querySelectorAll('p')].map((line) => line.textContent).join(' ')
      expect(text.length, name).toBeGreaterThan(40)
      // Dấu chấm phân cách hàng nghìn không có dấu cách theo sau nên không bị đếm.
      expect(text.trim().split(/\. (?=\p{Lu})/u).length, text).toBeLessThanOrEqual(3)
    }
    expect(names.size).toBeGreaterThan(28)
  })

  it('bấm tên cột thì xếp lại bảng', async () => {
    await open()
    const table = within(section('Kho')).getByRole('table', { name: 'Theo nhân viên' })
    const names = (): string[] => [...table.querySelectorAll('tbody tr td:first-child')].map((cell) => cell.textContent ?? '')
    fireEvent.click(within(table).getByRole('button', { name: 'Món đã lấy' }))
    expect(names()).toEqual(['Không rõ người', 'Thanh Trúc', 'Tài khoản đã xóa'])
    fireEvent.click(within(table).getByRole('button', { name: 'Món đã lấy' }))
    expect(names()).toEqual(['Tài khoản đã xóa', 'Thanh Trúc', 'Không rõ người'])
  })

  it('túi zip chưa ghi giá thì ghi Chưa tính, không ghi 0', async () => {
    await open()
    const zip = screen.getByText('ZIP-25X35').closest('tr') as HTMLElement
    expect(within(zip).getByText('Chưa tính')).toBeTruthy()
    expect(within(zip).getByText('Túi zip')).toBeTruthy()
    expect(screen.getByText(/túi zip của các kiện đóng trước/)).toBeTruthy()
  })

  it('nhân viên không có người thì ghi Không rõ người, chưa có thời gian thì ghi Chưa có', async () => {
    await open()
    const unknown = screen.getByText('Không rõ người').closest('tr') as HTMLElement
    expect(within(unknown).getAllByText('Chưa có').length).toBe(4)
  })

  it('không có đơn gộp thì ẩn Phí mỗi đơn, có đơn gộp thì hiện', async () => {
    await open()
    expect(within(section('Vận chuyển')).getByRole('button', { name: 'Giải thích: Phí mỗi đơn' })).toBeTruthy()
    cleanup()
    ordersShipped = 4
    await open()
    expect(within(section('Vận chuyển')).queryByRole('button', { name: 'Giải thích: Phí mỗi đơn' })).toBeNull()
    expect(within(section('Vận chuyển')).getAllByText('Phí mỗi vận đơn').length).toBeGreaterThan(0)
  })

  it('máy chủ mới tách sẵn loại hàng thì xem từng sàn vẫn có, không gọi báo cáo đóng gói', async () => {
    operations = { ...OPERATIONS, byCategory: [{ category: 't_shirt', orders: 3, parcels: 3, packagingCostVnd: 9_300, avgPerOrderVnd: 3_100, mailerRate: 0.25 }] }
    await open('/app/analytics?platform=aurelle')
    expect(section('Bao bì').textContent).toMatch(/Áo thun3 đơn3\.100 ₫25%/)
    expect(calls.some((url) => url.pathname.endsWith('/packing/reports/summary'))).toBe(false)
  })

  it('máy chủ cũ: loại hàng chỉ có khi xem tất cả sàn', async () => {
    await open('/app/analytics?platform=lazada')
    expect(calls.some((url) => url.pathname.endsWith('/packing/reports/summary'))).toBe(false)
    expect(screen.getByText('Số này chỉ có khi xem tất cả sàn.')).toBeTruthy()
  })
})

describe('xuất báo cáo', () => {
  it('đọc tên file từ máy chủ', () => {
    expect(filenameOf('attachment; filename="bao-cao_a.csv"')).toBe('bao-cao_a.csv')
    expect(filenameOf(null)).toBeNull()
  })

  it('gửi đúng mục, định dạng, khoảng ngày, sàn và lưu đúng tên file', async () => {
    await open('/app/analytics?platform=lazada')
    await press('Xuất báo cáo')
    fireEvent.click(screen.getByRole('checkbox', { name: /Kênh bán/ }))
    fireEvent.click(screen.getByRole('radio', { name: /CSV/ }))
    await press('Tải 4 mục')
    const sent = last('/dashboard/report/export')?.searchParams
    expect([sent?.get('format'), sent?.get('sections'), sent?.get('platform')]).toEqual(['csv', 'handling,shipping,packaging,warehouse', 'lazada'])
    expect(sent?.get('from')).toBe(calls.find((url) => url.pathname.endsWith('/dashboard/summary'))?.searchParams.get('from'))
    expect(sent?.get('charts')).toBe('false')
    expect(saved).toEqual(['bao-cao_2026-12-20_2026-12-26.zip'])
    expect(screen.getByText('bao-cao_2026-12-20_2026-12-26.zip')).toBeTruthy()
  })

  it('không có gì để xuất thì hiện câu của máy chủ, giữ nguyên lựa chọn', async () => {
    exported = () => Response.json({ message: 'Không có đơn nào trong khoảng ngày và sàn này nên chưa có gì để xuất.', error_code: 'DASH_REPORT_EMPTY' }, { status: 409 })
    await open()
    await press('Xuất báo cáo')
    fireEvent.click(screen.getByRole('checkbox', { name: /Kênh bán/ }))
    await press('Tải 4 mục')
    expect(screen.getByRole('alert').textContent).toContain('chưa có gì để xuất')
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /Kênh bán/ }).checked).toBe(false)
    expect(saved).toEqual([])
  })

  it('đóng hộp thì con trỏ bàn phím về lại nút Xuất báo cáo', async () => {
    await open()
    await press('Xuất báo cáo')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement?.textContent).toBe('Xuất báo cáo')
  })

  it('Kèm biểu đồ bật sẵn cho Excel và PDF, CSV thì tắt và nói vì sao', async () => {
    await open()
    await press('Xuất báo cáo')
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Kèm biểu đồ' })
    expect([box.checked, box.disabled]).toEqual([true, false])
    expect(screen.getByText('Biểu đồ đứng trước bảng số của từng mục.')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /CSV/ }))
    expect([box.checked, box.disabled]).toEqual([false, true])
    expect(screen.getByText(/không có biểu đồ/)).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /PDF/ }))
    await press('Tải 5 mục')
    expect(last('/dashboard/report/export')?.searchParams.get('charts')).toBe('true')
  })

  it('bỏ chọn hết thì không bấm tải được', async () => {
    await open()
    await press('Xuất báo cáo')
    await press('Bỏ chọn hết')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Tải 0 mục' }).disabled).toBe(true)
  })
})
