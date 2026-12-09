import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoxComparisonRow } from '../../types/packing-plan'
import { GuideFeedbackButton } from './GuideFeedbackDialog'

const send = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  sendGuideFeedback: (...args: unknown[]) => send(...args) as unknown,
}))
vi.mock('../ui/toast-context', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const row = (boxCode: string, extra: Partial<BoxComparisonRow> = {}): BoxComparisonRow => ({
  boxCode,
  boxName: `Thùng ${boxCode}`,
  kind: 'box',
  isChosen: false,
  eligible: true,
  rank: 2,
  score: 7,
  criteria: null,
  billableWeightG: null,
  packagingCostVnd: null,
  fillRatio: null,
  folds: null,
  estimatedWeightG: null,
  available: null,
  verdict: '',
  ...extra,
})

describe('GuideFeedbackButton — AOFP-490 góp ý chọn thùng', () => {
  afterEach(cleanup)
  beforeEach(() => {
    send.mockReset()
    send.mockResolvedValue(undefined)
  })

  it('kiện chưa có hướng dẫn: chỉ có "Có thùng hợp hơn", chỉ liệt kê thùng xếp vừa khác thùng đang dùng, gửi kèm mã thùng', async () => {
    const rows = [row('CTN-003', { isChosen: true, rank: 1 }), row('CTN-002'), row('CTN-001', { eligible: false, rank: null }), row('MAILER-1', { kind: 'mailer' })]
    render(<GuideFeedbackButton groupId="g1" parcelNo={1} vi hasGuide={false} boxRows={rows} />)
    fireEvent.click(screen.getByRole('button', { name: /Góp ý cho AI/ }))
    expect(screen.getByRole('button', { name: 'Có thùng hợp hơn' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Khó hiểu' })).toBeNull()
    fireEvent.change(screen.getByLabelText(/Nội dung góp ý/), { target: { value: 'áo + quần gập tư vừa CTN-002' } })
    const submit = screen.getByRole('button', { name: /Gửi góp ý/ })
    expect((submit as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(screen.getByRole('button', { name: /Thùng bạn thấy hợp hơn/ }), { key: 'Enter' })
    const options = await screen.findAllByRole('menuitemradio')
    expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining('CTN-002 · Thùng CTN-002')])
    fireEvent.click(options[0] as HTMLElement)
    fireEvent.click(submit)
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('g1', 1, { topic: 'box_choice', comment: 'áo + quần gập tư vừa CTN-002', suggestedBoxCode: 'CTN-002' }),
    )
  })
})
