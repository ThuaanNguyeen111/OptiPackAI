import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GuideFeedbackCard } from './GuideFeedbackCard'

const list = vi.fn()
const review = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  listGuideFeedback: (...args: unknown[]) => list(...args) as unknown,
  markGuideFeedbackReviewed: (...args: unknown[]) => review(...args) as unknown,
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
}

describe('GuideFeedbackCard', () => {
  afterEach(cleanup)
  beforeEach(() => {
    list.mockReset()
    review.mockReset()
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

  it('đánh dấu đã xem rồi tải lại danh sách', async () => {
    render(<GuideFeedbackCard vi />)
    fireEvent.click(await screen.findByRole('button', { name: /Đánh dấu đã xem/ }))
    await waitFor(() => expect(review).toHaveBeenCalledWith('f1'))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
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
