import { describe, expect, it } from 'vitest'
import type { PackingPlan, SolverSearch } from '../../types/packing-plan'
import { CP_SAT_RULE, proofSteps, searchSteps } from './solver-trace'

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

  it('chế độ khác Ít kiện nhất: ③ chỉ nói không chạy chứng minh', () => {
    const proof = proofSteps(order({ search: search({}), proof: 'heuristic' }), 'fullest', false, 1)
    expect(proof.map((s) => s.key)).toEqual(['off'])
    expect(proof[0]!.lines[0]).toContain('không chạy phần chứng minh')
  })
})
