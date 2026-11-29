// AOFP-362 (issue #240, đợt 4) — SKU đã nằm ở ô khác: hỏi bằng hộp chung rồi mới gửi lại.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WarehouseReturnsPanel } from '../components/warehouse/WarehouseReturnsPanel'
import { ApiError } from '../lib/api'

const resolve = vi.fn()

vi.mock('../api/returns.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/returns.api')>()),
  listReturns: () => Promise.resolve({ items: [], total: 0, page: 1, limit: 100 }),
  listQuarantine: () =>
    Promise.resolve([{ returnId: 'r1', lineIndex: 0, rmaCode: 'RMA-1', sellerSku: 'AO-M', quantity: 1 }]),
  resolveQuarantine: (...args: unknown[]) => resolve(...args) as Promise<void>,
}))
vi.mock('../api/shipments.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/shipments.api')>()),
  listShipments: () => Promise.resolve({ items: [], total: 0, page: 1, limit: 50 }),
}))

afterEach(() => {
  cleanup()
  resolve.mockReset()
})

async function discard() {
  resolve.mockRejectedValueOnce(new ApiError(409, ['SKU đã ở ô khác'], 'WH_SKU_IN_OTHER_BIN', { binCodes: ['KA-1'] }))
  resolve.mockResolvedValue(undefined)
  render(<WarehouseReturnsPanel vi warehouses={[]} warehouseId="" refreshToken={0} onCounts={() => undefined} />)
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Cách ly (1)' }), { button: 0 })
  fireEvent.click(await screen.findByRole('button', { name: 'Loại bỏ' }))
  return screen.findByRole('dialog')
}

describe('WarehouseReturnsPanel — xác nhận ô khác', () => {
  it('bấm Hủy thì không gửi lại và vẫn hiện lỗi', async () => {
    const dialog = await discard()
    expect(dialog.textContent).toContain('KA-1')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hủy' }).at(-1) as HTMLElement)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(resolve).toHaveBeenCalledTimes(1)
  })

  it('xác nhận thì gửi lại đúng một lần', async () => {
    const dialog = await discard()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Vẫn nhập vào ô này' }))
    await waitFor(() => expect(resolve).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
