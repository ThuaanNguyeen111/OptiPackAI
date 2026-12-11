import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PackingPlanParcel } from '../../types/packing-plan'
import { GuideSteps } from './GuideSteps'

const parcel = {
  parcelNo: 1,
  box: { code: 'M', name: 'M', kind: 'box' },
  materials: [],
  placements: [
    { itemKey: 'A#1', sku: 'A', step: 1, x: 0, y: 0, z: 0, dx: 100, dy: 100, dz: 50, orientation: 'LWH', folded: false },
  ],
} as unknown as PackingPlanParcel

afterEach(cleanup)

describe('GuideSteps — in phiếu ở bước đặt phiếu', () => {
  it('có onPrintSlip thì bước phiếu hiện nút in, bấm gọi in', () => {
    const onPrint = vi.fn()
    render(<GuideSteps guide={null} parcel={parcel} profiles={[]} vi busy={false} onSelect={() => undefined} onPrintSlip={onPrint} />)
    fireEvent.click(screen.getByRole('button', { name: 'In phiếu đơn hàng' }))
    expect(onPrint).toHaveBeenCalledTimes(1)
  })

  it('không có onPrintSlip (ngoài phiên đóng gói) thì không có nút', () => {
    render(<GuideSteps guide={null} parcel={parcel} profiles={[]} vi busy={false} />)
    expect(screen.queryByRole('button', { name: 'In phiếu đơn hàng' })).toBeNull()
  })
})
