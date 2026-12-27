import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PackingGuide, PackingPlanParcel } from '../../types/packing-plan'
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

  // AOFP-772 — hướng dẫn kèm quy trình mẫu: bước chung hiện nguyên câu đã lưu, đúng thứ tự đã sắp, nút in vẫn ở bước phiếu.
  it('hướng dẫn kèm quy trình mẫu: bước chung theo đúng câu và thứ tự đã lưu', () => {
    const guide: PackingGuide = {
      source: 'template',
      model: null,
      fallbackReason: null,
      summary: 'Dùng thùng M cho 1 món.',
      steps: [{ step: 1, instruction: 'Lấy món A (A#1), đặt sát đáy thùng.', tip: null }],
      procedure: [
        { code: 'custom_ab12cd', text: 'Dựng thùng, dán đáy chữ H.', tip: 'Dán 2 lớp nếu hàng nặng.' },
        { code: 'placements', text: '', tip: null },
        { code: 'slip', text: 'Đặt phiếu lên trên cùng.', tip: null },
        { code: 'count', text: 'Đếm đủ món rồi mới dán.', tip: null },
        { code: 'close', text: 'Gập nắp, dán băng keo chữ H.', tip: null },
        { code: 'label', text: 'Dán tem mã nhóm lên nắp.', tip: null },
      ],
    }
    render(<GuideSteps guide={guide} parcel={{ ...parcel, guide }} profiles={[]} vi busy={false} onPrintSlip={() => undefined} />)
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent ?? '')
    expect(rows).toHaveLength(7)
    expect(rows[1]).toContain('Bước của kho')
    expect(rows[1]).toContain('Dựng thùng, dán đáy chữ H.')
    expect(rows[1]).toContain('Lưu ý: Dán 2 lớp nếu hàng nặng.')
    expect(rows[2]).toContain('Lấy món A')
    expect(rows[3]).toContain('Đặt phiếu lên trên cùng.')
    expect(rows[3]).toContain('In phiếu đơn hàng')
    expect(rows[4]).toContain('Đếm đủ mónĐếm đủ món rồi mới dán.')
    expect(rows[5]).toContain('Gập nắp, dán băng keo chữ H.')
    expect(rows[6]).toContain('Dán tem mã nhómDán tem mã nhóm lên nắp.')
  })

  it('không có onPrintSlip (ngoài phiên đóng gói) thì không có nút', () => {
    render(<GuideSteps guide={null} parcel={parcel} profiles={[]} vi busy={false} />)
    expect(screen.queryByRole('button', { name: 'In phiếu đơn hàng' })).toBeNull()
  })
})
