// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReceiptScan } from '../api/receipt-evidence.api'
import { HelpTip } from '../components/ui/HelpTip'
import { Modal } from '../components/ui/Modal'
import { NewReceiptForm } from '../components/warehouse/NewReceiptForm'
import { ApiError } from '../lib/api'
import { clearDraft } from '../lib/draft-store'

const evidenceApi = vi.hoisted(() => ({ scanReceipt: vi.fn(), uploadReceiptPhotos: vi.fn() }))
const warehouseApi = vi.hoisted(() => ({ createStockReceipt: vi.fn(), openWarehouseDocument: vi.fn(), listCategories: vi.fn() }))
vi.mock('../api/receipt-evidence.api', async (original) => ({ ...(await original<object>()), ...evidenceApi }))
vi.mock('../api/warehouse.api', async (original) => ({ ...(await original<object>()), ...warehouseApi }))

const SKUS = ['AO-1', 'AO-2', 'AO-3', 'AO-4', 'AO-5', 'AO-6', 'AO-7']
const rows = SKUS.map((sku, i) => ({
  id: `as${i}`, platform: 'lazada', shopId: 's', sellerSku: sku, masterSku: null, binLocationId: `b${i}`, binLabel: `KA-${i}`, quantityOnHand: 0, capacity: 20,
}))
const scan = {
  scanId: 's1', model: 'm', supplier: 'Xưởng may A', documentDate: null, documentNo: 'PX-12', lotCode: null,
  lines: SKUS.map((code, index) => ({ index, text: `Áo ${code}`, code, quantity: 5, unit: null, unitPriceVnd: 45_000, match: null })),
} as ReceiptScan
const changed = (details: object[]) => new ApiError(409, ['Giá khác lần nhập trước'], 'WH_UNIT_COST_CHANGED', { changes: details })
const saved = { id: 'r1', receiptCode: 'PN-1', totalQuantity: 35, lines: [], warnings: [] }
const dialog = () => screen.findByRole('dialog', { name: 'Giá khác lần nhập trước' })
const sent = (call: number) => warehouseApi.createStockReceipt.mock.calls[call]?.[1] as Record<string, unknown>

async function openForm(onSaved = vi.fn()) {
  evidenceApi.uploadReceiptPhotos.mockResolvedValue(['https://img/1.jpg'])
  evidenceApi.scanReceipt.mockResolvedValue(scan)
  const { container } = render(<NewReceiptForm vi isAdmin={false} warehouseId="w1" rows={rows} onClose={vi.fn()} onSaved={onSaved} />)
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } })
  const save = await screen.findByRole<HTMLButtonElement>('button', { name: 'Lưu phiếu nhập' })
  await waitFor(() => expect(save.disabled).toBe(false))
  return { save, onSaved }
}

beforeEach(() => {
  clearDraft('receipt-session:new-receipt:w1')
  vi.clearAllMocks()
  warehouseApi.listCategories.mockResolvedValue([])
  warehouseApi.openWarehouseDocument.mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('Lập phiếu nhập: giá khác lần trước', () => {
  it('Nhân viên kho: chỉ thấy mã và giá vừa gõ; "Sửa lại giá" giữ số đã nhập, mở đúng trang và đưa con trỏ về ô giá', async () => {
    const { save } = await openForm()
    warehouseApi.createStockReceipt.mockRejectedValueOnce(changed([{ sku: 'AO-7', lineIndexes: [6] }]))
    fireEvent.click(save)
    const box = await dialog()
    expect(within(box).getByText('AO-7')).toBeTruthy()
    expect(within(box).getByText('45.000 đ')).toBeTruthy()
    expect(box.textContent).not.toMatch(/→|Lần trước/)
    const edit = within(box).getByRole('button', { name: 'Sửa lại giá' })
    expect(document.activeElement).toBe(edit) // Enter lỡ tay không lưu phiếu
    fireEvent.click(edit)
    await waitFor(() => expect((document.activeElement as HTMLElement).id).toBe('cost-as6'))
    expect((document.activeElement as HTMLInputElement).value).toBe('45.000')
    expect(screen.getByText('Khác lần nhập trước')).toBeTruthy()
    expect(warehouseApi.createStockReceipt).toHaveBeenCalledTimes(1)
    fireEvent.change(document.activeElement!, { target: { value: '40000' } })
    expect(screen.queryByText('Khác lần nhập trước')).toBeNull()
  })

  it('Admin, Chủ cửa hàng thấy giá cũ; "Giá đúng" gửi lại cùng mã thao tác, giữ các xác nhận trước đó', async () => {
    const { save, onSaved } = await openForm()
    warehouseApi.createStockReceipt
      .mockRejectedValueOnce(new ApiError(409, ['Ô đầy'], 'WH_BIN_OVER_CAPACITY', { capacity: 3, current: 0, incoming: 5 }))
      .mockRejectedValueOnce(changed([{ sku: 'AO-1', lineIndexes: [0], previousUnitCostVnd: 40_000, unitCostVnd: 45_000 }]))
      .mockResolvedValueOnce(saved)
    fireEvent.click(save)
    fireEvent.click(await screen.findByRole('button', { name: 'Vẫn lưu' }))
    const box = await dialog()
    expect(box.textContent).toContain('40.000 đ → 45.000 đ')
    fireEvent.click(within(box).getByRole('button', { name: 'Giá đúng, lưu phiếu' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(sent(2)).toMatchObject({ force: true, confirm_cost_change: true, client_event_id: sent(0).client_event_id })
  })

  it('dấu "?" chỉ có ở tên cột và dòng hàng đầu của trang', async () => {
    await openForm()
    // Tên cột cho khung rộng, dòng đầu cho khung hẹp: CSS chỉ hiện một trong hai.
    expect(screen.getAllByRole('button', { name: 'Giải thích: Giá nhập 1 cái' })).toHaveLength(2)
    expect(screen.getAllByLabelText(/^Giá nhập 1 cái/)).toHaveLength(5) // nhãn ô nhập không lẫn chữ của dấu "?"
  })
})

describe('Dấu "?" trong hộp thoại', () => {
  it('Esc và chạm vào bảng giải thích không đóng hộp thoại', async () => {
    const onClose = vi.fn()
    render(
      <Modal open onClose={onClose} title="Hộp">
        <HelpTip help={{ title: 'Mã lô', text: 'Tên chung.' }} />
      </Modal>,
    )
    const mark = screen.getByRole('button', { name: 'Giải thích: Mã lô' })
    fireEvent.click(mark)
    fireEvent.pointerDown(screen.getByRole('tooltip'))
    expect(screen.getByRole('tooltip')).toBeTruthy()
    fireEvent.keyDown(mark, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(mark, { key: 'Escape' })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })
})
