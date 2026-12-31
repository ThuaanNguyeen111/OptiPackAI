import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarketplaceOrderDetailScreen } from '../components/marketplace/MarketplaceOrderDetailScreen'
import { OrderDetailPage } from '../pages/OrderDetailPage'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { UserRole } from '../types/auth'

type Row = Record<string, unknown>
let rows: Row[] = []
let timeline: Row[] = []
let shipment: Row | null = null
let returns: Row[] = []
let samePhone: Row[] = []
let failing: (url: string) => boolean = () => false
let calls: string[] = []

const item = (sku: string, quantity: number, unitPrice: number, status = 'pending'): Row => ({ sku, name: `Món ${sku}`, variation: 'Đen / M', status, quantity, unitPrice, lineTotal: quantity * unitPrice, platformOrderItemIds: [sku] })
function order(id: string, over: Row = {}): Row {
  const items = (over.items as Row[] | undefined) ?? [item('AO', 3, 120_000), item('QUAN', 1, 240_000)]
  const totalAmount = (over.totalAmount as number | undefined) ?? items.reduce((sum, row) => sum + (row.lineTotal as number), 0) + 30_000
  return {
    id, platform: 'aurelle', shopId: 's', platformOrderId: id, platformOrderNumber: `KA-${id.toUpperCase()}`, status: 'pending',
    recipientName: 'Thuận Minh', recipientPhone: '0377111111', recipientAddressLine1: '47/11 Nguyễn Văn Đậu, Phường Gia Định', recipientCity: 'Thành phố Hồ Chí Minh',
    isConsolidated: false, consolidatedGroupCode: 'NG-1', consolidatedGroupId: 'g1', fulfillmentStatus: 'picking', totalAmount, paymentMethod: 'COD', codAmountVnd: totalAmount,
    currency: 'VND', itemCount: items.length, items, createdAt: '2026-12-21T08:20:00.000Z', ...over,
  }
}
const pair = (second: Row): void => {
  rows = [order('a', { isConsolidated: true }), order('b', { platform: 'chophien', isConsolidated: true, items: [item('SHORT', 5, 160_000)], createdAt: '2026-12-21T08:21:00.000Z', ...second })]
}

beforeEach(() => {
  // Trang ghi thêm năm khi đơn thuộc năm khác: giữ ngày cố định để bài test không đỏ khi sang năm mới.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T03:00:00.000Z') })
  timeline = []; shipment = null; returns = []; samePhone = []; failing = () => false; calls = []
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  vi.stubGlobal('fetch', async (input: RequestInfo) => {
    const url = String(input)
    calls.push(url)
    if (failing(url)) return Response.json({ message: 'Lỗi máy chủ' }, { status: 500 })
    if (url.includes('/timeline')) return Response.json({ orderGroupId: 'g1', items: timeline })
    if (url.includes('/shipments/group/')) return Response.json(shipment)
    if (url.includes('/returns')) return Response.json({ items: returns, total: returns.length, page: 1, limit: 20 })
    if (url.includes('/dashboard/money/')) return Response.json({ applicable: true, entries: [] })
    if (/\/orders\?.*q=/.test(url)) return Response.json({ orders: samePhone, nextCursor: null })
    if (/\/orders\?/.test(url)) return Response.json({ orders: rows, nextCursor: null })
    const id = url.match(/\/orders\/(\w+)$/)?.[1]
    if (id) {
      const row = rows.find((o) => o.id === id)
      return Response.json(row ?? { message: 'Không tìm thấy đơn hàng.', error_code: 'ORD_ORDER_NOT_FOUND' }, { status: row ? 200 : 404 })
    }
    return Response.json([])
  })
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function open(path = '/app/admin/orders/a'): Promise<void> {
  render(
    <ThemeProvider><MemoryRouter initialEntries={[path]}><AuthProvider><PortalProvider><ToastProvider>
      <Routes>
        <Route path="/app/admin/orders/:id" element={
          <MarketplaceOrderDetailScreen listPath="/app/admin/orders" detailPath={(id) => `/app/admin/orders/${id}`} groupFilterPath={(id) => `/app/admin/orders?group=${id}`} breadcrumbs={(label) => [{ label }]} />
        } />
        <Route path="/app/orders/:id" element={<OrderDetailPage />} />
        <Route path="*" element={<p>trang khác</p>} />
      </Routes>
    </ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  await waitFor(() => expect(document.querySelector('.od-pay, .od-bill, .od [role=alert]')).toBeTruthy())
  await act(async () => { await Promise.resolve() })
}
const plain = (node: Element | null): string => (node?.textContent ?? '').replace(/\s+/g, ' ')
const pays = (): string[] => [...document.querySelectorAll('.od-pay')].map(plain)
const bill = (): string => plain(document.querySelector('.od-bill'))
const title = (): string => plain(document.querySelector('.od h1'))

describe('đơn gộp', () => {
  it('Chủ cửa hàng mở đơn cũng ra trang mới, chuyển người vẫn ở đường dẫn của mình', async () => {
    writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.STORE_OWNER, mustChangePassword: false })
    pair({ recipientName: 'Thuận Anh' })
    await open('/app/orders/a')
    expect(title()).toContain('Nhóm 2 đơn')
    expect(document.querySelector('.od-back')?.getAttribute('href')).toBe('/app/orders')
    fireEvent.click(screen.getByRole('button', { name: /Thuận Anh/ }))
    await waitFor(() => expect(title()).toContain('KA-B'))
    expect(pays()).toHaveLength(1)
  })

  it('mở đơn gộp thì hiện cả nhóm trước, bấm một người mới xem riêng', async () => {
    pair({ recipientName: 'Thuận Anh' })
    await open()
    expect(title()).toContain('Nhóm 2 đơn')
    expect(pays()).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /Thuận Minh/ }))
    await waitFor(() => expect(title()).toContain('KA-A'))
    expect(pays()).toHaveLength(1)
  })

  it('khác tên: mỗi người một số tiền, bấm sang người kia thì không tải lại đơn', async () => {
    pair({ recipientName: 'Thuận Anh' })
    await open('/app/admin/orders/a?view=order')
    expect(plain(document.querySelector('.od-customer h2'))).toContain('2 người nhận, cùng địa chỉ')
    expect(screen.getByText('Đóng kiện và thanh toán riêng theo người nhận')).toBeTruthy()
    expect(pays()).toHaveLength(1)
    expect(pays()[0]).toContain('630.000')
    expect(pays()[0]).toContain('Chưa thu tiền')
    const before = calls.filter((url) => /\/orders\/\w+$/.test(url)).length
    fireEvent.click(screen.getByRole('button', { name: /Thuận Anh/ }))
    await waitFor(() => expect(title()).toContain('KA-B'))
    expect(pays()[0]).toContain('830.000')
    expect(calls.filter((url) => /\/orders\/\w+$/.test(url))).toHaveLength(before)

    fireEvent.click(screen.getByRole('button', { name: /Xem cả nhóm/ }))
    await waitFor(() => expect(title()).toContain('Nhóm 2 đơn'))
    expect(pays()).toHaveLength(2)
    expect(plain(document.querySelector('.od-group-total'))).toContain('Tổng nhóm, 9 món 1.460.000')
    // Dấu "?" không lặp lại ở cột thứ hai.
    expect(document.querySelectorAll('.od-person')[1].querySelectorAll('.help-tip')).toHaveLength(0)
  })

  it('cùng tên: một ô tiền gộp, không gọi là hai người', async () => {
    pair({ recipientName: 'thuận  minh' })
    await open('/app/admin/orders/a')
    expect(plain(document.querySelector('.od-customer h2'))).toContain('1 người nhận, 2 đơn')
    expect(screen.getByText('Có thể đóng chung kiện')).toBeTruthy()
    expect(pays()).toHaveLength(1)
    expect(pays()[0]).toContain('1.460.000')
  })

  it('đơn đã hủy không cộng vào tổng nhóm, nhãn nhóm theo đơn còn lại', async () => {
    pair({ recipientName: 'Thuận Anh' })
    rows[0] = { ...rows[0], status: 'canceled', sellerCanceled: true }
    await open('/app/admin/orders/a')
    expect(plain(document.querySelector('.od-group-total'))).toContain('5 món 830.000')
    expect(plain(document.querySelector('.od-all'))).toContain('2 đơn, 1 đã hủy, 5 món, 830.000')
    expect(plain(document.querySelector('.od-title-extra'))).toBe('Chưa giao')
    fireEvent.click(screen.getByRole('button', { name: /Thuận Minh/ }))
    expect(await screen.findByText('Người bán đã hủy đơn')).toBeTruthy()
    expect(document.querySelector('.od-pay')?.hasAttribute('data-canceled')).toBe(true)
  })

  it('một đơn không tải được: đơn đó báo lỗi, tổng nhóm chưa hiện, thử lại thì đủ', async () => {
    pair({ recipientName: 'Thuận Anh' })
    failing = (url) => /\/orders\/b$/.test(url)
    await open('/app/admin/orders/a')
    expect(screen.getByText('Không tải được sản phẩm của đơn KA-B')).toBeTruthy()
    expect(document.querySelector('.od-group-total')).toBeNull()
    failing = () => false
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(pays()).toHaveLength(2))
  })

  it('không tải được các đơn cùng nhóm: vẫn xem được đơn đang mở', async () => {
    pair({ recipientName: 'Thuận Anh' })
    failing = (url) => /\/orders\?/.test(url)
    await open()
    expect(bill()).toContain('630.000')
    expect(screen.getByText('Không tải được các đơn khác trong nhóm')).toBeTruthy()
  })
})

describe('tiền khách phải trả', () => {
  it('giao thiếu: trừ phần thiếu và lấy đúng số hãng thu', async () => {
    rows = [order('a', { codAmountVnd: 510_000 })]
    await open()
    expect(bill()).toMatch(/Trừ phần giao thiếu.*−120\.000/)
    expect(bill()).toMatch(/Khách phải trả.*510\.000/)
  })

  it('Lazada: không đoán cách trả, không gọi khoản chênh là phí vận chuyển', async () => {
    rows = [order('a', { platform: 'lazada', paymentMethod: null, codAmountVnd: 0, totalAmount: 570_000, recipientPhone: '84******16' })]
    await open()
    const text = bill()
    expect(text).toContain('Chênh lệch so với tiền hàng')
    expect(text).toContain('570.000')
    expect(text).toContain('Sàn không cho biết cách trả')
    expect(text).not.toMatch(/Phí vận chuyển|Chưa thu tiền|COD/)
    expect(screen.queryByRole('link', { name: 'Gọi khách' })).toBeNull()
  })

  it('đã giao: ghi hãng thu hộ, không ghi đã thu tiền', async () => {
    rows = [order('a', { status: 'delivered', fulfillmentStatus: 'delivered' })]
    await open()
    expect(bill()).toContain('Hãng thu hộ khi giao')
    expect(document.body.textContent).not.toContain('Đã thu tiền')
  })
})

describe('giao hàng và thao tác', () => {
  it('chưa có vận đơn; lỗi tải thì có nút thử lại', async () => {
    rows = [order('a')]
    failing = (url) => url.includes('/shipments/group/')
    await open()
    const box = within(document.querySelector('.od-delivery') as HTMLElement)
    await box.findByText('Không tải được vận đơn')
    failing = () => false
    fireEvent.click(box.getByRole('button', { name: 'Thử lại' }))
    expect(await box.findByText('Chưa tạo')).toBeTruthy()
    expect(box.getByRole('link', { name: 'Mở nhóm đơn' }).getAttribute('href')).toBe('/app/order-groups?group=g1')
  })

  it('phiếu trả của đơn khác trong nhóm không hiện ở đơn này', async () => {
    pair({ recipientName: 'Thuận Anh' })
    const slip = { orderGroupId: 'g1', type: 'return_refund', source: 'marketplace', platform: 'aurelle', status: 'closed', items: [], refundAmount: 600_000, refundState: 'refunded' }
    returns = [{ ...slip, id: 'r1', rmaCode: 'RMA-A', sourceOrderId: 'a' }, { ...slip, id: 'r2', rmaCode: 'RMA-B', sourceOrderId: 'b' }]
    await open('/app/admin/orders/a?view=order')
    expect(await screen.findByRole('link', { name: 'RMA-A' })).toBeTruthy()
    expect(screen.queryByText('RMA-B')).toBeNull()
  })

  it('khách xin hủy thì báo đầu trang', async () => {
    rows = [order('a', { needCancelConfirm: true, reverseOrderId: 'RV-9' })]
    await open()
    expect(screen.getByText('Khách xin hủy đơn KA-A, cần xác nhận trên AURELLE')).toBeTruthy()
    expect(screen.getByText('RV-9')).toBeTruthy()
  })

  it('lịch sử xử lý mở ở ngăn bên, đủ 9 bước', async () => {
    rows = [order('a')]
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Lịch sử xử lý' }))
    const drawer = await screen.findByRole('dialog', { name: 'Lịch sử xử lý' })
    for (const step of ['Nhận đơn', 'Bắt đầu lấy hàng', 'Giao thành công']) expect(within(drawer).getByText(step)).toBeTruthy()
    expect(within(drawer).getAllByRole('listitem').length).toBeGreaterThanOrEqual(9)
  })

  it('sao chép thông tin giao hàng gồm người nhận, địa chỉ, món và tiền thu hộ', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }))
    rows = [order('a')]
    await open()
    fireEvent.click(screen.getByRole('button', { name: /Sao chép thông tin giao hàng/ }))
    const text = (writeText.mock.calls as unknown as string[][])[0][0].replace(/ /g, ' ')
    expect(text).toContain('Thuận Minh, 0377111111')
    expect(text).toContain('Phường Gia Định')
    expect(text).toContain('3 Món AO (Đen / M)')
    expect(text).toMatch(/Thu hộ 630\.000/)
    expect(await screen.findByRole('button', { name: /^Đã sao chép$/ })).toBeTruthy()
  })

  it('đơn không có thật thì báo lỗi kèm nút thử lại', async () => {
    rows = []
    await open()
    expect(screen.getByText('Không tải được đơn hàng')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy()
  })
})

describe('đơn lẻ', () => {
  it('tiền cộng dọc: tiền hàng, phí, khách phải trả; đơn hủy thì tắt màu', async () => {
    rows = [order('a')]
    await open()
    expect(bill()).toMatch(/Tiền hàng, 4 món\s*600\.000.*Phí vận chuyển khách trả\s*30\.000.*Khách phải trả\s*630\.000.*Chưa thu tiền/)
    expect(pays()).toHaveLength(0)
    cleanup()
    rows = [order('a', { status: 'canceled', sellerCanceled: true })]
    await open()
    expect(document.querySelector('.od-bill')?.hasAttribute('data-canceled')).toBe(true)
  })

  it('từ 5 loại hàng: Giao hàng nằm cạnh tiền, không lặp lại bên dưới', async () => {
    rows = [order('a', { items: ['A', 'B', 'C', 'D', 'E'].map((sku) => item(sku, 1, 100_000)) })]
    await open()
    expect(screen.getByRole('heading', { name: 'Sản phẩm, 5 loại' })).toBeTruthy()
    expect(document.querySelectorAll('.od-delivery')).toHaveLength(1)
    expect(document.querySelector('.od-single > .od-delivery')).toBeTruthy()
  })

  it('đơn cùng số: tìm bằng 9 số cuối, bỏ đơn đang xem, khác tên thì ghi tên, có đường dẫn xem hết', async () => {
    rows = [order('a')]
    samePhone = [rows[0], order('c1', { createdAt: '2026-12-01T01:00:00.000Z' }), order('c2', { createdAt: '2026-12-10T01:00:00.000Z', recipientName: 'Thuận Trung' }), order('c3', { createdAt: '2026-11-01T01:00:00.000Z' }), order('c4', { createdAt: '2026-10-01T01:00:00.000Z' })]
    await open()
    const box = within(await screen.findByRole('region', { name: 'Đơn cùng số điện thoại' }))
    expect(calls.some((url) => url.includes('q=377111111'))).toBe(true)
    const list = box.getAllByRole('listitem').map(plain)
    expect(list).toHaveLength(3)
    expect(list[0]).toMatch(/KA-C2.*AURELLE, 10\/12, Thuận Trung/)
    expect(list[1]).not.toContain('Thuận Minh')
    expect(box.getByRole('link', { name: 'Xem cả 5 đơn' }).getAttribute('href')).toBe('/app/admin/orders?q=377111111')
  })

  it('không có đơn khác hoặc số bị che thì ẩn hẳn; lỗi thì có nút thử lại', async () => {
    rows = [order('a')]
    samePhone = [rows[0]]
    await open()
    expect(screen.queryByText('Đơn cùng số điện thoại')).toBeNull()
    cleanup()
    calls = []
    rows = [order('a', { platform: 'lazada', recipientPhone: '84******16' })]
    await open()
    expect(calls.some((url) => /orders\?.*q=/.test(url))).toBe(false)
    cleanup()
    rows = [order('a')]
    failing = (url) => /orders\?.*q=/.test(url)
    await open()
    expect(await screen.findByText('Không tải được đơn cùng số điện thoại')).toBeTruthy()
  })
})
