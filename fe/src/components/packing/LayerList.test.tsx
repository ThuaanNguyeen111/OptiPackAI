import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PackingPlanParcel } from '../../types/packing-plan'
import { openCarrierLabelUrl } from '../../api/shipping.api'
import { hasLayers } from '../../utils/packing-layout'
import { LayerList } from './LayerList'

const placement = (sku: string, step: number, layer: number) => ({
  itemKey: `${sku}#1`,
  sku,
  step,
  x: 0,
  y: 100,
  z: 0,
  dx: 100,
  dy: 100,
  dz: 50,
  orientation: 'LWH' as const,
  folded: false,
  layer,
})

const parcel = {
  parcelNo: 1,
  box: { code: 'M', name: 'M', kind: 'box' },
  materials: [],
  placements: [placement('TREN', 2, 2), placement('DUOI', 1, 1)],
} as unknown as PackingPlanParcel

describe('LayerList', () => {
  it('xếp theo lớp từ đáy lên và nhảy tới bước đặt món', () => {
    const onSelect = vi.fn()
    render(<LayerList parcel={parcel} profiles={[]} activeIndex={0} onSelect={onSelect} vi />)
    const headings = screen.getAllByRole('heading').map((h) => h.textContent)
    expect(headings).toEqual(['Lớp 1 · sát đáy', 'Lớp 2'])
    fireEvent.click(screen.getByRole('button', { name: /TREN/ }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect.mock.calls[0]?.[0]).toBeGreaterThan(0)
  })

  it('kiện không có số lớp thì không hiện danh sách', () => {
    expect(hasLayers({ ...parcel, placements: [] })).toBe(false)
  })
})

describe('openCarrierLabelUrl', () => {
  it('đổi nhãn data: sang blob URL, giữ nguyên link https', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const create = vi.fn(() => 'blob:label')
    URL.createObjectURL = create
    openCarrierLabelUrl(`data:text/html;charset=utf-8,${encodeURIComponent('<p>mã</p>')}`)
    expect(create).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenLastCalledWith('blob:label', '_blank', 'noopener')
    openCarrierLabelUrl('https://example.test/label.pdf')
    expect(open).toHaveBeenLastCalledWith('https://example.test/label.pdf', '_blank', 'noopener')
    open.mockRestore()
  })
})
