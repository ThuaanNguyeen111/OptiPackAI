import { describe, expect, it } from 'vitest'
import type { PackingPlan, SolverSearch } from '../../types/packing-plan'
import { CP_SAT_RULE, proofRan, proofSteps, searchSteps, spaceFormula } from './solver-trace'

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
    expect(searchSteps(o)[0]!.lines[0]).toContain('30 thế hệ × 40 cá thể')
    const proof = proofSteps(o, 'fewest_parcels', false, 1)
    expect(proof.find((s) => s.key === 'measure')!.lines[0]).toContain('11 tổ hợp có thể tốt hơn')
    const cp = proof.find((s) => s.key === 'cpsat')!
    expect(cp.count).toBe(2)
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
    expect(steps[1]!.lines[0]).toContain('cận trên độ lấp đầy')
    const old = order({ search: search({}), proof: 'heuristic', explanation: ['Chế độ ưu tiên đầy thùng nhất: không chạy phần chứng minh tối ưu.'] })
    expect(proofRan(old, 'fullest')).toBe(false)
    expect(proofSteps(old, 'fullest', false, 1).map((s) => s.key)).toEqual(['off'])
  })

  it('Rẻ nhất (AOFP-597): có chứng minh, câu phép đo theo đúng bậc cước → giá → số kiện', () => {
    const steps = proofSteps(order({ search: search({}), proof: 'optimal_global' }), 'cheapest', false, 1)
    expect(steps[1]!.lines[0]).toContain('cùng cả hai mà ít kiện hơn')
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

  it('nhiều món: n! thứ tự × cách đặt^n × thùng; số quá lớn ghi lũy thừa', () => {
    expect(spaceFormula({ units: 3, variants: 4, boxes: 10, perUnit: [] })?.total).toBe(6 * 64 * 10)
    expect(spaceFormula({ units: 12, variants: 6, boxes: 15, perUnit: [] })?.text).toContain('≈10^')
    expect(spaceFormula(null)).toBeNull()
  })
})
