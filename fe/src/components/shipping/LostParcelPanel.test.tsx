import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { mapShipment, tabOfShipmentStatus, type Shipment } from '@optipack/ops-core/shipments'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LostParcelPanel } from './LostParcelPanel'

const loss = { id: 'SHP-1.2.o1', items: [{ sku: 'QUAN-M', quantity: 1 }], amountVnd: 200000, inStock: false, state: 'waiting', byCustomer: false }

function shipmentWith(parcel: Record<string, unknown>): Shipment {
  const shipment = mapShipment({ id: 's1', shipmentCode: 'SHP-1', orderGroupId: 'g1', status: 'out_for_delivery', carrierParcels: [{ parcelNo: 1 }, { parcelNo: 2, ...parcel }] })
  if (!shipment) throw new Error('không đọc được vận đơn')
  return shipment
}

function renderPanel(parcel: Record<string, unknown>, canAct = true) {
  const onConfirmLost = vi.fn().mockResolvedValue(true)
  const onAnswer = vi.fn().mockResolvedValue(true)
  const view = render(
    <LostParcelPanel shipment={shipmentWith(parcel)} vi busy={false} canAct={canAct} onConfirmLost={onConfirmLost} onAnswer={onAnswer} />,
  )
  return { ...view, onConfirmLost, onAnswer }
}

describe('LostParcelPanel (AOFP-788)', () => {
  afterEach(cleanup)

  it('không có kiện mất thì không hiện gì', () => {
    expect(renderPanel({}).container.textContent).toBe('')
  })

  it('phải ghi hãng trả lời thế nào mới xác nhận được', async () => {
    const { onConfirmLost } = renderPanel({ canConfirmLost: true, carrierStatusLabel: 'Thất lạc' })
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận mất kiện' }))
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Xác nhận mất kiện' })
    expect(submit.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  GHN báo không tìm thấy ' } })
    fireEvent.click(submit)
    await waitFor(() => expect(onConfirmLost).toHaveBeenCalledWith(2, 'GHN báo không tìm thấy'))
  })

  it('chờ khách: nêu món, tiền, hết hàng; ghi thay câu trả lời sau khi hỏi lại', async () => {
    const { onAnswer } = renderPanel({ lostConfirmedAt: '2026-12-23T01:00:00Z', losses: [loss] })
    expect(screen.getByText(/QUAN-M ×1 · 200/)).toBeTruthy()
    expect(screen.getByText(/không đủ hàng/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Khách muốn gửi lại' }))
    expect(onAnswer).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo đơn gửi lại' }))
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith('SHP-1.2.o1', 'resend'))
  })

  it('đã trả lời thì chỉ còn kết quả và mã đơn gửi lại', () => {
    renderPanel({ lostConfirmedAt: '2026-12-23T01:00:00Z', losses: [{ ...loss, state: 'resending', byCustomer: true, resendOrderCode: 'RES-SHP-1-2' }] })
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('RES-SHP-1-2')).toBeTruthy()
    expect(screen.getByText(/Khách tự chọn trên website/)).toBeTruthy()
  })

  it('người không phải Điều phối chỉ xem', () => {
    renderPanel({ lostConfirmedAt: '2026-12-23T01:00:00Z', losses: [loss] }, false)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('vận đơn mất hết hàng nằm chung tab với vận đơn huỷ', () => {
    expect(tabOfShipmentStatus('lost')).toBe('cancelled')
  })
})
