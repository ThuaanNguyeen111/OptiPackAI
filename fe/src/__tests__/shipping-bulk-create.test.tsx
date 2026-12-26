import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { clearDraft } from '../lib/draft-store'
import { ShippingPage } from '../pages/ShippingPage'
import { UserRole } from '../types/auth'

const hex = (n: number) => String(n).padStart(24, '0')
const group = (n: number, extra: Record<string, unknown> = {}) => ({
  id: hex(n), groupCode: `NG-${String(n)}`, platform: 'aurelle', shopId: 's', orderCount: 1, fulfillmentStatus: 'packed',
  recipientNames: [`Khách ${String(n)}`], ...extra,
})
const parcel = (over: Record<string, unknown> = {}) => ({ parcelNo: 1, carrierOrderCode: 'GHN1', bookingError: null, ...over })
const shipmentOf = (groupId: string, over: Record<string, unknown> = {}) => ({
  id: `s-${groupId}`, shipmentCode: `SHP-${groupId.slice(-1)}`, orderGroupId: groupId, status: 'awaiting_pickup',
  carrierName: 'GHN', carrierManaged: true, carrierBookingError: null, carrierParcels: [parcel()], version: 0, ...over,
})
const quote = { carrierCode: 'GHN', carrierName: 'GHN', serviceCode: 'LIGHT', serviceName: 'Hàng nhẹ', totalCostVnd: 20_000, isLive: true, unavailableReason: null, assumptions: [] }

type Reply = Response | Promise<Response>
let groups: ReturnType<typeof group>[]
let quoteReply: (id: string) => Reply
let createReply: (id: string) => Reply
let byGroupReply: (id: string) => Reply
let created: Record<string, unknown>[]
let opened: string[]

beforeEach(() => {
  groups = [group(1), group(2), group(3)]
  quoteReply = () => Response.json({ quotes: [quote], recommended: { carrierCode: 'GHN', serviceCode: 'LIGHT' } })
  createReply = (id) => Response.json(shipmentOf(id))
  byGroupReply = () => Response.json(null)
  created = []
  opened = []
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.SHIPPING_COORDINATOR, mustChangePassword: false })
  localStorage.setItem('optipack-locale', 'vi')
  vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost')
    const path = url.pathname.replace(/^\/api/, '')
    if (path === '/shipments' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      created.push(body)
      const id = String(body.order_group_id)
      return Promise.resolve(createReply(id)).then((res) => {
        if (res.ok) groups = groups.filter((row) => row.id !== id)
        return res
      })
    }
    if (path === '/shipments') return Promise.resolve(Response.json({ items: [], total: 0, page: 1, limit: 100 }))
    if (path.startsWith('/shipments/group/')) return Promise.resolve(byGroupReply(path.split('/').at(-1) ?? ''))
    if (path === '/shipments/pickup-shifts') return Promise.resolve(Response.json([]))
    if (path.startsWith('/shipping/quote/')) return Promise.resolve(quoteReply(path.split('/').at(-1) ?? ''))
    if (path === '/shipping/carriers') return Promise.resolve(Response.json([{ id: 'c', code: 'GHN', name: 'GHN', kind: 'live', services: [{ code: 'LIGHT', name: 'Hàng nhẹ' }] }]))
    if (path.startsWith('/shipping/recipients/')) return Promise.resolve(Response.json({ recipients: [] }))
    if (path.endsWith('/packing-plan')) return Promise.resolve(Response.json({ plan: { id: 'p', status: 'packed', version: 1, orders: [], parcels: [{ parcelNo: 1, status: 'sealed', box: { code: 'B1', outerMm: { lengthMm: 200, widthMm: 150, heightMm: 100 }, innerMm: { lengthMm: 195, widthMm: 145, heightMm: 95 } }, actualWeightKg: 0.5, volumetricWeightG: 500, billableWeightG: 500, placements: [] }] } }))
    if (path.startsWith('/documents/')) {
      opened.push(`${path}${url.search}`)
      return Promise.resolve(new Response('pdf'))
    }
    if (path === '/returns') return Promise.resolve(Response.json({ items: [], total: 0, page: 1, limit: 100 }))
    if (path === '/order-groups') return Promise.resolve(Response.json(groups))
    return Promise.resolve(Response.json({}))
  }))
  vi.stubGlobal('open', () => ({ opener: null, close: () => {}, location: { href: '' } }))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
  URL.createObjectURL = () => 'blob:x'
  URL.revokeObjectURL = () => {}
})
afterEach(() => {
  cleanup()
  clearDraft('shipping-unprinted-labels')
  vi.unstubAllGlobals()
  localStorage.clear()
})

const settle = () => act(async () => {
  await new Promise((done) => setTimeout(done, 80))
})
async function openPage() {
  render(
    <ThemeProvider><MemoryRouter initialEntries={['/app/shipping']}><AuthProvider><PortalProvider><ToastProvider>
      <ShippingPage />
    </ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  await settle()
}
const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
async function pickAllAndQuote() {
  await openPage()
  await click('Tạo hàng loạt')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn tất cả 3 nhóm' }))
  await click('Tạo 3 vận đơn')

}

it('xác nhận một lần, mỗi nhóm một vận đơn riêng, in chung một file', async () => {
  await pickAllAndQuote()
  const dialog = screen.getByRole('dialog', { name: 'Tạo 3 vận đơn?' })
  expect(within(dialog).getAllByText(/60\.000/).length).toBeGreaterThan(0)
  expect(created).toHaveLength(0)
  await click('Tạo 3 vận đơn')
  expect(created.map((row) => row.order_group_id)).toEqual([hex(1), hex(2), hex(3)])
  expect(created[0]).toMatchObject({ carrier_code: 'GHN', service_code: 'LIGHT' })
  expect(opened).toEqual([])
  await click('In nhãn 3 vận đơn')
  expect(opened).toEqual([`/documents/shipping-labels?group_ids=${[1, 2, 3].map(hex).join(',')}`])
})

it('nhóm không báo được giá thì để lại kèm lý do, nhóm lỗi không chặn nhóm sau', async () => {
  quoteReply = (id) => Response.json({
    quotes: [id === hex(1) ? { ...quote, unavailableReason: 'CARRIER_X: Sai địa chỉ' } : quote], recommended: null,
  })
  createReply = (id) => id === hex(2)
    ? Response.json({ message: 'Nhóm đang được tháo kiện', error_code: 'X' }, { status: 409 })
    : Response.json(shipmentOf(id))
  await pickAllAndQuote()
  expect(within(screen.getByRole('dialog')).getByText(/Sai địa chỉ/)).toBeTruthy()
  await click('Tạo 2 vận đơn')
  expect(created).toHaveLength(2)
  const dialog = screen.getByRole('dialog', { name: 'Đã tạo 1 vận đơn' })
  expect(within(dialog).getByText('Để lại, chưa tạo (2)')).toBeTruthy()
  expect(within(dialog).getByText('Nhóm đang được tháo kiện')).toBeTruthy()
})

it('hãng từ chối: báo riêng và không in nhãn của vận đơn đó', async () => {
  createReply = (id) => Response.json(shipmentOf(id, id === hex(2) ? { carrierParcels: [parcel({ carrierOrderCode: null, bookingError: 'GHN_ERR: Phường không khớp' })] } : {}))
  await pickAllAndQuote()
  await click('Tạo 3 vận đơn')
  expect(screen.getByText('Đã tạo nhưng hãng chưa nhận (1)')).toBeTruthy()
  expect(screen.getByText(/Phường không khớp/)).toBeTruthy()
  await click('In nhãn 2 vận đơn')
  expect(opened).toEqual([`/documents/shipping-labels?group_ids=${hex(1)},${hex(3)}`])
})

it('hãng lỗi (502 có mã) ở một nhóm: chỉ để lại nhóm đó, các nhóm sau vẫn tạo', async () => {
  createReply = (id) => id === hex(1)
    ? Response.json({ message: 'GHN đang không phản hồi', error_code: 'CARRIER_UNAVAILABLE' }, { status: 502 })
    : Response.json(shipmentOf(id))
  await pickAllAndQuote()
  await click('Tạo 3 vận đơn')
  expect(created).toHaveLength(3)
  expect(screen.getByText('GHN đang không phản hồi')).toBeTruthy()
  expect(screen.queryByText(/Cần kiểm tra lại/)).toBeNull()
})

it('đóng hộp kết quả vẫn in được nhãn, in xong thì hết nhắc', async () => {
  await pickAllAndQuote()
  await click('Tạo 3 vận đơn')
  fireEvent.click(screen.getAllByRole('button', { name: 'Đóng' })[0])
  await settle()
  expect(screen.getByText('3 vận đơn vừa tạo chưa in nhãn')).toBeTruthy()
  await click('In nhãn')
  expect(opened).toEqual([`/documents/shipping-labels?group_ids=${[1, 2, 3].map(hex).join(',')}`])
  expect(screen.queryByText(/chưa in nhãn/)).toBeNull()
})

it('tạo từng đơn mà trình duyệt chặn cửa sổ in: hiện dòng in lại', async () => {
  vi.stubGlobal('open', () => null)
  await openPage()
  await click(/Tạo vận đơn & in nhãn/)
  await click('Xác nhận')
  expect(screen.getByText('1 vận đơn vừa tạo chưa in nhãn')).toBeTruthy()
})

it('mất trả lời nhưng máy chủ đã tạo: tra lại, tính là đã tạo và chạy tiếp', async () => {
  createReply = (id) => id === hex(1) ? Response.json({ message: 'gateway' }, { status: 504 }) : Response.json(shipmentOf(id))
  byGroupReply = (id) => Response.json(shipmentOf(id))
  await pickAllAndQuote()
  await click('Tạo 3 vận đơn')
  expect(screen.getByRole('dialog', { name: 'Đã tạo 3 vận đơn' })).toBeTruthy()
})

it('mất trả lời và chưa thấy vận đơn: báo cần kiểm tra, dừng các nhóm sau', async () => {
  createReply = () => Response.json({ message: 'gateway' }, { status: 504 })
  await pickAllAndQuote()
  await click('Tạo 3 vận đơn')
  expect(created).toHaveLength(1)
  expect(screen.getByText('Cần kiểm tra lại (1)')).toBeTruthy()
  expect(screen.getAllByText('Chưa chạy tới')).toHaveLength(2)
})

it('hỏa tốc: cảnh báo trước và không gửi hãng', async () => {
  groups = [group(1, { requiresExpressCarrier: true }), group(2), group(3)]
  await pickAllAndQuote()
  expect(screen.getByText(/1 đơn hỏa tốc: Ahamove tới lấy ngay/)).toBeTruthy()
  await click('Tạo 3 vận đơn')
  expect(created[0]).toEqual({ order_group_id: hex(1) })
})

it('đang chọn nhiều thì nút tạo từng đơn ở chân trang tắt', async () => {
  await openPage()
  expect(screen.getByRole('button', { name: /Tạo vận đơn & in nhãn/ })).toBeTruthy()
  await click('Tạo hàng loạt')
  expect(screen.queryByRole('button', { name: /Tạo vận đơn & in nhãn/ })).toBeNull()
  await click('Thoát chọn nhiều')
  expect(screen.queryByRole('checkbox')).toBeNull()
})

it('tạo từng đơn: ở lại tab và chọn sẵn nhóm kế tiếp', async () => {
  await openPage()
  await click(/Tạo vận đơn & in nhãn/)
  await click('Xác nhận')
  expect(created).toHaveLength(1)
  expect(screen.getAllByRole('tab', { selected: true })[0]?.textContent).toContain('Chờ tạo vận đơn')
  const row = screen.getAllByText('NG-2').map((node) => node.closest('tr')).find(Boolean)
  expect(row?.getAttribute('aria-selected') ?? row?.getAttribute('data-state')).toMatch(/true|selected/)
  expect(opened).toEqual([`/documents/shipping-label/${hex(1)}`])
})
