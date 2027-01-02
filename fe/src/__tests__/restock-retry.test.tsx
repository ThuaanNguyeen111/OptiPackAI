// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/ui/Toast'
import { PortalProvider } from '../context/portal-provider'
import { useActionError } from '../hooks/useActionError'
import { ApiError, formatApiError } from '../lib/api'
import { AdminWarehousePage } from '../pages/AdminWarehousePage'

const { restock, transferStock } = vi.hoisted(() => ({ restock: vi.fn(), transferStock: vi.fn() }))
const wh = { id: 'w1', warehouseCode: 'WH', warehouseName: 'Kho', address: '', isActive: true }
const row = { id: 'as0', warehouseId: 'w1', platform: 'aurelle', shopId: 's', sellerSku: 'AO-1', masterSku: 'AO-1', binLocationId: 'b0', quantityOnHand: 10 }
const zone = { id: 'z', warehouseId: 'w1', zoneCode: 'KA', zoneName: 'Áo', description: '', isActive: true, zoneType: 'pick' }
const bins = ['KA-01-01', 'KA-01-02'].map((binCode, i) => ({
  id: `b${i}`, warehouseId: 'w1', zoneId: 'z', binCode, aisle: '1', rack: 1, level: 1, isActive: true, layoutVersion: 1, side: null, cell: null, capacity: 50, designated: null, pickSequence: i,
}))

vi.mock('../components/portal/PortalTopBar', () => ({ PortalTopBar: () => null }))
vi.mock('../api/warehouse.api', async (original) => ({ ...(await original<object>()), listCategories: () => Promise.resolve([]) }))
vi.mock('../api/catalog.api', async (original) => ({ ...(await original<object>()), listColors: () => Promise.resolve([]) }))
vi.mock('../pages/admin-warehouse/ProductModelsTab', () => ({ ProductModelsTab: () => null }))
vi.mock('../hooks/useAdminWarehouse', () => ({
  useAdminWarehouse: () => {
    const { error, setError } = useActionError()
    // Như hook thật: lỗi thì tự báo rồi ném tiếp.
    const reporting = (fn: (...args: unknown[]) => unknown) => async (...args: unknown[]) => {
      try {
        return (await fn(...args)) as number
      } catch (err: unknown) {
        setError(formatApiError(err))
        throw err
      }
    }
    return {
      error, setError, loading: false, mutating: false, showInactive: false, setShowInactive: vi.fn(),
      warehouses: [wh], selectedWarehouse: wh, selectedWarehouseId: 'w1', zones: [zone], selectedZone: null, selectedZoneId: null,
      bins, allBins: bins, assignments: [row], unassigned: [], selectZone: vi.fn(),
      reload: () => Promise.resolve(), reloadUnassigned: () => Promise.resolve(),
      restock: reporting(restock),
      transferStock: reporting(transferStock),
    }
  },
}))

/** Mã thao tác gửi ở lần bấm thứ n. */
const eventId = (n: number) => (restock.mock.calls[n]?.[4] as { client_event_id: string }).client_event_id
const price = () => document.getElementById('restock-cost-as0') as HTMLInputElement
const receive = () => fireEvent.click(screen.getByRole('button', { name: 'Nhập hàng' }))

async function fill(vnd = '40000') {
  fireEvent.change(price(), { target: { value: vnd } })
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Nhập hàng' }).disabled).toBe(false))
}

beforeEach(async () => {
  restock.mockReset()
  transferStock.mockReset()
  render(
    <MemoryRouter><PortalProvider><ToastProvider><AdminWarehousePage /></ToastProvider></PortalProvider></MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Kho hàng' }))
  fireEvent.mouseDown(screen.getByRole('tab', { name: /Tồn kho/ }), { button: 0 })
  fireEvent.click(await screen.findByRole('button', { name: /Thao tác/ }))
  const reason = screen.getByRole('button', { name: /Lý do nhập không ảnh phiếu/ })
  reason.focus()
  fireEvent.keyDown(reason, { key: 'Enter' })
  fireEvent.click(await screen.findByText('Nhập tồn đầu kỳ'))
  await fill()
})
afterEach(cleanup)

it('mất phản hồi rồi bấm lại: cùng mã thao tác; lưu xong thì lần nhập sau có mã mới', async () => {
  restock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(11).mockResolvedValueOnce(12)
  receive()
  expect(await screen.findByText(/chưa rõ đã nhập hay chưa/)).toBeTruthy()
  receive()
  expect(await screen.findByText('Đã nhập thêm 1 cái.')).toBeTruthy()
  expect(eventId(1)).toBe(eventId(0))
  await fill()
  receive()
  await waitFor(() => expect(restock).toHaveBeenCalledTimes(3))
  expect(eventId(2)).not.toBe(eventId(0))
})

it('máy chủ báo lần trước đã lưu (tồn không tăng) thì nói rõ, không ghi "đã nhập thêm"', async () => {
  restock.mockRejectedValueOnce(new ApiError(0, ['Hết giờ'])).mockResolvedValueOnce(10)
  receive()
  await screen.findByText(/chưa rõ đã nhập hay chưa/)
  receive()
  expect(await screen.findByText(/đã lưu trước đó, tồn không cộng thêm/)).toBeTruthy()
})

it('sửa số sau khi mất phản hồi thì hỏi trước; bị từ chối bình thường thì không hỏi', async () => {
  restock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(11)
  receive()
  await screen.findByText(/chưa rõ đã nhập hay chưa/)
  await fill('45000')
  receive()
  const box = await screen.findByRole('dialog', { name: 'Lần nhập trước chưa rõ đã lưu chưa' })
  fireEvent.click(within(box).getAllByRole('button', { name: 'Để tôi xem lại' }).at(-1)!)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(restock).toHaveBeenCalledTimes(1)
  receive()
  fireEvent.click(await screen.findByRole('button', { name: 'Vẫn nhập' }))
  await waitFor(() => expect(restock).toHaveBeenCalledTimes(2))
  expect(eventId(1)).not.toBe(eventId(0))

  restock.mockRejectedValueOnce(new ApiError(400, ['Ngày nhập sai'], 'WH_X')).mockResolvedValue(12)
  await fill()
  receive()
  await screen.findByText('Ngày nhập sai')
  await fill('41000')
  receive()
  await waitFor(() => expect(restock).toHaveBeenCalledTimes(4))
})

it('Chuyển ô: vượt sức chứa rồi mất phản hồi, bấm lại vẫn một mã; ô nguồn không giảm thì nói rõ; chuyển tiếp có mã mới', async () => {
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Chuyển ô' }), { button: 0 })
  fireEvent.click(await screen.findByRole('button', { name: 'Ô đích' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /, KA-01-02,/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
  const moveNow = () => fireEvent.click(screen.getByRole('button', { name: 'Chuyển' }))
  const moveId = (n: number) => (transferStock.mock.calls[n]?.[1] as { client_event_id: string }).client_event_id
  transferStock
    .mockRejectedValueOnce(new ApiError(409, ['Ô đầy.'], 'WH_BIN_OVER_CAPACITY'))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(10)
    .mockResolvedValueOnce(9)
  moveNow()
  fireEvent.click(await screen.findByRole('button', { name: 'Vẫn chuyển' }))
  expect(await screen.findByText(/chưa rõ đã chuyển hay chưa/)).toBeTruthy()
  moveNow()
  expect(await screen.findByText(/đã lưu trước đó, không chuyển thêm/)).toBeTruthy()
  expect([moveId(1), moveId(2)]).toEqual([moveId(0), moveId(0)])
  expect(transferStock.mock.calls[1]?.[1]).toMatchObject({ to_bin_location_id: 'b1', quantity: 1, force: true })
  moveNow()
  expect(await screen.findByText('Đã chuyển 1 cái sang ô KA-01-02.')).toBeTruthy()
  expect(moveId(3)).not.toBe(moveId(0))
})

it('Chuyển ô: sửa số sau khi mất phản hồi thì hỏi trước', async () => {
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Chuyển ô' }), { button: 0 })
  fireEvent.click(await screen.findByRole('button', { name: 'Ô đích' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /, KA-01-02,/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
  transferStock.mockRejectedValueOnce(new ApiError(504, ['Hết giờ']))
  fireEvent.click(screen.getByRole('button', { name: 'Chuyển' }))
  await screen.findByText(/chưa rõ đã chuyển hay chưa/)
  fireEvent.change(screen.getByLabelText('Số lượng'), { target: { value: '3' } })
  fireEvent.click(screen.getByRole('button', { name: 'Chuyển' }))
  expect(await screen.findByRole('dialog', { name: 'Lần chuyển trước chưa rõ đã lưu chưa' })).toBeTruthy()
  expect(transferStock).toHaveBeenCalledTimes(1)
})
