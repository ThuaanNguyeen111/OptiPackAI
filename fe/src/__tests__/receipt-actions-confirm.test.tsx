import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReceiptActionsPanel } from '../components/warehouse/ReceiptActionsPanel'
import { approveReceipt, cancelReceipt } from '../api/warehouse.api'
import type { StockReceiptRecord } from '../types/warehouse-admin'

vi.mock('../api/warehouse.api', () => ({
  approveReceipt: vi.fn(() => Promise.resolve({ id: 'r1' })),
  cancelReceipt: vi.fn(() => Promise.resolve({ id: 'r1' })),
  requestReceiptRetake: vi.fn(),
  resubmitReceiptPhotos: vi.fn(),
  getReceiptActions: vi.fn(() =>
    Promise.resolve({ canApprove: true, canRequestRetake: true, canCancel: true, unitsOut: 0 }),
  ),
}))
vi.mock('../api/receipt-evidence.api', () => ({ uploadReceiptPhotos: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const receipt = { id: 'r1', receiptCode: 'PN-1', status: 'active', previousPhotoUrls: [] } as unknown as StockReceiptRecord

function renderPanel(onChanged = vi.fn()) {
  render(
    <ReceiptActionsPanel vi warehouseId="w1" receipt={receipt} canDecide canResubmit={false} onChanged={onChanged} />,
  )
  return onChanged
}

describe('ReceiptActionsPanel — hộp xác nhận', () => {
  it('Duyệt: bấm chỉ mở hộp xác nhận, xác nhận mới gọi API', async () => {
    const onChanged = renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }))
    expect(screen.getByText('Duyệt phiếu PN-1?')).toBeTruthy()
    expect(approveReceipt).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt phiếu' }))
    await waitFor(() => expect(approveReceipt).toHaveBeenCalledWith('w1', 'r1'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('Duyệt: chọn Xem lại thì không gọi API', async () => {
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Xem lại' }).at(-1)!)
    expect(approveReceipt).not.toHaveBeenCalled()
  })

  it('Huỷ phiếu: nhập lý do xong vẫn phải xác nhận, hộp nêu lại lý do', async () => {
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: 'Huỷ phiếu' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Ảnh không phải phiếu giao hàng' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Huỷ phiếu' })[0]!)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Huỷ phiếu PN-1?')).toBeTruthy()
    expect(within(dialog).getByText(/Ảnh không phải phiếu giao hàng/)).toBeTruthy()
    expect(cancelReceipt).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Giữ phiếu' }).at(-1)!)
    expect(cancelReceipt).not.toHaveBeenCalled()
  })
})
