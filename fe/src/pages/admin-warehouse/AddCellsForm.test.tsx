import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bin, categories, colors } from '../../components/warehouse/bin-picker/test-data'
import type { SpaceDraft } from '../../components/warehouse/bin-picker/space-link'
import { AddCellsForm } from './AddCellsForm'

afterEach(cleanup)
const bins = [1, 2, 3, 4, 6].map((no) => bin(`KA-D1-T02-T01-${no}`, { plan: 'AOTHUN' }))
const draft: SpaceDraft = { kind: 'cells', zoneId: 'z-KA', aisle: 'D1', side: 'T', bay: 2, tier: 1, room: 3, category: 'AOTHUN', size: 'M', color: 'VANG', sku: 'AOTHUN-065-VANG-M' }
function setup(more: Partial<Parameters<typeof AddCellsForm>[0]> = {}) {
  const onSubmit = vi.fn(() => Promise.resolve())
  render(<AddCellsForm vi zoneCode="KA" bins={bins} categories={categories.filter((item) => item.level === 2)} colors={colors} draft={draft} busy={false} onSubmit={onSubmit} {...more} />)
  return onSubmit
}

describe('thêm ô vào kệ có sẵn', () => {
  it('điền sẵn theo mã đang cần chỗ, mã ô mới nối sau ô lớn nhất, gửi đúng dữ liệu', () => {
    const onSubmit = setup()
    expect(screen.getByText('KA-D1-T02-T01-7 … KA-D1-T02-T01-9')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Thêm ô' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ aisle: 'D1', side: 'T', bay: 2, tier: 1, category_code: 'AOTHUN', capacity_per_cell: 20, cells: [{ size: 'M', color_code: 'VANG' }, {}, {}] })
  })
  it('sức chứa quá 30 thì báo tại ô và khóa nút', () => {
    setup()
    fireEvent.change(screen.getByLabelText(/Sức chứa mỗi ô/), { target: { value: '31' } })
    expect(screen.getByText('Từ 1 đến 30.')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Thêm ô' }).disabled).toBe(true)
  })
  it('khu chưa có kệ thì nói tạo kệ trước', () => {
    setup({ bins: [] })
    expect(screen.getByText(/Hãy tạo kệ mới trước/)).toBeTruthy()
  })
})
