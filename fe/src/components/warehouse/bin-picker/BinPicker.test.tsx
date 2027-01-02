import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BinLocationRecord, WarehouseZoneRecord } from '../../../types/warehouse-admin'
import { SkuBinPicker, type SkuBinPickerProps } from './SkuBinPicker'
import { bin, categories, colors, row, zone, zones } from './test-data'

const requestRack = vi.fn<() => Promise<boolean>>()
vi.mock('../../../api/warehouse.api', async (original) => ({ ...(await original<object>()), requestRack: (...args: []) => requestRack(...args) }))
vi.mock('../../../api/catalog.api', async (original) => ({ ...(await original<object>()), listMasterSkus: () => Promise.resolve({ items: [], total: 0 }) }))
afterEach(() => { cleanup(); vi.restoreAllMocks(); requestRack.mockReset() })

const bins = [
  bin('KA-D1-T01-T01-1', { plan: 'AOTHUN' }), bin('KA-D1-T01-T01-2', { plan: 'AOTHUN/M/VANG' }),
  bin('KA-D1-P01-T01-1', { plan: 'AOTHUN' }), bin('KA-D1-P01-T01-2', { plan: 'SOMI' }),
  bin('KC-D1-T01-T01-1', { plan: 'DEP' }),
]
const assignments = [row('KA-D1-T01-T01-1', 'AOTHUN-065-VANG-S', 20), row('KA-D1-P01-T01-1', 'AOTHUN-070-DEN-M', 8, 'Áo thun cổ tim')]
function setup(more: Partial<SkuBinPickerProps> = {}) {
  const onChange = vi.fn()
  const view = render(<SkuBinPicker vi warehouseId="w" isAdmin item={{ sellerSku: 'AOTHUN-065-VANG-M', masterSku: 'AOTHUN-065-VANG-M', name: 'Áo thun cổ tròn' }} bins={bins} zones={zones} assignments={assignments} catalog={{ categories, colors }} mode="assign" value="" onChange={onChange} aria-label="Ô đích" {...more} />)
  const opener = screen.queryByRole('dialog') ? null : screen.getByRole('button', { name: /^Ô đích/ })
  if (opener) fireEvent.click(opener)
  return { onChange, dialog: screen.getByRole('dialog'), view }
}
const cell = (code: string) => screen.getByRole('button', { name: new RegExp(`, ${code},`) })
const confirm = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Xác nhận' })

describe('khung chọn ô kệ', () => {
  it('Xác nhận mới ghi lựa chọn, đóng khung thì bỏ', () => {
    const { onChange } = setup()
    expect(confirm().disabled).toBe(true)
    fireEvent.click(cell('KA-D1-T01-T01-2'))
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Ô đích' }))
    fireEvent.click(cell('KA-D1-T01-T01-2'))
    fireEvent.click(confirm())
    expect(onChange).toHaveBeenCalledExactlyOnceWith('KA-D1-T01-T01-2')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ô không hợp: nói rõ lý do, không xác nhận được, có nút tới ô hợp gần nhất', () => {
    setup()
    fireEvent.click(cell('KA-D1-P01-T01-2'))
    expect(screen.getByRole('alert').textContent).toBe('Ô này chỉ dành cho Áo sơ mi. Bạn đang gán Áo thun.')
    expect(confirm().disabled).toBe(true)
    fireEvent.click(cell('KA-D1-P01-T01-1'))
    expect(screen.getByRole('alert').textContent).toContain('Mỗi ô chỉ để một mã hàng')
    fireEvent.click(screen.getByRole('button', { name: 'Tới ô hợp gần nhất' }))
    expect(confirm().disabled).toBe(false)
  })

  it('chưa có mã hàng: chỉ xem được, không xác nhận và không bấm đúp để chọn', () => {
    const { onChange, dialog } = setup({ item: null, value: 'KA-D1-T01-T01-1' })
    fireEvent.doubleClick(cell('KA-D1-T01-T01-2'))
    fireEvent.click(cell('KA-D1-T01-T01-2'))
    expect(confirm().disabled).toBe(true)
    expect(cell('KA-D1-T01-T01-2').getAttribute('aria-pressed')).toBe('false')
    expect(dialog.textContent).toContain('Đóng khung, chọn mã hàng rồi mở lại để chọn ô.')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('chọn ô xong thì nhắc bước lưu; ô không dùng được thì chỉ báo lý do', () => {
    const nextStep = 'Đã chọn ô. Bấm Gán vào kệ để lưu.'
    const { view } = setup({ nextStep, value: 'KA-D1-T01-T01-2' })
    expect(screen.getByText(nextStep)).toBeTruthy()
    view.unmount()
    setup({ nextStep, value: 'KA-D1-P01-T01-2' })
    expect(screen.queryByText(nextStep)).toBeNull()
  })

  it('ô đã gán cho mã khác mà chưa có hàng: không tính là trống, không gợi ý, chọn thì cảnh báo', () => {
    const { dialog } = setup({ bins: [bin('KA-D1-T01-T01-1', { plan: 'AOTHUN' }), bin('KA-D1-T01-T01-2', { plan: 'AOTHUN' })], assignments: [row('KA-D1-T01-T01-1', 'AOTHUN-070-DEN-M', 0)] })
    expect(dialog.textContent).toContain('2 ô, 1 trống, 1 ô hợp')
    expect(cell('KA-D1-T01-T01-1').dataset.good).toBeUndefined()
    expect(cell('KA-D1-T01-T01-1').getAttribute('aria-label')).toContain('Đã gán, chưa có hàng')
    expect(screen.getByText('Đang xem, chưa chọn')).toBeTruthy()
    fireEvent.click(cell('KA-D1-T01-T01-1'))
    expect(dialog.textContent).toContain('Ô này đã gán cho AOTHUN-070-DEN-M, đang không có hàng. Nên chọn ô khác.')
    expect(screen.getByText('Ô đang chọn')).toBeTruthy()
    expect(confirm().disabled).toBe(false)
  })

  it('tìm theo tên không dấu thì tới đúng ô; không có thì nói rõ', async () => {
    setup()
    const box = screen.getByRole('combobox', { name: 'Tìm ô' })
    fireEvent.change(box, { target: { value: 'ao thun co tim' } })
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1))
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(cell('KA-D1-P01-T01-1').dataset.spot).toBe('true')
    fireEvent.change(box, { target: { value: 'khongco' } })
    expect(await screen.findByText(/Không tìm thấy/)).toBeTruthy()
  })

  it('tab khu hiện mã, tên, số ô; "Chỉ hiện ô trống" làm ẩn hàng đang có', () => {
    setup()
    const first = cell('KA-D1-T01-T01-1')
    expect(screen.getByRole('group', { name: 'Khu' }).textContent).toMatch(/KA.*Áo.*1 ô hợp.*KC.*Giày dép/)
    expect(within(first).getByText('20/20')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Chỉ hiện ô trống' }))
    expect(within(first).queryByText('20/20')).toBeNull()
  })

  it('bàn phím: mũi tên đổi ô, Enter ở ô đang chọn là xác nhận; bấm đúp chọn ngay', () => {
    const { onChange } = setup()
    cell('KA-D1-T01-T01-1').focus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(cell('KA-D1-T01-T01-2'))
    fireEvent.click(document.activeElement!)
    fireEvent.keyDown(cell('KA-D1-T01-T01-2'), { key: 'Enter' })
    expect(onChange).toHaveBeenCalledExactlyOnceWith('KA-D1-T01-T01-2')
    fireEvent.click(screen.getByRole('button', { name: 'Ô đích' }))
    fireEvent.doubleClick(cell('KA-D1-T01-T01-2'))
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('đổi số lượng sau khi chọn thì kiểm lại ngay dưới nút', () => {
    const props = { mode: 'move' as const, value: 'KA-D1-T01-T01-2' }
    const { view } = setup({ ...props, qty: 20 })
    view.unmount()
    setup({ ...props, qty: 27 })
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
    expect(screen.getByRole('alert').textContent).toBe('Ô nhận thêm tối đa 26 sản phẩm, đã tính phần vượt 30%. Bạn đang chuyển 27.')
  })

  it('kệ mã kiểu cũ và 26 khu vẫn chọn được', () => {
    const letters = Array.from({ length: 26 }, (_, i) => `K${String.fromCharCode(65 + i)}`)
    const old: BinLocationRecord[] = letters.map((code) => bin(`${code}-01-01`, { zoneId: `z-${code}` }))
    const list: WarehouseZoneRecord[] = letters.map((code) => zone(`z-${code}`, code, `Khu ${code}`))
    const { onChange } = setup({ bins: old, zones: list, assignments: [] })
    fireEvent.click(screen.getByRole('button', { name: /^KZ/ }))
    fireEvent.click(cell('KZ-01-01'))
    fireEvent.click(confirm())
    expect(onChange).toHaveBeenCalledWith('KZ-01-01')
  })

  it('đang tải, lỗi, chưa có kệ', () => {
    const retry = vi.fn()
    setup({ loading: true }).view.unmount()
    const bad = setup({ error: 'Mất mạng', onRetry: retry })
    expect(bad.dialog.textContent).toContain('Mất mạng')
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại' }))
    expect(retry).toHaveBeenCalledOnce()
    bad.view.unmount()
    expect(setup({ bins: [] }).dialog.textContent).toContain('Kho chưa có kệ')
  })
})

describe('hết ô hợp', () => {
  const full = { bins: [bin('KA-D1-T01-T01-1', { plan: 'AOTHUN' })], assignments: [assignments[0]!] }

  it('Admin ở Cấu hình kho: trả lời khuyên cho trang và đóng khung; ở màn khác: mở thẻ mới, giữ khung', () => {
    const onAddSpace = vi.fn()
    const here = setup({ ...full, onAddSpace })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm ô' }))
    expect(onAddSpace).toHaveBeenCalledWith(expect.objectContaining({ kind: 'cells', bay: 1, room: 7 }), expect.objectContaining({ masterSku: 'AOTHUN-065-VANG-M', size: 'M' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    here.view.unmount()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const onLeave = vi.fn()
    setup({ ...full, onLeave })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm ô' }))
    expect(open.mock.calls[0]?.[0]).toMatch(/^\/app\/admin\/warehouse\?.*add=cells.*zone=z-KA/)
    expect(onLeave).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('nhân viên kho: báo Admin, báo lại trong 30 phút thì nói đã báo, lỗi mạng thì cho báo lại', async () => {
    requestRack.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(false)
    setup({ ...full, isAdmin: false })
    expect(screen.queryByRole('button', { name: 'Thêm ô' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Báo Admin thêm kệ' }))
    expect(await screen.findByText(/Chưa gửi được/)).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Báo Admin thêm kệ' })); await Promise.resolve() })
    expect(await screen.findByText(/Đã báo trong 30 phút qua/)).toBeTruthy()
    expect(requestRack).toHaveBeenLastCalledWith('w', { zone_id: 'z-KA', category_code: 'AOTHUN' })
    expect(screen.queryByRole('button', { name: 'Báo Admin thêm kệ' })).toBeNull()
  })

  it('chưa có khu nhận loại đó: nhân viên không gửi được, được chỉ liên hệ Admin', () => {
    const { dialog } = setup({ bins: [bin('KC-D1-T01-T01-1', { plan: 'DEP' })], assignments: [], isAdmin: false })
    expect(screen.queryByRole('button', { name: 'Báo Admin thêm kệ' })).toBeNull()
    expect(dialog.textContent).toContain('Liên hệ Admin để tạo khu.')
  })
})
