// AOFP-362 (issue #240, đợt 4) — SKU đã nằm ở ô khác: hỏi bằng hộp chung rồi mới gửi lại.
// 19/12/2026 — đã bỏ tab "Cách ly": hộp xác nhận kiểm thử qua luồng kiểm hàng (Chờ kiểm).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WarehouseReturnsPanel } from '../components/warehouse/WarehouseReturnsPanel'
import { ApiError } from '../lib/api'

const inspect = vi.fn()
const singleUse = vi.fn<() => Promise<string[]>>()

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
vi.mock('../api/packaging-catalog.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/packaging-catalog.api')>()),
  listSingleUseMaterialCodes: () => singleUse(),
}))
const plan = vi.fn<() => Promise<unknown>>()
vi.mock('../api/packing-plan.api', () => ({ getPackingPlan: () => plan() }))
vi.mock('../api/proof-photos.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/proof-photos.api')>()),
  uploadProofPhotos: () => Promise.resolve([]),
}))

beforeEach(() => {
  singleUse.mockResolvedValue([])
  plan.mockResolvedValue(null)
})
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
  fireEvent.click(screen.getByRole('radio', { name: 'Bao bì khác' }))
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

  it('chọn Loại bỏ: báo rõ khách có được hoàn tiền món đó không', async () => {
    renderPanel()
    await chooseDiscard()
    expect(await screen.findByText('Hàng hỏng: khách không được hoàn tiền món này.')).toBeTruthy()
  })

  const reuse = () => screen.getByRole<HTMLInputElement>('radio', { name: 'Dùng lại được, nhập vào tồn' })
  const discard = () => screen.getByRole<HTMLInputElement>('radio', { name: 'Không dùng được, bỏ' })
  const typeCode = async (value: string) =>
    fireEvent.change(await screen.findByRole('textbox', { name: 'Mã thùng hoặc vật tư' }), { target: { value } })

  it('23/12/2026 — vật liệu dùng một lần: tự chọn "bỏ", khóa "dùng lại được", có giải thích; lưu gửi hạng C', async () => {
    singleUse.mockResolvedValue(['MAILER-20X30'])
    inspect.mockResolvedValue(slip)
    renderPanel()
    await chooseDiscard()
    await typeCode('MAILER-20X30')
    const alert = await screen.findByRole('status')
    expect(alert.textContent).toContain('MAILER-20X30 không tái sử dụng được')
    expect(alert.textContent).toContain('Không thể chuyển sang')
    expect(alert.closest('section')?.textContent).toContain('Thùng / vật tư hoàn')
    expect(discard().checked).toBe(true)
    expect(reuse().disabled).toBe(true)
    expect(screen.queryByRole('checkbox', { name: 'Đã gỡ nhãn vận chuyển cũ' })).toBeNull()
    // Đổi sang thùng dùng lại được thì mở khóa.
    await typeCode('CTN-001')
    expect(reuse().disabled).toBe(false)
    expect(reuse().checked).toBe(true)
    await typeCode('MAILER-20X30')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu kết quả kiểm' }))
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1))
    expect(inspect.mock.calls[0]?.[1]).toMatchObject({ packaging: [{ material_code: 'MAILER-20X30', grade: 'C' }] })
  })

  it('không tải được danh mục: máy chủ báo lúc lưu thì cũng tự chọn "bỏ" và khóa lại', async () => {
    singleUse.mockRejectedValue(new Error('mất mạng'))
    inspect.mockRejectedValueOnce(
      new ApiError(400, ['Vật liệu "MAILER-20X30" không tái sử dụng được — đánh dấu không dùng lại được.'], 'PKG_MATERIAL_NOT_REUSABLE'),
    )
    renderPanel()
    await chooseDiscard()
    await typeCode('MAILER-20X30')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Đã gỡ nhãn vận chuyển cũ' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu kết quả kiểm' }))
    expect((await screen.findByRole('status')).textContent).toContain('MAILER-20X30 không tái sử dụng được')
    expect(discard().checked).toBe(true)
    expect(reuse().disabled).toBe(true)
  })

  it('chưa xác nhận gỡ nhãn cũ: nhắc ngay trong khối thùng, chưa gửi lên máy chủ', async () => {
    renderPanel()
    await chooseDiscard()
    fireEvent.change(await screen.findByRole('textbox', { name: 'Mã thùng hoặc vật tư' }), { target: { value: 'CTN-001' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu kết quả kiểm' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('gỡ nhãn')
    expect(alert.closest('section')?.textContent).toContain('Thùng / vật tư hoàn')
    expect(inspect).not.toHaveBeenCalled()
  })

  const box = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name })
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Lưu kết quả kiểm' }))

  it('25/12/2026 — thùng của shop còn tốt: gửi own_reusable kèm dòng hạng A', async () => {
    inspect.mockResolvedValue(slip)
    renderPanel()
    await chooseDiscard()
    await typeCode('CTN-001')
    expect(box('Thùng của shop, còn tốt').checked).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Đã gỡ nhãn vận chuyển cũ' }))
    save()
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1))
    expect(inspect.mock.calls[0]?.[1]).toMatchObject({ box_state: 'own_reusable', packaging: [{ material_code: 'CTN-001', grade: 'A' }] })
  })

  it('25/12/2026 — thùng của shop đã hỏng: gửi own_damaged, câu "còn dùng lại được" đổi theo', async () => {
    inspect.mockResolvedValue(slip)
    renderPanel()
    await chooseDiscard()
    await typeCode('CTN-001')
    fireEvent.click(box('Thùng của shop, đã hỏng'))
    expect(discard().checked).toBe(true)
    save()
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1))
    expect(inspect.mock.calls[0]?.[1]).toMatchObject({ box_state: 'own_damaged', packaging: [{ grade: 'C' }] })
  })

  it('25/12/2026 — bao bì khác: gửi other_packaging, không gửi thùng', async () => {
    inspect.mockResolvedValue(slip)
    renderPanel()
    await chooseDiscard()
    await typeCode('CTN-001')
    fireEvent.click(box('Bao bì khác'))
    save()
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1))
    expect(inspect.mock.calls[0]?.[1]).toMatchObject({ box_state: 'other_packaging' })
    expect(inspect.mock.calls[0]?.[1]).not.toHaveProperty('packaging')
  })

  it('26/12/2026 — chưa chọn và không có mã thùng: không gửi, nhắc chọn; chọn "Bao bì khác" thì lưu được', async () => {
    inspect.mockResolvedValue(slip)
    renderPanel()
    await chooseDiscard()
    // Menu đóng xong mới trả con trỏ về nút, chờ để không lẫn với lần đưa con trỏ khi báo lỗi.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Kết quả kiểm AO-M' })))
    expect(reuse().checked).toBe(false)
    expect(discard().checked).toBe(false)
    expect(screen.queryByRole('checkbox', { name: 'Đã gỡ nhãn vận chuyển cũ' })).toBeNull()
    save()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Chọn khách gửi về bằng gì.')
    expect(document.activeElement).toBe(box('Thùng của shop, còn tốt'))
    expect(alert.closest('section')?.textContent).toContain('Thùng / vật tư hoàn')
    expect(inspect).not.toHaveBeenCalled()
    fireEvent.click(box('Bao bì khác'))
    expect(screen.queryByRole('alert')).toBeNull()
    save()
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1))
    expect(inspect.mock.calls[0]?.[1]).toMatchObject({ box_state: 'other_packaging' })
  })

  it('26/12/2026 — có mã thùng điền sẵn từ kiện đã đóng: lưu được mà không cần bấm chọn, vẫn phải tích gỡ nhãn', async () => {
    plan.mockResolvedValue({ parcels: [{ parcelNo: 1, box: { code: 'CTN-009' } }] })
    inspect.mockResolvedValue(slip)
    renderPanel()
    await chooseDiscard()
    await waitFor(() => expect(box('Thùng của shop, còn tốt').checked).toBe(true))
    save()
    expect((await screen.findByRole('alert')).textContent).toContain('gỡ nhãn')
    expect(inspect).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Đã gỡ nhãn vận chuyển cũ' }))
    save()
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1))
    expect(inspect.mock.calls[0]?.[1]).toMatchObject({ box_state: 'own_reusable', packaging: [{ material_code: 'CTN-009', grade: 'A' }] })
  })

  it('26/12/2026 — chưa có mã, bấm "Không dùng được, bỏ": tính là đã chọn, gửi own_damaged', async () => {
    inspect.mockResolvedValue(slip)
    renderPanel()
    await chooseDiscard()
    fireEvent.click(discard())
    expect(box('Thùng của shop, đã hỏng').checked).toBe(true)
    save()
    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1))
    expect(inspect.mock.calls[0]?.[1]).toMatchObject({ box_state: 'own_damaged' })
    expect(inspect.mock.calls[0]?.[1]).not.toHaveProperty('packaging')
  })

  it('25/12/2026 — chọn còn tốt mà thiếu mã thùng thì nhắc tại chỗ', async () => {
    inspect.mockResolvedValue(slip)
    renderPanel()
    await chooseDiscard()
    fireEvent.click(box('Thùng của shop, còn tốt'))
    save()
    expect((await screen.findByRole('alert')).textContent).toContain('nhập mã thùng')
    expect(inspect).not.toHaveBeenCalled()
  })

  it('25/12/2026 — máy chủ báo RMA_BOX_STATE_MISMATCH: hiện ngay trong khối thùng', async () => {
    inspect.mockRejectedValueOnce(new ApiError(400, ['Phải khai thùng nhập lại kho.'], 'RMA_BOX_STATE_MISMATCH'))
    renderPanel()
    await chooseDiscard()
    fireEvent.click(box('Bao bì khác'))
    save()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Phải khai thùng nhập lại kho.')
    expect(alert.closest('section')?.textContent).toContain('Thùng / vật tư hoàn')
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
    fireEvent.click(screen.getByRole('radio', { name: 'Bao bì khác' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Lưu kết quả kiểm' }))
    expect(await screen.findByText('Đã lưu kết quả kiểm')).toBeTruthy()
    expect(screen.getByText(/cái loại bỏ/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đã rõ' }))
    await waitFor(() => expect(screen.queryByText('Đã lưu kết quả kiểm')).toBeNull())
  })
})
