import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ParcelCostNote } from '../components/packing/ParcelCostNote'
import { parcelCost } from '../lib/parcel-cost'
import type { BoxComparisonRow, PackingPlanParcel } from '../types/packing-plan'

afterEach(cleanup)

const row = (boxCode: string, packagingCostVnd: number | null, extra: Partial<BoxComparisonRow> = {}): BoxComparisonRow =>
  ({ boxCode, boxName: boxCode, kind: 'box', isChosen: false, eligible: true, parcels: 1, rank: 2, score: 5, criteria: null, billableWeightG: 1000, packagingCostVnd, fillRatio: 0.6, folds: 0, estimatedWeightG: 900, available: 5, verdict: '', ...extra }) as BoxComparisonRow

const parcel = (rows: BoxComparisonRow[] | null, extra: Partial<PackingPlanParcel> = {}): PackingPlanParcel =>
  ({
    parcelNo: 1,
    box: { code: 'CTN-127', name: 'CTN-127', outerMm: { lengthMm: 1, widthMm: 1, heightMm: 1 }, priceVnd: 2900 },
    estimatedWeightG: 900, actualWeightKg: null, volumetricWeightG: 800, billableWeightG: 1000, shippingCostVnd: null, status: 'planned',
    materials: [
      { name: 'Xốp hơi bọc hàng', code: 'BUBBLE-WRAP', quantity: 2, costVnd: 1400 },
      { name: 'Tem cảnh báo hàng dễ vỡ', code: 'FRAGILE-TAPE', quantity: 1, costVnd: 150 },
    ],
    boxComparison: rows ? { prefer: 'fullest', weights: { billable: 1, packaging: 1, fill: 1, handling: 1 }, rows, scoresConsistent: true, summary: '', generatedAt: '' } : null,
    ...extra,
  }) as PackingPlanParcel

describe('tiền bao bì của một kiện + đã tối ưu chưa (AOFP-881)', () => {
  it('cộng thùng và từng vật tư; so với các thùng xếp vừa cả kiện trong một thùng', () => {
    const cost = parcelCost(
      parcel([
        row('CTN-127', 4450, { isChosen: true, rank: 1 }),
        row('CTN-073', 4150, { rankReason: 'Xếp sau CTN-127: độ đầy 59% so với 80%.' }),
        row('CTN-032', 4300),
        row('CTN-200', 9000),
        // Không tính: phải tách 2 kiện, không dùng được, không có giá.
        row('CTN-026', 3000, { parcels: 2 }),
        row('CTN-025', 2000, { eligible: false }),
        row('CTN-999', null),
      ]),
    )
    expect(cost?.lines).toEqual([
      { label: 'CTN-127', costVnd: 2900 },
      { label: 'Xốp hơi bọc hàng ×2', costVnd: 1400 },
      { label: 'Tem cảnh báo hàng dễ vỡ', costVnd: 150 },
    ])
    expect(cost?.totalVnd).toBe(4450)
    expect(cost?.compare).toEqual({
      fitting: 4,
      cheaper: [
        { code: 'CTN-073', savesVnd: 300, reason: 'Xếp sau CTN-127: độ đầy 59% so với 80%.' },
        { code: 'CTN-032', savesVnd: 150, reason: null },
      ],
    })
  })

  it('màn hình: có thùng rẻ hơn thì nêu thùng rẻ nhất và lý do không chọn; không có thì nói là thấp nhất', () => {
    const { rerender } = render(<ParcelCostNote vi parcel={parcel([row('CTN-127', 4450, { isChosen: true }), row('CTN-073', 4150, { rankReason: 'Xếp sau CTN-127: độ đầy 59% so với 80%.' })])} />)
    expect(screen.getByText('4.450 đ')).toBeTruthy()
    expect(screen.getByText(/Trong 2 thùng xếp vừa cả kiện, có 1 thùng tiền bao bì thấp hơn; rẻ nhất là CTN-073 \(bớt 300 đ\)\. Hệ thống không chọn vì: Xếp sau CTN-127: độ đầy 59% so với 80%\./)).toBeTruthy()
    rerender(<ParcelCostNote vi parcel={parcel([row('CTN-127', 4450, { isChosen: true }), row('CTN-200', 9000)])} />)
    expect(screen.getByText('Trong 2 thùng xếp vừa cả kiện, đây là thùng có tiền bao bì thấp nhất.')).toBeTruthy()
  })

  it('kiện vừa cấu hình lại (không có bảng so sánh) thì nói rõ; tài khoản không được xem tiền thì không hiện khối này', () => {
    render(<ParcelCostNote vi parcel={parcel(null)} />)
    expect(screen.getByText(/chưa có bảng so sánh với các thùng khác/)).toBeTruthy()
    cleanup()
    const hidden = parcel(null, { box: { code: 'CTN-127', name: 'CTN-127', outerMm: { lengthMm: 1, widthMm: 1, heightMm: 1 } }, materials: [{ name: 'Xốp hơi', quantity: 1 }] })
    expect(parcelCost(hidden)).toBeNull()
    const { container } = render(<ParcelCostNote vi parcel={hidden} />)
    expect(container.textContent).toBe('')
  })
})
