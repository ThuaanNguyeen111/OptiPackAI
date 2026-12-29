import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReconfigureProposal } from '../../api/packing-plan.api'
import { ReconfigureProposalsCard } from './ReconfigureProposalsCard'

const list = vi.fn()
const decide = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  listReconfigureProposals: (...args: unknown[]) => list(...args) as unknown,
  decideReconfigureProposal: (...args: unknown[]) => decide(...args) as unknown,
  getPackingSettings: () => Promise.resolve({ autoRuleMinCount: 5, autoRuleMinUsers: 2, autoRuleReverseToDisable: 3 }),
}))

const row = (id: string, extra: Partial<ReconfigureProposal> = {}): ReconfigureProposal => ({
  id, typeKey: 'accessory+t_shirt', productTypes: ['accessory', 't_shirt'], kind: 'box', from: 'CTN-005', to: 'CTN-006', count: 4, userCount: 2, reverseCount: 0, contested: false,
  status: 'pending', autoEnabled: false, enabledAt: null, lastSeenAt: '2026-12-27T03:00:00.000Z', lastReasonCode: 'BOX_TOO_TIGHT', lastGroupId: null, canBecomeRule: true, ...extra,
})

/** AOFP-772 — Admin chỉ còn ca cần quyết; cùng gốc xếp chung để thấy số đông chọn gì. */
describe('ReconfigureProposalsCard', () => {
  afterEach(cleanup)
  beforeEach(() => {
    list.mockReset()
    decide.mockReset()
    decide.mockResolvedValue(undefined)
  })

  it('cùng loại hàng + cùng thùng gốc nằm chung một nhóm; ca chưa thống nhất có nhãn; chuyển món chỉ là ví dụ', async () => {
    list.mockResolvedValue([
      row('a'),
      row('b', { to: 'CTN-007', count: 1, userCount: 1, contested: true, reverseCount: 2 }),
      row('c', { kind: 'move', from: '', to: 'moved', canBecomeRule: false, typeKey: 't_shirt', productTypes: ['t_shirt'] }),
    ])
    render(<ReconfigureProposalsCard vi />)
    expect(await screen.findByText('Đổi thùng CTN-005 → CTN-006')).toBeTruthy()
    expect(list).toHaveBeenCalledWith('pending')
    expect(screen.getAllByText(/đang dùng CTN-005/)).toHaveLength(1)
    // AOFP-847 — ca thành luật được ghi tiến độ so với ngưỡng đang cài; ca chỉ là ví dụ (chuyển món) ghi số đếm.
    expect(await screen.findByText('4/5 lần · 2/2 người')).toBeTruthy()
    expect(screen.getByText('1/5 lần · 1/2 người')).toBeTruthy()
    expect(screen.getByText('4 lần · 2 người')).toBeTruthy()
    expect(screen.getByText('Đủ 5 lần từ 2 người, không ai sửa ngược: tự thành luật')).toBeTruthy()
    expect(screen.getByText('Luật bị sửa ngược 3 lần từ 2 người: tự tắt, về Chờ quyết')).toBeTruthy()
    expect(screen.getByText('Chưa thống nhất · 2 lần sửa ngược')).toBeTruthy()
    expect(screen.getByText('Ví dụ, không thành luật')).toBeTruthy()
    // 2 đề xuất thùng có nút duyệt, đề xuất chuyển món chỉ có nút Bỏ.
    expect(screen.getAllByRole('button', { name: 'Duyệt thành luật' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Bỏ' })).toHaveLength(3)
  })

  it('duyệt một mục; tick nhiều mục rồi bỏ một lần', async () => {
    list.mockResolvedValue([row('a'), row('b', { to: 'CTN-007' })])
    render(<ReconfigureProposalsCard vi />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Duyệt thành luật' }))[0] as HTMLElement)
    await waitFor(() => expect(decide).toHaveBeenCalledWith('a', 'approve'))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    for (const box of await screen.findAllByRole('checkbox')) fireEvent.click(box)
    expect(screen.getByText('Đã chọn 2 mục')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ các mục đã chọn' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith('b', 'reject'))
    expect(decide).toHaveBeenCalledWith('a', 'reject')
  })

  it('tab Luật đang bật: phân biệt tự bật và Admin duyệt, tắt được luật', async () => {
    list.mockImplementation((view: string) =>
      Promise.resolve(view === 'rules' ? [row('r1', { status: 'active', autoEnabled: true, enabledAt: '2026-12-23T03:00:00.000Z' }), row('r2', { status: 'active', kind: 'order', from: 'accessory>t_shirt', to: 't_shirt>accessory' })] : []),
    )
    render(<ReconfigureProposalsCard vi />)
    await screen.findByText('Không có ca nào cần quyết')
    const tab = screen.getByRole('tab', { name: 'Luật đang bật' })
    fireEvent.mouseDown(tab)
    fireEvent.click(tab)
    expect(await screen.findByText(/Tự bật ·/)).toBeTruthy()
    expect(screen.getByText('Admin duyệt')).toBeTruthy()
    expect(screen.getByText(/Đặt theo thứ tự/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Tắt luật' })[0] as HTMLElement)
    await waitFor(() => expect(decide).toHaveBeenCalledWith('r1', 'disable'))
  })
})
