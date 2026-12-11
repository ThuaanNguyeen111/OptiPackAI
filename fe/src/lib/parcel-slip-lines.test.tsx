import { describe, expect, it } from 'vitest'
import { parcelSlipLines } from './parcel-order-display'

// AOFP-474 — mỗi đơn có hàng trong kiện là 1 tờ phiếu, ghi đúng sàn của đơn.
describe('parcelSlipLines', () => {
  const platformOf = (id: string): string => (id === 'o2' ? 'chophien' : 'aurelle')

  it('kiện gộp 2 sàn: 2 tờ, đúng sàn, không in mã đơn sàn', () => {
    const lines = parcelSlipLines(
      { parcelNo: 1, orderId: 'o1', orderIds: ['o1', 'o2'], platformOrderIds: ['720000052', 'B200'] },
      platformOf,
    )
    expect(lines).toEqual(['AURELLE · Đơn 1', 'Chợ Phiên · Đơn 2'])
  })

  it('kiện 1 đơn, dữ liệu cũ không có orderIds: 1 tờ của đơn chủ', () => {
    expect(parcelSlipLines({ parcelNo: 1, orderId: 'o1', platformOrderId: '720000052' })).toEqual(['Phiếu đơn hàng'])
  })
})
