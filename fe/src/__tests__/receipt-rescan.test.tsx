// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReceiptScan } from '../api/receipt-evidence.api'
import { NewReceiptForm } from '../components/warehouse/NewReceiptForm'
import { ApiError } from '../lib/api'
import { clearDraft } from '../lib/draft-store'

const api = vi.hoisted(() => ({ scanReceipt: vi.fn(), uploadReceiptPhotos: vi.fn() }))
vi.mock('../api/receipt-evidence.api', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('../api/categories.api', async (original) => ({ ...(await original<object>()), listCategories: vi.fn().mockResolvedValue([]) }))

const scan = (scanId: string, quantity: number, documentNo = 'PX-1'): ReceiptScan =>
  ({
    scanId,
    model: 'm',
    supplier: 'Xưởng may A',
    documentDate: null,
    documentNo,
    lotCode: null,
    lines: [{ index: 0, text: 'Áo thun', code: 'AO-1', quantity, unit: null, unitPriceVnd: 82000, match: null }],
  }) as ReceiptScan

const row = {
  id: 'as1',
  platform: 'lazada',
  shopId: 's',
  sellerSku: 'AO-1',
  masterSku: null,
  binLocationId: 'b1',
  binLabel: 'KA-1',
  quantityOnHand: 0,
  capacity: 20,
}

async function openWithScan(first: ReceiptScan) {
  api.uploadReceiptPhotos.mockResolvedValue(['https://img/1.jpg'])
  api.scanReceipt.mockResolvedValueOnce(first)
  const { container } = render(
    <NewReceiptForm vi isAdmin warehouseId="w1" rows={[row]} onClose={vi.fn()} onSaved={vi.fn()} />,
  )
  fireEvent.change(container.querySelector('input[type=file]')!, {
    target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] },
  })
  return screen.findByRole('button', { name: 'Quét lại' })
}
const count = () => screen.getByLabelText<HTMLInputElement>(/Số đếm/, { selector: 'input' })
const documentNo = () => screen.getByLabelText<HTMLInputElement>(/Số phiếu nhà cung cấp/)

describe('Quét lại phiếu nhập', () => {
  beforeEach(() => {
    clearDraft('receipt-session:new-receipt:w1')
    vi.clearAllMocks()
  })
  afterEach(cleanup)

  it('AI đọc sai: quét lại thay cả số lượng lẫn số phiếu, không hỏi khi chưa sửa gì', async () => {
    const button = await openWithScan(scan('s1', 1, 'PX-7'))
    expect(count().value).toBe('1')
    api.scanReceipt.mockResolvedValueOnce(scan('s2', 10, 'PX-1'))
    fireEvent.click(button)
    await waitFor(() => expect(count().value).toBe('10'))
    expect(documentNo().value).toBe('PX-1')
    expect(api.scanReceipt).toHaveBeenLastCalledWith(['https://img/1.jpg'], 'w1')
    expect(screen.getByText(/Đã thay bằng kết quả quét mới/)).toBeTruthy()
  })

  it('đã sửa tay thì hỏi trước; chọn giữ thì không quét', async () => {
    const button = await openWithScan(scan('s1', 1))
    fireEvent.change(count(), { target: { value: '9' } })
    fireEvent.click(button)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Giữ như cũ' }))[0]!)
    await waitFor(() => expect(screen.queryAllByRole('button', { name: 'Giữ như cũ' })).toHaveLength(0))
    expect(api.scanReceipt).toHaveBeenCalledTimes(1)
    expect(count().value).toBe('9')
  })

  it('quét lại bị lỗi thì giữ kết quả cũ', async () => {
    const button = await openWithScan(scan('s1', 5))
    api.scanReceipt.mockRejectedValueOnce(new ApiError(503, ['AI bận']))
    fireEvent.click(button)
    expect(await screen.findByText(/Vẫn giữ kết quả lần trước/)).toBeTruthy()
    expect(count().value).toBe('5')
    expect(documentNo().value).toBe('PX-1')
  })

  it('kết quả giống hệt thì báo để người nhập chụp lại hoặc sửa tay', async () => {
    const button = await openWithScan(scan('s1', 5))
    api.scanReceipt.mockResolvedValueOnce(scan('s2', 5))
    fireEvent.click(button)
    expect(await screen.findByText(/Quét lại vẫn ra như lần trước/)).toBeTruthy()
  })
})
