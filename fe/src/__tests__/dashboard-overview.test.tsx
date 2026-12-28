import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compare, comparedDays, comparisonText } from '../components/dashboard/compare-dates'
import { change, money as amount, signed, vnd } from '../components/dashboard/overview-format'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { chartRange, resolveDateRange } from '../lib/dashboard-range'
import { clearDashboardCache } from '../lib/dashboard-cache'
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

/** Mốc so sánh tính như resolveRange của máy chủ: lùi đúng độ dài. */
function comparedRange(url: URL) {
  const from = Date.parse(url.searchParams.get('from') ?? '')
  const to = Date.parse(url.searchParams.get('to') ?? '')
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), previousFrom: new Date(2 * from - to).toISOString(), previousTo: new Date(from).toISOString(), generatedAt: new Date().toISOString() }
}
const label = (path: string): string => comparedDays(comparedRange(lastCall(path) as URL), true)

/** Trả theo số ngày của lần gọi, đúng cách máy chủ làm. */
function ordersByDay(url: URL) {
  const from = Date.parse(url.searchParams.get('from') ?? '') + 7 * 3_600_000
  const to = Date.parse(url.searchParams.get('to') ?? '') + 7 * 3_600_000 - 1
  const first = Math.floor(from / 86_400_000)
  const count = Math.floor(to / 86_400_000) - first + 1
  const days = Array.from({ length: count }, (_, i) => ({ date: new Date((first + i) * 86_400_000).toISOString().slice(0, 10), ...bucket(4, 2) }))
  return { range: comparedRange(url), days, total: bucket(4 * count, 2 * count), previous: bucket(20, 14), topProducts, returns: { closed: 1, rate: 0.05 } }
}

let estimatedCount = 1

/** Tiền lời của khoảng đang xem: đúng ví dụ 970.000 − 450.000 + 90.000 − 90.000 = 520.000. */
let profit = { goodsCostVnd: -450_000, goodsRestockedVnd: 90_000, warehouseLossVnd: -90_000, totalVnd: 520_000, estimatedCostVnd: 0, unitsWithoutCost: 0, groupsWithoutGoodsCost: 0 }
let expected = { ordersPlaced: 10, ordersDelivered: 6, ordersPending: 4, revenue: { doneVnd: 600_000, ifAllDeliveredVnd: 1_000_000 }, profit: { doneVnd: 200_000, ifAllDeliveredVnd: 330_000 }, pending: { revenueVnd: 400_000, shippingDifferenceVnd: -2_000, packagingVnd: -8_000, goodsCostVnd: -260_000 }, estimate: { packagingPerOrderVnd: 2_000, ordersWithoutPacking: 0, ordersWithEstimatedCost: 0, unitsWithoutCost: 0 } }

const period = (remaining: number, shipping: number) => ({
  profit,
  loss: { totalVnd: 120_000, estimated: true, unitsWithoutCost: 0, byKind: [{ kind: 'warehouse_loss', lossVnd: 90_000, count: 1 }, { kind: 'return_shipping', lossVnd: 30_000, count: 2 }] },
  operating: { deliveredOrders: 14, shippingVnd: 350_000, packagingVnd: 60_000, shippingPerOrderVnd: 25_000, packagingPerOrderVnd: 4_286, perOrderVnd: 29_286, rate: 0.41 },
  totals: { revenue: 1_000_000, packaging: -60_000, return_shipping: -20_000, shipping_difference: shipping, compensation: 0, box_recovered: 5_000, remaining },
  deliveredOrders: 14,
  returnLoss: { totalVnd: 30_000, count: 1, estimatedCount, byReason: [{ reasonCode: 'damaged', label: 'Hàng lỗi', totalVnd: 30_000, count: 1 }] },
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
        range: comparedRange(url),
        platforms: platform === 'lazada' ? [] : ['aurelle', 'chophien'],
        current: period(915_000 + shippingDifference + 10_000, shippingDifference),
        previous: period(800_000, 4_000),
        expected,
        notCounted: { ordersInTransit: 2, returnsNotInspected: 0, damagedUnits: 0, lostParcelsWithoutCompensation: 0, groupsMissingCarrierFee: 0 },
      },
    }))
  }
  if (path === '/dashboard/money/losses') {
    return Promise.resolve(Response.json({ items: [{ date: '2026-12-22T03:00:00.000Z', kind: 'warehouse_loss', reason: 'rejected_at_packing', lossVnd: 90_000, estimated: true, unitsWithoutCost: 0, groupId: 'g1', groupCode: 'NG-1', orders: [], returnId: null, rmaCode: null }], total: 1, page: 1, limit: 20, totalVnd: 90_000 }))
  }
  if (path === '/dashboard/money/entries' && url.searchParams.get('line') === 'goods_cost') {
    return Promise.resolve(Response.json({ items: [{ date: '2026-12-22T03:00:00.000Z', line: 'goods_cost', reason: 'delivered', amountVnd: -450_000, estimated: false, estimatedVnd: 0, sku: 'ATHUN-021-TRANG-M', quantity: 3, unitCostVnd: 150_000, unitsWithoutCost: 0, lotCodes: ['LO-A'], groupId: 'g1', groupCode: 'NG-1', orders: [], returnId: null, rmaCode: null }], total: 1, page: 1, limit: 20, totalVnd: -450_000 }))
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

const money = (): HTMLElement => screen.getByRole('region', { name: 'Doanh thu và chi phí' })
const part = (name: string): HTMLElement => within(money()).getByRole('region', { name })
const FEES = 'Phí vận chuyển và bao bì'
const column = (name: string): HTMLElement => screen.getByRole('heading', { name: new RegExp(`^${name}`), level: 2 }).parentElement as HTMLElement

const lastCall = (path: string): URL | undefined => calls.filter((url) => url.pathname.endsWith(path)).at(-1)

beforeEach(() => {
  calls = []
  moneyFails = false
  ordersFail = false
  actionQueue = { expressOverdue: 1, expressDueSoon: 2, awaitingPick: 3 }
  topProducts = []
  shippingDifference = -10_000
  estimatedCount = 1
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
  clearDashboardCache()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('khoảng ngày', () => {
  const now = new Date('2026-12-25T06:00:00.000Z')

  it('"7 ngày" là hôm nay và 6 ngày trước, từ 0 giờ Việt Nam', () => {
    expect(resolveDateRange('7', '', '', now, null)).toEqual({
      from: '2026-12-18T17:00:00.000Z', to: '2026-12-25T06:00:00.000Z', firstDay: '2026-12-19', lastDay: '2026-12-25',
    })
  })
  it('sau 17 giờ UTC đã là ngày mới ở Việt Nam', () => {
    expect(resolveDateRange('today', '', '', new Date('2026-12-24T18:00:00.000Z'), null)?.firstDay).toBe('2026-12-25')
  })
  it('tự chọn: gồm cả ngày cuối, chặn ngược ngày, quá 366 ngày, ngày tương lai', () => {
    expect(resolveDateRange('custom', '2026-12-01', '2026-12-10', now, null)?.to).toBe('2026-12-10T17:00:00.000Z')
    expect(resolveDateRange('custom', '2026-12-10', '2026-12-01', now, null)).toBeNull()
    expect(resolveDateRange('custom', '2025-12-01', '2026-12-10', now, null)).toBeNull()
    expect(resolveDateRange('custom', '2026-12-20', '2026-12-26', now, null)).toBeNull()
  })
  it('xem một ngày thì biểu đồ vẽ 7 ngày', () => {
    const day = resolveDateRange('today', '', '', now, null)
    expect(day && chartRange(day).firstDay).toBe('2026-12-19')
  })
})

describe('cách viết số', () => {
  it('dấu trừ, dấu cộng và số 0', () => {
    expect([amount(-350), signed(300_000), signed(0), vnd(-0)]).toEqual(['−350', '+300.000', '0', '0 ₫'])
  })
  it('kỳ trước bằng 0 thì không chia', () => {
    expect(change(5, 0, true).text).toBe('kỳ trước 0')
    expect(change(0, 0, true).text).toBe('không đổi')
    expect(change(85, 100, true)).toEqual({ text: 'giảm 15%', versusPrevious: true })
  })
})

describe('so sánh với ngày thật', () => {
  const now = new Date('2026-12-26T04:26:00.000Z')
  const days = (preset: 'today' | '7' | '30' | 'custom', from = '', to = '', viText = true): string => {
    const range = resolveDateRange(preset, from, to, now, null)
    if (!range) throw new Error('khoảng ngày sai')
    const start = Date.parse(range.from)
    return comparedDays({ previousFrom: new Date(2 * start - Date.parse(range.to)).toISOString(), previousTo: range.from, generatedAt: now.toISOString() }, viText)
  }

  it('máy chủ so cùng khung giờ (AOFP-829): xem Hôm nay lúc 11:26 thì mốc cuối là 11:26 hôm qua, vẫn ghi hôm qua', () => {
    const range = { previousFrom: '2026-12-24T17:00:00.000Z', previousTo: '2026-12-25T04:26:00.000Z', generatedAt: '2026-12-26T04:26:00.000Z' }
    expect([comparedDays(range, true), comparedDays(range, false)]).toEqual(['hôm qua', 'yesterday'])
    expect(comparedDays({ ...range, previousFrom: '2026-12-12T17:00:00.000Z', previousTo: '2026-12-19T04:26:00.000Z' }, true)).toBe('13/12 – 19/12')
  })

  it('Hôm nay, 7 ngày, 30 ngày, tự chọn', () => {
    expect([days('today'), days('7'), days('30')]).toEqual(['hôm qua', '13/12 – 19/12', '28/10 – 26/11'])
    expect(days('custom', '2026-12-01', '2026-12-10')).toBe('21/11 – 30/11')
    expect(days('custom', '2026-12-10', '2026-12-10')).toBe('09/12')
    expect(days('today', '', '', false)).toBe('yesterday')
    expect(comparedDays(undefined, true)).toBe('trước đó')
  })

  it('không ghi phần trăm khi số trước là 0, âm, hoặc từ 1.000% trở lên', () => {
    const text = (value: number, before: number): string => comparisonText(compare(value, before, vnd(before), '13/12 – 19/12', true))
    expect(text(26_047_000, -203_000)).toBe('13/12 – 19/12: −203.000 ₫')
    expect(text(5, 0)).toBe('13/12 – 19/12 chưa có')
    expect(text(71_300, 5_000)).toBe('13/12 – 19/12: 5.000 ₫')
    expect(text(1_100, 100)).toBe('13/12 – 19/12: 100 ₫')
    expect(text(1_090, 100)).toBe('tăng 990% so với 13/12 – 19/12')
    expect(text(85, 100)).toBe('giảm 15% so với 13/12 – 19/12')
    expect(text(-50, 100)).toBe('giảm 150% so với 13/12 – 19/12')
    expect(text(0, 0)).toBe('không đổi so với 13/12 – 19/12')
  })

  it('trang không còn chữ kỳ này, kỳ trước, trong kỳ', async () => {
    await open()
    expect(document.body.textContent).not.toMatch(/kỳ này|kỳ trước|trong kỳ|cả kỳ/i)
    expect(document.querySelector('[aria-label*="kỳ"]')).toBeNull()
  })

  it('xem Hôm nay thì ghi hôm qua', async () => {
    await open('/app?range=today')
    expect(screen.getAllByText('so với hôm qua').length).toBeGreaterThan(0)
  })
})

describe('Tổng quan', () => {
  it('khung tiền dùng số của API, đọc như phép tính: doanh thu − phí − tiền hàng = tiền lời', async () => {
    shippingDifference = 45_000
    await open()
    expect([...money().querySelectorAll('.ov-eq-sum')].map((item) => item.textContent)).toEqual(['1.000.000', '−30.000', '−450.000'])
    expect(part('Tiền lời').querySelector('strong')?.textContent).toBe('520.000 ₫')
    expect(within(part('Tiền lời')).getByText('Bằng 52% doanh thu')).toBeTruthy()
    expect(within(part('Tiền lời')).getByText('970.000')).toBeTruthy()
    expect(money().querySelector('.ov-head')?.textContent).toContain(`trước đó là ${label('/dashboard/money')}`)
  })

  it('chênh lệch phí vận chuyển âm tính vào Chi phí, dương tính vào bù đắp', async () => {
    await open()
    expect(part(FEES).textContent).toContain('Chi phí −90.000, bù đắp +5.000')
    expect(within(part(FEES)).getByText('Trước đó −71.000')).toBeTruthy()
    cleanup()
    shippingDifference = 7_000
    await open()
    expect(part(FEES).textContent).toContain('Chi phí −80.000, bù đắp +12.000')
    expect(within(part(FEES)).getByText('+7.000')).toBeTruthy()
  })

  it('phí hàng trả ghi số phiếu ước tính, không có phiếu ước tính thì ẩn', async () => {
    estimatedCount = 11
    await open()
    expect(within(part(FEES)).getByText('11 phiếu chưa có phí thật').closest('li')?.textContent).toContain('Phí vận chuyển hàng trả, hàng đổi và giao thất bại')
    cleanup()
    estimatedCount = 0
    await open()
    expect(within(part(FEES)).queryByText(/phí thật/)).toBeNull()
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

  describe('tiền lời', () => {
    const zero = { ...profit }
    const usual = expected
    afterEach(() => {
      profit = zero
      expected = usual
    })

    it('tiền hàng ghi đủ ba khoản; không thiếu dữ liệu thì không cảnh báo, không ghi ước tính', async () => {
      await open()
      expect([...part('Tiền hàng').querySelectorAll('li > b')].map((b) => b.textContent)).toEqual(['−450.000', '+90.000', '−90.000'])
      expect(screen.queryByText(/cao hơn thật/)).toBeNull()
      expect(within(money()).queryByText(/ước tính/)).toBeNull()
    })

    it('đang lỗ thì nói lỗ và chỉ chỗ hết doanh thu; chưa có doanh thu thì không chia phần trăm', async () => {
      profit = { ...zero, goodsCostVnd: -1_100_000, totalVnd: -185_000 }
      await open()
      expect(within(part('Tiền lời')).getByText('Đang lỗ, bằng 19% doanh thu')).toBeTruthy()
      expect(within(money()).getByText('hết doanh thu')).toBeTruthy()
    })

    it('thiếu giá nhập, nhóm cũ thiếu dữ liệu, giá ước tính: đều ghi ra', async () => {
      profit = { ...zero, unitsWithoutCost: 2, groupsWithoutGoodsCost: 1, estimatedCostVnd: -100_000 }
      await open()
      expect(screen.getByText('Có 2 món chưa có giá nhập, tiền lời đang cao hơn thật')).toBeTruthy()
      expect(screen.getByText('Có 1 nhóm đơn cũ thiếu dữ liệu, tiền lời đang cao hơn thật')).toBeTruthy()
      expect(within(part('Tiền hàng')).getByText('Gồm 100.000 ước tính')).toBeTruthy()
    })

    it('bấm Giá vốn hàng bán mở từng món kèm giá nhập và mã lô', async () => {
      await open()
      await act(async () => fireEvent.click(screen.getByRole('button', { name: /Giá vốn hàng bán, −450.000 ₫, xem chi tiết/ })))
      const row = (await screen.findByText('LO-A')).closest('tr')?.textContent
      expect(lastCall('/dashboard/money/entries')?.searchParams.get('line')).toBe('goods_cost')
      expect(row).toContain('ATHUN-021-TRANG-M')
      expect(row).toContain('150.000')
    })

    it('ô Nếu giao hết ghi cả hai số và nói rõ tính theo ngày đặt; chưa có đơn thì báo', async () => {
      await open()
      const card = screen.getByRole('heading', { name: /^Nếu giao hết/ }).closest('section') as HTMLElement
      expect([...card.querySelectorAll('dd b')].map((b) => b.textContent)).toEqual(['600.000 ₫', '1.000.000 ₫', '200.000 ₫', '330.000 ₫'])
      expect(card.textContent).toContain('tính theo ngày đặt')
      expect(card.textContent).toContain('10 đơn đặt, 6 đã giao, 4 chưa giao')
      cleanup()
      expected = { ...usual, ordersPlaced: 0 }
      await open()
      expect(screen.getByText(/^Chưa có đơn nào đặt/)).toBeTruthy()
    })

    it('các khoản lỗ xếp lớn trước, đủ 6 loại, bấm mở đúng loại', async () => {
      await open()
      const card = screen.getByRole('heading', { name: /^Các khoản lỗ/ }).closest('section') as HTMLElement
      expect(card.textContent).toContain('Đã trừ sẵn trong Tiền lời, không trừ thêm')
      const rows = [...card.querySelectorAll('.ov-items li')]
      expect(rows).toHaveLength(6)
      expect(rows[0].textContent).toContain('Hàng hỏng trong kho')
      await act(async () => fireEvent.click(within(card).getByRole('button', { name: /Hàng hỏng trong kho, 90.000 ₫, xem chi tiết/ })))
      expect(await screen.findByText('Bị loại lúc đóng gói')).toBeTruthy()
      expect(lastCall('/dashboard/money/losses')?.searchParams.get('kind')).toBe('warehouse_loss')
    })

    it('chi phí mỗi đơn lấy cùng phạm vi khung tiền; Lazada thì không tính', async () => {
      await open()
      const card = (): HTMLElement => screen.getByRole('heading', { name: /^Chi phí vận hành mỗi đơn/ }).closest('section') as HTMLElement
      expect(card().textContent).toContain('29.286 ₫')
      expect(card().textContent).toContain('14 đơn AURELLE và Chợ Phiên đã giao')
      cleanup()
      await open('/app?platform=lazada')
      expect(card().textContent).toContain('Không tính cho sàn đang chọn')
      expect(screen.queryByText('Nếu giao hết')).toBeNull()
    })
  })

  it('khung tiền lỗi thì các phần khác vẫn hiện, bấm Thử lại thì tải lại', async () => {
    moneyFails = true
    await open()
    expect(screen.getByText('Chưa tải được số tiền')).toBeTruthy()
    expect(screen.getByText('Việc theo bước')).toBeTruthy()
    moneyFails = false
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Thử lại' })[0])
      await new Promise((done) => setTimeout(done, 20))
    })
    expect(within(part('Tiền lời')).getByText('915.000')).toBeTruthy()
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
    fireEvent.click(screen.getByRole('button', { name: 'Giải thích: Còn lại sau phí vận chuyển và bao bì' }))
    expect(screen.getAllByRole('tooltip')).toHaveLength(1)
    expect(screen.getByRole('tooltip').textContent).toContain('là −85.000 ₫')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

describe('Tổng quan bản AOFP-762', () => {
  it('bảng doanh thu: các dòng sàn cộng lại bằng số lớn; lọc một sàn thì ẩn các dòng', async () => {
    await open()
    const placed = column('Doanh thu đặt hàng')
    const delivered = column('Doanh thu đã giao')
    expect(delivered.querySelector('strong')?.textContent).toBe('900.000 ₫')
    expect(within(delivered).getByText('700.000')).toBeTruthy()
    expect(within(delivered).getByText('200.000')).toBeTruthy()
    // 7 ngày, mỗi ngày 4 đơn nhận và 2 đơn giao; bucket() trừ 2 đơn không hợp lệ.
    expect(within(placed).getByText('26 đơn')).toBeTruthy()
    expect(within(delivered).getByText('14 đơn')).toBeTruthy()
    expect(within(column('Giá trị trung bình mỗi đơn')).queryByText(/^\d+ đơn$/)).toBeNull()
    cleanup()
    await open('/app?platform=aurelle')
    expect(within(column('Doanh thu đã giao')).queryByText('Lazada')).toBeNull()
  })

  it('4 sàn luôn có đủ 4 dòng riêng, không phải bấm mở', async () => {
    await open()
    const delivered = column('Doanh thu đã giao')
    for (const name of ['AURELLE', 'Chợ Phiên', 'Lazada', 'Tiki']) expect(within(delivered).getByText(name)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Xem riêng từng sàn' })).toBeNull()
  })

  it('các bước: tỷ lệ tính theo bước trước, trên đơn nhận những ngày đang xem', async () => {
    await open()
    const steps = screen.getByRole('heading', { name: /^Đơn nhận .+ đã đi tới đâu$/ }).parentElement as HTMLElement
    expect(within(steps).getAllByText('100% của bước trước')).toHaveLength(2)
    expect(within(steps).getByText('50% của bước trước')).toBeTruthy()
  })

  it('Việc đã làm: số so sánh lấy cùng nguồn với biểu đồ, chỉ dùng số tổng hợp khi chưa có', async () => {
    const work = () => (screen.getByRole('heading', { name: 'Việc đã làm' }).closest('.ov-done') as HTMLElement).textContent
    await open()
    // orders-by-day: 28 so với 20, 14 so với 14. Số tổng hợp cố ý khác hẳn.
    expect(work()).toContain(`tăng 40% so với ${label('/dashboard/orders-by-day')}`)
    expect(work()).not.toContain('giảm')
    cleanup()
    clearDashboardCache()
    ordersFail = true
    await open()
    expect(work()?.match(/giảm 50% so với 12\/12 – 18\/12/g)).toHaveLength(2)
  })

  it('10 sản phẩm: trống thì nói rõ, có thì hiện mã và số món', async () => {
    await open()
    expect(screen.getByText(/^Chưa bán được món nào \d/)).toBeTruthy()
    cleanup()
    topProducts = [{ sku: 'ATHUN-1', name: 'Áo thun', variation: 'Trắng / M', quantity: 19, revenueVnd: 2_373_000, orders: 18 }]
    await open()
    const row = screen.getByText('ATHUN-1').closest('tr') as HTMLTableRowElement
    expect([...row.cells].map((cell) => cell.textContent)).toEqual(['1', 'Áo thun, Trắng / MATHUN-1', '19', '2.373.000', '18'])
    expect(screen.getByText(/chỉ có 1 mã sản phẩm bán được$/)).toBeTruthy()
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
    fireEvent.click(screen.getByRole('button', { name: 'Xem tất cả ngày' }))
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
