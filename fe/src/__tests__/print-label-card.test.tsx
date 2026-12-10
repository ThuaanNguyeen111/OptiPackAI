// Ô nhãn ở màn Đóng gói — AOFP-518: in tem mã nhóm đơn; Điều phối tạo vận đơn + in nhãn ở trang Vận chuyển.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GroupLabelReprint, PrintLabelCard } from '../components/packing/PrintLabelCard'
import { ApiError } from '../lib/api'

const open = vi.fn<(path: string) => Promise<void>>()
const byGroup = vi.fn()
vi.mock('../api/shipping.api', () => ({
  openShippingDocument: (path: string) => open(path),
  openCarrierLabelUrl: vi.fn(),
}))
vi.mock('../api/shipments.api', () => ({
  getShipmentByGroup: (id: string) => byGroup(id) as unknown,
  getCarrierLabel: vi.fn(),
}))

beforeEach(() => {
  byGroup.mockResolvedValue(null)
})

afterEach(() => {
  cleanup()
  open.mockReset()
  byGroup.mockReset()
})

describe('PrintLabelCard', () => {
  it('đã có vận đơn: hiện đã chuyển sang Vận chuyển với mã, hãng, số kiện; in lại nhãn của đúng nhóm', async () => {
    byGroup.mockResolvedValue({
      id: 's1',
      shipmentCode: 'SHP-9',
      carrierName: 'GHN',
      serviceName: 'Chuẩn',
      status: 'awaiting_pickup',
      carrierParcels: [{}, {}],
    })
    open.mockResolvedValue()
    render(<PrintLabelCard groupId="g9" vi />)
    expect(await screen.findByText('Đã chuyển sang Vận chuyển')).toBeTruthy()
    const line = screen.getByText(/SHP-9/).textContent ?? ''
    expect(line).toContain('GHN · Chuẩn')
    expect(line).toContain('2 kiện')
    fireEvent.click(screen.getByRole('button', { name: /In lại vận đơn/ }))
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('/documents/shipping-label/g9'))
  })

  it('in lại tem mã nhóm của đúng kiện', async () => {
    open.mockResolvedValue()
    render(<GroupLabelReprint groupId="g1" parcelNo={2} vi />)
    fireEvent.click(screen.getByRole('button', { name: 'In lại tem mã nhóm kiện 2' }))
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('/documents/group-label/g1?parcel=2'))
  })

  it('lỗi khi in thì báo lỗi dễ đọc', async () => {
    open.mockRejectedValue(new ApiError(404, ['Nhóm chưa có mã nhóm hoặc chưa có kiện nào để in tem.'], 'DOC_NO_PARCELS'))
    render(<GroupLabelReprint groupId="g1" parcelNo={1} vi />)
    fireEvent.click(screen.getByRole('button', { name: /In lại tem mã nhóm/ }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('chưa có kiện')
  })
})
