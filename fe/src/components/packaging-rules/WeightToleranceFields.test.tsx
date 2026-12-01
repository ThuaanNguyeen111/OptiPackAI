import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { PackingPlanParcel } from '../../types/packing-plan'
import { AllowedWeightLine } from '../packing/ParcelWeightNote'
import { checkTolerance } from '../../lib/weight-tolerance'
import { WeightToleranceFields } from './WeightToleranceFields'

afterEach(cleanup)

const fields = (over: Partial<Parameters<typeof WeightToleranceFields>[0]> = {}) => (
  <WeightToleranceFields
    vi
    canEdit
    lockedNote={false}
    ratio={0.1}
    minKg="0,05"
    maxKg="0,3"
    onChange={() => {}}
    {...over}
  />
)

describe('sai số cân', () => {
  it('bảng xem trước áp cả mức ít nhất và nhiều nhất', () => {
    render(fields())
    expect(screen.getByRole('row', { name: '0,2 kg 0,15 – 0,25 kg' })).toBeTruthy()
    expect(screen.getByRole('row', { name: '10 kg 9,7 – 10,3 kg' })).toBeTruthy()
  })

  it('ít nhất lớn hơn nhiều nhất → báo lỗi, ẩn bảng xem trước', () => {
    expect(checkTolerance('0,5', '0,3', true).maxError).toBeTruthy()
    expect(checkTolerance('', '', true)).toEqual({ minG: null, maxG: null, minError: null, maxError: null })
    render(fields({ minKg: '0,5' }))
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('Phải lớn hơn hoặc bằng mức ít nhất.')).toBeTruthy()
  })

  it('không phải Admin → khoá cả 3 ô và nói rõ lý do', () => {
    render(fields({ canEdit: false, lockedNote: true }))
    expect(screen.getByText('Chỉ Admin được chỉnh sai số cân.')).toBeTruthy()
    for (const label of ['Theo tỷ lệ (%)', 'Được lệch ít nhất (kg)', 'Được lệch nhiều nhất (kg)']) {
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled).toBe(true)
    }
  })

  it('dòng ở ô cân đổi thành cảnh báo khi số nhập nằm ngoài khoảng BE trả', () => {
    const parcel = { allowedWeightG: { min: 3100, max: 3700 } } as PackingPlanParcel
    const { rerender } = render(<AllowedWeightLine parcel={parcel} value="3,7" vi />)
    expect(screen.getByRole('status').textContent).toBe('Cho qua: 3,1 – 3,7 kg')
    rerender(<AllowedWeightLine parcel={parcel} value="3,701" vi />)
    expect(screen.getByRole('status').textContent).toContain('kiện sẽ bị giữ')
  })
})
