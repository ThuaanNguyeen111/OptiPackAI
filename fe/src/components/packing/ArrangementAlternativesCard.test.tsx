import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AlternativesList, ArrangementAlternativesCard } from './ArrangementAlternativesCard'
import type { ArrangementAlternatives } from '../../types/packing-plan'

const get = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  getArrangementAlternatives: (...args: unknown[]) => get(...args) as unknown,
}))

const box = { code: 'CTN-005', name: 'Thùng 5', kind: 'box' as const, outerMm: { lengthMm: 356, widthMm: 206, heightMm: 96 }, innerMm: { lengthMm: 350, widthMm: 200, heightMm: 90 }, cutFromInnerHeightMm: 150 }
const at = (itemKey: string, sku: string, step: number) => ({ itemKey, sku, step, x: 0, y: 0, z: 0, dx: 10, dy: 10, dz: 10, orientation: 'LWH' as const, folded: false, foldCount: 0 })
const layout = [at('k1', 'KINH', 1), { ...at('k2', 'KINH', 2), x: 300 }, { ...at('d', 'DAM', 3), z: 10 }]
const row = { violationCodes: [], fillRatio: null, tier: null, box: null, placements: [], failedStep: null, failedItemKeys: [] }
const data: ArrangementAlternatives = {
  prefer: 'fullest',
  proof: 'optimal_in_model',
  unavailableReason: null,
  rows: [
    { ...row, kind: 'chosen', verdict: 'chosen', title: 'Cách đang chọn', reason: 'Đúng luật ở mọi bước.', fillRatio: 0.62, box, placements: layout },
    { ...row, kind: 'stack_on_fragile', verdict: 'invalid', title: 'Đặt DAM lên trên KINH (hàng dễ vỡ)', reason: 'Sai luật: không được đặt lên hàng dễ vỡ.', violationCodes: ['STACK_LOAD_EXCEEDED'], box, placements: layout, failedStep: 3, failedItemKeys: ['d', 'k1'] },
    { ...row, kind: 'rotate', verdict: 'worse', title: 'Xoay KINH thành 17 × 7 × 8 cm', reason: 'Hợp lệ nhưng kém hơn: độ lấp đầy 54% so với 62%.', tier: 'fill', fillRatio: 0.54 },
    { ...row, kind: 'other_box', verdict: 'worse', title: 'Dùng Thùng CTN-014', reason: 'Đúng luật nhưng kém hơn: độ lấp đầy 57% so với 62%.', fillRatio: 0.57 },
    { ...row, kind: 'mirror', verdict: 'tie', title: 'Lật đối xứng trái ↔ phải', reason: 'Hợp lệ và ngang bằng cách đang chọn ở mọi bậc.', fillRatio: 0.62 },
  ],
}

describe('ArrangementAlternativesCard — AOFP-699', () => {
  afterEach(() => {
    cleanup()
    get.mockReset()
  })

  it('hiện đúng 3 kiểu kết luận: sai luật, kém hơn, ngang bằng', () => {
    render(<AlternativesList data={data} />)
    expect(screen.getByText('Sai luật')).toBeTruthy()
    expect(screen.getAllByText('Kém hơn')).toHaveLength(2)
    expect(screen.getByText('Đổi sang thùng khác (đúng luật nhưng kém hơn)')).toBeTruthy()
    expect(screen.getByText('Sai ở bước 3')).toBeTruthy()
    expect(screen.getByText(/DAM đè lên B1, bên trái: không được đặt lên hàng dễ vỡ\./)).toBeTruthy()
    expect(screen.getByText('Ngang bằng')).toBeTruthy()
    expect(screen.getByText(/độ lấp đầy 54% so với 62%/)).toBeTruthy()
  })

  it('chuỗi bước: cách đang chọn đi hết bước, cách sai tô đỏ đúng bước sai', () => {
    render(<AlternativesList data={data} select={{ selected: null, onSelect: () => undefined }} />)
    expect(screen.getByText(/Cách đang chọn — Tốt nhất theo mô hình/)).toBeTruthy()
    expect(screen.getAllByText(/Đặt đủ 3 bước, không bước nào sai luật/)).toHaveLength(1)
    const failed = screen.getAllByText((_, el) => el?.tagName === 'LI' && el.getAttribute('aria-current') === 'step')
    expect(failed).toHaveLength(1)
    expect(failed[0]?.textContent).toContain('B3DAM')
    // Chỉ cách có tọa độ mới có nút Xem 3D.
    expect(screen.getAllByRole('button', { name: 'Xem 3D' })).toHaveLength(2)
  })

  it('danh sách dài thu gọn: giữ đầu, quanh bước sai, cuối; bấm mở đủ', () => {
    const many = Array.from({ length: 15 }, (_, i) => at(`c${String(i + 1)}`, 'AO', i + 1))
    render(<AlternativesList data={{ ...data, rows: [{ ...data.rows[1]!, placements: many, failedStep: 9 }] }} />)
    expect(screen.getByText('B9')).toBeTruthy()
    expect(screen.queryByText('B5')).toBeNull()
    expect(screen.getAllByRole('button', { name: /bước nữa/ })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /5 bước nữa/ }))
    expect(screen.getByText('B5')).toBeTruthy()
  })

  it('hình phối cảnh theo tầng: mở sẵn tầng có bước sai, bấm đổi tầng', () => {
    render(<AlternativesList data={{ ...data, rows: [data.rows[1]!] }} />)
    expect(screen.getByRole('img', { name: /tầng 2\/2/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tầng dưới' }))
    expect(screen.getByRole('img', { name: /tầng 1\/2/ })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Tầng dưới' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('bấm Xem 3D gọi đúng cách xếp', () => {
    const onSelect = vi.fn()
    render(<AlternativesList data={data} select={{ selected: data.rows[0]!, onSelect }} />)
    // Cách đang xem trên khung 3D hiện "Đang xem", các cách khác "Xem 3D".
    expect(screen.getByRole('button', { name: 'Đang xem' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Xem 3D' }))
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ kind: 'stack_on_fragile' }))
  })

  it('kiện không dựng được: hiện lý do', () => {
    render(<AlternativesList data={{ ...data, rows: [], unavailableReason: 'Kiện đóng tay: không có cách xếp 3D để so.' }} />)
    expect(screen.getByText('Kiện đóng tay: không có cách xếp 3D để so.')).toBeTruthy()
  })

  it('gọi API đúng kiện rồi hiện danh sách', async () => {
    get.mockResolvedValue(data)
    render(<ArrangementAlternativesCard groupId="g1" planKey="p1:3" parcelNo={2} />)
    expect(await screen.findByText('Lật đối xứng trái ↔ phải', { exact: false })).toBeTruthy()
    expect(get).toHaveBeenCalledWith('g1', 2)
  })
})
