import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ArrangementAlternativesCard, ExplainSections, StepChain } from './ArrangementAlternativesCard'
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
  checks: [{ code: 'OUT_OF_BOUNDS', label: 'Không món nào thò ra ngoài lòng thùng', pass: true }],
}

describe('ArrangementAlternativesCard — AOFP-699', () => {
  afterEach(() => {
    cleanup()
    get.mockReset()
  })

  it('3 câu hỏi, mỗi ý một chỗ: thùng khác ở "Vì sao thùng này?", cách xếp ở "Vì sao xếp thế này?"', () => {
    render(<ExplainSections data={data} />)
    expect(screen.getByRole('heading', { name: 'Vì sao thùng này?' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Vì sao xếp thế này?' })).toBeTruthy()
    const sub = screen.getByRole('button', { name: 'Thùng khác vừa hàng, nhưng kém hơn' })
    expect(sub.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Sai luật')).toBeTruthy()
    expect(screen.getAllByText('Kém hơn')).toHaveLength(2)
    // Dấu ✓ nằm cạnh cách đang chọn.
    expect(screen.getByText('Không món nào thò ra ngoài lòng thùng')).toBeTruthy()
    expect(screen.getByText('Sai ở bước 3')).toBeTruthy()
    expect(screen.getByText(/DAM đè lên B1, bên trái: không được đặt lên hàng dễ vỡ\./)).toBeTruthy()
    expect(screen.getByText('Ngang bằng')).toBeTruthy()
    expect(screen.getByText(/độ lấp đầy 54% so với 62%/)).toBeTruthy()
  })

  it('bấm tiêu đề mục con để ẩn rồi hiện lại', () => {
    render(<ExplainSections data={data} />)
    const sub = screen.getByRole('button', { name: 'Thùng khác vừa hàng, nhưng kém hơn' })
    fireEvent.click(sub)
    expect(sub.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Dùng Thùng CTN-014')).toBeNull()
    fireEvent.click(sub)
    expect(screen.getByText('Dùng Thùng CTN-014')).toBeTruthy()
  })

  it('chuỗi bước: cách đang chọn đi hết bước, cách sai tô đỏ đúng bước sai', () => {
    render(<StepChain row={data.rows[0]!} />)
    expect(screen.getByText(/Đặt đủ 3 bước, không bước nào sai luật/)).toBeTruthy()
    cleanup()
    render(<StepChain row={data.rows[1]!} />)
    const failed = screen.getAllByText((_, el) => el?.tagName === 'LI' && el.getAttribute('aria-current') === 'step')
    expect(failed).toHaveLength(1)
    expect(failed[0]?.textContent).toContain('B3DAM')
  })

  it('danh sách dài thu gọn: giữ đầu, quanh bước sai, cuối; bấm mở đủ', () => {
    const many = Array.from({ length: 15 }, (_, i) => at(`c${String(i + 1)}`, 'AO', i + 1))
    render(<StepChain row={{ ...data.rows[1]!, placements: many, failedStep: 9 }} />)
    expect(screen.getByText('B9')).toBeTruthy()
    expect(screen.queryByText('B5')).toBeNull()
    expect(screen.getAllByRole('button', { name: /bước nữa/ })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /5 bước nữa/ }))
    expect(screen.getByText('B5')).toBeTruthy()
  })

  it('bấm cả dòng để xem sơ đồ; chỉ cách có tọa độ mới bấm được', () => {
    render(<ExplainSections data={data} />)
    // Mở sẵn cách sai luật đầu tiên; chỉ 2 cách có tọa độ nên chỉ 2 dòng bấm được.
    // Nút dòng cách xếp có cả aria-pressed lẫn aria-expanded (tiêu đề mục con / nút tầng 3D chỉ có một).
    const rows = (expanded: boolean): HTMLElement[] =>
      screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === String(expanded) && b.getAttribute('aria-pressed') === String(expanded))
    expect(rows(true).map((b) => b.textContent)).toEqual([expect.stringContaining('Đặt DAM lên trên KINH')])
    expect(rows(false)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /Sơ đồ 3D và từng bước/ }))
    expect(rows(true)[0]?.textContent).toContain('Sơ đồ 3D và từng bước')
    expect(screen.getByRole('img', { name: /Sơ đồ khối CTN-005/ })).toBeTruthy()
    expect(screen.getByText(/Đặt đủ 3 bước/)).toBeTruthy()
  })

  it('kết luận trên cùng đếm đúng số cách', async () => {
    get.mockResolvedValue(data)
    render(<ArrangementAlternativesCard groupId="g1" planKey="p1:3" parcelNo={2} />)
    expect(await screen.findByText('Không cách nào vượt cách đang chọn')).toBeTruthy()
    expect(screen.getByText(/Đã so 3 cách: 1 sai luật, 1 kém hơn, 1 ngang bằng/)).toBeTruthy()
  })

  it('kiện không dựng được: hiện lý do', () => {
    render(<ExplainSections data={{ ...data, rows: [], unavailableReason: 'Kiện đóng tay: không có cách xếp 3D để so.' }} />)
    expect(screen.getByText('Kiện đóng tay: không có cách xếp 3D để so.')).toBeTruthy()
  })

  it('gọi API đúng kiện rồi hiện danh sách', async () => {
    get.mockResolvedValue(data)
    render(<ArrangementAlternativesCard groupId="g1" planKey="p1:3" parcelNo={2} />)
    expect(await screen.findByText('Lật đối xứng trái ↔ phải', { exact: false })).toBeTruthy()
    expect(get).toHaveBeenCalledWith('g1', 2)
  })
})
