// AOFP-362 (issue #240, đợt 4) — SKU đã nằm ở ô khác: hỏi bằng hộp chung rồi mới gửi lại.
// 19/12/2026 — đã bỏ tab "Cách ly": hộp xác nhận kiểm thử qua luồng kiểm hàng (Chờ kiểm).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WarehouseReturnsPanel } from '../components/warehouse/WarehouseReturnsPanel'
import { ApiError } from '../lib/api'

const inspect = vi.fn()

const slip = {
  id: 'r1',
  rmaCode: 'RMA-1',
  orderGroupId: 'g1',
  status: 'received',
  type: 'return_refund',
  source: 'marketplace',
  platform: 'aurelle',
  version: 3,
  items: [{ sellerSku: 'AO-M', quantity: 1 }],
  exchangeItems: [],
  inspection: [],
}

vi.mock('../api/returns.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/returns.api')>()),
  listReturns: ({ status }: { status: string }) =>
    Promise.resolve({ items: status === 'received' ? [slip] : [], total: status === 'received' ? 1 : 0, page: 1, limit: 100 }),
  inspectReturn: (...args: unknown[]) => inspect(...args) as Promise<unknown>,
}))
vi.mock('../api/shipments.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/shipments.api')>()),
  listShipments: () => Promise.resolve({ items: [], total: 0, page: 1, limit: 50 }),
}))
vi.mock('../api/packing-plan.api', () => ({ getPackingPlan: () => Promise.resolve(null) }))
vi.mock('../api/proof-photos.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/proof-photos.api')>()),
  uploadProofPhotos: () => Promise.resolve([]),
}))

afterEach(() => {
  cleanup()
  inspect.mockReset()
})

function renderPanel() {
  render(<WarehouseReturnsPanel vi warehouses={[]} warehouseId="" refreshToken={0} onCounts={() => undefined} />)
}

async function chooseDiscard() {
  fireEvent.mouseDown(await screen.findByRole('tab', { name: /Chờ kiểm/ }), { button: 0 })
  const trigger = await screen.findByRole('button', { name: 'Kết quả kiểm AO-M' })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Loại bỏ' }))
}

async function saveDiscard() {
  inspect.mockRejectedValueOnce(new ApiError(409, ['SKU đã ở ô khác'], 'WH_SKU_IN_OTHER_BIN', { binCodes: ['KA-1'] }))
  inspect.mockResolvedValue(slip)
  renderPanel()
  fireEvent.mouseDown(await screen.findByRole('tab', { name: /Chờ kiểm/ }), { button: 0 })
  const trigger = await screen.findByRole('button', { name: 'Kết quả kiểm AO-M' })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Loại bỏ' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Lưu kết quả kiểm' }))
  return screen.findByRole('dialog')
}

describe('WarehouseReturnsPanel — kiểm hàng hoàn', () => {
  it('không còn tab Cách ly', async () => {
    renderPanel()
    await screen.findByRole('tab', { name: /Chờ nhận/ })
    expect(screen.queryByRole('tab', { name: /Cách ly/ })).toBeNull()
  })

  it('SKU ở ô khác: bấm Hủy thì không gửi lại và vẫn hiện lỗi', async () => {
    const dialog = await saveDiscard()
    expect(dialog.textContent).toContain('KA-1')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hủy' }).at(-1) as HTMLElement)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(inspect).toHaveBeenCalledTimes(1)
  })

  it('vật liệu không tái sử dụng được: lỗi hiện trong khối Thùng / vật tư hoàn, cạnh chỗ thao tác', async () => {
    inspect.mockRejectedValueOnce(
      new ApiError(400, ['Vật liệu "MAILER-20X30" không tái sử dụng được — đánh dấu không dùng lại được.'], 'PKG_MATERIAL_NOT_REUSABLE'),
    )
    renderPanel()
    await chooseDiscard()
    fireEvent.change(await screen.findByRole('textbox', { name: 'Mã thùng hoặc vật tư' }), { target: { value: 'MAILER-20X30' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Đã gỡ nhãn vận chuyển cũ' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu kết quả kiểm' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('MAILER-20X30')
    // Nằm trong khối thùng / vật tư hoàn, không phải banner đầu trang.
    expect(alert.closest('div.space-y-2')?.textContent).toContain('Thùng / vật tư hoàn')
    // Đổi lựa chọn "Không dùng được, bỏ" thì cảnh báo biến mất.
    fireEvent.click(screen.getByRole('radio', { name: 'Không dùng được, bỏ' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('chưa xác nhận gỡ nhãn cũ: nhắc ngay trong khối thùng, chưa gửi lên máy chủ', async () => {
    renderPanel()
    await chooseDiscard()
    fireEvent.change(await screen.findByRole('textbox', { name: 'Mã thùng hoặc vật tư' }), { target: { value: 'CTN-001' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu kết quả kiểm' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('gỡ nhãn')
    expect(alert.closest('div.space-y-2')?.textContent).toContain('Thùng / vật tư hoàn')
    expect(inspect).not.toHaveBeenCalled()
  })

  it('SKU ở ô khác: xác nhận thì gửi lại đúng một lần', async () => {
    const dialog = await saveDiscard()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Vẫn nhập vào ô này' }))
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(2))
    // Lưu xong hiện hộp thành công (hộp xác nhận ô khác đã đóng).
    expect(await screen.findByText('Đã lưu kết quả kiểm')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Vẫn nhập vào ô này' })).toBeNull()
  })

  it('lưu thành công: hiện hộp "Đã lưu kết quả kiểm" kèm tóm tắt, bấm "Đã rõ" thì đóng', async () => {
    inspect.mockResolvedValue(slip)
    renderPanel()
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /Chờ kiểm/ }), { button: 0 })
    const trigger = await screen.findByRole('button', { name: 'Kết quả kiểm AO-M' })
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Loại bỏ' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu kết quả kiểm' }))
    expect(await screen.findByText('Đã lưu kết quả kiểm')).toBeTruthy()
    expect(screen.getByText(/cái loại bỏ/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đã rõ' }))
    await waitFor(() => expect(screen.queryByText('Đã lưu kết quả kiểm')).toBeNull())
  })
})
