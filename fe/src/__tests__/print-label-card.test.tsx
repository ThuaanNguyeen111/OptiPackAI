// Ô "Nhãn vận đơn" ở màn Đóng gói — AOFP-518: đóng gói tự tạo vận đơn rồi in nhãn.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrintLabelCard } from '../components/packing/PrintLabelCard'
import { ApiError } from '../lib/api'

const open = vi.fn<(path: string) => Promise<void>>()
const quote = vi.fn()
const start = vi.fn()
vi.mock('../api/shipping.api', () => ({
  openShippingDocument: (path: string) => open(path),
  openCarrierLabelUrl: vi.fn(),
  quoteShippingGroup: (id: string) => quote(id) as unknown,
}))
vi.mock('../api/shipments.api', () => ({
  startShipment: (...args: unknown[]) => start(...args) as unknown,
  getShipmentByGroup: vi.fn(),
  getCarrierLabel: vi.fn(),
}))

const row = (carrierCode: string, serviceCode: string, totalCostVnd: number, unavailableReason: string | null = null) => ({
  carrierCode,
  carrierName: carrierCode,
  serviceCode,
  serviceName: serviceCode,
  etaMinDays: 1,
  etaMaxDays: 2,
  totalCostVnd,
  isSample: false,
  isLive: true,
  unavailableReason,
  assumptions: [],
})

afterEach(() => {
  cleanup()
  open.mockReset()
  quote.mockReset()
  start.mockReset()
})

describe('PrintLabelCard', () => {
  it('đã có vận đơn: bấm in thì mở nhãn của đúng nhóm', async () => {
    open.mockResolvedValue()
    render(<PrintLabelCard groupId="g1" vi ready />)
    fireEvent.click(screen.getByRole('button', { name: /In vận đơn/ }))
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('/documents/shipping-label/g1'))
    expect(quote).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('chưa có vận đơn: chọn sẵn hãng đề xuất, tạo vận đơn rồi in luôn', async () => {
    quote.mockResolvedValue({
      quotes: [row('AHAMOVE', 'X', 1), row('GHN', 'STD', 30000), row('GHN', 'FAST', 45000)],
      recommended: { carrierCode: 'GHN', serviceCode: 'FAST' },
    })
    start.mockResolvedValue({ shipmentCode: 'SHP-1', carrierBookingError: null })
    open.mockResolvedValue()
    const onShipped = vi.fn()
    render(<PrintLabelCard groupId="g1" vi ready={false} onShipped={onShipped} />)
    expect(await screen.findByText(/GHN · FAST/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Tạo vận đơn & in nhãn/ }))
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('/documents/shipping-label/g1'))
    expect(start).toHaveBeenCalledWith('g1', undefined, { carrierCode: 'GHN', serviceCode: 'FAST' })
    expect(onShipped).toHaveBeenCalled()
  })

  it('đơn Tiki: không báo giá, tạo vận đơn không chọn hãng', async () => {
    start.mockResolvedValue({ shipmentCode: 'SHP-2', carrierBookingError: null })
    open.mockResolvedValue()
    render(<PrintLabelCard groupId="g2" vi ready={false} marketplacePickup />)
    fireEvent.click(screen.getByRole('button', { name: /Tạo vận đơn & in nhãn/ }))
    await vi.waitFor(() => expect(open).toHaveBeenCalled())
    expect(quote).not.toHaveBeenCalled()
    expect(start).toHaveBeenCalledWith('g2', undefined, undefined)
  })

  it('hãng báo lỗi khi đặt: không in, nói Điều phối sẽ xử lý', async () => {
    quote.mockResolvedValue({ quotes: [row('GHN', 'STD', 30000)], recommended: null })
    start.mockResolvedValue({ shipmentCode: 'SHP-3', carrierBookingError: 'Sai địa chỉ' })
    render(<PrintLabelCard groupId="g3" vi ready={false} />)
    await screen.findByText(/GHN · STD/)
    fireEvent.click(screen.getByRole('button', { name: /Tạo vận đơn & in nhãn/ }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Sai địa chỉ')
    expect(alert.textContent).toContain('Điều phối')
    expect(open).not.toHaveBeenCalled()
  })

  it('in khi BE báo chưa có vận đơn thì nói rõ, không lộ đường dẫn API', async () => {
    open.mockRejectedValue(new ApiError(404, ['Nhóm chưa có vận đơn — POST /shipments/batch'], 'DOC_SHIPMENT_NOT_FOUND'))
    render(<PrintLabelCard groupId="g1" vi ready />)
    fireEvent.click(screen.getByRole('button', { name: /In vận đơn/ }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('chưa có vận đơn')
    expect(alert.textContent).not.toContain('POST')
  })
})
