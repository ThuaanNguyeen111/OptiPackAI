// Quét một món tới lúc ghi xong: khay, danh sách, tiến độ đổi cùng lúc; con trỏ luôn ở ô quét.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { ApiError } from '../lib/api'
import { writeSession } from '../lib/auth-storage'
import { WarehousePage } from '../pages/WarehousePage'
import { UserRole } from '../types/auth'

const GROUP = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const KHO = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const store = vi.hoisted(() => ({ picked: [0, 0], pick: null as null | ReturnType<typeof vi.fn>, lists: 0, status: 'picking', staff: null as null | string, hold: null as null | Promise<void> }))
vi.mock('../lib/group-events', () => ({ listenGroupEvents: () => () => {} }))
vi.mock('../api/order-groups.api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/order-groups.api')>()
  const order = (id: string, platform: string, fullName: string) => ({ id, platform, platformOrderId: id, status: 'pending', recipient: { fullName }, items: [] })
  const current = () => real.mapOrderGroup({
    id: GROUP, groupCode: 'NG-TEST-1', platform: 'chophien', shopId: 's', orderCount: 2, activeOrderCount: 2, fulfillmentStatus: store.status, assignedStaffId: store.staff, version: 1, pickRound: 1, warehouseId: KHO,
    orders: [order('o1', 'chophien', 'Trần An'), order('o2', 'aurelle', 'Phạm Hà')], createdAt: '2026-12-21T07:00:00.000Z', updatedAt: '2026-12-21T07:00:00.000Z',
  })
  store.pick = vi.fn((_id: string, input: { sku: string; scanned_quantity: number }) => {
    store.picked[input.sku === 'AO' ? 0 : 1]! += input.scanned_quantity
    return Promise.resolve({ sku: input.sku, decrementedBy: input.scanned_quantity, remainingStock: 5, requestedQuantity: input.scanned_quantity, shortBy: 0 })
  })
  return { ...real, listOrderGroups: () => Promise.resolve([current()]), listWarehouseStaffQueue: () => Promise.resolve([current()]), getOrderGroupById: () => (store.hold ?? Promise.resolve()).then(current), pickOrderGroupItem: store.pick }
})
vi.mock('../api/warehouse.api', async (importOriginal) => {
  const item = (sku: string, name: string, bin: string, picked: number, split: [string, number][]) => ({
    sku, name, variation: 'Đen, M', quantity: split.reduce((sum, row) => sum + row[1], 0), picked_quantity: picked, bin_code: bin, bin_location_id: `id-${bin}`, zone_code: 'KA', oldest_lot: null, other_bins: [], picked_bins: [],
    order_allocations: split.map(([order_id, quantity]) => ({ order_id, platform_order_id: order_id, recipient_name: '', quantity })),
    pick_plan_shortfall: 0, pick_plan: [{ bin_location_id: `id-${bin}`, bin_code: bin, zone_type: 'pick', quantity: split.reduce((sum, row) => sum + row[1], 0), quantity_on_hand: 9 }],
  })
  const bin = (binCode: string) => ({ id: `id-${binCode}`, binCode, isActive: true, quantityOnHandTotal: 9 })
  return {
    ...(await importOriginal<typeof import('../api/warehouse.api')>()),
    listWarehouses: () => Promise.resolve([{ id: KHO, warehouseCode: 'WH1', warehouseName: 'Kho 1', address: '', isActive: true }]),
    getWarehousePickingList: () => ((store.lists += 1), Promise.resolve([item('AO', 'Áo khoác gió', 'KA-D2-T03-T01-1', store.picked[0]!, [['o1', 1], ['o2', 2]]), item('VAY', 'Váy midi', 'KA-D2-P04-T02-1', store.picked[1]!, [['o1', 1]])])),
    listWarehouseBinLocations: () => Promise.resolve([bin('KA-D2-T03-T01-1'), bin('KA-D2-T01-T01-1'), bin('KA-D2-P04-T02-1')]),
  }
})
vi.mock('../api/history.api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/history.api')>()), getOrderGroupTimeline: () => Promise.resolve({ items: [] }) }))

beforeEach(() => {
  store.picked = [0, 0]
  store.lists = 0
  store.status = 'picking'
  store.staff = 'nv1'
  store.hold = null
  sessionStorage.clear()
  writeSession({ accessToken: 't', refreshToken: 't', role: UserRole.ADMIN, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }))
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const box = (): HTMLInputElement => document.getElementById('barcode-input') as HTMLInputElement
const region = (name: string): HTMLElement => screen.getByRole('region', { name })
const focused = (): Promise<void> => waitFor(() => expect(document.activeElement).toBe(box()))
async function open(trays = 'Bỏ vào khay'): Promise<void> {
  render(
    <ThemeProvider><MemoryRouter initialEntries={[`/app/warehouse?groupId=${GROUP}`]}><AuthProvider><PortalProvider><ToastProvider><WarehousePage /></ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  await screen.findByRole('region', { name: trays })
}

it('mở nhóm: chỉ đúng ô, đúng khay, con trỏ sẵn ở ô quét', async () => {
  await open()
  await focused()
  const place = region('Ô cần tới')
  expect(place.textContent).toContain('KA-D2-T03-T01-1')
  expect(place.textContent).toContain('Khu KA, dãy D2, kệ trái 03')
  await waitFor(() => expect(within(place).getByRole('img').textContent).toContain('Lấy 3'))
  expect(region('Bỏ vào khay').textContent).toMatch(/ATrần AnChợ Phiên, xếp 0\/21.*BPhạm HàAURELLE, xếp 0\/22/)
  expect(region('Danh sách lấy hàng').textContent).toContain('0/2 món')
  expect(screen.getByRole('button', { name: 'Quét đúng ô để xác nhận' })).toHaveProperty('disabled', true)
})

it('quét sai báo ngay, quét đúng rồi Enter thì khay, danh sách và tiến độ khớp nhau', async () => {
  await open()
  fireEvent.change(box(), { target: { value: 'KA-D9-T01-T01-1' } })
  expect(screen.getByRole('alert').textContent).toContain('Sai mã KA-D9-T01-T01-1')
  fireEvent.change(box(), { target: { value: 'KA-D2-T03-T01-1' } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Xác nhận lấy 3 cái' })).toHaveProperty('disabled', false)
  await act(async () => {
    fireEvent.keyDown(box(), { key: 'Enter' })
    await Promise.resolve()
  })
  await waitFor(() => expect(region('Danh sách lấy hàng').textContent).toContain('1/2 món'))
  expect(store.pick).toHaveBeenCalledTimes(1)
  expect(region('Danh sách lấy hàng').textContent).toContain('3/4 cái')
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('3')
  expect(region('Bỏ vào khay').textContent).toMatch(/xếp 1\/2.*xếp 2\/2/)
  // Sang món kế: ô mới, ô quét trống và con trỏ quay lại ô quét.
  await waitFor(() => expect(region('Ô cần tới').textContent).toContain('KA-D2-P04-T02-1'), { timeout: 3000 })
  await waitFor(() => expect(box().value).toBe(''))
  await focused()
})

it('lấy đủ: câu báo vào chỗ mã ô, kệ còn dấu đã lấy, không còn chỉ đường; nút Hoàn tất mở hộp xác nhận', async () => {
  store.picked = [3, 1]
  await open('Khay của nhóm')
  const place = region('Đã lấy đủ 2/2 món')
  expect(place.textContent).toContain('Đưa khay A, B sang bàn đóng gói')
  await waitFor(() => expect(within(place).getByRole('img').textContent).toContain('Đã lấy'))
  expect(place.textContent).not.toMatch(/Bạn lấy ở đây|Tiếp theo/)
  expect(region('Khay của nhóm').textContent).toMatch(/xếp 2\/2.*xếp 2\/2/)
  expect(screen.getAllByText(/sang bàn đóng gói/)).toHaveLength(1)
  const complete = screen.getByRole('button', { name: 'Hoàn tất lấy hàng' })
  expect(complete).toHaveProperty('disabled', false)
  fireEvent.click(complete)
  expect(await screen.findByRole('dialog')).toBeTruthy()
})

it('lấy đủ mà chưa có người nhận việc: nút Hoàn tất khóa, nói rõ phải nhận việc trước', async () => {
  store.picked = [3, 1]
  store.staff = null
  await open('Khay của nhóm')
  expect(screen.getByText(/Nhận việc trước, rồi bấm/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Hoàn tất lấy hàng' })).toHaveProperty('disabled', true)
})

it('đã bàn giao đóng gói: vẫn còn kệ, khay và món; không quét, không hoàn tất lần nữa', async () => {
  store.picked = [3, 1]
  store.status = 'picked'
  await open('Khay của nhóm')
  expect(region('Đã lấy xong').textContent).toContain('KA')
  expect(screen.getByText('Món này đã lấy 3/3 trên phiếu. Không quét thêm ở kho.')).toBeTruthy()
  expect(box()).toBeNull()
  expect(screen.queryByRole('button', { name: 'Hoàn tất lấy hàng' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Mở bàn đóng gói' })).toBeTruthy()
})

it('đóng hộp thoại xong con trỏ về lại ô quét', async () => {
  await open()
  await focused()
  fireEvent.click(screen.getByRole('button', { name: /Báo hàng hỏng/ }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog.contains(document.activeElement)).toBe(true)
  fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await focused()
})

it('hỏi danh sách lấy hàng cùng lúc với chi tiết nhóm, không chờ nối đuôi', async () => {
  let release = (): void => {}
  store.hold = new Promise((done) => { release = done })
  localStorage.setItem('optipack.warehouseId', KHO)
  const opened = open()
  await waitFor(() => expect(store.lists).toBeGreaterThan(0))
  expect(screen.queryByRole('region', { name: 'Bỏ vào khay' })).toBeNull()
  release()
  await opened
})

it('chưa có dữ liệu thì chỉ hiện khung chờ; mất mạng thì báo trong khung, bấm Thử lại là tải tiếp', async () => {
  localStorage.setItem('optipack.warehouseId', KHO)
  let fail: (err: Error) => void = () => {}
  store.hold = new Promise((_done, reject) => { fail = reject })
  render(
    <ThemeProvider><MemoryRouter initialEntries={[`/app/warehouse?groupId=${GROUP}`]}><AuthProvider><PortalProvider><ToastProvider><WarehousePage /></ToastProvider></PortalProvider></AuthProvider></MemoryRouter></ThemeProvider>,
  )
  await waitFor(() => expect(store.lists).toBeGreaterThan(0))
  expect(screen.getByText('Đang mở nhóm')).toBeTruthy()
  expect(screen.queryByText('Áo khoác gió')).toBeNull()
  await act(async () => {
    fail(new ApiError(0, ['Kiểm tra backend và Redis']))
    await Promise.resolve()
  })
  expect(await screen.findByText(/Hệ thống chưa trả lời/)).toBeTruthy()
  expect(screen.queryByText(/Redis/)).toBeNull()
  store.hold = null
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
  expect(await screen.findByRole('region', { name: 'Bỏ vào khay' })).toBeTruthy()
  expect(screen.queryByText(/Hệ thống chưa trả lời/)).toBeNull()
})
