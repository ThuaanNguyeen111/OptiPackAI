import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { PickupSchedulePage } from '../pages/PickupSchedulePage'
import { UserRole } from '../types/auth'

/** AOFP-771 — màn Lịch bàn giao: kéo thả đổi ca, ghi thiếu kiện, nhân viên kho chỉ xem. */
const HOUR = 3_600_000
const startOfToday = Math.floor((Date.now() + 7 * HOUR) / (24 * HOUR)) * 24 * HOUR - 7 * HOUR
const today = new Date(startOfToday + 7 * HOUR).toISOString().slice(0, 10)
const at = (hour: number) => new Date(startOfToday + hour * HOUR).toISOString()
// Ca cuối ngày để không bao giờ "quá ca" lúc test chạy.
const shift = (id: number, from: number) => ({ id, title: `Ca ${String(id)}`, from: at(from), to: at(24) })

const row = (id: string, carrierCode: string, carrierName: string, shiftId: number, from: number) => ({
  shipmentId: id, shipmentCode: `SHP-${id}`, orderGroupId: `g${id}`, groupCode: `NG-${id}`, carrierCode, carrierName,
  status: 'awaiting_pickup', pickupShift: shift(shiftId, from), pickupAt: at(from), etaTo: null, express: false,
  deliveryDeadline: null, previousDay: false,
  parcels: [{ parcelNo: 1, carrierOrderCode: `L-${id}`, weightG: 400, carrierStatus: 'ready_to_pick', waiting: true, atShop: true, handedOverAt: null, handedOverByName: null, missingReason: null }],
})

const calls: { url: string; method: string; body: unknown }[] = []

function renderAs(role: UserRole): void {
  calls.length = 0
  writeSession({ accessToken: 't', refreshToken: 'r', role, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    const path = String(url)
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ url: path, method: init?.method ?? 'GET', body })
    let data: unknown = {}
    if (path.includes('/pickup-schedule'))
      data = { date: today, isToday: true, expressWarnMinutes: 60, canSimulate: true, unbooked: [], rows: [row('A', 'GHN', 'GHN', 1, 22), row('B', 'SPX', 'SPX', 7, 21)] }
    else if (path.includes('/pickup-shifts'))
      data = path.includes('GHN') ? [shift(1, 22), shift(2, 23)] : [shift(7, 21)]
    return Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  }))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  render(
    <ThemeProvider>
      <MemoryRouter>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <PickupSchedulePage />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const columns = async () => {
  await waitFor(() => expect(screen.getAllByRole('region', { name: /^GHN ·/ })).toHaveLength(2))
  const [current, next] = screen.getAllByRole('region', { name: /^GHN ·/ })
  return { current, next, other: screen.getByRole('region', { name: /^SPX ·/ }) }
}
const posts = () => calls.filter((call) => call.method === 'POST')
const drop = (target: HTMLElement, shipmentId: string) =>
  fireEvent.drop(target, { dataTransfer: { getData: () => shipmentId } })

describe('PickupSchedulePage', () => {
  it('thả vận đơn sang ca khác cùng hãng: xác nhận rồi mới đổi', async () => {
    renderAs(UserRole.SHIPPING_COORDINATOR)
    const { next, other } = await columns()
    drop(other, 'A')
    expect(screen.queryByRole('button', { name: /^Đổi ca$|^Change$/ })).toBeNull()
    drop(next, 'A')
    fireEvent.click(await screen.findByRole('button', { name: /^Đổi ca$|^Change$/ }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].url).toContain('/shipments/A/carrier/pickup-shift')
    expect(posts()[0].body).toEqual({ pickup_shift_id: 2 })
  })

  it('ghi thiếu kiện gửi đúng lý do, không bàn giao kiện nào', async () => {
    renderAs(UserRole.SHIPPING_COORDINATOR)
    const { current } = await columns()
    fireEvent.click(within(current).getByRole('checkbox'))
    // Menu của Radix mở bằng bàn phím trong jsdom.
    fireEvent.keyDown(screen.getByRole('button', { name: /Lý do thiếu kiện|Missing reason/ }), { key: 'Enter' })
    fireEvent.click(await screen.findByText(/^hỏng nhãn$|^damaged label$/))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({ items: [], missing: [{ shipment_id: 'A', parcel_no: 1, reason: 'label_damaged' }] })
  })

  it('nhân viên kho chỉ xem', async () => {
    renderAs(UserRole.WAREHOUSE_STAFF)
    await screen.findByText('SHP-A')
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /Đổi ca|Change shift|Demo/ })).toBeNull()
    // Nhân viên kho không vào được trang Vận chuyển nên không được chỉ sang đó.
    fireEvent.change(screen.getByRole('textbox', { name: /Tìm trong lịch|Search the schedule/ }), { target: { value: 'zzz' } })
    expect(screen.getByText(/Không thấy «zzz»|No match for/)).toBeTruthy()
    expect(screen.queryByText(/trang Vận chuyển|Shipping page/)).toBeNull()
    expect(calls.some((call) => call.url.includes('/pickup-shifts'))).toBe(false)
  })

  it('tìm theo đuôi mã hoặc mã hãng: chỉ còn vận đơn khớp, không có thì báo ngày đang xem', async () => {
    renderAs(UserRole.SHIPPING_COORDINATOR)
    await columns()
    const search = screen.getByRole('textbox', { name: /Tìm trong lịch|Search the schedule/ })
    fireEvent.change(search, { target: { value: 'l b' } })
    expect(screen.queryByText('SHP-A')).toBeNull()
    expect(screen.getByText('SHP-B')).toBeTruthy()
    expect(screen.queryAllByRole('region', { name: /^GHN ·/ })).toHaveLength(0)
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(screen.getByText(/Không thấy «zzz»|No match for/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /trang Vận chuyển|Search Shipping/ }).getAttribute('href')).toBe('/app/shipping?q=zzz')
    fireEvent.click(screen.getByRole('button', { name: /Xóa ô tìm|Clear search/ }))
    expect(screen.getByText('SHP-A')).toBeTruthy()
  })

  it('kiện đã tích vẫn được bàn giao khi đang tìm mã khác', async () => {
    renderAs(UserRole.SHIPPING_COORDINATOR)
    await columns()
    const search = screen.getByRole('textbox', { name: /Tìm trong lịch|Search the schedule/ })
    fireEvent.change(search, { target: { value: 'SHP-A' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /^SHP-A / }))
    fireEvent.change(search, { target: { value: 'SHP-B' } })
    expect(screen.getByText(/1 kiện đang ẩn|1 hidden by search/)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /^SHP-B / }))
    fireEvent.click(screen.getByRole('button', { name: /^Đã bàn giao \(2|^Handed over \(2/ }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({
      items: [{ shipment_id: 'A', parcel_no: 1 }, { shipment_id: 'B', parcel_no: 1 }],
      missing: [],
    })
  })
})
