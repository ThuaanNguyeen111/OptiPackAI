import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listPickupShifts } from '../../api/shipments.api'
import { PickupShiftPicker } from './PickupShiftPicker'

vi.mock('../../api/shipments.api', () => ({ listPickupShifts: vi.fn() }))

const list = vi.mocked(listPickupShifts)
const shift = (id: number, title: string) => ({ id, title, from: '2026-12-23T01:00:00Z', to: '2026-12-23T05:00:00Z' })

describe('PickupShiftPicker (AOFP-771)', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it('mặc định chọn ca sớm nhất và hiện ngày giờ ca theo giờ Việt Nam', async () => {
    list.mockResolvedValue([shift(1, 'Ca sáng'), shift(2, 'Ca chiều')])
    const onChange = vi.fn()
    render(<PickupShiftPicker carrierCode="GHN" vi onChange={onChange} />)
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(shift(1, 'Ca sáng')))
    expect(screen.getByText('8h–12h · 23/12')).toBeTruthy()
    expect(list).toHaveBeenCalledWith('GHN')
  })

  it('hãng không có ca thì không hiện gì', async () => {
    list.mockResolvedValue([])
    const onChange = vi.fn()
    const { container } = render(<PickupShiftPicker carrierCode="AHAMOVE" vi onChange={onChange} />)
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(null))
    expect(container.textContent).toBe('')
  })

  it('tải lỗi: báo vẫn tạo được vận đơn và cho thử lại', async () => {
    list.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue([shift(1, 'Ca sáng')])
    const onChange = vi.fn()
    render(<PickupShiftPicker carrierCode="GHN" vi onChange={onChange} />)
    fireEvent.click(await screen.findByText('Thử lại'))
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(shift(1, 'Ca sáng')))
    expect(screen.queryByText('Thử lại')).toBeNull()
  })
})
