import { describe, expect, it } from 'vitest'
import { parcelSlipLines } from './parcel-order-display'

// AOFP-474 — mỗi đơn có hàng trong kiện là 1 tờ phiếu, ghi đúng sàn của đơn.
describe('parcelSlipLines', () => {
  const platformOf = (id: string): string => (id === 'o2' ? 'chophien' : 'aurelle')

  it('kiện gộp 2 sàn: 2 tờ, mỗi tờ đúng sàn và mã đơn', () => {
    const lines = parcelSlipLines(
      { parcelNo: 1, orderId: 'o1', orderIds: ['o1', 'o2'], platformOrderIds: ['A100', 'B200'] },
      platformOf,
    )
    expect(lines).toEqual(['AURELLE · Đơn A100', 'Chợ Phiên · Đơn B200'])
  })

  it('kiện 1 đơn, dữ liệu cũ không có orderIds: 1 tờ của đơn chủ', () => {
    expect(parcelSlipLines({ parcelNo: 1, orderId: 'o1', platformOrderId: 'A100' })).toEqual(['Đơn A100'])
  })
})
