import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChoiceExplanationCard } from './ChoiceExplanationCard'

const get = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  getChoiceExplanation: (...args: unknown[]) => get(...args) as unknown,
}))

const data = {
  model: null,
  fallbackReason: null,
  summary: 'Thùng CTN-007 được chọn vì đứng đầu ở tiêu chí số kiện.',
  points: [
    { title: 'Bộ giải đã thử những gì', body: 'Vét cạn 46 cách xếp.' },
    { title: 'Vì sao là CTN-007', body: 'Ít kiện nhất.' },
  ],
}

describe('ChoiceExplanationCard — AOFP-597', () => {
  afterEach(() => {
    cleanup()
    get.mockReset()
  })

  it('bản AI: tóm tắt, các ý theo thứ tự, ghi rõ AI chỉ diễn đạt lại', async () => {
    get.mockResolvedValue({ ...data, source: 'ai', model: 'groq/llama' })
    render(<ChoiceExplanationCard groupId="g1" planKey="p1:3" parcelNo={1} />)
    expect(await screen.findByText(data.summary)).toBeTruthy()
    expect(screen.getByText('Vì sao là CTN-007')).toBeTruthy()
    expect(screen.getByText(/AI diễn đạt lại từ số liệu bộ giải/)).toBeTruthy()
    expect(get).toHaveBeenCalledWith('g1', 1)
  })

  it('mục viết sẵn nhiều dòng → danh sách, nhãn đầu dòng in đậm; đoạn AI giữ nguyên đoạn văn', async () => {
    get.mockResolvedValue({
      ...data,
      source: 'ai',
      points: [
        { title: 'Bộ giải đã thử những gì', body: 'Vì sao 40 cách: 10 cách cho mỗi món.\nVì sao dừng: đã bằng cận dưới.\n- Thứ tự đặt: 3 × 2 × 1 = 6.' },
        { title: 'Vì sao là CTN-007', body: 'Ít kiện nhất: rẻ hơn.' },
      ],
    })
    render(<ChoiceExplanationCard groupId="g1" planKey="p1:3" parcelNo={1} />)
    const label = await screen.findByText('Vì sao 40 cách:')
    expect(label.tagName).toBe('SPAN')
    expect(label.closest('li')?.textContent).toBe('Vì sao 40 cách: 10 cách cho mỗi món.')
    expect(screen.getAllByRole('listitem', { name: '' }).some((li) => li.textContent?.startsWith('Vì sao dừng: đã bằng cận dưới.'))).toBe(true)
    // "- " = ý con: thu gọn dưới dòng trên, mở ra thì thụt vào, bỏ dấu gạch, nhãn vẫn in đậm.
    expect(screen.queryByText('Thứ tự đặt:')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết (1 ý)' }))
    const childLabel = screen.getByText('Thứ tự đặt:')
    expect(childLabel.closest('li')?.textContent).toBe('Thứ tự đặt: 3 × 2 × 1 = 6.')
    expect(childLabel.closest('li')?.className).toContain('ml-4')
    // Một dòng (thường là đoạn AI) không tách nhãn.
    expect(screen.getByText('Ít kiện nhất: rẻ hơn.').tagName).toBe('P')
  })

  it('bước có số → cột "Bước N"; dòng Kết quả tô nền', async () => {
    get.mockResolvedValue({
      ...data,
      source: 'template',
      points: [{ title: 'Từ 40 cách tới 1 phương án', body: 'Bước 1 · số kiện (tốt nhất 1 kiện): 40 → 38, bỏ 2 cách kém hơn.\nKết quả: CTN-007 là tốt nhất.' }],
    })
    render(<ChoiceExplanationCard groupId="g1" planKey="p1:3" parcelNo={1} />)
    expect(await screen.findByText('Bước 1')).toBeTruthy()
    expect(screen.getByText('số kiện (tốt nhất 1 kiện)').closest('li')?.textContent).toBe('Bước 1số kiện (tốt nhất 1 kiện) — 40 → 38, bỏ 2 cách kém hơn.')
    expect(screen.getByText('Kết quả:').closest('li')?.className).toContain('bg-primary-soft')
  })

  it('bản viết sẵn ghi đúng nguồn; lỗi tải thì có nút Thử lại', async () => {
    get.mockResolvedValueOnce({ ...data, source: 'template' })
    const { unmount } = render(<ChoiceExplanationCard groupId="g1" planKey="p1:3" parcelNo={1} />)
    expect(await screen.findByText('Viết tự động từ số liệu bộ giải.')).toBeTruthy()
    unmount()

    get.mockRejectedValueOnce(new Error('mạng lỗi')).mockResolvedValueOnce({ ...data, source: 'template' })
    render(<ChoiceExplanationCard groupId="g1" planKey="p1:3" parcelNo={2} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByText(data.summary)).toBeTruthy()
  })
})
