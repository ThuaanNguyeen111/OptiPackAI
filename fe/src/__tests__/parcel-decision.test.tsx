import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { mapReturnRequest, type RedeliverInput, type ReturnRequest } from '@optipack/ops-core/returns'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useParcelDecision } from '../components/returns/use-parcel-decision'

afterEach(cleanup)

const trip = (no: number, code: string, payer: string | null, feeVnd = 0) => ({ no, at: '2026-12-29T09:00:00Z', code, reason: code, shipCode: `GHN${no}`, feeVnd, payer })

/** Hàng 200.000, phí giao lúc đặt 30.000, mỗi lần giao lại 30.000. */
const slip = (trips: ReturnType<typeof trip>[]) =>
  mapReturnRequest({
    id: 'r1', rmaCode: 'RMA-1', orderGroupId: 'g1', shipmentId: 's1', type: 'failed_delivery', status: 'waiting_decision', version: 3, items: [],
    parcel: {
      code: 'GHN1', parcelNo: 1, parcelCount: 1, receivedAt: '2026-12-30T02:00:00Z', waitingDays: 1, recipient: 'Mai', phone: '0901234567',
      street: '47/11 Nguyễn Văn Đậu', ward: 'Phường Gia Định', province: 'Thành phố Hồ Chí Minh',
      goodsVnd: 200_000, shipVnd: 30_000, redeliverFeeVnd: 30_000, trips, carrierCode: null, sharesPickup: false,
    },
  }) as ReturnRequest

function show(trips: ReturnType<typeof trip>[], canDecide = true) {
  const onRedeliver = vi.fn<(input: RedeliverInput) => void>()
  const onRestock = vi.fn()
  const data = slip(trips)
  function Screen() {
    const decision = useParcelDecision({ slip: data, canDecide, busy: false, vi: true, onRedeliver, onRestock })
    return <>{decision?.body}{decision?.footer}</>
  }
  render(<Screen />)
  return { onRedeliver, onRestock }
}
const pick = (name: RegExp) => fireEvent.click(screen.getByRole('radio', { name }))
const send = (amount: RegExp) => fireEvent.click(screen.getByRole('button', { name: amount }))

describe('Kiện giao thất bại đã về kho', () => {
  it('khách không nghe máy: cộng phí giao lại, phải xác nhận đã gọi khách mới gửi', () => {
    const { onRedeliver } = show([trip(1, 'customer_unreachable', null)])
    pick(/Giao lại nguyên kiện/)
    send(/Giao lại, thu 260\.000/)
    expect(onRedeliver).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('Gọi khách')
    fireEvent.click(screen.getByRole('checkbox', { name: /khách đồng ý trả 260\.000/ }))
    send(/Giao lại, thu 260\.000/)
    expect(onRedeliver).toHaveBeenCalledWith({ expected_version: 3, reason_code: 'customer_unreachable', customer_agreed: true, expected_total: 260_000 })
  })

  it('hãng không vào được khu vực: shop trả, khách trả như cũ và không cần xác nhận', () => {
    const { onRedeliver } = show([trip(1, 'area_inaccessible', null)])
    pick(/Giao lại nguyên kiện/)
    expect(screen.queryByRole('checkbox')).toBeNull()
    send(/Giao lại, thu 230\.000/)
    expect(onRedeliver).toHaveBeenCalledWith(expect.objectContaining({ reason_code: 'area_inaccessible', expected_total: 230_000 }))
  })

  it('giao hỏng hai lần do khách: cộng hai lượt phí', () => {
    show([trip(1, 'customer_unreachable', 'customer', 30_000), trip(2, 'customer_rescheduled', null)])
    pick(/Giao lại nguyên kiện/)
    expect(screen.getByRole('button', { name: /Giao lại, thu 290\.000/ })).toBeTruthy()
  })

  it('sai địa chỉ: chưa sửa địa chỉ thì không gửi, sửa rồi thì gửi địa chỉ mới', () => {
    const { onRedeliver } = show([trip(1, 'wrong_address', null)])
    pick(/Giao lại nguyên kiện/)
    fireEvent.click(screen.getByRole('checkbox'))
    send(/Giao lại, thu/)
    expect(onRedeliver).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Số nhà, đường'), { target: { value: '9 Phan Xích Long' } })
    send(/Giao lại, thu/)
    expect(onRedeliver).toHaveBeenCalledWith(expect.objectContaining({ to_location: expect.objectContaining({ street: '9 Phan Xích Long', ward_name: 'Phường Gia Định' }) }))
  })

  it('nhập lại kho: không hỏi tiền', () => {
    const { onRestock } = show([trip(1, 'customer_refused', null)])
    pick(/Nhập lại kho/)
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển kho kiểm hàng' }))
    expect(onRestock).toHaveBeenCalledOnce()
  })

  it('người không có quyền quyết định chỉ xem', () => {
    show([trip(1, 'customer_unreachable', null)], false)
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
