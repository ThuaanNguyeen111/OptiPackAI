// AOFP-362 (issue #240, đợt 4) — chuyển ô vượt sức chứa: hỏi bằng hộp chung rồi mới gửi lại kèm force.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readStoredWarehouseId, writeStoredWarehouseId } from '../api/warehouse.api'
import { PortalProvider } from '../context/portal-provider'
import { ApiError } from '../lib/api'
import { WarehouseInventoryPage } from '../pages/WarehouseInventoryPage'

const transfer = vi.fn()
const listZones = vi.fn<(warehouseId: string) => Promise<[]>>().mockResolvedValue([])

vi.mock('../context/use-auth', () => ({ useAuth: () => ({ session: { role: 4 } }) }))
vi.mock('../components/portal/PortalTopBar', () => ({
  PortalTopBar: ({ warehouseControl }: { warehouseControl?: ReactNode }) => (
    <header aria-label="Thanh trên">{warehouseControl}</header>
  ),
}))
vi.mock('../api/warehouse.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/warehouse.api')>()),
  listWarehouses: () => Promise.resolve([1, 2].map((n) => ({
    id: `w${n}`, warehouseCode: `WH${n}`, warehouseName: `Kho ${n}`, address: '', isActive: true,
  }))),
  listWarehouseZones: (warehouseId: string) => listZones(warehouseId),
  listWarehouseBinLocations: () =>
    Promise.resolve(['A-1', 'A-2'].map((code, i) => ({ id: `b${i}`, zoneId: 'z', binCode: code, aisle: '01', rack: 1, level: i + 1, side: null, cell: null, designated: null, layoutVersion: 1, capacity: 5, pickSequence: i, isActive: true }))),
  listSkuBinAssignments: () =>
    Promise.resolve([{ id: 'a1', binLocationId: 'b0', sellerSku: 'AO-M', masterSku: null, platform: 'aurelle', shopId: 's', quantityOnHand: 3 }]),
  listAssignmentLots: () => Promise.resolve([]),
  transferStockAssignment: (...args: unknown[]) => transfer(...args) as Promise<void>,
}))

afterEach(() => {
  cleanup()
  writeStoredWarehouseId('')
  listZones.mockClear()
  transfer.mockReset()
})

function renderInventory() {
  return render(
    <MemoryRouter>
      <PortalProvider>
        <WarehouseInventoryPage />
      </PortalProvider>
    </MemoryRouter>,
  )
}

it('tải tồn kho của kho vừa chọn từ thanh trên', async () => {
  renderInventory()
  await screen.findByText('A-1')
  const picker = within(screen.getByRole('banner', { name: 'Thanh trên' })).getByRole('button', { name: 'Kho' })
  fireEvent.keyDown(picker, { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'WH2 · Kho 2' }))
  await waitFor(() => expect(listZones).toHaveBeenCalledWith('w2'))
  expect(readStoredWarehouseId()).toBe('w2')
})

async function chooseDestination(code: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'Ô đích' }))
  const picker = await screen.findByRole('dialog', { name: 'Chọn ô kệ' })
  fireEvent.click(within(picker).getByRole('button', { name: new RegExp(code) }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Xác nhận' }))
}

async function moveOverCapacity() {
  transfer.mockRejectedValueOnce(new ApiError(409, ['Ô đầy'], 'WH_BIN_OVER_CAPACITY'))
  transfer.mockResolvedValue(undefined)
  renderInventory()
  fireEvent.click(await screen.findByText('A-1'))
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Chuyển ô' }), { button: 0 })
  await chooseDestination('A-2')
  fireEvent.click(screen.getByRole('button', { name: 'Chuyển ô' }))
  return screen.findByRole('dialog')
}

describe('Tồn kho — chuyển ô vượt sức chứa', () => {
  it('bấm Hủy thì không gửi lại', async () => {
    const dialog = await moveOverCapacity()
    expect(dialog.textContent).toContain('Vẫn chuyển?')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hủy' }).at(-1) as HTMLElement)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(transfer).toHaveBeenCalledTimes(1)
  })

  it('xác nhận thì gửi lại với force và cùng mã thao tác', async () => {
    const dialog = await moveOverCapacity()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Vẫn tiếp tục' }))
    await waitFor(() => expect(transfer).toHaveBeenCalledTimes(2))
    const [first, second] = transfer.mock.calls.map((call) => call[2] as { force?: boolean; client_event_id: string })
    expect(second.force).toBe(true)
    expect(second.client_event_id).toBe(first.client_event_id)
  })

  it('hàng cứng không hỏi vẫn chuyển', async () => {
    transfer.mockRejectedValueOnce(
      new ApiError(409, ['hard'], 'WH_BIN_OVER_CAPACITY_HARD', {
        binCode: 'A-2',
        capacity: 10,
        current: 8,
        remaining: 2,
      }),
    )
    renderInventory()
    fireEvent.click(await screen.findByText('A-1'))
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Chuyển ô' }), { button: 0 })
    await chooseDestination('A-2')
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển ô' }))
    expect(await screen.findByText(/Chỉ còn chỗ cho 2/)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(transfer).toHaveBeenCalledTimes(1)
  })
})
