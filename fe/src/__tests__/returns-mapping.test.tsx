import { describe, expect, it } from 'vitest'
import { mapReturnListExtras, mapReturnRequest } from '@optipack/ops-core/returns'

describe('phiếu trả hàng: trường mới của BE (AOFP-814)', () => {
  it('đọc mã đơn, tab, chi phí, dòng thời gian', () => {
    const slip = mapReturnRequest({
      id: 'r1', rmaCode: 'RMA-1', orderCodes: ['KA-1'], tab: 'done', boxState: 'own_damaged',
      inspection: [{ sellerSku: 'A', quantity: 1, result: 'restock', binCode: 'KA-01' }],
      timeline: [{ step: 'approved', at: null, by: 'x', byName: 'Mỹ Thuận' }],
      cost: {
        status: 'ready', outboundShipping: { amountVnd: 0, source: null },
        returnShipping: { amountVnd: 28000, source: 'manual', edits: [{ fromVnd: null, toVnd: 28000, source: 'manual', note: null, byName: 'Mỹ Thuận', at: '2026-12-25T00:00:00.000Z' }] },
        exchangeShipping: { amountVnd: null, source: null }, box: { state: 'own_damaged', costVnd: 6000, recoveredVnd: 0 },
        materials: { costVnd: 500, recoveredVnd: 0 }, exchangePackagingVnd: null, totalVnd: 34500, estimated: false,
      },
    })
    expect(slip).toMatchObject({ orderCodes: ['KA-1'], tab: 'done', boxState: 'own_damaged', cost: { totalVnd: 34500, returnShipping: { amountVnd: 28000, edits: [{ byName: 'Mỹ Thuận' }] } } })
    expect(slip?.timeline).toEqual([{ step: 'approved', at: null, byName: 'Mỹ Thuận' }])
    expect(slip?.inspection[0]?.binCode).toBe('KA-01')
  })

  it('chưa tính được thì là null, không thành 0; vai trò không xem tiền thì không có cost, totals', () => {
    expect(mapReturnRequest({ id: 'r', cost: { status: 'pending', totalVnd: null } })?.cost?.totalVnd).toBeNull()
    expect(mapReturnRequest({ id: 'r' })?.cost).toBeNull()
    expect(mapReturnListExtras({ counts: { all: 3, byTab: { need_action: 1, warehouse: 2, done: 0 }, byStatus: { requested: 1 } } })).toEqual({
      counts: { all: 3, byTab: { need_action: 1, warehouse: 2, done: 0 }, byStatus: { requested: 1 } }, totals: null,
    })
  })
})
