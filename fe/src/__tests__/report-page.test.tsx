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
const day = (date: string, toPack: number, toShip: number, delivering: number) => ({ date, toPack, toShip, delivering })
const BACKLOG = { days: [day('2026-12-21', 9, 1, 4), day('2026-12-22', 6, 2, 1)], ordersWithoutTime: 2 }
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
let oldCompletion: Operations['completion']
let saved: string[]
/** Khoảng trước chưa có gì, hoặc máy chủ lỗi khi lấy khoảng trước. */
let empty: boolean
/** Sàn không có vận đơn, không đóng kiện nào. */
let quiet: boolean
let broken: boolean

function respond(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input), 'http://localhost')
  calls.push(url)
  const path = url.pathname.replace(/^.*(?=\/dashboard\/)/, '')
  const range = { from: '', to: '', previousFrom: PREVIOUS, previousTo: '2026-01-08T00:00:00.000Z', platform: null, generatedAt: '2026-12-25T05:00:00.000Z' }
  if (path === '/dashboard/bounds') return Promise.resolve(Response.json({ firstOrderDay: '2026-01-05' }))
  if (path === '/dashboard/report/export') return Promise.resolve(exported())
  const old = url.searchParams.get('from') === PREVIOUS
  const blank = quiet || (old && empty)
  if (old && broken) return Promise.resolve(Response.json({ message: 'lỗi' }, { status: 500 }))
  if (blank && path === '/dashboard/operations') return Promise.resolve(Response.json({ operations: { ...OPERATIONS, completion: null, materials: [], staff: [], trend: [], packing: { ...OPERATIONS.packing, parcels: 0, groups: 0, orders: 0, plans: 0, followed: 0, adjusted: 0 }, shipping: { byCarrier: [], trend: [] } } }))
  if (path === '/dashboard/operations') return Promise.resolve(Response.json({ operations: url.searchParams.get('from') === PREVIOUS ? { ...OLD_OPERATIONS, completion: oldCompletion } : operations }))
  if (path === '/dashboard/orders-by-day') return Promise.resolve(Response.json({ range, days: [{ date: '2026-12-21', ...bucket(3) }, { date: '2026-12-22', ...bucket(2) }], total: bucket(5), previous: bucket(2), topProducts: [], returns: { closed: 0, rate: null, byType: [] } }))
  if (path.endsWith('/packing/reports/summary')) return Promise.resolve(Response.json({ report: { byCategory: [{ category: 'tshirt', orders: 4, parcels: 4, packagingCostVnd: 8_000, avgPerOrderVnd: 2_000, mailerRate: 0.5 }] } }))
  if (path === '/dashboard/summary') return Promise.resolve(Response.json({ summary: {
    range, actionQueue: {}, sales: { current: { ordersReceived: 5, ordersDelivered: 4, ordersCanceled: 0 }, previous: { ordersReceived: 2, ordersDelivered: 1 }, change: {}, byPlatform: [], daily: [] },
    delivery: { shipmentsCreated: blank ? 0 : 4, shipmentsDelivered: blank ? 0 : 4, firstAttemptSuccessRate: 1, avgDeliveryHours: 16, returnedToWarehouse: blank ? 0 : old ? 3 : 1 },
    costs: { ...(blank ? { shippingCostVnd: 0, packagingCostVnd: 0 } : old ? { shippingCostVnd: 60_000, packagingCostVnd: 10_000 } : { shippingCostVnd: 80_000, packagingCostVnd: 15_000 }), shippingCostPerOrderVnd: 20_000, packagingCostPerOrderVnd: 3_000, ordersShipped, ordersPacked: blank ? 0 : 5 },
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
  empty = false
  quiet = false
  broken = false
  saved = []
  operations = OPERATIONS
  ordersShipped = 6
  oldCompletion = OPERATIONS.completion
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
/** Mở Bảng số đầy đủ của một mục; phần Chi tiết là bảng theo hãng, vật liệu, nhân viên, ngày. */
const tables = async (name: string, detail: string | null = 'Chi tiết'): Promise<HTMLElement> => {
  await press(`Bảng số đầy đủ: ${name}`)
  const box = screen.getByRole('dialog')
  if (detail) fireEvent.mouseDown(within(box).getByRole('tab', { name: detail }), { button: 0 })
  await settle()
  return box
}
const VIEWS = ['Xử lý đơn', 'Chi phí giao hàng', 'Kho']
/** Một trong hai cột của khung chi phí. */
const cost = (view: 'shipping' | 'packaging'): HTMLElement => document.getElementById(`muc-${view}`) as HTMLElement

describe('trang Báo cáo vận hành', () => {
  it('link cũ của tab Báo cáo đóng gói mở sang khung Kho, giữ khoảng ngày và sàn', async () => {
    const seen: string[] = []
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.id) }
    await open('/app?tab=report&range=30&platform=tiki')
    expect(address()).toBe('/app/analytics?range=30&platform=tiki&muc=warehouse')
    expect(seen).toEqual(['muc-warehouse'])
  })

  it('link cũ tới mục Vận chuyển, Bao bì mở đúng cột trong khung chi phí', async () => {
    const seen: string[] = []
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.id) }
    await open('/app/analytics?muc=packaging')
    expect(seen).toEqual(['muc-packaging'])
    for (const view of ['shipping', 'packaging'] as const) expect(section('Chi phí giao hàng').contains(cost(view))).toBe(true)
  })

  it('4 chỉ số chính rồi 3 khung, tên khung là tên mục, số tổng đứng riêng, không có doanh thu', async () => {
    operations = { ...OPERATIONS, backlog: BACKLOG }
    await open()
    expect(screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)).toEqual(['Đơn đang xử lý cuối ngày 22/12', 'Chi phí giao hàng', 'Năng suất kho'])
    expect([...document.querySelectorAll('.rp-total')].map((node) => node.textContent)).toEqual(['9', '95.000 ₫'])
    expect([...document.querySelectorAll('.rp-keys > div')].map((node) => [node.querySelector('dt')?.textContent, node.querySelector('strong')?.textContent])).toEqual([
      ['Thời gian hoàn tất đơn', '28,1 giờ'], ['Phí mỗi vận đơn', '20.000 ₫'], ['Bao bì mỗi đơn', '3.000 ₫'], ['Kiện mỗi người mỗi ngày', '6'],
    ])
    expect(screen.getByRole('main').textContent).not.toMatch(/doanh thu|tiền lời/i)
  })

  it('link cũ tới mục Kênh bán mở đầu trang, không báo lỗi', async () => {
    await open('/app/analytics?muc=channels')
    expect(section('Xử lý đơn')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('tổng phí và tổng bao bì trong bảng số đầy đủ bằng khung Tổng chi phí xử lý đơn ở Tổng quan', async () => {
    await open()
    let box = await tables('Chi phí giao hàng', 'Vận chuyển')
    expect(within(within(box).getByRole('table', { name: 'Theo hãng' })).getByText('Tất cả').closest('tr')?.textContent).toContain('80.000')
    fireEvent.keyDown(box, { key: 'Escape' })
    await settle()
    box = await tables('Chi phí giao hàng', 'Bao bì')
    expect(within(within(box).getByRole('table', { name: 'Theo vật liệu' })).getByText('Tổng').closest('tr')?.textContent).toContain('15.000')
  })

  it('so với đúng khoảng ngày máy chủ trả về', async () => {
    await open()
    expect(calls.filter((url) => url.pathname.endsWith('/dashboard/operations')).at(-1)?.searchParams.get('from')).toBe(PREVIOUS)
    // GHN 15.000 mỗi vận đơn ở cả hai khoảng, Ahamove khoảng trước chưa gửi.
    expect([...cost('shipping').querySelectorAll('tbody tr')].map((row) => row.textContent)).toEqual([expect.stringContaining('15.000 ₫không đổi'), expect.stringContaining('35.000 ₫trước chưa gửi')])
    expect(cost('shipping').textContent).toContain('Tăng chủ yếu do Ahamove')
    expect((await tables('Chi phí giao hàng', null)).textContent).toMatch(/Kiện quay về kho31ít hơn 2 kiện/)
  })

  it('Vận chuyển: GHN ghi hai kiểu mã vẫn một dòng, hãng mẫu và vận đơn không hãng chỉ có trong Bảng số đầy đủ', async () => {
    const row = (code: string, name: string | null, shipments: number, feeVnd: number, hours: number) => ({ code, name: name as string, shipments, feeVnd, delivered: 1, firstAttempts: 1, avgDeliveryHours: hours })
    operations = { ...OPERATIONS, shipping: { trend: [], byCarrier: [row('ghn', 'GHN', 1, 20_000, 30), row('GHN', 'Giao Hàng Nhanh', 1, 25_000, 10), row('AHAMOVE', 'Ahamove', 1, 35_000, 0.1), row('CU', 'Hãng cũ', 0, 0, 393), row('SAMPLE-ECONOMY', 'Hãng mẫu', 3, 0, 5), row('', null, 1, 0, 0.1)] } }
    await open()
    const box = cost('shipping')
    expect(box.querySelector('.rp-block-head')?.textContent).toMatch(/Tăng chủ yếu do Ahamove$/)
    const rows = [...box.querySelectorAll('tbody tr')].map((line) => line.textContent)
    expect(rows).toHaveLength(2)
    // Khoảng trước 15.000, nay (20.000 + 25.000) / 2 = 22.500.
    expect(rows[0]).toMatch(/^Giao Hàng Nhanh2.*22\.500 ₫đắt hơn 7\.500 ₫.*20 giờ/)
    expect(rows[1]).toMatch(/^Ahamove1.*6 phút/)
    expect([...box.querySelectorAll('.rp-quiet li')].map((line) => line.textContent)).toEqual(['Hãng cũ: không phát sinh vận đơn'])
    expect(within(within(await tables('Chi phí giao hàng', 'Vận chuyển')).getByRole('table', { name: 'Theo hãng' })).getAllByRole('row')).toHaveLength(7)
  })

  it('hãng chỉ dùng ở khoảng trước: ghi dưới bảng', async () => {
    operations = { ...OPERATIONS, shipping: { trend: [], byCarrier: [{ ...OPERATIONS.shipping!.byCarrier[1]!, shipments: 4, feeVnd: 80_000 }] } }
    await open()
    // Chỉ còn một hãng thì đầu bảng không nhắc hãng nào làm phí thay đổi.
    expect(cost('shipping').querySelector('.rp-block-head')?.textContent).toBe('So sánh hãng vận chuyển')
    expect(cost('shipping').querySelector('.rp-quiet')?.textContent).toBe('GHN: không phát sinh vận đơn')
  })

  it('Tất cả: không gọi khoảng trước, không còn phần so sánh', async () => {
    await open('/app/analytics?range=all')
    expect(calls.some((url) => url.searchParams.get('from') === PREVIOUS)).toBe(false)
    expect(screen.queryByRole('heading', { name: /thay đổi/ })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: /thay đổi/ })).toBeNull()
    expect(document.querySelector('.rp-delta')).toBeNull()
    expect(screen.getByRole('main').textContent).not.toMatch(/so với \d|khoảng trước/i)
  })

  it('đơn đang nằm ở khâu nào: lấy ngày cuối, thanh cùng tỷ lệ, ghi ngày nhiều nhất', async () => {
    operations = { ...OPERATIONS, backlog: BACKLOG }
    await open()
    const stages = [...document.querySelectorAll('.rp-waiting > li')]
    expect(stages.map((stage) => stage.querySelector('b')?.textContent)).toEqual(['6 đơn', '2 đơn', '1 đơn'])
    expect(stages.map((stage) => stage.querySelector<HTMLElement>('.rp-bar > i')?.style.getPropertyValue('--part'))).toEqual(['1', String(2 / 6), String(1 / 6)])
    expect(stages[0]?.textContent).toContain('nhiều nhất 21/12: 9')
    expect(stages[1]?.textContent).toContain('đang cao nhất')
  })

  it('đơn kẹt: nói ngay đầu khung, chia theo bước đang giữ, và số thời gian giảm không còn tô xanh', async () => {
    // Khoảng trước lâu hơn, nên nay giảm 10 giờ.
    oldCompletion = { ...OPERATIONS.completion!, shippedToDelivered: 1_584 }
    operations = { ...OPERATIONS, backlog: { ...BACKLOG, toPack: { total: 6, stuckAfterDays: 3, stuck: 4, oldestDays: 62, steps: { pick: 1, shortage: 0, approve: 5, pack: 0 } } } }
    await open()
    expect(section('Xử lý đơn').textContent).toContain('4 đơn chờ đóng quá 3 ngày, lâu nhất 62 ngày')
    const lead = document.querySelector('.rp-keys > div')
    expect(lead?.textContent).toContain('Chỉ tính đơn đã giao, chưa gồm 4 đơn quá hạn')
    expect([...document.querySelectorAll('.rp-waiting ul li')].map((row) => row.textContent)).toEqual(['5 chờ chấp nhận kế hoạch', '1 chưa lấy xong hàng'])
    expect(lead?.querySelector('.rp-delta')?.getAttribute('data-mood') ?? null).toBeNull()
  })

  it('xem 1 ngày thì vẫn đủ ba khâu, không ghi ngày nhiều nhất', async () => {
    operations = { ...OPERATIONS, backlog: { days: [BACKLOG.days[1]!], ordersWithoutTime: 0 } }
    await open('/app/analytics?range=today')
    expect(document.querySelectorAll('.rp-waiting > li')).toHaveLength(3)
    expect(section('Xử lý đơn').textContent).not.toMatch(/nhiều nhất|cao nhất/)
  })

  it('máy chủ chưa trả số đơn từng khâu thì ghi chờ cập nhật, phần còn lại vẫn đủ', async () => {
    await open()
    expect(section('Xử lý đơn').textContent).toContain('chờ máy chủ cập nhật')
    expect(section('Xử lý đơn').textContent).toContain('Đặt đến đóng xong')
    for (const name of VIEWS) expect(section(name)).toBeTruthy()
  })

  it('máy chủ chưa trả số đơn gửi thì ghi vận đơn, không ghi đơn', async () => {
    operations = { ...OPERATIONS, shipping: { ...OPERATIONS.shipping!, trend: [{ ...OPERATIONS.shipping!.trend[0]!, orders: undefined }] } }
    await open()
    const box = await tables('Xử lý đơn', null)
    expect(within(box).getByText('Vận đơn gửi đi')).toBeTruthy()
    expect(within(box).queryByText('Đơn gửi đi')).toBeNull()
  })

  it('máy chủ cũ chưa có phần theo hãng thì trang vẫn mở, ghi chờ máy chủ', async () => {
    operations = { ...OPERATIONS, shipping: undefined }
    await open()
    expect(cost('shipping').textContent).toContain('chờ máy chủ cập nhật')
    expect((await tables('Chi phí giao hàng', null)).textContent).toContain('80.000 ₫')
  })

  it('mọi dấu "?" bấm là mở, có Ý nghĩa, Cách tính, Cần lưu ý, thêm Ví dụ khi có số', async () => {
    operations = { ...OPERATIONS, backlog: BACKLOG }
    await open()
    const names = new Set<string>()
    for (const tip of within(screen.getByRole('main')).getAllByRole('button', { name: /^Giải thích: / })) {
      const name = tip.getAttribute('aria-label') ?? ''
      if (names.has(name)) continue
      names.add(name)
      fireEvent.click(tip)
      const box = screen.getByRole('tooltip')
      expect([...box.querySelectorAll('dt')].map((node) => node.textContent).filter((part) => part !== 'Ví dụ với số đang xem'), name).toEqual(['Ý nghĩa', 'Cách tính', 'Cần lưu ý'])
      for (const part of box.querySelectorAll('dd')) expect((part.textContent ?? '').length, name).toBeGreaterThan(20)
      expect(box.textContent, name).not.toMatch(/undefined|NaN|null/)
    }
    expect(names.size).toBeGreaterThan(14)
  })

  it('ví dụ năng suất dùng đúng số của bảng: phép chia, rồi hơn kém trung bình kho', async () => {
    await open()
    fireEvent.click(within(section('Kho')).getByRole('button', { name: 'Giải thích: Năng suất lấy hàng' }))
    const box = screen.getByRole('tooltip').textContent
    // Cả kho 30 món trong 3 ngày làm; Thanh Trúc 20 món trong 2 ngày.
    expect(box).toContain('Thanh Trúc: 20 món ÷ 2 ngày = 10 món mỗi ngày.')
    expect(box).toContain('Trung bình kho cũng là 10, nên người này bằng mức chung.')
    expect(box).toContain('Chỉ tính các đơn đã đóng xong')
  })

  it('nhiều vật liệu thì nêu 7 loại tốn nhất, phần còn lại gom một dòng và cộng lại đúng tổng', async () => {
    operations = { ...OPERATIONS, materials: Array.from({ length: 11 }, (_, i) => ({ ...OPERATIONS.materials[0]!, code: `M${i}`, name: `Vật liệu ${i}`, costVnd: 11_000 - i * 1000 })) }
    await open()
    const rows = [...cost('packaging').querySelectorAll('.rp-materials li')].map((row) => row.textContent)
    expect(rows).toHaveLength(8)
    expect(rows[0]).toBe('Vật liệu 011.000 ₫')
    expect(rows[7]).toBe('4 loại khác10.000 ₫')
  })

  it('nhân viên quá một trang thì sang trang, đổi khoảng ngày thì về trang đầu', async () => {
    operations = { ...OPERATIONS, staff: Array.from({ length: 8 }, (_, i) => ({ ...OPERATIONS.staff[0]!, id: `n${i}`, name: `Nhân viên ${i}` })) }
    await open()
    // Mọi trang đều nằm sẵn trong khung để khung không đổi chiều cao; trang đang xem là trang không bị khóa.
    const seen = (): string => document.querySelector('.rp-rank[data-job=pick] ul:not([data-off])')?.textContent ?? ''
    expect(seen()).toContain('Nhân viên 5')
    expect(seen()).not.toContain('Nhân viên 6')
    fireEvent.click(within(document.querySelector<HTMLElement>('.rp-rank[data-job=pick]')!).getByRole('button', { name: 'Trang sau' }))
    expect(seen()).toContain('Nhân viên 7')
    fireEvent.click(screen.getByText('30 ngày'))
    await settle()
    expect(seen()).toContain('Nhân viên 0')
  })

  it('xếp hạng: cùng số đang hiện thì cùng hạng, người sau nhảy hạng, Quản trị đứng cuối không có hạng', async () => {
    const person = (name: string, units: number, pickDays: number, role: UserRole = UserRole.WAREHOUSE_STAFF) => ({ ...OPERATIONS.staff[0]!, id: name, name, role, units, pickDays, parcels: 0, packDays: 0 })
    // 20,04 và 19,96 món mỗi ngày đều hiện là "20"; trung bình kho 1.094 món trong 54 ngày làm.
    operations = { ...OPERATIONS, staff: [person('Chi', 499, 25), person('Quản lý', 60, 2, UserRole.ADMIN), person('Dung', 10, 1), person('Bình', 501, 25), person('An', 24, 1)] }
    await open()
    const cells = [...document.querySelectorAll('.rp-rank[data-job=pick] li')].map((row) => [...row.children].filter((cell) => cell.tagName !== 'I').map((cell) => [...cell.childNodes].filter((node) => !(node as Element).classList?.contains('sr-only')).map((node) => node.textContent).join('')))
    expect(cells).toEqual([
      ['1', 'An24 món · 1 ngày', '24', 'hơn 3,7'], ['2', 'Bình501 món · 25 ngày', '20', 'kém 0,3'], ['2', 'Chi499 món · 25 ngày', '20', 'kém 0,3'], ['4', 'Dung10 món · 1 ngày', '10', 'kém 10,3'], ['', 'Quản lýQuản trị · 60 món · 2 ngày', '30', 'hơn 9,7'],
    ])
    expect(document.querySelector('.rp-rank[data-job=pick] .rp-block-head')?.textContent).toContain('Trung bình kho 20,3 món/ngày')
    // Không ai đóng gói thì bảng đóng gói nói rõ, không để trống.
    expect(document.querySelector('.rp-rank[data-job=pack]')?.textContent).toContain('Chưa ghi nhận ai đóng gói')
  })

  it('khoảng trước không có số: không ghi chênh lệch, không hiện 0 hay NaN', async () => {
    empty = true
    await open()
    expect(document.querySelectorAll('.rp-keys .rp-delta')).toHaveLength(0)
    expect(screen.getByRole('main').textContent).not.toMatch(/NaN|Infinity|undefined/)
  })

  it('sàn không có vận đơn, không đóng kiện: khung chi phí chỉ còn một câu, không có 0 ₫ hay bảng trống', async () => {
    quiet = true
    await open()
    const box = await screen.findByRole('region', { name: 'Chi phí giao hàng' })
    expect(within(box).getByRole('heading', { name: 'Chưa có chi phí giao hàng' })).toBeTruthy()
    expect(within(box).queryByText(/0 ₫/)).toBeNull()
    expect(within(box).queryByRole('button')).toBeNull()
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
  })

  it('chưa tải được khoảng trước: số đang xem vẫn đủ, có nút Thử lại', async () => {
    broken = true
    await open()
    expect(screen.getByText(/Chưa tải được số của khoảng ngày trước/)).toBeTruthy()
    expect(document.querySelector('.rp-keys strong')?.textContent).toBe('28,1 giờ')
    broken = false
    await press('Thử lại')
    expect(screen.queryByText(/Chưa tải được số của khoảng ngày trước/)).toBeNull()
    expect(document.querySelector('.rp-delta')).toBeTruthy()
  })

  it('đóng Bảng số đầy đủ thì con trỏ bàn phím về lại nút đã mở', async () => {
    await open()
    fireEvent.keyDown(await tables('Kho', null), { key: 'Escape' })
    await settle()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Bảng số đầy đủ: Kho')
  })

  it('bảng số đầy đủ khớp file xuất: vật liệu không còn cột Tiết kiệm, dòng tổng nhân viên ghi Cả kho', async () => {
    await open()
    const box = await tables('Chi phí giao hàng', 'Bao bì')
    expect(within(within(box).getByRole('table', { name: 'Theo vật liệu' })).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Vật liệu', 'Loại', 'Đã dùng', 'Mới', 'Tái sử dụng', 'Thành tiền (₫)'])
    fireEvent.keyDown(box, { key: 'Escape' })
    await settle()
    expect(within(await tables('Kho')).getByText('Cả kho').closest('tr')?.textContent).toContain('120')
  })

  it('bấm tên cột thì xếp lại bảng', async () => {
    await open()
    const table = within(await tables('Kho')).getByRole('table', { name: 'Theo nhân viên' })
    const names = (): string[] => [...table.querySelectorAll('tbody tr td:first-child')].map((cell) => cell.textContent ?? '')
    fireEvent.click(within(table).getByRole('button', { name: 'Món đã lấy' }))
    expect(names()).toEqual(['Không rõ người', 'Thanh Trúc', 'Tài khoản đã xóa'])
    fireEvent.click(within(table).getByRole('button', { name: 'Món đã lấy' }))
    expect(names()).toEqual(['Tài khoản đã xóa', 'Thanh Trúc', 'Không rõ người'])
  })

  it('túi zip chưa ghi giá thì ghi Chưa tính, không ghi 0', async () => {
    await open()
    expect(cost('packaging').textContent).toContain('Túi zip 25 × 35Chưa tính')
    expect(cost('packaging').textContent).toMatch(/túi zip của các kiện đóng trước/)
    const zip = within(await tables('Chi phí giao hàng', 'Bao bì')).getByText('ZIP-25X35').closest('tr') as HTMLElement
    expect(within(zip).getByText('Chưa tính')).toBeTruthy()
  })

  it('nhân viên không có người chỉ nằm trong bảng số đầy đủ, chưa có ngày làm thì ghi Chưa có', async () => {
    await open()
    expect(within(section('Kho')).queryByText('Không rõ người')).toBeNull()
    const unknown = within(await tables('Kho')).getByText('Không rõ người').closest('tr') as HTMLElement
    expect(within(unknown).getAllByText('Chưa có').length).toBe(2)
  })

  it('máy chủ mới tách sẵn loại hàng thì xem từng sàn vẫn có, không gọi báo cáo đóng gói', async () => {
    operations = { ...OPERATIONS, byCategory: [{ category: 't_shirt', orders: 3, parcels: 3, packagingCostVnd: 9_300, avgPerOrderVnd: 3_100, mailerRate: 0.25 }] }
    await open('/app/analytics?platform=aurelle')
    expect((await tables('Chi phí giao hàng', 'Bao bì')).textContent).toMatch(/Áo thun33\.100/)
    expect(calls.some((url) => url.pathname.endsWith('/packing/reports/summary'))).toBe(false)
  })

  it('máy chủ cũ: loại hàng chỉ có khi xem tất cả sàn', async () => {
    await open('/app/analytics?platform=lazada')
    expect(calls.some((url) => url.pathname.endsWith('/packing/reports/summary'))).toBe(false)
    expect((await tables('Chi phí giao hàng', 'Bao bì')).textContent).toContain('chỉ có khi xem tất cả sàn')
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
    fireEvent.click(screen.getByRole('radio', { name: /CSV/ }))
    await press('Tải 4 mục')
    const sent = last('/dashboard/report/export')?.searchParams
    expect([sent?.get('format'), sent?.get('sections'), sent?.get('platform')]).toEqual(['csv', 'handling,shipping,packaging,warehouse', 'lazada'])
    expect(sent?.get('from')).toBe(calls.find((url) => url.pathname.endsWith('/dashboard/summary'))?.searchParams.get('from'))
    expect([sent?.get('charts'), sent?.get('compare')]).toEqual(['false', 'true'])
    expect(saved).toEqual(['bao-cao_2026-12-20_2026-12-26.zip'])
    expect(screen.getByText('bao-cao_2026-12-20_2026-12-26.zip')).toBeTruthy()
  })

  it('không có gì để xuất thì hiện câu của máy chủ, giữ nguyên lựa chọn', async () => {
    exported = () => Response.json({ message: 'Không có đơn nào trong khoảng ngày và sàn này nên chưa có gì để xuất.', error_code: 'DASH_REPORT_EMPTY' }, { status: 409 })
    await open()
    await press('Xuất báo cáo')
    fireEvent.click(screen.getByRole('checkbox', { name: /Xử lý đơn/ }))
    await press('Tải 3 mục')
    expect(screen.getByRole('alert').textContent).toContain('chưa có gì để xuất')
    expect(screen.getAllByRole<HTMLInputElement>('checkbox').map((box) => box.checked)).toEqual([false, true, true, true, true])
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
    expect(screen.getByText('Cột tiền theo ngày và thanh so sánh ngay trong bảng.')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /CSV/ }))
    expect([box.checked, box.disabled]).toEqual([false, true])
    expect(screen.getByText(/không có biểu đồ/)).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /PDF/ }))
    await press('Tải 4 mục')
    expect(last('/dashboard/report/export')?.searchParams.get('charts')).toBe('true')
  })

  it('bỏ chọn hết thì không bấm tải được', async () => {
    await open()
    await press('Xuất báo cáo')
    await press('Bỏ chọn hết')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Tải 0 mục' }).disabled).toBe(true)
    await press('Chọn cả 4')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Tải 4 mục' }).disabled).toBe(false)
  })

  it('hộp xuất có đúng 4 mục, không có Kênh bán; xem Tất cả thì báo máy chủ đừng so', async () => {
    await open('/app/analytics?range=all')
    await press('Xuất báo cáo')
    expect(screen.getAllByRole('checkbox').slice(0, 4).map((box) => box.closest('label')?.querySelector('b')?.textContent)).toEqual(['Xử lý đơn', 'Vận chuyển', 'Chi phí bao bì', 'Năng suất kho'])
    expect(screen.queryByText('Kênh bán')).toBeNull()
    await press('Tải 4 mục')
    expect(last('/dashboard/report/export')?.searchParams.get('compare')).toBe('false')
  })
})
