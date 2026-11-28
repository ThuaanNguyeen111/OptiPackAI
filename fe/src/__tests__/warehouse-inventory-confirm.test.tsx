// AOFP-362 (issue #240, đợt 4) — chuyển ô vượt sức chứa: hỏi bằng hộp chung rồi mới gửi lại kèm force.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PortalProvider } from '../context/portal-provider'
import { ApiError } from '../lib/api'
import { WarehouseInventoryPage } from '../pages/WarehouseInventoryPage'

const transfer = vi.fn()

vi.mock('../components/portal/PortalTopBar', () => ({ PortalTopBar: () => null }))
vi.mock('../api/warehouse.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/warehouse.api')>()),
  listWarehouses: () => Promise.resolve([{ id: 'w1', warehouseCode: 'WH1', warehouseName: 'Kho 1', address: '', isActive: true }]),
  listWarehouseZones: () => Promise.resolve([]),
  listWarehouseBinLocations: () =>
    Promise.resolve(['A-1', 'A-2'].map((code, i) => ({ id: `b${i}`, zoneId: 'z', binCode: code, capacity: 5, pickSequence: i, isActive: true }))),
  listSkuBinAssignments: () =>
    Promise.resolve([{ id: 'a1', binLocationId: 'b0', sellerSku: 'AO-M', masterSku: null, platform: 'aurelle', shopId: 's', quantityOnHand: 3 }]),
  listAssignmentLots: () => Promise.resolve([]),
  transferStockAssignment: (...args: unknown[]) => transfer(...args) as Promise<void>,
}))

afterEach(() => {
  cleanup()
  transfer.mockReset()
})

async function moveOverCapacity() {
  transfer.mockRejectedValueOnce(new ApiError(409, ['Ô đầy'], 'WH_BIN_OVER_CAPACITY'))
  transfer.mockResolvedValue(undefined)
  render(
    <MemoryRouter>
      <PortalProvider>
        <WarehouseInventoryPage />
      </PortalProvider>
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByText('AO-M'))
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Chuyển ô' }), { button: 0 })
  fireEvent.keyDown(await screen.findByRole('button', { name: 'Ô đích' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'A-2' }))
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
})
