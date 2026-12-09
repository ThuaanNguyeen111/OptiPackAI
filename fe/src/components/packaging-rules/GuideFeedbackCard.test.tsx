import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GuideFeedbackCard } from './GuideFeedbackCard'

const list = vi.fn()
const review = vi.fn()
const rule = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  listGuideFeedback: (...args: unknown[]) => list(...args) as unknown,
  decideGuideFeedback: (...args: unknown[]) => review(...args) as unknown,
  setGuideFeedbackRule: (...args: unknown[]) => rule(...args) as unknown,
}))

const item = {
  id: 'f1',
  orderGroupId: 'g1',
  parcelNo: 2,
  topic: 'wrong_step',
  comment: 'Bước 3 sai thứ tự',
  guideSource: 'ai',
  aiModel: 'm1',
  guideSummary: 'Tóm tắt hướng dẫn',
  stepCount: 1,
  boxCode: 'CTN-1',
  steps: [{ step: 1, instruction: 'Gấp áo', tip: null }],
  submittedByEmail: 'nv@x.vn',
  createdAt: '2026-12-09T03:00:00.000Z',
  reviewedAt: null,
  productTypes: ['t_shirt'],
  suggestedBoxCode: null,
  decision: null,
  aiNote: null,
  ruleActive: false,
}

describe('GuideFeedbackCard', () => {
  afterEach(cleanup)
  beforeEach(() => {
    list.mockReset()
    review.mockReset()
    rule.mockReset()
    rule.mockResolvedValue(undefined)
    list.mockResolvedValue({ items: [item], unreviewed: 1 })
    review.mockResolvedValue(undefined)
  })

  it('hiện góp ý và số chưa xem, mở được hướng dẫn bị góp ý', async () => {
    render(<GuideFeedbackCard vi />)
    expect(await screen.findByText('Bước 3 sai thứ tự')).toBeTruthy()
    expect(screen.getByText('1 chưa xem')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Xem hướng dẫn bị góp ý/ }))
    expect(screen.getByText('Gấp áo')).toBeTruthy()
  })

  it('AOFP-490: Admin sửa lưu ý rồi duyệt cho AI, tải lại danh sách', async () => {
    render(<GuideFeedbackCard vi canDecide />)
    const note = await screen.findByLabelText(/Lưu ý cho AI/)
    fireEvent.change(note, { target: { value: 'Nói rõ gập áo trước khi cho vào túi' } })
    fireEvent.click(screen.getByRole('button', { name: /Duyệt cho AI/ }))
    await waitFor(() => expect(review).toHaveBeenCalledWith('f1', 'approved', 'Nói rõ gập áo trước khi cho vào túi'))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  })

  it('AOFP-490: từ chối; không phải Admin thì không có nút duyệt', async () => {
    const { unmount } = render(<GuideFeedbackCard vi canDecide />)
    fireEvent.click(await screen.findByRole('button', { name: /Từ chối/ }))
    await waitFor(() => expect(review).toHaveBeenCalledWith('f1', 'rejected'))
    unmount()
    render(<GuideFeedbackCard vi />)
    expect(await screen.findByText('Chờ duyệt')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Duyệt cho AI/ })).toBeNull()
  })

  it('AOFP-490: góp ý chọn thùng hiện luật sẽ tạo; đã duyệt thì tắt được luật', async () => {
    const box = { ...item, topic: 'box_choice', productTypes: ['t_shirt', 'trousers'], suggestedBoxCode: 'CTN-002', boxCode: 'CTN-003' }
    list.mockResolvedValue({ items: [box], unreviewed: 1 })
    const { unmount } = render(<GuideFeedbackCard vi canDecide />)
    expect(await screen.findByText(/thử CTN-002 trước \(đang dùng CTN-003\)/)).toBeTruthy()
    expect(screen.queryByLabelText(/Lưu ý cho AI/)).toBeNull()
    unmount()
    list.mockResolvedValue({ items: [{ ...box, decision: 'approved', ruleActive: true, reviewedAt: '2026-12-09T04:00:00.000Z' }], unreviewed: 0 })
    render(<GuideFeedbackCard vi canDecide />)
    expect(await screen.findByText('AI đang dùng')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Tắt luật thùng/ }))
    await waitFor(() => expect(rule).toHaveBeenCalledWith('f1', false))
  })

  it('có từ 6 góp ý trở lên thì chia trang 5 góp ý một trang', async () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ ...item, id: `f${String(i)}`, comment: `Góp ý số ${String(i + 1)}` }))
    list.mockResolvedValue({ items: many, unreviewed: 7 })
    render(<GuideFeedbackCard vi />)
    expect(await screen.findByText('Góp ý số 1')).toBeTruthy()
    expect(screen.queryByText('Góp ý số 6')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Sau/ }))
    expect(await screen.findByText('Góp ý số 6')).toBeTruthy()
    expect(screen.queryByText('Góp ý số 1')).toBeNull()
  })

  it('đúng 5 góp ý thì không hiện phân trang', async () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ ...item, id: `g${String(i)}`, comment: `Mục ${String(i + 1)}` }))
    list.mockResolvedValue({ items: five, unreviewed: 5 })
    render(<GuideFeedbackCard vi />)
    expect(await screen.findByText('Mục 5')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Sau/ })).toBeNull()
  })
})
