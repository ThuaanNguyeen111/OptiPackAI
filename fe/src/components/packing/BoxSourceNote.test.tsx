import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { PackingBoxSourceParcel } from '../../types/packing-plan'
import { BoxSourceNote } from './BoxSourceNote'

function info(patch: Partial<PackingBoxSourceParcel>): PackingBoxSourceParcel {
  return {
    parcelNo: 1,
    boxCode: 'BOX-M',
    state: 'to_consume',
    reusedAllowed: true,
    planned: null,
    forcedNewReason: null,
    outOfStock: false,
    used: null,
    ...patch,
  }
}

describe('BoxSourceNote', () => {
  it('không hiện gì khi chưa có dữ liệu hoặc kiện đã hủy', () => {
    const { container, rerender } = render(<BoxSourceNote info={undefined} vi />)
    expect(container.innerHTML).toBe('')
    rerender(<BoxSourceNote info={info({ state: 'inactive' })} vi />)
    expect(container.innerHTML).toBe('')
  })

  it('kiện sẽ lấy thùng tái sử dụng', () => {
    render(<BoxSourceNote info={info({ planned: 'reused' })} vi />)
    expect(screen.getByText('Sẽ lấy thùng tái sử dụng')).toBeTruthy()
  })

  it('lấy thùng mới kèm lý do khi hết thùng tái sử dụng / loại thùng không tái sử dụng', () => {
    const { rerender } = render(<BoxSourceNote info={info({ planned: 'new', forcedNewReason: 'NO_REUSED_STOCK' })} vi />)
    expect(screen.getByText('Sẽ lấy thùng mới — hết thùng tái sử dụng')).toBeTruthy()
    rerender(<BoxSourceNote info={info({ planned: 'new', forcedNewReason: 'NOT_REUSABLE' })} vi />)
    expect(screen.getByText('Sẽ lấy thùng mới — loại thùng này không tái sử dụng')).toBeTruthy()
  })

  it('hết thùng thì báo phải đổi trước khi niêm phong', () => {
    render(<BoxSourceNote info={info({ outOfStock: true, forcedNewReason: 'NO_REUSED_STOCK' })} vi />)
    expect(screen.getByText(/Hết thùng này trong kho/)).toBeTruthy()
  })

  it('kiện đã niêm phong ghi nguồn thùng thật', () => {
    render(<BoxSourceNote info={info({ state: 'consumed', used: 'reused' })} vi />)
    expect(screen.getByText('Đã dùng thùng tái sử dụng')).toBeTruthy()
  })
})
