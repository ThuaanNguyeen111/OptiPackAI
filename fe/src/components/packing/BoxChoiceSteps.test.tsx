import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { BoxComparisonRow, PackingPlan, PackingPlanParcel } from '../../types/packing-plan'
import { BoxChoiceSteps, ladder } from './BoxChoiceSteps'
import { BoxComparisonTable } from './BoxComparisonTable'

const row = (boxCode: string, extra: Partial<BoxComparisonRow>): BoxComparisonRow =>
  ({ boxCode, boxName: boxCode, kind: 'box', isChosen: false, eligible: true, parcels: 1, billableWeightG: 1000, packagingCostVnd: 5000, folds: 0, available: 10, verdict: '', ...extra }) as BoxComparisonRow

it('bảng so sánh vẫn hiển thị kế hoạch cũ và ẩn số tiền ở cả thùng dùng được và hết tồn', () => {
  const weights = { billable: 0.4, packaging: 0.3, fill: 0.2, handling: 0.1 }
  const rows = [
    row('CTN-A', { rank: 1, isChosen: true, score: 10, criteria: { billable: 10, packaging: 10, fill: 10, handling: 10 } }),
    row('CTN-B', { eligible: false, available: 0 }),
  ]
  const comparison = { prefer: 'cheapest' as const, weights, rows, scoresConsistent: true, summary: '', generatedAt: '' }
  const html = renderToStaticMarkup(<BoxComparisonTable comparison={comparison} vi />)
  expect(html).toContain('CTN-A')
  expect(html).toContain('CTN-B')
  expect(html).not.toMatch(/>Chi phí<|5[.,]000/)
})

describe('ladder — AOFP-575 vì sao chọn thùng', () => {
  it('loại theo bậc số kiện → cân tính cước → số món gập (đã bỏ chi phí bao bì ở fewest_parcels)', () => {
    const l = ladder(
      [
        row('CTN-001', { eligible: false }),
        row('CTN-002', { parcels: 2 }),
        row('CTN-003', { billableWeightG: 1500 }),
        row('CTN-004', { folds: 1 }),
        row('CTN-005', { isChosen: true }),
      ],
      'fewest_parcels',
    )
    expect(l.unusable.map((r) => r.boxCode)).toEqual(['CTN-001'])
    expect(l.steps.map((s) => [s.tier.label, s.dropped.map((r) => r.boxCode)])).toEqual([
      ['Số kiện', ['CTN-002']],
      ['Cân tính cước', ['CTN-003']],
      ['Số món gập', ['CTN-004']],
    ])
    expect(l.chosen?.boxCode).toBe('CTN-005')
    expect(l.chosenMatches).toBe(true)
    expect(l.tiedWithChosen).toEqual([])
  })

  it('hòa mọi bậc thì nói hòa; có rankReason phụ thì tách riêng; thùng đổi tay thua bậc thì báo không khớp', () => {
    const tie = ladder(
      [row('CTN-001', { isChosen: true }), row('CTN-002', { rankReason: 'Xếp sau CTN-001: ngang mọi tiêu chí, xếp theo mã.' })],
      'fewest_parcels',
    )
    expect(tie.tiedWithChosen.map((r) => r.boxCode)).toEqual(['CTN-002'])
    expect(tie.secondaryReasons).toEqual([])

    const secondary = ladder(
      [row('CTN-008', { isChosen: true }), row('CTN-009', { rankReason: 'Xếp sau CTN-008: độ vững (trọng tâm) 45% so với 37%.' })],
      'fewest_parcels',
    )
    expect(secondary.tiedWithChosen).toEqual([])
    expect(secondary.secondaryReasons).toEqual([{ boxCode: 'CTN-009', reason: 'độ vững (trọng tâm) 37% so với 45%' }])

    const manual = ladder([row('CTN-001', { isChosen: true, billableWeightG: 2000 }), row('CTN-002', {})], 'fewest_parcels')
    expect(manual.chosenMatches).toBe(false)
  })

  it('kiện túi: fewest_parcels phân định bằng rankReason cân quy đổi (không còn bậc chi phí bao bì); cheapest legacy vẫn dùng giá', () => {
    const l = ladder(
      [
        row('MAILER-20X30', { kind: 'mailer', isChosen: true, packagingCostVnd: 600 }),
        row('MAILER-25X35', { kind: 'mailer', packagingCostVnd: 800, rankReason: 'Xếp sau MAILER-20X30: cân quy đổi 0,9 kg so với 0,6 kg.' }),
        row('CTN-015', { packagingCostVnd: 2000, rankReason: 'Xếp sau MAILER-25X35: cân quy đổi 1,1 kg so với 0,9 kg.' }),
      ],
      'fewest_parcels',
    )
    expect(l.steps).toEqual([])
    expect(l.secondaryReasons.map((x) => x.boxCode)).toEqual(['MAILER-25X35', 'CTN-015'])
    expect(l.chosenMatches).toBe(true)

    const legacy = ladder(
      [
        row('MAILER-20X30', { kind: 'mailer', isChosen: true, packagingCostVnd: 600 }),
        row('MAILER-25X35', { kind: 'mailer', packagingCostVnd: 800 }),
      ],
      'cheapest',
    )
    expect(legacy.steps.map((s) => [s.tier.label, s.dropped.map((r) => r.boxCode)])).toEqual([['Chi phí bao bì', ['MAILER-25X35']]])
  })

  it('thùng đầy dưới 80% và thùng cắt hạ bị loại trước khi so cân tính cước', () => {
    const l = ladder(
      [
        row('CTN-A', { isChosen: true, rank: 1, lowFill: 0, cuts: 0, billableWeightG: 2000 }),
        row('CTN-B', { rank: 2, lowFill: 0, cuts: 1, billableWeightG: 1500 }),
        row('CTN-C', { rank: 3, lowFill: 1, cuts: 0, billableWeightG: 1000 }),
      ],
      'fewest_parcels',
    )
    expect(l.steps.map((s) => [s.tier.label, s.dropped.map((r) => r.boxCode)])).toEqual([
      ['Số kiện đầy dưới 80%', ['CTN-C']],
      ['Số thùng cắt hạ', ['CTN-B']],
    ])
    expect(l.chosenMatches).toBe(true)
  })

  it('thùng hạng 1 không bị báo đổi tay khi bậc quyết định không có số trên bảng', () => {
    const old = ladder(
      [
        row('CTN-A', { isChosen: true, rank: 1, billableWeightG: 2000 }),
        row('CTN-B', { rank: 2, rankReason: 'Xếp sau CTN-A: số kiện lấp đầy dưới 80% 1 so với 0.' }),
      ],
      'fewest_parcels',
    )
    expect(old.chosenMatches).toBe(true)
    expect(old.secondaryReasons).toEqual([{ boxCode: 'CTN-B', reason: 'số kiện lấp đầy dưới 80% 0 so với 1' }])

    const volumetric = ladder(
      [
        row('CTN-A', { isChosen: true, rank: 1, lowFill: 0, cuts: 0, folds: 1 }),
        row('CTN-B', { rank: 2, lowFill: 0, cuts: 0, folds: 0, rankReason: 'Xếp sau CTN-A: cân quy đổi 0,9 kg so với 0,6 kg.' }),
      ],
      'fewest_parcels',
    )
    expect(volumetric.chosenMatches).toBe(true)
    expect(volumetric.secondaryReasons.map((r) => r.boxCode)).toEqual(['CTN-B'])
  })

  it('BoxChoiceSteps: kế hoạch đóng tay và trạng thái packing không mời Tính lại', () => {
    const parcel = {
      parcelNo: 1,
      orderId: 'o1',
      orderIds: ['o1', 'o2'],
      box: { code: 'CTN-003', name: 'Thùng 3', kind: 'box', innerMm: { lengthMm: 300, widthMm: 200, heightMm: 200 } },
      placements: [],
      boxComparison: null,
    } as unknown as PackingPlanParcel
    const manualPlan = {
      id: 'p1',
      orderGroupId: 'g1',
      version: 1,
      status: 'packed',
      source: 'manual',
      totals: { parcels: 1 },
      solver: { options: { prefer: 'fewest_parcels' } },
      orders: [
        { orderId: 'o1', platformOrderId: 'DEMO-3N-01' },
        { orderId: 'o2', platformOrderId: 'DEMO-3N-02' },
      ],
      parcels: [parcel],
    } as unknown as PackingPlan
    const manualHtml = renderToStaticMarkup(<BoxChoiceSteps plan={manualPlan} parcel={parcel} />)
    expect(manualHtml).toContain('Kế hoạch đóng tay')
    expect(manualHtml).not.toContain('Kiện chung')
    expect(manualHtml).not.toContain('Tính lại')

    const packingPlan = { ...manualPlan, source: 'solver', status: 'packing' } as unknown as PackingPlan
    const packingHtml = renderToStaticMarkup(<BoxChoiceSteps plan={packingPlan} parcel={parcel} />)
    expect(packingHtml).not.toContain('Tính lại')
    expect(packingHtml).toContain('aria-expanded="false"')
    expect(packingHtml).toContain('Hiện')
  })
})
