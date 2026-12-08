// Nút "In vận đơn" ở màn Đóng gói.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrintLabelCard } from '../components/packing/PrintLabelCard'
import { ApiError } from '../lib/api'

const open = vi.fn<(path: string) => Promise<void>>()
vi.mock('../api/shipping.api', () => ({ openShippingDocument: (path: string) => open(path) }))

afterEach(() => {
  cleanup()
  open.mockReset()
})

describe('PrintLabelCard', () => {
  it('bấm in thì mở nhãn của đúng nhóm', async () => {
    open.mockResolvedValue()
    render(<PrintLabelCard groupId="g1" vi ready />)
    fireEvent.click(screen.getByRole('button', { name: /In vận đơn/ }))
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('/documents/shipping-label/g1'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('khóa nút in khi nhóm chờ điều phối tạo vận đơn', () => {
    render(<PrintLabelCard groupId="g1" vi ready={false} />)
    fireEvent.click(screen.getByRole('button', { name: /In vận đơn/ }))
    expect(screen.getByText('Chờ điều phối tạo vận đơn để in nhãn.')).toBeTruthy()
    expect(open).not.toHaveBeenCalled()
  })

  it('chưa có vận đơn thì nói rõ phải chờ điều phối', async () => {
    open.mockRejectedValue(new ApiError(404, ['Nhóm chưa có vận đơn — POST /shipments/batch'], 'DOC_SHIPMENT_NOT_FOUND'))
    render(<PrintLabelCard groupId="g1" vi ready />)
    fireEvent.click(screen.getByRole('button', { name: /In vận đơn/ }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Chờ điều phối tạo vận đơn')
    expect(alert.textContent).not.toContain('POST')
  })
})
