// AOFP-683 — bấm «Bắt đầu lấy hàng» trên app: web đang mở nhóm đó tự sang chế độ quét, không cần tải lại.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { AuthProvider } from '../context/auth-provider'
import { PortalProvider } from '../context/portal-provider'
import { ThemeProvider } from '../hooks/theme-provider'
import { writeSession } from '../lib/auth-storage'
import { mapOrderGroup } from '../api/order-groups.api'
import { WarehousePage } from '../pages/WarehousePage'
import { UserRole } from '../types/auth'

const GROUP_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const WAREHOUSE_ID = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const groupAt = (status: string, version: number) =>
  mapOrderGroup({
    id: GROUP_ID, groupCode: 'NG-TEST-1', platform: 'chophien', shopId: 's1', orderCount: 1, activeOrderCount: 1,
    fulfillmentStatus: status, version, pickRound: 1, warehouseId: WAREHOUSE_ID,
    createdAt: '2026-12-21T07:00:00.000Z', updatedAt: '2026-12-21T07:00:00.000Z',
  })
const server = vi.hoisted(() => ({ status: 'awaiting_packaging', version: 1, onGroup: null as null | ((id: string) => void), plan: [] as unknown[] }))

vi.mock('../lib/group-events', () => ({
  listenGroupEvents: (cb: (id: string) => void) => {
    server.onGroup = cb
    return () => {}
  },
}))
vi.mock('../api/order-groups.api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/order-groups.api')>()
  const current = () => real.mapOrderGroup({
    id: GROUP_ID, groupCode: 'NG-TEST-1', platform: 'chophien', shopId: 's1', orderCount: 1, activeOrderCount: 1,
    fulfillmentStatus: server.status, version: server.version, pickRound: 1, warehouseId: WAREHOUSE_ID,
    createdAt: '2026-12-21T07:00:00.000Z', updatedAt: '2026-12-21T07:00:00.000Z',
  })
  return {
    ...real,
    listOrderGroups: () => Promise.resolve([current()]),
    listWarehouseStaffQueue: () => Promise.resolve([current()]),
    getOrderGroupById: () => Promise.resolve(current()),
  }
})
vi.mock('../api/warehouse.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/warehouse.api')>()),
  listWarehouses: () => Promise.resolve([{ id: WAREHOUSE_ID, warehouseCode: 'WH1', warehouseName: 'Kho 1', address: '', isActive: true }]),
  getWarehousePickingList: () => Promise.resolve([{
    sku: 'QUAN-1', quantity: 2, picked_quantity: 0, bin_code: 'A-01', bin_location_id: 'cccccccccccccccccccccccc',
    zone_code: 'A', oldest_lot: null, order_allocations: [], pick_plan_shortfall: 0, picked_bins: [],
    other_bins: [{ bin_location_id: 'dddddddddddddddddddddddd', bin_code: 'LUU-TRU', zone_type: 'reserve', quantity_on_hand: 480, oldest_lot: null }],
    pick_plan: server.plan,
  }]),
}))
vi.mock('../api/history.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/history.api')>()),
  getOrderGroupTimeline: () => Promise.resolve({ items: [] }),
}))

beforeEach(() => {
  server.plan = []
  server.status = 'awaiting_packaging'
  server.version = 1
  writeSession({ accessToken: 'test', refreshToken: 'test', role: UserRole.ADMIN, mustChangePassword: false })
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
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

function renderPage(): void {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[`/app/warehouse?groupId=${GROUP_ID}`]}>
        <AuthProvider>
          <PortalProvider>
            <ToastProvider>
              <WarehousePage />
            </ToastProvider>
          </PortalProvider>
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

it('app bấm Bắt đầu lấy hàng → web nhận tin nhóm đổi và sang chế độ quét', async () => {
  expect(groupAt('awaiting_packaging', 1)?.fulfillmentStatus).toBe('awaiting_packaging')
  renderPage()
  expect(await screen.findByRole('button', { name: /Bắt đầu lấy hàng/ })).toBeTruthy()
  const scanBox = () => document.getElementById('barcode-input') as HTMLInputElement | null
  expect(scanBox()?.disabled).toBe(true)

  // App gọi start-pick: máy chủ đổi trạng thái rồi đẩy tin «nhóm vừa đổi».
  server.status = 'picking'
  server.version = 2
  await act(async () => {
    server.onGroup?.(GROUP_ID)
    await new Promise((r) => setTimeout(r, 900))
  })

  await waitFor(() => expect(screen.queryByRole('button', { name: /Bắt đầu lấy hàng/ })).toBeNull())
  expect(scanBox()?.disabled).toBe(false)
})

it('luồng tin đẩy rớt: nhóm chờ bắt đầu vẫn tự cập nhật nhờ hỏi lại định kỳ', async () => {
  renderPage()
  expect(await screen.findByRole('button', { name: /Bắt đầu lấy hàng/ })).toBeTruthy()
  server.status = 'picking'
  server.version = 2
  // Không có tin «nhóm vừa đổi» nào: chỉ chờ lượt hỏi lại.
  await waitFor(() => expect(screen.queryByRole('button', { name: /Bắt đầu lấy hàng/ })).toBeNull(), { timeout: 7000 })
  expect((document.getElementById('barcode-input') as HTMLInputElement | null)?.disabled).toBe(false)
}, 12_000)

const step = (id: string, code: string, zone: string, quantity: number, onHand: number) => ({
  bin_location_id: id.repeat(24), bin_code: code, zone_type: zone, quantity, quantity_on_hand: onHand,
})

it('23/12/2026 — ô đủ cho đơn: hiện tồn trước 30 / sau 28, không hiện khu lưu trữ', async () => {
  server.status = 'picking'
  server.plan = [step('c', 'A-01', 'pick', 2, 30)]
  renderPage()
  await waitFor(() => expect(document.body.textContent).toContain('Tồn ô trước khi lấy: 30 · sau khi lấy: 28'))
  expect(document.body.textContent).not.toContain('Khu lưu trữ còn')
  expect(document.body.textContent).not.toContain('LUU-TRU')
})

it('23/12/2026 — ô không đủ cho đơn: hiện thêm số còn trong khu lưu trữ', async () => {
  server.status = 'picking'
  server.plan = [step('c', 'A-01', 'pick', 1, 1), step('d', 'LUU-TRU', 'reserve', 1, 480)]
  renderPage()
  await waitFor(() => expect(document.body.textContent).toContain('Tồn ô trước khi lấy: 1 · sau khi lấy: 0'))
  expect(document.body.textContent).toContain('Khu lưu trữ còn 480')
})
