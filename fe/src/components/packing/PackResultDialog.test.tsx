import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPackResult } from '../../lib/pack-result'
import type { PackingPlan } from '../../types/packing-plan'
import { PackResultDialog } from './PackResultDialog'

afterEach(cleanup)

const group = { id: 'g1', platform: 'aurelle', groupCode: 'NG-261126-AAA' }
const row = (parcelNo: number, status: string) => ({
  parcelNo,
  status,
  box: { code: 'CTN-00' + String(parcelNo) },
  actualWeightKg: 1.5,
  sealPhotoUrls: [],
})

describe('PackResultDialog', () => {
  it('nêu từng kiện, chỉ ra kiện thiếu ảnh, bỏ kiện đã hủy; hai nút làm đúng việc', () => {
    const result = buildPackResult(group, { parcels: [row(1, 'sealed'), row(2, 'voided')] } as unknown as PackingPlan)
    const onClose = vi.fn()
    const onPackNext = vi.fn()
    render(<PackResultDialog result={result} vi onClose={onClose} onPackNext={onPackNext} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('AURELLE NG-261126-AAA: 1 kiện đã niêm phong')
    expect(dialog.textContent).toContain('Không có ảnh đóng gói')
    expect(dialog.textContent).not.toContain('CTN-002')
    fireEvent.click(screen.getByRole('button', { name: 'Tới phần in vận đơn' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Đóng gói đơn tiếp' }))
    expect(onPackNext).toHaveBeenCalledTimes(1)
  })
})
