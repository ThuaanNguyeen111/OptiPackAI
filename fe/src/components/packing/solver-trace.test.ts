import { describe, expect, it } from 'vitest'
import type { PackingPlan, SolverSearch } from '../../types/packing-plan'
import { traceSteps } from './SolverTrace'

type PlanOrder = PackingPlan['orders'][number]
const search = (extra: Partial<SolverSearch>): SolverSearch => ({
  evaluations: 46, generations: 0, populationSize: null, bestAt: null, improvements: 0,
  byParcels: [{ parcels: 1, count: 40 }], incomplete: 6, rejectedByMeasure: 0, openAfterMeasure: 0, ...extra,
})
const order = (extra: Partial<PlanOrder>): PlanOrder => ({ overParcelLimit: false, strategy: 'exhaustive', lowerBoundParcels: 1, proof: 'optimal_global', ...extra }) as PlanOrder

describe('traceSteps — AOFP-597 bộ giải đã làm gì', () => {
  it('kế hoạch cũ không có vết → null', () => {
    expect(traceSteps(order({ search: null }), ['CTN-001'], 'fewest_parcels', false)).toBeNull()
  })

  it('túi: vét cạn → lọc sót món → chọn kèm câu so túi/thùng → phép đo không còn gì → CP-SAT không cần', () => {
    const steps = traceSteps(
      order({ search: search({}), explanation: ['Túi niêm phong MAILER-20X30 tốt hơn phương án thùng tốt nhất CTN-015: giá 600đ so với 2.000đ.', 'khác'] }),
      ['MAILER-20X30'],
      'fewest_parcels',
      false,
    )!
    expect(steps.map((s) => [s.key, s.count])).toEqual([['search', 46], ['complete', 40], ['pick', 1], ['bound', 1], ['measure', 0], ['cpsat', 0], ['proof', null]])
    expect(steps[2]!.title).toBe('Chọn MAILER-20X30')
    expect(steps[2]!.lines[1]).toMatch(/^Túi niêm phong MAILER-20X30 tốt hơn/)
    expect(steps[5]!.lines[0]).toBe('Không cần — phép đo đã loại hết.')
  })

  it('BRKGA + CP-SAT: hiện từng tổ hợp đã kiểm và luật quyết định', () => {
    const steps = traceSteps(
      order({
        strategy: 'brkga',
        search: search({ evaluations: 1200, generations: 30, populationSize: 40, bestAt: 213, improvements: 4, rejectedByMeasure: 9, openAfterMeasure: 2 }),
        cpSat: 'done',
        cpSatChecked: 2,
        cpSatChecks: [{ boxes: ['CTN-002'], status: 'infeasible', wallMs: 120 }, { boxes: ['CTN-003'], status: 'infeasible', wallMs: 90 }],
        proof: 'optimal_in_model',
      }),
      ['CTN-005'],
      'fewest_parcels',
      false,
    )!
    expect(steps[0]!.lines[0]).toContain('30 thế hệ × 40 cá thể')
    const measure = steps.find((s) => s.key === 'measure')!
    expect(measure.lines[0]).toContain('11 tổ hợp có thể tốt hơn')
    const cp = steps.find((s) => s.key === 'cpsat')!
    expect(cp.count).toBe(2)
    expect(cp.lines).toContain('CTN-002: không xếp được → loại (120 ms)')
    expect(cp.lines.at(-1)).toMatch(/^CP-SAT không tự chọn thùng/)
  })

  it('chế độ khác Ít kiện nhất: dừng sau bước chọn, nói rõ không chứng minh', () => {
    const steps = traceSteps(order({ search: search({}), proof: 'heuristic' }), ['CTN-001'], 'fullest', false)!
    expect(steps.map((s) => s.key)).toEqual(['search', 'complete', 'pick', 'proof'])
    expect(steps.at(-1)!.lines[0]).toContain('không chạy phần chứng minh')
  })
})
