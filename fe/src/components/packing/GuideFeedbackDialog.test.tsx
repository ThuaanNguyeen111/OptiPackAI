import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GuideFeedbackButton } from './GuideFeedbackDialog'
import { MyProposals } from './MyProposals'
import { StepProposalButton } from './StepProposalDialog'
import type { PackingPlanParcel } from '../../types/packing-plan'

const send = vi.fn()
const similar = vi.fn()
const support = vi.fn()
const propose = vi.fn()
const mine = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  sendGuideFeedback: (...args: unknown[]) => send(...args) as unknown,
  listSimilarFeedback: (...args: unknown[]) => similar(...args) as unknown,
  supportGuideFeedback: (...args: unknown[]) => support(...args) as unknown,
  sendStepProposal: (...args: unknown[]) => propose(...args) as unknown,
  listMyGuideFeedback: (...args: unknown[]) => mine(...args) as unknown,
}))
vi.mock('../ui/toast-context', () => ({ useToast: () => ({ toast: vi.fn() }) }))

afterEach(cleanup)
beforeEach(() => {
  for (const fn of [send, similar, support, propose, mine]) fn.mockReset()
  send.mockResolvedValue(undefined)
  propose.mockResolvedValue(undefined)
  similar.mockResolvedValue([])
})

/** Ô chọn dựng trên menu Radix: mở bằng phím Enter rồi bấm mục. */
async function pick(label: RegExp, option: string): Promise<void> {
  fireEvent.keyDown(screen.getByLabelText(label), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: option }))
}

describe('GuideFeedbackButton — góp ý câu chữ, +1 (AOFP-772)', () => {
  it('kiện chưa có hướng dẫn thì không có nút góp ý', () => {
    render(<GuideFeedbackButton groupId="g1" parcelNo={1} vi stepCount={0} />)
    expect(screen.queryByRole('button', { name: /Góp ý cho AI/ })).toBeNull()
  })

  it('không còn chủ đề về thùng, có lời nhắc Cấu hình lại; góp ý cả kiện gửi không kèm số bước', async () => {
    render(<GuideFeedbackButton groupId="g1" parcelNo={1} vi stepCount={3} />)
    fireEvent.click(screen.getByRole('button', { name: /Góp ý cho AI/ }))
    expect(screen.queryByRole('button', { name: 'Có thùng hợp hơn' })).toBeNull()
    expect(screen.getByText(/Muốn đổi thùng hay chuyển món thì bấm Cấu hình lại/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Thiếu bước' }))
    fireEvent.change(screen.getByLabelText(/Nội dung góp ý/), { target: { value: 'thiếu bước lót giấy' } })
    fireEvent.click(screen.getByRole('button', { name: /Gửi góp ý/ }))
    await waitFor(() => expect(send).toHaveBeenCalledWith('g1', 1, { topic: 'missing_step', comment: 'thiếu bước lót giấy', stepNo: null }))
    expect(similar).not.toHaveBeenCalled()
  })

  it('chọn một bước: hiện góp ý đã có cho đúng bước đó kèm số người; bấm +1 thì không phải viết lại', async () => {
    similar.mockResolvedValue([
      { id: 'f9', comment: 'Bước 2 nên nói gập đôi trước', supportCount: 4, supportedByMe: false, decision: null },
      { id: 'f8', comment: 'Câu quá dài', supportCount: 1, supportedByMe: true, decision: 'approved' },
    ])
    support.mockResolvedValue(5)
    render(<GuideFeedbackButton groupId="g1" parcelNo={1} vi stepCount={3} />)
    fireEvent.click(screen.getByRole('button', { name: /Góp ý cho AI/ }))
    await pick(/Góp ý cho bước nào/, 'Bước đặt món 2')
    expect(await screen.findByText('Bước 2 nên nói gập đôi trước')).toBeTruthy()
    expect(similar).toHaveBeenCalledWith('g1', 1, 2)
    expect(screen.getByText('4 người +1 · chờ duyệt')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Đã +1' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '+1 Tôi cũng thấy vậy' }))
    await waitFor(() => expect(support).toHaveBeenCalledWith('f9'))
    expect(await screen.findByText('5 người +1 · chờ duyệt')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Đã +1' })).toHaveLength(2)
    expect(send).not.toHaveBeenCalled()
  })
})

describe('StepProposalButton — đề xuất sửa bước đặt món (AOFP-772)', () => {
  // Hộp kính sát đáy; áo A nằm trên hộp kính; áo B sát đáy bên cạnh.
  const at = (itemKey: string, step: number, x: number, z: number) => ({ itemKey, sku: itemKey.split('#')[0], step, x, y: 0, z, dx: 100, dy: 100, dz: 50, orientation: 'LWH', folded: false })
  const parcel = {
    parcelNo: 2,
    box: { code: 'CTN-005', name: 'CTN-005', kind: 'box' },
    materials: [],
    placements: [at('KINH-001#1', 1, 0, 0), at('AO-A#1', 2, 0, 50), at('AO-B#1', 3, 100, 0)],
    guide: {
      source: 'ai',
      model: 'm',
      fallbackReason: null,
      summary: 'Dùng thùng CTN-005 cho 3 món.',
      steps: [
        { step: 1, instruction: 'Đặt KINH-001 sát đáy.', tip: null },
        { step: 2, instruction: 'Đặt AO-A lên trên KINH-001.', tip: null },
        { step: 3, instruction: 'Đặt AO-B bên cạnh.', tip: null },
      ],
    },
  } as unknown as PackingPlanParcel

  it('sửa câu làm mất mã SKU thì báo và không gửi được; giữ mã thì gửi đúng bước đã sửa kèm lý do', async () => {
    render(<StepProposalButton groupId="g1" parcel={parcel} vi />)
    fireEvent.click(screen.getByRole('button', { name: 'Đề xuất sửa bước' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Sửa' })[0] as HTMLElement)
    const box = screen.getByLabelText('Câu hướng dẫn')
    fireEvent.change(box, { target: { value: 'Bọc xốp hơi hộp kính rồi đặt sát đáy.' } })
    expect(screen.getByText(/Câu phải giữ nguyên mã KINH-001/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'An toàn hơn' }))
    expect((screen.getByRole('button', { name: 'Gửi đề xuất' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(box, { target: { value: 'Bọc xốp hơi KINH-001 rồi đặt sát đáy.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Gửi đề xuất' }))
    await waitFor(() =>
      expect(propose).toHaveBeenCalledWith('g1', 2, {
        steps: [{ step: 1, instruction: 'Bọc xốp hơi KINH-001 rồi đặt sát đáy.', tip: null }],
        order: null,
        reason: 'safer',
        note: '',
      }),
    )
  })

  it('"làm lại từ đầu": chạm món nằm trên trước món đỡ thì báo ngay ở bước sai; thứ tự hợp lệ thì gửi được', async () => {
    render(<StepProposalButton groupId="g1" parcel={parcel} vi />)
    fireEvent.click(screen.getByRole('button', { name: 'Đề xuất sửa bước' }))
    fireEvent.click(screen.getByRole('button', { name: 'Làm lại từ đầu' }))
    fireEvent.click(screen.getByRole('button', { name: 'Chọn AO-A · món 1' }))
    expect(screen.getByRole('alert').textContent).toBe('Bước 1: AO-A nằm trên KINH-001, phải đặt KINH-001 trước.')
    // Lượt chọn sai không được nhận: món vẫn chọn lại được.
    expect(screen.getByRole('button', { name: 'Chọn AO-A · món 1' })).toBeTruthy()

    for (const label of ['AO-B · món 1', 'KINH-001 · món 1', 'AO-A · món 1']) fireEvent.click(screen.getByRole('button', { name: `Chọn ${label}` }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'AO-B · món 1, đặt thứ 1' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Nhanh hơn' }))
    fireEvent.click(screen.getByRole('button', { name: 'Gửi đề xuất' }))
    await waitFor(() => expect(propose).toHaveBeenCalledWith('g1', 2, { steps: [], order: ['AO-B#1', 'KINH-001#1', 'AO-A#1'], reason: 'faster', note: '' }))
  })

  it('chưa đổi gì hoặc chưa chọn đủ món thì chưa gửi được; kiện chưa có hướng dẫn thì không có nút', () => {
    render(<StepProposalButton groupId="g1" parcel={parcel} vi />)
    fireEvent.click(screen.getByRole('button', { name: 'Đề xuất sửa bước' }))
    fireEvent.click(screen.getByRole('button', { name: 'Nhanh hơn' }))
    expect((screen.getByRole('button', { name: 'Gửi đề xuất' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Làm lại từ đầu' }))
    fireEvent.click(screen.getByRole('button', { name: 'Chọn AO-B · món 1' }))
    expect((screen.getByRole('button', { name: 'Gửi đề xuất' }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    render(<StepProposalButton groupId="g1" parcel={{ ...parcel, guide: null }} vi />)
    expect(screen.queryByRole('button', { name: 'Đề xuất sửa bước' })).toBeNull()
  })
})

describe('MyProposals — "Đề xuất của tôi" (AOFP-772)', () => {
  const base = { orderGroupId: 'g1', parcelNo: 2, createdAt: '2026-12-27T03:00:00.000Z', stepNo: null }

  it('hiện trạng thái từng đề xuất: chờ duyệt, phần được duyệt, bị từ chối kèm lý do', async () => {
    mine.mockResolvedValue([
      { ...base, id: 'a', topic: 'step_edit', comment: 'Sửa câu bước 1, 2; Đổi thứ tự đặt', decision: 'approved', approvedSteps: [2], orderApproved: true },
      { ...base, id: 'b', topic: 'step_edit', comment: 'Sửa câu bước 3', decision: 'rejected', decisionNote: 'Câu dài hơn bản cũ' },
      { ...base, id: 'c', topic: 'unclear', comment: 'bước này khó hiểu', decision: null, stepNo: 3 },
    ])
    render(<MyProposals vi />)
    expect(await screen.findByText('Được duyệt: câu bước 2; thứ tự đặt.')).toBeTruthy()
    expect(screen.getByText('Câu dài hơn bản cũ')).toBeTruthy()
    expect(screen.getByText('Bị từ chối')).toBeTruthy()
    expect(screen.getByText('Chờ duyệt')).toBeTruthy()
    expect(screen.getByText(/Kiện 2 · bước 3/)).toBeTruthy()
  })

  it('chưa gửi gì thì chỉ chỗ gửi', async () => {
    mine.mockResolvedValue([])
    render(<MyProposals vi />)
    expect(await screen.findByText(/Bạn chưa gửi góp ý hay đề xuất nào/)).toBeTruthy()
  })
})
