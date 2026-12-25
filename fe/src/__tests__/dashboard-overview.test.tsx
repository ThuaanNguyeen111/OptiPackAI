import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { change, money, signed, vnd } from '../components/dashboard/overview-format'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { chartRange, resolveDateRange } from '../lib/dashboard-range'
import { DashboardPage } from '../pages/DashboardPage'
import { UserRole } from '../types/auth'

const PLACES = { delivered: 6, inTransit: 1, preparing: 1, returned: 0, incident: 0, canceled: 2, unpaid: 0 }

function bucket(received: number, delivered: number) {
  return {
    ordersReceived: received, ordersCounted: received - 2, receivedVnd: 800_000, ordersDelivered: delivered,
    deliveredVnd: 1_000_000, refundedVnd: 100_000, revenueNetVnd: 900_000, whereNow: PLACES,
    receivedAgo: { sameDay: 1, oneDay: 2, twoDays: 0, threePlusDays: 1 },
    unitsSold: received * 2, progress: { packed: received, shipped: delivered, delivered },
    byPlatform: [
      { platform: 'aurelle', ordersReceived: received, ordersCounted: received - 2, receivedVnd: 800_000, unitsSold: received * 2, ordersCanceled: 2, ordersDelivered: delivered, revenueNetVnd: 700_000 },
      { platform: 'lazada', ordersReceived: 0, ordersCanceled: 0, ordersDelivered: 1, revenueNetVnd: 200_000 },
    ],
  }
}

/** Trả theo số ngày của lần gọi, đúng cách máy chủ làm. */
function ordersByDay(url: URL) {
  const from = Date.parse(url.searchParams.get('from') ?? '') + 7 * 3_600_000
  const to = Date.parse(url.searchParams.get('to') ?? '') + 7 * 3_600_000 - 1
  const first = Math.floor(from / 86_400_000)
  const count = Math.floor(to / 86_400_000) - first + 1
  const days = Array.from({ length: count }, (_, i) => ({ date: new Date((first + i) * 86_400_000).toISOString().slice(0, 10), ...bucket(4, 2) }))
  return { days, total: bucket(4 * count, 2 * count), previous: bucket(20, 14), topProducts, returns: { closed: 1, rate: 0.05 } }
}

const period = (remaining: number, shipping: number) => ({
  totals: { revenue: 1_000_000, packaging: -60_000, return_shipping: -20_000, shipping_difference: shipping, compensation: 0, box_recovered: 5_000, remaining },
  deliveredOrders: 14,
  returnLoss: { totalVnd: 30_000, count: 1, estimatedCount: 1, byReason: [{ reasonCode: 'damaged', label: 'Hàng lỗi', totalVnd: 30_000, count: 1 }] },
})

let calls: URL[] = []
let moneyFails = false
let ordersFail = false
let actionQueue: Record<string, number> = {}
let topProducts: unknown[] = []
let shippingDifference = -10_000

function respond(input: string): Promise<Response> {
  const url = new URL(input, 'http://localhost')
  calls.push(url)
  const path = url.pathname.replace(/^\/api/, '')
  if (path === '/dashboard/orders-by-day' && ordersFail) return Promise.resolve(Response.json({ message: 'Lỗi' }, { status: 500 }))
  if (path === '/dashboard/orders-by-day') return Promise.resolve(Response.json(ordersByDay(url)))
  if (path === '/dashboard/money') {
    if (moneyFails) return Promise.resolve(Response.json({ message: 'Lỗi tính tiền' }, { status: 500 }))
    const platform = url.searchParams.get('platform')
    return Promise.resolve(Response.json({
      money: {
        platforms: platform === 'lazada' ? [] : ['aurelle', 'chophien'],
        current: period(915_000 + shippingDifference + 10_000, shippingDifference),
        previous: period(800_000, 4_000),
        notCounted: { ordersInTransit: 2, returnsNotInspected: 0, damagedUnits: 0, lostParcelsWithoutCompensation: 0, groupsMissingCarrierFee: 0 },
      },
    }))
  }
  if (path === '/dashboard/money/entries') {
    const page = Number(url.searchParams.get('page'))
    const items = Array.from({ length: page === 1 ? 20 : 1 }, (_, i) => ({
      date: '2026-12-22T03:00:00.000Z', line: 'packaging', reason: 'delivered', amountVnd: -3_000, estimated: false, groupId: 'g1',
      groupCode: `NG-${page}-${i}`, orders: [{ id: 'o1', code: 'KA-1', platform: 'aurelle' }], returnId: null, rmaCode: null, parts: {},
    }))
    return Promise.resolve(Response.json({ items, total: 21, page, limit: 20, totalVnd: -60_000 }))
  }
  if (path === '/dashboard/summary') {
    return Promise.resolve(Response.json({
      summary: {
        range: { from: '', to: '', previousFrom: '2026-12-11T17:00:00.000Z', previousTo: '2026-12-18T17:00:00.000Z', platform: null, generatedAt: '2026-12-25T05:00:00.000Z' },
        actionQueue,
        sales: { current: { ordersReceived: 30, ordersDelivered: 28, ordersCanceled: 3 }, previous: { ordersReceived: 60, ordersDelivered: 56 }, change: {}, byPlatform: [], daily: [] },
        delivery: { shipmentsCreated: 9, shipmentsDelivered: 8, firstAttemptSuccessRate: 0.9, avgDeliveryHours: 31, returnedToWarehouse: 0 },
        costs: { ordersShipped: 9, ordersPacked: 10 },
        returns: { customerRequests: 1, byType: [{ type: 'exchange', count: 1 }], returnRate: 0.1 },
        express: { total: 2, onTime: 1, late: 1, pending: 0, onTimeRate: 0.5 },
        warehouse: { shortageSkus: [], shortageSkuCount: 0, outOfStockSkus: [], outOfStockSkuCount: 0, materialsBelowReorder: [] },
      },
    }))
  }
  return Promise.resolve(Response.json({}))
}

function Address() {
  const { search } = useLocation()
  return <output data-testid="address">{search}</output>
}

async function open(path = '/app') {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <DashboardPage />
              <Address />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
  await act(async () => {
    await new Promise((done) => setTimeout(done, 30))
  })
}

const lastCall = (path: string): URL | undefined => calls.filter((url) => url.pathname.endsWith(path)).at(-1)

beforeEach(() => {
  calls = []
  moneyFails = false
  ordersFail = false
  actionQueue = { expressOverdue: 1, expressDueSoon: 2, awaitingPick: 3 }
  topProducts = []
  shippingDifference = -10_000
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  localStorage.setItem('optipack-locale', 'vi')
  vi.stubGlobal('fetch', vi.fn(respond))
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

describe('khoảng ngày', () => {
  const now = new Date('2026-12-25T06:00:00.000Z')

  it('"7 ngày" là hôm nay và 6 ngày trước, từ 0 giờ Việt Nam', () => {
    expect(resolveDateRange('7', '', '', now)).toEqual({
      from: '2026-12-18T17:00:00.000Z', to: '2026-12-25T06:00:00.000Z', firstDay: '2026-12-19', lastDay: '2026-12-25',
    })
  })
  it('sau 17 giờ UTC đã là ngày mới ở Việt Nam', () => {
    expect(resolveDateRange('today', '', '', new Date('2026-12-24T18:00:00.000Z'))?.firstDay).toBe('2026-12-25')
  })
  it('tự chọn: gồm cả ngày cuối, chặn ngược ngày, quá 366 ngày, ngày tương lai', () => {
    expect(resolveDateRange('custom', '2026-12-01', '2026-12-10', now)?.to).toBe('2026-12-10T17:00:00.000Z')
    expect(resolveDateRange('custom', '2026-12-10', '2026-12-01', now)).toBeNull()
    expect(resolveDateRange('custom', '2025-12-01', '2026-12-10', now)).toBeNull()
    expect(resolveDateRange('custom', '2026-12-20', '2026-12-26', now)).toBeNull()
  })
  it('xem một ngày thì biểu đồ vẽ 7 ngày', () => {
    const day = resolveDateRange('today', '', '', now)
    expect(day && chartRange(day).firstDay).toBe('2026-12-19')
  })
})

describe('cách viết số', () => {
  it('dấu trừ, dấu cộng và số 0', () => {
    expect([money(-350), signed(300_000), signed(0), vnd(-0)]).toEqual(['−350', '+300.000', '0', '0 ₫'])
  })
  it('kỳ trước bằng 0 thì không chia', () => {
    expect(change(5, 0, true).text).toBe('kỳ trước 0')
    expect(change(0, 0, true).text).toBe('không đổi')
    expect(change(85, 100, true)).toEqual({ text: 'giảm 15%', versusPrevious: true })
  })
})

describe('Tổng quan', () => {
  it('khung tiền dùng số của API; chênh lệch phí vận chuyển âm nằm bên Chi phí', async () => {
    await open()
    expect(screen.getByText('915.000 ₫')).toBeTruthy()
    const costs = screen.getByRole('heading', { name: /^Chi phí(?! vận hành)/ }).closest('section') as HTMLElement
    expect(within(costs).getByText('−90.000')).toBeTruthy()
    expect(within(costs).getByText('−10.000')).toBeTruthy()
    expect(within(costs).getByText('Chiếm 67% chi phí.')).toBeTruthy()
    expect(within(costs).getByText('kỳ trước +4.000')).toBeTruthy()
  })

  it('chênh lệch phí vận chuyển dương chuyển sang Khoản bù đắp', async () => {
    shippingDifference = 7_000
    await open()
    const offsets = screen.getByRole('heading', { name: /^Khoản bù đắp/ }).closest('section') as HTMLElement
    expect(within(offsets).getByText('+7.000')).toBeTruthy()
    expect(within(offsets).getByText('+12.000')).toBeTruthy()
  })

  it('mở chi tiết một khoản, xem thêm đủ dòng, tổng khớp', async () => {
    await open()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Bao bì và vật tư đóng gói, −60.000 ₫, xem chi tiết/ })))
    const drawer = await screen.findByRole('dialog')
    expect(lastCall('/dashboard/money/entries')?.searchParams.get('line')).toBe('packaging')
    expect(await within(drawer).findByText('Tổng 21 dòng')).toBeTruthy()
    expect(within(drawer).getByText('−60.000')).toBeTruthy()
    await act(async () => fireEvent.click(within(drawer).getByRole('button', { name: 'Xem thêm, còn 1 dòng' })))
    expect(await within(drawer).findByText('NG-2-0')).toBeTruthy()
    expect(within(drawer).getByText('NG-1-0')).toBeTruthy()
    expect(within(drawer).queryByRole('button', { name: /Xem thêm/ })).toBeNull()
  })

  it('khung tiền lỗi thì các phần khác vẫn hiện, bấm Thử lại thì tải lại', async () => {
    moneyFails = true
    await open()
    expect(screen.getByText('Chưa tải được số tiền')).toBeTruthy()
    expect(screen.getByText('Việc theo bước')).toBeTruthy()
    moneyFails = false
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
      await new Promise((done) => setTimeout(done, 20))
    })
    expect(screen.getByText('915.000 ₫')).toBeTruthy()
  })

  it('lọc Lazada: khung tiền báo không tính, API nhận đúng sàn', async () => {
    await open('/app?platform=lazada')
    expect(screen.getByText('Không tính cho Lazada')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Hỏa tốc quá hạn/ }).getAttribute('href')).toBe('/app/order-groups?express=1&overdue=1&platform=lazada')
    expect(lastCall('/dashboard/orders-by-day')?.searchParams.get('platform')).toBe('lazada')
  })

  it('"?" hiện khi bấm, mỗi lúc một bảng, Esc thì tắt', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Giải thích: Chi phí' }))
    expect(screen.getByRole('tooltip').textContent).toContain('Tổng các khoản làm giảm')
    fireEvent.click(screen.getByRole('button', { name: 'Giải thích: Tổng điều chỉnh' }))
    expect(screen.getAllByRole('tooltip')).toHaveLength(1)
    expect(screen.getByRole('tooltip').textContent).toContain('5.000 − 90.000 = −85.000 ₫')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

describe('Tổng quan bản AOFP-762', () => {
  it('4 ô: hai phần theo sàn cộng lại bằng số lớn; lọc một sàn thì ẩn hai phần', async () => {
    await open()
    const tile = screen.getByRole('heading', { name: /^Doanh thu đã giao/ }).parentElement as HTMLElement
    expect(within(tile).getByText('900.000 ₫')).toBeTruthy()
    expect(within(tile).getByText('700.000 ₫')).toBeTruthy()
    expect(within(tile).getByText('200.000 ₫')).toBeTruthy()
    cleanup()
    await open('/app?platform=aurelle')
    const filtered = screen.getByRole('heading', { name: /^Doanh thu đã giao/ }).parentElement as HTMLElement
    expect(within(filtered).queryByText('Lazada và Tiki')).toBeNull()
  })

  it('các bước: tỷ lệ tính theo bước trước, trên đơn nhận trong kỳ', async () => {
    await open()
    const steps = screen.getByRole('heading', { name: 'Đơn nhận trong kỳ đã đi tới đâu' }).parentElement as HTMLElement
    expect(within(steps).getAllByText('100% của bước trước')).toHaveLength(2)
    expect(within(steps).getByText('50% của bước trước')).toBeTruthy()
  })

  it('Việc làm trong kỳ: kỳ trước lấy cùng nguồn với biểu đồ, chỉ dùng số tổng hợp khi chưa có', async () => {
    const work = () => (screen.getByRole('heading', { name: 'Việc làm trong kỳ' }).closest('.ov-done') as HTMLElement).textContent
    await open()
    // orders-by-day: 28 so với 20, 14 so với 14. Số tổng hợp cố ý khác hẳn.
    expect(work()).toContain('tăng 40% so với kỳ trước')
    expect(work()).not.toContain('giảm')
    cleanup()
    ordersFail = true
    await open()
    expect(work()?.match(/giảm 50% so với kỳ trước/g)).toHaveLength(2)
  })

  it('10 sản phẩm: trống thì nói rõ, có thì hiện mã và số món', async () => {
    await open()
    expect(screen.getByText('Chưa bán được món nào trong kỳ')).toBeTruthy()
    cleanup()
    topProducts = [{ sku: 'ATHUN-1', name: 'Áo thun', variation: 'Trắng / M', quantity: 19, revenueVnd: 2_373_000, orders: 18 }]
    await open()
    const row = screen.getByText('ATHUN-1').closest('tr') as HTMLTableRowElement
    expect([...row.cells].map((cell) => cell.textContent)).toEqual(['1', 'Áo thun, Trắng / MATHUN-1', '19', '2.373.000', '18'])
    expect(screen.getByText('Trong kỳ chỉ có 1 mã sản phẩm bán được')).toBeTruthy()
  })

  it('dải việc gấp chỉ hiện khi có việc', async () => {
    await open()
    expect(screen.getByRole('link', { name: /Hỏa tốc quá hạn/ }).getAttribute('href')).toBe('/app/order-groups?express=1&overdue=1')
    expect(screen.getByRole('link', { name: /Hỏa tốc sắp hạn/ }).getAttribute('href')).toBe('/app/order-groups?express=1&due_soon=1')
    cleanup()
    actionQueue = { awaitingPick: 3 }
    await open()
    expect(screen.queryByText('Cần xử lý ngay')).toBeNull()
  })

  it('Việc theo bước thu gọn vẫn thấy số, mở ra thì đường dẫn mang bộ lọc', async () => {
    await open()
    const toggle = screen.getByRole('button', { name: /Việc theo bước/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    const to = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href')
    expect(to(/Chờ giao/)).toBe('/app/shipping?tab=packed')
    expect(to(/Kế hoạch chờ duyệt/)).toBe('/app/packing?tab=pending_approval')
    expect(to(/Chờ xác nhận hủy/)).toBe('/app/orders?need_cancel_confirm=true')
    expect(to(/Phiếu chờ nhận/)).toBe('/app/returns?status=awaiting_receipt')
  })
})

describe('tab Đơn hàng', () => {
  it('chọn ngày bằng phím, ngày nằm trên địa chỉ, có cột Đơn hủy và sàn không có đơn ghi 0', async () => {
    await open('/app?tab=orders')
    expect(screen.getByText('Cả 7 ngày')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Chọn ngày' }), { key: 'Home' })
    expect(screen.getByTestId('address').textContent).toMatch(/day=\d{4}-\d\d-\d\d/)
    expect(screen.getAllByText('tiếp nhận 4 đơn, giao 2 đơn').length).toBeGreaterThan(0)
    expect(screen.getByRole('columnheader', { name: 'Đơn hủy, tỷ lệ' })).toBeTruthy()
    const tiki = screen.getByRole('button', { name: 'Tiki' }).closest('tr') as HTMLElement
    expect(within(tiki).getAllByText('0')).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'Xem cả kỳ' }))
    expect(screen.getByTestId('address').textContent).not.toContain('day=')
  })

  it('xem Hôm nay thì so với trung bình 7 ngày trên biểu đồ', async () => {
    await open('/app?tab=orders&range=today')
    expect(calls.filter((url) => url.pathname.endsWith('/dashboard/orders-by-day'))).toHaveLength(1)
    fireEvent.click(screen.getAllByRole('button', { name: 'Giải thích: Số đơn so với trung bình ngày' })[0] as HTMLElement)
    expect(screen.getByRole('tooltip').textContent).toContain('trong 7 ngày trên biểu đồ')
    expect(screen.getByRole('tooltip').textContent).toContain('4 đơn so với 4 đơn là 0%')
  })

  it('chọn tên sàn thì lọc riêng sàn đó', async () => {
    await open('/app?tab=orders')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'AURELLE' }))
      await new Promise((done) => setTimeout(done, 20))
    })
    expect(screen.getByTestId('address').textContent).toContain('platform=aurelle')
    expect(screen.getByRole('button', { name: 'Xem lại tất cả sàn' })).toBeTruthy()
  })
})
