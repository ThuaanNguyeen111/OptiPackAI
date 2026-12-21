import { describe, expect, it } from 'vitest'
import type { PackingPlan, SolverSearch } from '../../types/packing-plan'
import { CP_SAT_RULE, formatCompactCount, proofRan, proofSteps, searchSteps, spaceFormula } from './solver-trace'

type PlanOrder = PackingPlan['orders'][number]
const search = (extra: Partial<SolverSearch>): SolverSearch => ({
  evaluations: 46, generations: 0, populationSize: null, bestAt: null, improvements: 0,
  byParcels: [{ parcels: 1, count: 40 }], incomplete: 6, rejectedByMeasure: 0, openAfterMeasure: 0, ...extra,
})
const order = (extra: Partial<PlanOrder>): PlanOrder => ({ overParcelLimit: false, strategy: 'exhaustive', lowerBoundParcels: 1, proof: 'optimal_global', ...extra }) as PlanOrder

describe('solver-trace — AOFP-597 ① thử gì, ③ có gì tốt hơn không', () => {
  it('kế hoạch cũ không có vết: ① rỗng, ③ vẫn có cận dưới', () => {
    const o = order({ search: null })
    expect(searchSteps(o)).toEqual([])
    expect(proofSteps(o, 'fewest_parcels', false, 1).map((s) => s.key)).toEqual(['bound'])
  })

  it('vét cạn: thử 46 cách → bỏ 6 sót món còn 40; phép đo không còn gì thì không có bước CP-SAT', () => {
    const o = order({ search: search({}) })
    expect(searchSteps(o).map((s) => [s.key, s.count, s.method])).toEqual([['search', 46, 'Vét cạn'], ['complete', 40, 'Lọc']])
    const proof = proofSteps(o, 'fewest_parcels', false, 1)
    expect(proof.map((s) => [s.key, s.count])).toEqual([['bound', 1], ['measure', 0]])
    expect(proof[0]!.lines[0]).toContain('không thể ít hơn')
  })

  it('BRKGA + CP-SAT: hiện từng tổ hợp đã kiểm kèm luật quyết định', () => {
    const o = order({
      strategy: 'brkga',
      search: search({ evaluations: 1200, generations: 30, populationSize: 40, bestAt: 213, improvements: 4, rejectedByMeasure: 9, openAfterMeasure: 2 }),
      cpSat: 'done',
      cpSatChecked: 2,
      cpSatChecks: [{ boxes: ['CTN-002'], status: 'infeasible', wallMs: 120 }, { boxes: ['CTN-003'], status: 'infeasible', wallMs: 90 }],
      proof: 'optimal_in_model',
    })
    const first = searchSteps(o)[0]!
    expect(first.sampled).toBe(true)
    expect(first.lines.join(' ')).toContain('Máy làm như chọn giống: mỗi vòng có 40 cách xếp')
    expect(first.detail?.[0]).toContain('Vòng 1: bày ra 40 cách gồm 7 mẹo kinh nghiệm + 33 ngẫu nhiên (40 − 7) → chấm hết 40 cách.')
    expect(first.detail?.[1]).toContain('6 cách giỏi nhất giữ nguyên (15% × 40, khỏi chấm lại) + 6 cách mới tinh (15% × 40) + 28 cách lai (40 − 6 − 6; 70% từ cách giỏi, 30% từ cách thường) → chỉ chấm 34 cách mới (6 + 28).')
    expect(first.detail?.[2]).toContain('Tổng số cách đã chấm: 40 (vòng 1) + 34 × 34 (vòng 2–35) + 4 (vòng 36 dừng khi đủ trần) = 1.200 cách')
    const proof = proofSteps(o, 'fewest_parcels', false, 1)
    expect(proof.find((s) => s.key === 'measure')!.lines[0]).toContain('Có 11 (= 9 + 2) phương án khác có khả năng thắng')
    expect(proof.find((s) => s.key === 'measure')!.lines[0]).toContain('loại được 9 → còn 11 − 9 = 2 cần kiểm tiếp')
    const cp = proof.find((s) => s.key === 'cpsat')!
    expect(cp.count).toBe(2)
    expect(cp.lines[0]).toContain('Đã kiểm 2 / 2 phương án (loại 2 → còn 0):')
    expect(cp.lines).toContain('CTN-002: không xếp được → loại (120 ms)')
    expect(cp.rule).toBe(CP_SAT_RULE)
  })

  it('Tổng tiền thấp nhất: ③ chỉ nói không chạy chứng minh', () => {
    const proof = proofSteps(order({ search: search({}), proof: 'heuristic' }), 'lowest_total_vnd', false, 1)
    expect(proof.map((s) => s.key)).toEqual(['off'])
    expect(proof[0]!.lines[0]).toContain('không chạy phần chứng minh')
  })

  it('Đầy thùng nhất (AOFP-597): có chứng minh; kế hoạch tính trước đó (BE ghi "không chạy") thì vẫn tắt', () => {
    const ran = order({ search: search({}), proof: 'optimal_global' })
    expect(proofRan(ran, 'fullest')).toBe(true)
    const steps = proofSteps(ran, 'fullest', false, 1)
    expect(steps.map((s) => s.key)).toEqual(['bound', 'measure'])
    expect(steps[1]!.lines[0]).toContain('đầy hơn')
    const old = order({ search: search({}), proof: 'heuristic', explanation: ['Chế độ ưu tiên đầy thùng nhất: không chạy phần chứng minh tối ưu.'] })
    expect(proofRan(old, 'fullest')).toBe(false)
    expect(proofSteps(old, 'fullest', false, 1).map((s) => s.key)).toEqual(['off'])
  })

  it('Rẻ nhất (AOFP-597): có chứng minh, câu phép đo theo đúng bậc cước → giá → số kiện', () => {
    const steps = proofSteps(order({ search: search({}), proof: 'optimal_global' }), 'cheapest', false, 1)
    expect(steps[1]!.lines[0]).toContain('chi phí bao bì thấp hơn, hoặc ít kiện hơn')
    const old = order({ search: search({}), proof: 'heuristic', explanation: ['Chế độ ưu tiên rẻ nhất: không chạy phần chứng minh tối ưu.'] })
    expect(proofRan(old, 'cheapest')).toBe(false)
  })
})

describe('AOFP-619 — mỗi bước ghi trước → còn lại, kèm công thức không gian tìm', () => {
  it('NG-261217-3E35A42662: 1 món × 2 cách đặt × 15 thùng = 30 cách, thử hết 30', () => {
    const space = { units: 1, variants: 2, boxes: 15, perUnit: [{ sku: 'TUIXACH-009', plain: 2, half: 0, quarter: 0 }] }
    expect(spaceFormula(space)).toEqual({ text: '1 món → 1 thứ tự đặt × 2 cách đặt mỗi món (xoay / gập) × 15 loại thùng = 30 cách xếp', total: 30 })
    const steps = searchSteps(order({ search: search({ evaluations: 30, byParcels: [{ parcels: 1, count: 30 }], incomplete: 0, space }) }))
    expect(steps.map((s) => [s.key, s.from, s.count, s.unit])).toEqual([
      // Vét cạn thử hết, không cách nào sót món: chỉ một bước đếm, không có bước lọc rỗng.
      ['search', null, 30, 'cách xếp'],
    ])
  })

  it('nhiều món: n! thứ tự × cách đặt^n × thùng; số quá lớn ghi lũy thừa và nêu rõ cách mồi', () => {
    expect(spaceFormula({ units: 3, variants: 4, boxes: 10, perUnit: [] })?.total).toBe(6 * 64 * 10)
    expect(spaceFormula({ units: 12, variants: 6, boxes: 15, perUnit: [] })?.text).toContain('≈1,6 × 10^19 cách xếp')
    expect(spaceFormula(null)).toBeNull()
    expect(formatCompactCount(1.04697866e55)).toBe('≈1 × 10^55')
    expect(formatCompactCount(3.63e15)).toBe('≈3,6 × 10^15')
    const o = order({
      strategy: 'brkga',
      search: search({ evaluations: 1500, generations: 14, populationSize: 120, bestAt: 1, improvements: 0, incomplete: 0, space: { units: 25, variants: 14, boxes: 15, perUnit: [] } }),
    })
    const step = searchSteps(o)[0]!
    expect(step.sampled).toBe(true)
    expect(step.lines.join(' ')).toContain('Đơn có 25 món nên có ≈1 × 10^55 cách xếp — thử hết từng cách thì không bao giờ xong.')
    const counting = (step.detail ?? []).join(' ')
    expect(counting).toContain('(= min(120, max(40, 10 × 25)))')
    expect(counting).toContain('18 cách giỏi nhất giữ nguyên (15% × 120, khỏi chấm lại) + 18 cách mới tinh (15% × 120) + 84 cách lai (120 − 18 − 18; 70% từ cách giỏi, 30% từ cách thường) → chỉ chấm 102 cách mới (18 + 84).')
    expect(counting).toContain('120 (vòng 1) + 13 × 102 (vòng 2–14) + 54 (vòng 15 dừng khi đủ trần) = 1.500 cách (trần 1.500 cách cho đơn 21–60 món; sau vòng 1 còn 1.500 − 120 = 1.380, chia 102 được 13 vòng đủ dư 54).')
    expect(step.lines.join(' ')).toContain('mẹo: thể tích lớn trước')
    expect(step.lines.join(' ')).toContain('1.499 lần thử sau đó không có cách nào hơn')
    expect(step.rule).toContain('Công thức không gian:')
  })
})
