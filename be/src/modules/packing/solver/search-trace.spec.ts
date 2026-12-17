import { expandToUnits } from '../../packaging/engine/units';
import { jean, sampleBoxes, tee } from '../../packaging/engine/scenarios/order-scenarios';
import { runBrkga, DEFAULT_BRKGA } from './brkga';
import { upgradeWithCpSat, type CheckCombosResponse, type CpSatChecker } from './cp-sat';
import { mulberry32 } from './prng';
import { solveOrder } from './solve-order';
import type { SolveResult } from './types';

/** AOFP-575 — vết bộ giải lưu vào kế hoạch: số đếm phải khớp nhau, không bịa. */

jest.setTimeout(60_000);

const counted = (r: SolveResult): number =>
  (r.search?.by_parcels.reduce((s, b) => s + b.count, 0) ?? 0) + (r.search?.incomplete ?? 0);

describe('AOFP-575 — vết tìm kiếm của solveOrder', () => {
  it('BRKGA: mọi lần thử đều được đếm theo số kiện, lần thử tốt nhất nằm trong ngân sách', () => {
    const r = solveOrder(expandToUnits([tee(3), jean(2)]), sampleBoxes());
    const s = r.search;
    expect(s?.strategy).toBe('brkga');
    expect(s?.population_size).toBe(50);
    expect(counted(r)).toBe(s?.evaluations);
    expect(s?.best_at).toBeGreaterThanOrEqual(1);
    expect(s?.best_at).toBeLessThanOrEqual(s?.evaluations ?? 0);
    // Phương án chọn được nằm trong số cách đã thử.
    expect(s?.by_parcels.some((b) => b.parcels === r.parcels.length && b.count > 0)).toBe(true);
    expect(s?.open_after_measure).toBe(r.open_candidates.length);
    // AOFP-597 — phễu loại dần: giảm dần, còn ít nhất 1 cách (chính phương án được chọn).
    const kept = s?.funnel.map((f) => f.kept) ?? [];
    expect(kept.length).toBeGreaterThan(0);
    kept.forEach((k, i) => { expect(k).toBeLessThan(i === 0 ? (s?.evaluations ?? 0) + 1 : (kept[i - 1] ?? 0)); });
    expect(kept.at(-1)).toBeGreaterThanOrEqual(1);
    // Cỡ không gian tìm: đúng số món của đơn, mỗi món ít nhất 1 cách đặt, đủ số thùng.
    expect(s?.space).toMatchObject({ units: 5, boxes: sampleBoxes().length, box_codes: sampleBoxes().map((b) => b.code) });
    expect(s?.space.per_unit).toHaveLength(5);
    expect(s?.space.per_unit.every((u) => u.plain + u.half + u.quarter >= 1)).toBe(true);
    expect(s?.space.variants).toBeGreaterThanOrEqual(1);
    expect(s?.funnel.find((f) => f.tier === 'parcels')?.best ?? r.parcels.length).toBe(r.parcels.length);
  });

  it('vét cạn: không có quần thể, số lần thử vẫn khớp', () => {
    const r = solveOrder(expandToUnits([tee(2)]), sampleBoxes());
    expect(r.search?.strategy).toBe('exhaustive');
    expect(r.search?.population_size).toBeNull();
    expect(r.search?.best_at).toBeNull();
    expect(counted(r)).toBe(r.search?.evaluations);
  });

  it('runBrkga báo đúng lần thử sinh ra phương án tốt nhất', () => {
    const seen: number[] = [];
    const r = runBrkga(
      4,
      (k) => {
        const v = k.reduce((s, x) => s + x, 0);
        seen.push(v);
        return v;
      },
      (a, b) => a - b,
      { ...DEFAULT_BRKGA, populationSize: 20, maxEvaluations: 400 },
      mulberry32(7),
    );
    expect(seen[r.bestAt - 1]).toBe(r.value);
    expect(r.improvements).toBeGreaterThan(0);
  });
});

describe('AOFP-575 — kết quả CP-SAT từng tổ hợp', () => {
  const [, M, L] = sampleBoxes();
  if (!M || !L) throw new Error('thiếu thùng mẫu');
  const units = expandToUnits([tee(2)]);
  const [u0, u1] = units;
  if (!u0 || !u1) throw new Error('thiếu món');
  const weak = (): SolveResult => {
    const base = solveOrder(units, sampleBoxes());
    return {
      ...base,
      parcels: [...solveOrder([u0], [L]).parcels, ...solveOrder([u1], [L]).parcels],
      proof: 'heuristic',
      objective: { ...base.objective, parcels: 2, packaging_cost_vnd: 16_000 },
      open_candidates: [[M], [M, M], [L]],
    };
  };
  const answer = (results: CheckCombosResponse['results']): CpSatChecker => ({
    check: () => Promise.resolve({ schema_version: 1, stopped_early: true, results }),
  });

  it('ghi theo thứ tự kiểm, bỏ tổ hợp chưa tới lượt', async () => {
    const r = await upgradeWithCpSat(
      weak(),
      units,
      answer([
        { combo_index: 0, status: 'infeasible', placements: null, wall_ms: 12.4 },
        { combo_index: 1, status: 'unknown', placements: null, wall_ms: 3000 },
        { combo_index: 2, status: 'skipped', placements: null, wall_ms: 0 },
      ]),
    );
    expect(r.cp_sat_checks).toEqual([
      { boxes: ['BOX-M'], status: 'infeasible', wall_ms: 12 },
      { boxes: ['BOX-M', 'BOX-M'], status: 'unknown', wall_ms: 3000 },
    ]);
  });

  it('CP-SAT không phản hồi → không có kết quả nào (không bịa)', async () => {
    const r = await upgradeWithCpSat(weak(), units, { check: () => Promise.reject(new Error('ECONNREFUSED')) });
    expect(r.cp_sat_checks).toBeUndefined();
  });
});
