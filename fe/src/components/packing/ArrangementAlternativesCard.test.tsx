import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AlternativesList, ArrangementAlternativesCard } from './ArrangementAlternativesCard'
import type { ArrangementAlternatives } from '../../types/packing-plan'

const get = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  getArrangementAlternatives: (...args: unknown[]) => get(...args) as unknown,
}))

const row = { violationCodes: [], fillRatio: null, tier: null }
const data: ArrangementAlternatives = {
  prefer: 'fullest',
  unavailableReason: null,
  rows: [
    { ...row, kind: 'stack_on_fragile', verdict: 'invalid', title: 'Đặt DAM lên trên KINH (hàng dễ vỡ)', reason: 'Sai luật: không được đặt lên hàng dễ vỡ.', violationCodes: ['STACK_LOAD_EXCEEDED'] },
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
    expect(screen.getByText(': không được đặt lên hàng dễ vỡ.')).toBeTruthy()
    expect(screen.getByText('Ngang bằng')).toBeTruthy()
    expect(screen.getByText(/độ lấp đầy 54% so với 62%/)).toBeTruthy()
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
