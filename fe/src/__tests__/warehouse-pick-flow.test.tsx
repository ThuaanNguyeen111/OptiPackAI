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
const store = vi.hoisted(() => ({ picked: [0, 0], pick: null as null | ReturnType<typeof vi.fn>, lists: 0, status: 'picking', staff: null as null | string, hold: null as null | Promise<void>, split: false, emptied: false, dresses: 1, more: 0, others: [] as string[], onGroup: null as null | ((id: string) => void) }))
vi.mock('../lib/group-events', () => ({ listenGroupEvents: (fn: (id: string) => void) => ((store.onGroup = fn), () => {}) }))
vi.mock('../api/order-groups.api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/order-groups.api')>()
  const order = (id: string, platform: string, fullName: string) => ({ id, platform, platformOrderId: id, status: 'pending', recipient: { fullName }, items: [] })
  const current = () => real.mapOrderGroup({
    id: GROUP, groupCode: 'NG-TEST-1', platform: 'chophien', shopId: 's', orderCount: 2, activeOrderCount: 2, fulfillmentStatus: store.status, assignedStaffId: store.staff, version: 1, pickRound: 1, warehouseId: KHO,
    orders: [order('o1', 'chophien', 'Trần An'), order('o2', 'aurelle', 'Phạm Hà')], createdAt: '2026-12-21T07:00:00.000Z', updatedAt: '2026-12-21T07:00:00.000Z',
  })
  store.pick = vi.fn((_id: string, input: { sku: string; scanned_quantity: number }) => {
    store.picked[input.sku === 'AO' ? 0 : 1]! += input.scanned_quantity
    return Promise.resolve({ sku: input.sku, decrementedBy: input.scanned_quantity, remainingStock: store.split ? 0 : 5, requestedQuantity: input.scanned_quantity, shortBy: 0 })
  })
  const all = () => [current(), ...store.others.map((id, i) => real.mapOrderGroup({ id, groupCode: `NG-CHO-${String(i + 1)}`, platform: 'aurelle', shopId: 's', orderCount: 1, activeOrderCount: 1, fulfillmentStatus: 'awaiting_packaging', version: 1, pickRound: 1, warehouseId: KHO, createdAt: '2026-12-20T07:00:00.000Z', updatedAt: '2026-12-20T07:00:00.000Z' }))]
  const moveTo = (status: string) => () => ((store.status = status), Promise.resolve(current()))
  return { ...real, startPickingOrderGroup: moveTo('picking'), completeOrderGroupPick: moveTo('picked'), listOrderGroups: () => Promise.resolve(all()), listWarehouseStaffQueue: () => Promise.resolve(all()), getOrderGroupById: () => (store.hold ?? Promise.resolve()).then(current), pickOrderGroupItem: store.pick }
})
vi.mock('../api/warehouse.api', async (importOriginal) => {
  const step = (bin: string, quantity: number, onHand: number) => ({ bin_location_id: `id-${bin}`, bin_code: bin, zone_type: 'pick', quantity, quantity_on_hand: onHand })
  const lot = (code: string) => ({ lot_code: code, received_at: '2026-12-18T03:00:00.000Z', quantity_remaining: 9 })
  // `split`: ô đầu chỉ có 1 cái (lô LO-1), phần còn lại nằm ở ô kế (lô LO-2). Lấy hết ô đầu thì máy chủ chỉ sang ô kế.
  const SECOND = 'KA-D2-T01-T01-1'
  const item = (sku: string, name: string, first: string, picked: number, split: [string, number][]) => {
    const total = split.reduce((sum, row) => sum + row[1], 0)
    const two = store.split && sku === 'AO'
    const moved = two && picked > 0
    const gone = store.emptied && sku === 'VAY' && picked >= total
    const bin = gone ? 'LUU-TRU' : moved ? SECOND : first
    return {
      sku, name, variation: 'Đen, M', quantity: total, picked_quantity: picked, bin_code: bin, bin_location_id: `id-${bin}`, zone_code: gone ? 'LUU-TRU' : 'KA',
      oldest_lot: lot(moved ? 'LO-2' : 'LO-1'),
      other_bins: two && !moved ? [{ bin_location_id: `id-${SECOND}`, bin_code: SECOND, zone_type: 'pick', quantity_on_hand: 9, oldest_lot: lot('LO-2') }] : [],
      picked_bins: gone ? [{ bin_location_id: `id-${first}`, bin_code: first, quantity: total, stock_before: total, stock_after: 0 }] : moved ? [{ bin_location_id: `id-${first}`, bin_code: first, quantity: 1, stock_before: 1, stock_after: 0 }] : [],
      order_allocations: split.map(([order_id, quantity]) => ({ order_id, platform_order_id: order_id, recipient_name: '', quantity })),
      pick_plan_shortfall: 0,
      pick_plan: two ? [...(moved ? [] : [step(first, 1, 1)]), step(SECOND, 2, 9)] : [step(first, total - picked, 9 - picked)],
    }
  }
  const bin = (binCode: string) => ({ id: `id-${binCode}`, binCode, isActive: true, quantityOnHandTotal: 9 })
  return {
    ...(await importOriginal<typeof import('../api/warehouse.api')>()),
    listWarehouses: () => Promise.resolve([{ id: KHO, warehouseCode: 'WH1', warehouseName: 'Kho 1', address: '', isActive: true }]),
    getWarehousePickingList: () => ((store.lists += 1), Promise.resolve([item('AO', 'Áo khoác gió', 'KA-D2-T03-T01-1', store.picked[0]!, [['o1', 1], ['o2', 2]]), item('VAY', 'Váy midi', 'KA-D2-P04-T02-1', store.picked[1]!, [['o1', store.dresses]]), ...Array.from({ length: store.more }, (_, i) => item(`MON-${String(i + 1)}`, `Món ${String(i + 1)}`, 'KA-D2-T01-T01-1', 0, [['o1', 1]]))])),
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
  store.split = false
  store.emptied = false
  store.dresses = 1
  store.more = 0
  store.others = []
  store.onGroup = null
  sessionStorage.clear()
  writeSession({ accessToken: 't', refreshToken: 't', role: UserRole.ADMIN, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }))
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
  // Trình duyệt giả không đo được cỡ: cho khung trang rộng như màn 1366, khung kệ vừa một kệ nhỏ.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('pk-shelf-box') ? 490 : 1126 })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 330)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0 }) as DOMRect)
  Object.assign(SVGElement.prototype, { getBBox: () => ({ x: 0, y: 0, width: 50, height: 40 }) })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (Element.prototype as Partial<Element>).animate
  localStorage.clear()
})

const box = (): HTMLInputElement => document.getElementById('barcode-input') as HTMLInputElement
const region = (name: string): HTMLElement => screen.getByRole('region', { name })
const focused = (): Promise<void> => waitFor(() => expect(document.activeElement).toBe(box()))
async function open(trays = 'Khay'): Promise<void> {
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
  expect(region('Khay').textContent).toMatch(/ATrần AnChợ Phiên, xếp 0\/21.*BPhạm HàAURELLE, xếp 0\/22/)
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
  expect(region('Khay').textContent).toMatch(/xếp 1\/2.*xếp 2\/2/)
  // Sang món kế: ô mới, ô quét trống và con trỏ quay lại ô quét.
  await waitFor(() => expect(region('Ô cần tới').textContent).toContain('KA-D2-P04-T02-1'), { timeout: 3000 })
  await waitFor(() => expect(box().value).toBe(''))
  await focused()
})

it('lấy đủ: câu báo vào chỗ mã ô, kệ còn dấu đã lấy, không còn chỉ đường; nút Hoàn tất mở hộp xác nhận', async () => {
  store.picked = [3, 1]
  await open('Khay')
  const place = region('Các ô đã lấy')
  expect(screen.getByText('Đã lấy đủ 2/2 món').closest('.pk-done')?.textContent).toContain('Đưa khay A, B sang bàn đóng gói')
  await waitFor(() => expect(within(place).getByRole('img').textContent).toContain('Đã lấy'))
  expect(place.textContent).not.toMatch(/Bạn lấy ở đây|Tiếp theo/)
  expect(region('Khay').textContent).toMatch(/xếp 2\/2.*xếp 2\/2/)
  expect(screen.getAllByText(/sang bàn đóng gói/)).toHaveLength(1)
  const complete = screen.getByRole('button', { name: 'Hoàn tất lấy hàng' })
  expect(complete).toHaveProperty('disabled', false)
  fireEvent.click(complete)
  expect(await screen.findByRole('dialog')).toBeTruthy()
})

it('lấy đủ mà chưa có người nhận việc: nút Hoàn tất khóa, nói rõ phải nhận việc trước', async () => {
  store.picked = [3, 1]
  store.staff = null
  await open('Khay')
  expect(screen.getByText(/Nhận việc trước, rồi bấm/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Hoàn tất lấy hàng' })).toHaveProperty('disabled', true)
})

it('đã bàn giao đóng gói: vẫn còn kệ, khay và món; không quét, không hoàn tất lần nữa', async () => {
  store.picked = [3, 1]
  store.status = 'picked'
  await open('Khay')
  expect(region('Các ô đã lấy').textContent).toContain('KA-D2-T03-T01-1')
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
  expect(screen.queryByRole('region', { name: 'Khay' })).toBeNull()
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
  expect(await screen.findByRole('region', { name: 'Khay' })).toBeTruthy()
  expect(screen.queryByText(/Hệ thống chưa trả lời/)).toBeNull()
})

/** Ghi lại thùng bay vào khay và vệt dẫn sang ô kế. Trình duyệt giả không có chuyển động nên tự cho chạy, tự cho tới đích. */
function watchMotion(): { runs: (kind: string) => number; land: () => void } {
  const seen: { kind: string; motion: { onfinish: (() => void) | null } }[] = []
  Element.prototype.animate = function (this: Element) {
    const motion = { id: '', onfinish: null as (() => void) | null, finish: () => motion.onfinish?.(), cancel: () => {} }
    seen.push({ kind: this.className, motion })
    return motion as unknown as Animation
  }
  return { runs: (kind) => seen.filter((row) => row.kind === kind).length, land: () => act(() => seen.forEach((row) => row.motion.onfinish?.())) }
}
/** Ô vừa lấy còn đang giữ trên kệ. */
const held = (): Element | null => document.querySelector('.pk-mark[data-fresh]')
/** Danh sách ô về sau danh sách lấy hàng: chờ hình kệ hiện rồi mới lấy, không thì chưa có gì để chuyển động. */
const shelved = (): Promise<void> => waitFor(() => expect(document.querySelector('.pk-mark')).toBeTruthy())
async function take(code: string): Promise<void> {
  fireEvent.change(box(), { target: { value: code } })
  await act(async () => {
    fireEvent.keyDown(box(), { key: 'Enter' })
    await Promise.resolve()
  })
}

it('ô vừa lấy chỉ chuyển động đúng một lần; mở trang, tải lại, mở lại thì không, con trỏ vẫn ở ô quét', async () => {
  const motion = watchMotion()
  await open()
  await shelved()
  await focused()
  expect(motion.runs('pk-ghost')).toBe(0)
  await take('KA-D2-T03-T01-1')
  // Món chia hai khay: mỗi khay một thùng bay tới.
  await waitFor(() => expect(motion.runs('pk-ghost')).toBe(2))
  expect([...document.querySelectorAll('.pk-ghost b')].map((node) => node.textContent)).toEqual(['1', '2'])
  // Hàng chưa tới khay thì khay còn số cũ, tới rồi mới đổi.
  expect(region('Khay').textContent).toMatch(/xếp 0\/2.*xếp 0\/2/)
  motion.land()
  expect(region('Khay').textContent).toMatch(/xếp 1\/2.*xếp 2\/2/)
  expect(document.activeElement).toBe(box())
  await waitFor(() => expect(region('Ô cần tới').textContent).toContain('KA-D2-P04-T02-1'), { timeout: 3000 })
  expect(held()).toBeNull()
  await focused()
  // Máy chủ báo nhóm đổi, trang tải lại dữ liệu: không có gì mới lấy thì không chạy.
  const asked = store.lists
  act(() => store.onGroup?.(GROUP))
  await waitFor(() => expect(store.lists).toBeGreaterThan(asked), { timeout: 3000 })
  expect(motion.runs('pk-ghost')).toBe(2)
  cleanup()
  await open()
  await focused()
  expect(motion.runs('pk-ghost')).toBe(2)
})

it('máy bật giảm chuyển động: không có gì bay, khay đổi số ngay', async () => {
  const motion = watchMotion()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }))
  await open()
  await shelved()
  await take('KA-D2-T03-T01-1')
  await waitFor(() => expect(region('Khay').textContent).toMatch(/xếp 1\/2.*xếp 2\/2/))
  expect(motion.runs('pk-ghost')).toBe(0)
})

it('lấy một phần: ô ghi Đã lấy 1, còn 2; quét lặp trong 0,9 giây bị bỏ qua, hết giờ giữ thì quét được', async () => {
  store.dresses = 3
  await open()
  await shelved()
  fireEvent.click(within(region('Danh sách lấy hàng')).getByRole('button', { name: /Váy midi/ }))
  const less = (): void => void fireEvent.click(screen.getByRole('button', { name: 'Giảm số lượng' }))
  less()
  less()
  await take('KA-D2-P04-T02-1')
  await waitFor(() => expect(region('Ô cần tới').textContent).toContain('Đã lấy 1, còn 2'))
  expect(store.pick).toHaveBeenCalledTimes(1)
  await take('KA-D2-P04-T02-1')
  await take('VAY')
  expect(held()).toBeTruthy()
  expect(store.pick).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(held()).toBeNull(), { timeout: 3000 })
  await take('KA-D2-P04-T02-1')
  await waitFor(() => expect(store.pick).toHaveBeenCalledTimes(2))
})

it('ô hết hàng, còn lấy ở ô kế: giữ nguyên ô vừa lấy và dòng Lấy lần lượt trong giờ giữ, xong mới sang ô kế', async () => {
  store.split = true
  await open()
  await shelved()
  const plan = (): string => document.querySelector('.pk-item-plan')?.textContent ?? ''
  const stock = (): string => document.querySelector('.pk-item-stock')?.textContent ?? ''
  const before = plan()
  const stockBefore = stock()
  expect(stockBefore).toMatch(/Tồn ô trước khi lấy: 1 · sau khi lấy: 0.*LO-1/)
  expect(before).toContain('KA-D2-T01-T01-1')
  fireEvent.click(screen.getByRole('button', { name: 'Giảm số lượng' }))
  fireEvent.click(screen.getByRole('button', { name: 'Giảm số lượng' }))
  await take('KA-D2-T03-T01-1')
  await waitFor(() => expect(held()).toBeTruthy())
  // Món chia hai khay nên có hộp hỏi khay mở lên: tìm thẳng khung kệ, không qua vai trò.
  const place = document.querySelector('.pk-place')!
  expect(place.querySelector('.pk-code')?.textContent).toBe('KA-D2-T03-T01-1')
  expect(place.textContent).toContain('Tiếp theo: kệ 01')
  expect(plan()).toBe(before)
  // Tồn ô và số lô cũng là của ô vừa lấy, chưa nhảy sang ô kế.
  expect(stock()).toBe(stockBefore)
  await waitFor(() => expect(place.querySelector('.pk-code')?.textContent).toBe('KA-D2-T01-T01-1'), { timeout: 3000 })
  expect(stock()).toContain('LO-2')
})

/** Điện thoại hay máy khác vừa lấy `count` cái áo: máy chủ đổi số rồi báo nhóm vừa đổi. */
async function pickedElsewhere(count: number): Promise<void> {
  const asked = store.lists
  store.picked[0]! += count
  act(() => store.onGroup?.(GROUP))
  await waitFor(() => expect(store.lists).toBeGreaterThan(asked), { timeout: 3000 })
}
const qty = (): string => document.querySelector('.pk-qty')?.textContent ?? ''

it('điện thoại lấy một phần: ô số lượng về đúng số còn lại, quét là xác nhận được', async () => {
  await open()
  await shelved()
  await focused()
  expect(qty()).toContain('3/3')
  await pickedElsewhere(1)
  await waitFor(() => expect(qty()).toContain('2/2'))
  await waitFor(() => expect(held()).toBeNull(), { timeout: 3000 })
  fireEvent.change(box(), { target: { value: 'KA-D2-T03-T01-1' } })
  expect(screen.getByRole('button', { name: 'Xác nhận lấy 2 cái' })).toHaveProperty('disabled', false)
})

it('điện thoại lấy một phần mà số đang chỉnh vẫn hợp lệ: giữ nguyên số đó', async () => {
  await open()
  await shelved()
  await focused()
  fireEvent.click(screen.getByRole('button', { name: 'Giảm số lượng' }))
  fireEvent.click(screen.getByRole('button', { name: 'Giảm số lượng' }))
  expect(qty()).toContain('1/3')
  await pickedElsewhere(1)
  await waitFor(() => expect(qty()).toContain('1/2'))
})

it('điện thoại lấy hết ô: dấu đã lấy, tồn và lô vẫn của ô đó trong giờ giữ, xong mới sang ô kế', async () => {
  store.split = true
  await open()
  await shelved()
  const code = (): string => document.querySelector('.pk-place .pk-code')?.textContent ?? ''
  const stock = (): string => document.querySelector('.pk-item-stock')?.textContent ?? ''
  const before = stock()
  await pickedElsewhere(1)
  await waitFor(() => expect(held()).toBeTruthy())
  expect(code()).toBe('KA-D2-T03-T01-1')
  expect(stock()).toBe(before)
  await waitFor(() => expect(code()).toBe('KA-D2-T01-T01-1'), { timeout: 3000 })
  expect(stock()).toContain('LO-2')
})

const toggle = (): HTMLElement => screen.getByRole('button', { name: /danh sách nhóm chờ lấy/ })
const railOpen = (): boolean => toggle().getAttribute('aria-expanded') === 'true'

it('lấy cạn ô rồi máy chủ chỉ sang Khu lưu trữ: vẫn hiện ô đã lấy và vẫn có hình kệ', async () => {
  store.emptied = true
  store.picked = [3, 1]
  await open()
  const list = region('Danh sách lấy hàng')
  expect(list.textContent).toContain('KA-D2-P04-T02-1')
  expect(document.body.textContent).not.toContain('LUU-TRU')
  fireEvent.click(within(list).getByRole('button', { name: /Váy midi/ }))
  expect(region('Các ô đã lấy').hasAttribute('data-mapped')).toBe(true)
})

it('nhóm chờ: đang lấy dở thì thu sẵn, bấm tay thì giữ, con trỏ vẫn ở ô quét', async () => {
  store.others = ['cccccccccccccccccccccccc', 'dddddddddddddddddddddddd']
  await open()
  await focused()
  expect(railOpen()).toBe(false)
  expect(toggle().textContent).toContain('3')
  // Bấm chuột thật: nhấn xuống trước rồi mới click, trang phải giữ con trỏ ở lần nhấn.
  const press = (): void => {
    expect(fireEvent.mouseDown(toggle())).toBe(false)
    fireEvent.click(toggle())
  }
  press()
  expect(railOpen()).toBe(true)
  expect(within(region('Nhóm chờ lấy')).getAllByRole('button')).toHaveLength(3)
  // Nhóm đang mở vẫn nằm trong danh sách, đúng chỗ cũ, và là dòng duy nhất sáng lên.
  expect(document.querySelectorAll('.pk-queue [aria-current]')).toHaveLength(1)
  expect(document.querySelector('.pk-queue [aria-current]')?.textContent).toContain('NG-TEST-1')
  await focused()
  // Lấy một món xong vẫn giữ như đã bấm.
  await take('KA-D2-T03-T01-1')
  await waitFor(() => expect(region('Ô cần tới').textContent).toContain('KA-D2-P04-T02-1'), { timeout: 3000 })
  expect(railOpen()).toBe(true)
  press()
  press()
  press()
  expect(railOpen()).toBe(false)
  await focused()
})

it('nhóm chờ: mở khi chưa bắt đầu, tự thu khi bấm Bắt đầu', async () => {
  store.status = 'awaiting_packaging'
  store.others = ['cccccccccccccccccccccccc']
  await open()
  expect(railOpen()).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /Bắt đầu lấy hàng/ }))
  await waitFor(() => expect(railOpen()).toBe(false))
  await focused()
})

it('nhóm chờ: bấm Hoàn tất xong tự mở lại', async () => {
  store.picked = [3, 1]
  store.others = ['cccccccccccccccccccccccc']
  await open()
  expect(railOpen()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Hoàn tất lấy hàng' }))
  const dialog = await screen.findByRole('dialog')
  const confirm = within(dialog).getAllByRole('button').find((button) => /Hoàn tất|Xác nhận/.test(button.textContent ?? ''))!
  fireEvent.click(confirm)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(railOpen()).toBe(true))
})

it('nhóm 25 món: nhóm chờ vẫn mở được, dải món đủ 25, bấm Xem cả thì ra danh sách đủ', async () => {
  store.more = 23
  store.others = ['cccccccccccccccccccccccc']
  await open()
  const list = region('Danh sách lấy hàng')
  expect(list.querySelectorAll('ol > li')).toHaveLength(25)
  fireEvent.click(toggle())
  expect(region('Nhóm chờ lấy').textContent).toContain('NG-CHO-1')
  fireEvent.click(within(list).getByRole('button', { name: /Xem cả 25 món/ }))
  const sheet = document.querySelector('.pk-sheet')!
  expect(sheet.querySelectorAll('ol > li')).toHaveLength(25)
  fireEvent.click(within(sheet as HTMLElement).getByRole('button', { name: /Món 23/ }))
  expect(document.querySelector('.pk-sheet')).toBeNull()
  expect(region('Ô cần tới').textContent).toContain('KA-D2-T01-T01-1')
  await focused()
})
