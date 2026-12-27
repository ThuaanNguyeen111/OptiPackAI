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

  describe('AOFP-772 — đề xuất bước đặt món, duyệt từng phần, duyệt hàng loạt', () => {
    const proposal = {
      ...item,
      id: 'p1',
      topic: 'step_edit',
      comment: 'Sửa câu bước 1, 2; Đổi thứ tự đặt',
      productTypes: ['t_shirt', 'accessory'],
      stepEdits: [
        { step: 1, sku: 'KINH-001', before: { instruction: 'Đặt KINH-001.', tip: null }, after: { instruction: 'Bọc xốp hơi KINH-001 rồi đặt.', tip: null } },
        { step: 2, sku: 'AO-A', before: { instruction: 'Đặt AO-A.', tip: null }, after: { instruction: 'Gập đôi AO-A rồi đặt.', tip: null } },
      ],
      orderItemKeys: ['AO-A#1', 'KINH-001#1'],
      orderTypes: ['t_shirt', 'accessory'],
      supportCount: 3,
    }

    it('bỏ tick câu bước 1 rồi duyệt: chỉ gửi bước 2 và thứ tự; có số người +1', async () => {
      list.mockResolvedValue({ items: [proposal], unreviewed: 1 })
      render(<GuideFeedbackCard vi canDecide />)
      expect(await screen.findByDisplayValue('Bọc xốp hơi KINH-001 rồi đặt.')).toBeTruthy()
      expect(screen.getByText('3 người +1')).toBeTruthy()
      expect(screen.getByText(/Duyệt thì thành luật/)).toBeTruthy()
      fireEvent.click(screen.getByRole('checkbox', { name: 'Duyệt câu bước 1' }))
      fireEvent.click(screen.getByRole('button', { name: /Duyệt cho AI/ }))
      await waitFor(() => expect(review).toHaveBeenCalledWith('p1', 'approved', undefined, { approveSteps: [2], approveOrder: true }))
    })

    it('từ chối đề xuất phải ghi lý do; bỏ tick hết thì không duyệt được', async () => {
      list.mockResolvedValue({ items: [proposal], unreviewed: 1 })
      render(<GuideFeedbackCard vi canDecide />)
      await screen.findByDisplayValue('Bọc xốp hơi KINH-001 rồi đặt.')
      const rejectButton = screen.getByRole('button', { name: 'Từ chối' })
      expect((rejectButton as HTMLButtonElement).disabled).toBe(true)
      fireEvent.change(screen.getByLabelText(/Lý do từ chối/), { target: { value: 'Câu dài hơn bản cũ' } })
      fireEvent.click(rejectButton)
      await waitFor(() => expect(review).toHaveBeenCalledWith('p1', 'rejected', 'Câu dài hơn bản cũ'))

      for (const name of ['Duyệt câu bước 1', 'Duyệt câu bước 2', 'Duyệt thứ tự đặt mới']) fireEvent.click(screen.getByRole('checkbox', { name }))
      expect((screen.getByRole('button', { name: /Duyệt cho AI/ }) as HTMLButtonElement).disabled).toBe(true)
    })

    it('tick nhiều mục rồi duyệt một lần: mỗi mục được duyệt đúng kiểu của nó', async () => {
      list.mockResolvedValue({ items: [proposal, item], unreviewed: 2 })
      render(<GuideFeedbackCard vi canDecide />)
      await screen.findByDisplayValue('Bọc xốp hơi KINH-001 rồi đặt.')
      for (const box of screen.getAllByRole('checkbox', { name: /Chọn góp ý của/ })) fireEvent.click(box)
      expect(screen.getByText('Đã chọn 2 mục')).toBeTruthy()
      // Bỏ hàng loạt mà có đề xuất bước đặt món thì phải có lý do.
      expect((screen.getByRole('button', { name: 'Bỏ các mục đã chọn' }) as HTMLButtonElement).disabled).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Duyệt các mục đã chọn' }))
      await waitFor(() => expect(review).toHaveBeenCalledTimes(2))
      expect(review).toHaveBeenCalledWith('p1', 'approved', undefined, { approveSteps: [1, 2], approveOrder: true })
      expect(review).toHaveBeenCalledWith('f1', 'approved', undefined)
    })

    it('Admin sửa lại câu bước 2 trước khi duyệt: gửi kèm câu đã sửa, bước không sửa thì không gửi', async () => {
      list.mockResolvedValue({ items: [proposal], unreviewed: 1 })
      render(<GuideFeedbackCard vi canDecide />)
      fireEvent.change(await screen.findByLabelText('Câu duyệt cho bước 2 (sửa được)'), { target: { value: 'Gập đôi AO-A theo chiều dài rồi đặt.' } })
      fireEvent.click(screen.getByRole('button', { name: /Duyệt cho AI/ }))
      await waitFor(() =>
        expect(review).toHaveBeenCalledWith('p1', 'approved', undefined, {
          approveSteps: [1, 2],
          approveOrder: true,
          editedSteps: [{ step: 2, instruction: 'Gập đôi AO-A theo chiều dài rồi đặt.', tip: null }],
        }),
      )
    })

    it('đề xuất đã duyệt thứ tự: Admin tắt được luật thứ tự', async () => {
      list.mockResolvedValue({ items: [{ ...proposal, decision: 'approved', reviewedAt: '2026-12-27T04:00:00.000Z', approvedSteps: [2], orderApproved: true, ruleActive: true }], unreviewed: 0 })
      render(<GuideFeedbackCard vi canDecide />)
      fireEvent.click(await screen.findByRole('button', { name: 'Tắt luật thứ tự' }))
      await waitFor(() => expect(rule).toHaveBeenCalledWith('p1', false))
      expect((screen.getByRole('checkbox', { name: 'Duyệt câu bước 1' }) as HTMLInputElement).checked).toBe(false)
      expect((screen.getByRole('checkbox', { name: 'Duyệt câu bước 2' }) as HTMLInputElement).checked).toBe(true)
    })
  })
})
