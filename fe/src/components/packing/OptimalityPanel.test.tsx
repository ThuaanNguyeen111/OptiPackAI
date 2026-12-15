import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PackingPlan, PlanVerification } from '../../types/packing-plan'
import { OptimalityPanel } from './OptimalityPanel'

const verify = vi.fn()
vi.mock('../../api/packing-plan.api', () => ({
  getPlanVerification: (...args: unknown[]) => verify(...args) as unknown,
}))

const plan = (extra: Partial<PackingPlan> = {}): PackingPlan =>
  ({
    id: 'p1',
    orderGroupId: 'g1',
    version: 1,
    status: 'ready',
    failureReason: null,
    proof: 'optimal_global',
    cpSatPending: false,
    solver: { options: { prefer: 'fewest_parcels' } },
    orders: [
      {
        orderId: 'o1',
        overParcelLimit: false,
        proof: 'optimal_global',
        lowerBoundParcels: 1,
        explanation: ['CTN-001: không thể — thể tích hàng vượt lòng thùng (PACKAGING_STANDARD §4).'],
      },
    ],
    parcels: [],
    totals: { parcels: 1, packagingCostVnd: 0, estimatedWeightG: 0 },
    ...extra,
  }) as PackingPlan

const verification: PlanVerification = {
  prefer: 'fewest_parcels',
  parcels: [
    {
      parcelNo: 1,
      boxCode: 'CTN-005',
      itemCount: 2,
      uncheckedReason: null,
      violations: [],
      formula: {
        outerMm: { lengthMm: 310, widthMm: 230, heightMm: 120 },
        divisor: 5000,
        volumetricG: 1712,
        storedVolumetricG: 1712,
        weightG: 1240,
        weightSource: 'estimated',
        stepG: 500,
        billableG: 2000,
        matches: true,
        ruleSnapshot: true,
      },
    },
  ],
}

describe('OptimalityPanel — AOFP-575', () => {
  afterEach(cleanup)
  beforeEach(() => {
    verify.mockReset()
    verify.mockResolvedValue(verification)
  })

  it('nhãn theo proof', () => {
    const { rerender } = render(<OptimalityPanel plan={plan()} isAdmin={false} vi />)
    expect(screen.getByText('Đã chứng minh tối ưu')).toBeTruthy()
    rerender(<OptimalityPanel plan={plan({ proof: 'optimal_in_model' })} isAdmin={false} vi />)
    expect(screen.getByText('Tối ưu theo mô hình (CP-SAT)')).toBeTruthy()
    rerender(
      <OptimalityPanel
        plan={plan({ proof: 'heuristic', totals: { parcels: 3, packagingCostVnd: 0, estimatedWeightG: 0 }, orders: [{ overParcelLimit: false, proof: 'heuristic', lowerBoundParcels: 2 }] })}
        isAdmin={false}
        vi
      />,
    )
    expect(screen.getByText('Chưa chứng minh tối ưu')).toBeTruthy()
    expect(screen.getByText('Đang dùng 3 kiện, cận dưới 2 kiện.')).toBeTruthy()
  })

  it('chế độ khác Ít kiện nhất: ghi rõ không chạy chứng minh', () => {
    render(<OptimalityPanel plan={plan({ proof: 'heuristic', solver: { options: { prefer: 'fullest' } } })} isAdmin={false} vi />)
    expect(screen.getByText('Chế độ «Đầy thùng nhất» không chạy phần chứng minh tối ưu.')).toBeTruthy()
  })

  it('không phải Admin: không có khối bằng chứng, không gọi API', () => {
    render(<OptimalityPanel plan={plan()} isAdmin={false} vi />)
    expect(screen.queryByText('Bằng chứng (Admin)')).toBeNull()
    expect(verify).not.toHaveBeenCalled()
  })

  it('Admin mở khối: kiểm lại hợp lệ, công thức có số thật, chứng chỉ bỏ dẫn chiếu nội bộ', async () => {
    const { container } = render(<OptimalityPanel plan={plan()} isAdmin vi />)
    expect(verify).not.toHaveBeenCalled()
    const details = container.querySelector('details')
    if (!details) throw new Error('thiếu khối bằng chứng')
    details.open = true
    fireEvent(details, new Event('toggle'))
    await waitFor(() => expect(screen.getByText('1/1 kiện đạt')).toBeTruthy())
    expect(verify).toHaveBeenCalledWith('g1')
    expect(container.textContent).toContain('31 × 23 × 12 cm ÷ 5000 = 1,712 kg')
    expect(container.textContent).toContain('max(1,24; 1,712)')
    expect(container.textContent).toContain('= 2 kg')
    expect(screen.getByText('CTN-001: không thể — thể tích hàng vượt lòng thùng.')).toBeTruthy()
  })
})
