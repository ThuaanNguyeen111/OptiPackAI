import { foldCount, foldShapes, orientedDims } from '../../packaging/engine/units';
import { validateCandidate } from '../../packaging/engine/validator';
import { lowerBoundCartons } from '../../packaging/engine/lower-bound';
import { orderUnits } from '../../packaging/engine/greedy-packer';
import { ALL_ORIENTATIONS, type BoxSpec, type PackingUnit } from '../../packaging/engine/types';
import { runBrkga, DEFAULT_BRKGA } from './brkga';
import { cheaper, decode, nKeys, packInto, type DecodeContext } from './decoder';
import {
  DEFAULT_CHARGE_RULE,
  DEFAULT_FEE_ESTIMATE,
  billableWeightG,
  compareObjective,
  eliminationFunnel,
  estimateFeeVnd,
  isLowFill,
  objectiveOf,
  summarizeParcel,
} from './objective';
import { volumetricWeightG } from '../../../common/utils/units';
import type { ParcelState } from './parcel-state';
import { hashString, mulberry32 } from './prng';
import { proveCheapest, proveFullest, proveOptimality } from './proof';
import type {
  Objective,
  SolveOptions,
  SolveResult,
  SolveStrategy,
  SolvedParcel,
  UnplacedUnit,
  Variant,
} from './types';
import { formatGAsKg } from '../../../common/utils/measure-format.util';

/**
 * ===================================================================
 * Giải MỘT đơn: chọn số kiện, thùng, vị trí, hướng xoay, gập
 * ===================================================================
 *  1. Tách món không bao giờ xếp được (quá cỡ / quá nặng mọi thùng, hoặc chỉ
 *     vừa thùng đã hết tồn) — ghi lý do có mã.
 *  2. n ≤ 3: vét cạn không gian giải mã (mọi thứ tự × mọi lựa chọn biến thể
 *     × thiên lệch thùng). n > 3: BRKGA, quần thể đầu gieo sẵn các thứ tự
 *     xếp kinh nghiệm (thể tích giảm dần, nền chịu tải trước, …).
 *  3. Mọi kiện phải qua validator độc lập + kiểm cấp kế hoạch (mỗi món đúng
 *     1 lần, không dùng quá tồn). Sai = lỗi lập trình → ném lỗi, không lưu.
 *  4. Gắn nhãn chứng minh (proof.ts).
 *  Sau BRKGA: gộp cặp kiện (ít kiện/rẻ hơn) rồi chia đều cặp kiện lệch tải
 *  nhất (không đổi thùng, không tăng gập) — v2, 04/10/2026.
 * Xác định: seed mặc định băm từ nội dung đơn; ngân sách là số lần giải mã.
 * ===================================================================
 */

export const SOLVER_VERSION = 'brkga-ems-v2';
/** Đơn tới chừng này món thì vét cạn không gian giải mã. */
export const EXHAUSTIVE_MAX_UNITS = 3;
/** Số cá thể mồi theo thứ tự xếp kinh nghiệm (UNIT_ORDERINGS) — choice-explanation kể lại con số này. */
export const SEED_ORDERINGS = 7;
/** Cỡ quần thể BRKGA = POPULATION_PER_UNIT × số món, kẹp [MIN, MAX] — choice-explanation kể lại luật này. */
export const POPULATION_PER_UNIT = 10;
export const POPULATION_MIN = 40;
export const POPULATION_MAX = 120;
export const EXHAUSTIVE_MAX_EVALUATIONS = 20_000;

/** Ngân sách mặc định theo cỡ đơn (số lần giải mã) — hiệu chỉnh bằng benchmark. */
export function defaultEvaluations(n: number): number {
  if (n <= 8) return 4000;
  if (n <= 20) return 3000;
  if (n <= 60) return 1500;
  return 600;
}

/** Mọi cách đặt món: dạng gốc (+ gập đôi, gập tư nếu gập được) × các hướng cho phép. */
export function variantsOf(unit: PackingUnit): Variant[] {
  const shapes = [unit];
  shapes.push(...foldShapes(unit));
  const out: Variant[] = [];
  for (const shape of shapes) {
    for (const orientation of shape.orientations) {
      const [dx, dy, dz] = orientedDims(shape, orientation);
      out.push({ unit: shape, orientation, dx, dy, dz });
    }
  }
  return out;
}

/** Lý do món không vừa thùng nào — nói đúng nguyên nhân (luật hướng, lớp đệm dễ vỡ) để kho sửa đúng chỗ (audit F6). */
export function tooLargeReason(u: PackingUnit, boxes: BoxSpec[]): string {
  const rotated = variantsOf({ ...u, orientations: ALL_ORIENTATIONS });
  const byRotation = boxes.find((b) => rotated.some((v) => fitsBox(v, b)));
  if (u.orientations.length < ALL_ORIENTATIONS.length && byRotation)
    return `Món ${u.sku} chỉ được đặt theo hướng quy định (đứng hoặc nằm phẳng) nên không vừa thùng nào; xoay hướng khác thì vừa ${byRotation.code} — kiểm tra lại luật hướng của SKU.`;
  const cushion = u.is_fragile ? ' (số đo đã cộng lớp đệm xốp quanh món dễ vỡ)' : '';
  const fold = u.foldable === true ? ', kể cả khi gập' : '';
  return `Món ${u.sku} không vừa bất kỳ thùng nào được phép${cushion} — đã thử mọi hướng cho phép${fold}.`;
}

function fitsBox(v: Variant, box: BoxSpec): boolean {
  return (
    v.dx <= box.inner.length_mm &&
    v.dy <= box.inner.width_mm &&
    v.dz <= box.inner.height_mm
  );
}

/** Số lượt thử cách gập / xoay khi xếp theo thứ tự cho trước; kiện nhiều món thử ít hơn vì mỗi lượt lâu hơn. */
const IN_ORDER_TRIES = 300;
const IN_ORDER_TRIES_LARGE = 60;

/**
 * AOFP-848 — xếp các món vào ĐÚNG một thùng, THEO ĐÚNG THỨ TỰ người đóng chọn: món đặt trước nằm dưới / trong cùng,
 * mỗi món chỉ tựa lên đáy thùng hoặc các món đã đặt trước nó. Nhờ vậy bước đặt và vị trí khớp nhau, hình 3D từng bước
 * không bao giờ có món lơ lửng. `relaxed` = chỉ xét vật lý (trong thùng, không chồng lấn, có đỡ đáy), bỏ luật chịu đè /
 * dễ vỡ — nơi gọi báo lời nhắc. Thử nhiều mức gập + cách xoay từng món (xác định theo thứ tự + mã thùng, chạy lại ra
 * cùng kết quả); không cách nào xếp hết → null (thùng này không chứa vừa theo thứ tự đó).
 */
export function packInOrder(
  ordered: PackingUnit[],
  box: BoxSpec,
  options: Pick<SolveOptions, 'materials' | 'charge' | 'fee'> & { relaxed?: boolean } = {},
): SolvedParcel | null {
  const n = ordered.length;
  if (n === 0 || ordered.reduce((sum, u) => sum + u.weight_g, 0) > box.max_load_g) return null;
  const all = ordered.map((u) => variantsOf(u).filter((v) => fitsBox(v, box)));
  if (all.some((vs) => vs.length === 0)) return null;
  const minDim = Math.min(...all.flat().map((v) => Math.min(v.dx, v.dy, v.dz)));
  // Mức gập có thể của từng món. Mặc định bộ xếp "chỉ gập khi hết chỗ", nên món đặt đầu chiếm hết đáy thùng và món
  // cao đặt sau không còn chỗ; vì vậy phải thử cả cách ép từng món về một mức gập nhất định.
  const levels = all.map((vs) => [...new Set(vs.map((v) => foldCount(v.unit)))].sort((p, q) => p - q));
  const atLevel = (i: number, level: number | null): Variant[] =>
    level === null ? (all[i] ?? []) : (all[i] ?? []).filter((v) => foldCount(v.unit) === level);
  const order = ordered.map((_, i) => i);
  const rand = mulberry32(hashString(`${ordered.map((u) => u.item_key).join('>')}@${box.code}`));
  const tries = n > 20 ? IN_ORDER_TRIES_LARGE : IN_ORDER_TRIES;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const keys = new Float64Array(nKeys(n));
    let variants = all;
    if (attempt === 1) {
      // Gập hết mức mọi món: chân đế nhỏ nhất, chừa đáy thùng cho món đặt sau.
      variants = all.map((_, i) => atLevel(i, levels[i]?.at(-1) ?? null));
    } else if (attempt > 1) {
      variants = all.map((_, i) => {
        const choices = [null, ...(levels[i] ?? [])];
        return atLevel(i, choices[Math.floor(rand() * choices.length)] ?? null);
      });
      for (let i = 0; i < n; i += 1) keys[n + i] = rand();
    }
    const ctx: DecodeContext = {
      units: ordered,
      variants,
      boxesBySizeDesc: [box],
      boxesByCostAsc: [box],
      parcelBetter: () => false,
      minDim,
      physicalOnly: options.relaxed === true,
    };
    const state = packInto(box, order, keys, ctx);
    if (state) return summarizeParcel(state, options.materials, options.charge ?? DEFAULT_CHARGE_RULE, options.fee ?? DEFAULT_FEE_ESTIMATE);
  }
  return null;
}

/** Thứ tự kinh nghiệm → khóa (hạng/n), biến thể/thùng = 0 (biến thể đầu, thùng lớn nhất). */
function seedFromOrder(order: PackingUnit[], units: PackingUnit[]): Float64Array {
  const n = units.length;
  const keys = new Float64Array(nKeys(n));
  const rank = new Map(order.map((u, i) => [u.item_key, i]));
  units.forEach((u, i) => {
    keys[i] = ((rank.get(u.item_key) ?? i) + 0.5) / n;
  });
  return keys;
}

interface Evaluated {
  parcels: SolvedParcel[];
  /** Chỉ số món (trong `units` của ngữ cảnh) chưa đặt được. */
  unplacedIdx: number[];
  objective: Objective;
}

function emptyObjective(unplaced: number): Objective {
  return objectiveOf([], unplaced);
}

/** Kiểm cấp kế hoạch: validator từng kiện + mỗi món đúng 1 lần + không vượt tồn. */
export function validatePlan(
  parcels: SolvedParcel[],
  expectedKeys: string[],
  stock?: Map<string, number>,
): string[] {
  const problems: string[] = [];
  const seen = new Map<string, number>();
  const boxUse = new Map<string, number>();
  parcels.forEach((p, i) => {
    for (const v of validateCandidate(p.units, p.box, p.placements))
      problems.push(`Kiện ${String(i + 1)}: ${v.message}`);
    for (const q of p.placements) seen.set(q.item_key, (seen.get(q.item_key) ?? 0) + 1);
    boxUse.set(p.box.code, (boxUse.get(p.box.code) ?? 0) + 1);
  });
  for (const key of expectedKeys) {
    const c = seen.get(key) ?? 0;
    if (c !== 1) problems.push(`Món ${key} xuất hiện ${String(c)} lần.`);
  }
  for (const key of seen.keys())
    if (!expectedKeys.includes(key)) problems.push(`Món lạ ${key}.`);
  if (stock) {
    for (const [code, count] of boxUse)
      if (count > (stock.get(code) ?? 0))
        problems.push(`Dùng ${String(count)} thùng ${code} nhưng chỉ còn ${String(stock.get(code) ?? 0)}.`);
  }
  return problems;
}

export function solveOrder(
  allUnits: PackingUnit[],
  catalog: BoxSpec[],
  options: SolveOptions = {},
): SolveResult {
  const started = Date.now();
  const prefer = options.prefer ?? 'fewest_parcels';
  const excluded = new Set(options.excludeBoxCodes ?? []);
  const boxes = catalog.filter((b) => !excluded.has(b.code));
  const stock = options.availability;
  const inStock = (b: BoxSpec): boolean => !stock || (stock.get(b.code) ?? 0) > 0;

  // 1. Món không thể xếp.
  const unplaced: UnplacedUnit[] = [];
  const units: PackingUnit[] = [];
  const variants: Variant[][] = [];
  for (const u of allUnits) {
    const vs = variantsOf(u);
    const sizeOk = boxes.filter((b) => vs.some((v) => fitsBox(v, b)));
    const fitOk = sizeOk.filter((b) => u.weight_g <= b.max_load_g);
    if (sizeOk.length === 0) {
      unplaced.push({
        item_key: u.item_key,
        code: 'ITEM_TOO_LARGE',
        reason: tooLargeReason(u, boxes),
      });
    } else if (fitOk.length === 0) {
      unplaced.push({
        item_key: u.item_key,
        code: 'ITEM_TOO_HEAVY',
        reason: `Món ${u.sku} nặng ${formatGAsKg(u.weight_g)}, hơn tải mọi thùng vừa cỡ.`,
      });
    } else if (!fitOk.some(inStock)) {
      unplaced.push({
        item_key: u.item_key,
        code: 'OUT_OF_STOCK',
        reason: `Món ${u.sku} chỉ vừa thùng ${fitOk.map((b) => b.code).join(', ')} nhưng kho đã hết.`,
      });
    } else {
      units.push(u);
      // Chỉ giữ biến thể vừa ít nhất một thùng (bớt nhánh vô ích).
      variants.push(vs.filter((v) => boxes.some((b) => fitsBox(v, b))));
    }
  }

  const n = units.length;
  const lowerBound = lowerBoundCartons(units, boxes);
  if (n === 0) {
    return {
      status: unplaced.length > 0 ? 'no_fit' : 'ok',
      parcels: [],
      unplaced,
      lower_bound_parcels: 0,
      proof: 'heuristic',
      strategy: 'exhaustive',
      objective: emptyObjective(unplaced.length),
      explanation: [],
      open_candidates: [],
      stats: { evaluations: 0, generations: 0, computation_ms: Date.now() - started },
    };
  }

  const minDim = Math.min(
    ...variants.flat().map((v) => Math.min(v.dx, v.dy, v.dz)),
  );
  const charge = options.charge ?? DEFAULT_CHARGE_RULE;
  const fee = options.fee ?? DEFAULT_FEE_ESTIMATE;
  // Mục tiêu 1 kiện, nhớ theo trạng thái (co thùng so cùng kiện nhiều lần).
  const parcelObjective = new WeakMap<ParcelState, Objective>();
  const objectiveOfState = (state: ParcelState): Objective => {
    let o = parcelObjective.get(state);
    if (!o) {
      o = objectiveOf([summarizeParcel(state, options.materials, charge, fee)], 0);
      parcelObjective.set(state, o);
    }
    return o;
  };
  const ctx: DecodeContext = {
    units,
    variants,
    boxesBySizeDesc: [...boxes].sort(
      (a, b) =>
        b.inner.length_mm * b.inner.width_mm * b.inner.height_mm -
          a.inner.length_mm * a.inner.width_mm * a.inner.height_mm ||
        a.code.localeCompare(b.code),
    ),
    boxesByCostAsc: [...boxes].sort((a, b) =>
      cheaper(a, b) ? -1 : cheaper(b, a) ? 1 : a.code.localeCompare(b.code),
    ),
    parcelBetter: (a, b) => compareObjective(objectiveOfState(a), objectiveOfState(b), prefer) < 0,
    // Lòng nhỏ trước: thùng vừa đầu tiên đã đầy nhất có thể, mayBeat bỏ gần hết thùng to hơn sau nó.
    ...(prefer !== 'cheapest' && {
      shrinkOrder: [...boxes].sort(
        (a, b) =>
          a.inner.length_mm * a.inner.width_mm * a.inner.height_mm - b.inner.length_mm * b.inner.width_mm * b.inner.height_mm ||
          (cheaper(a, b) ? -1 : cheaper(b, a) ? 1 : a.code.localeCompare(b.code)),
      ),
    }),
    // Danh mục lớn (125 thùng): bỏ thùng chắc thua ở bậc dưới 80% / độ đầy / cước trước khi xếp thử.
    mayBeat: (box, maxVolume, weight, best) => {
      if (prefer === 'cheapest' || box.kind === 'mailer') return true;
      const b = objectiveOfState(best);
      if (prefer === 'lowest_total_vnd') {
        // Cận dưới tổng tiền: cước ở cân quy đổi của thùng + giá thùng, chưa tính vật tư.
        const bill = billableWeightG(weight + box.tare_g, volumetricWeightG(box.outer, charge.volumetricDivisor), charge.billingStepG);
        return estimateFeeVnd(bill, charge.billingStepG, fee) + (box.price_vnd ?? 0) <= b.est_total_vnd;
      }
      const maxFill = maxVolume / (box.inner.length_mm * box.inner.width_mm * box.inner.height_mm);
      const low = isLowFill(box, maxFill) ? 1 : 0;
      if (low !== b.low_fill) return low < b.low_fill;
      if (prefer === 'fullest') return Math.round(maxFill * 1000) >= Math.round(b.fill * 1000);
      return billableWeightG(weight + box.tare_g, volumetricWeightG(box.outer, charge.volumetricDivisor), charge.billingStepG) <= b.billable_g;
    },
    stock,
    minDim,
  };

  const evaluateWith = (c: DecodeContext) => (keys: Float64Array): Evaluated => {
    const decoded = decode(keys, c);
    const parcels = decoded.parcels.map((s) =>
      summarizeParcel(s, options.materials, charge, fee),
    );
    return {
      parcels,
      unplacedIdx: decoded.unplaced,
      objective: objectiveOf(parcels, decoded.unplaced.length),
    };
  };
  const evaluate = evaluateWith(ctx);
  const compare = (a: Evaluated, b: Evaluated): number =>
    compareObjective(a.objective, b.objective, prefer);

  const seed =
    options.seed ?? hashString(units.map((u) => u.item_key).join('|'));
  const rand = mulberry32(seed);

  // Đếm mọi cách xếp của bước tìm chính theo số kiện — vết cho người xem (AOFP-575).
  const byParcels = new Map<number, number>();
  let incomplete = 0;
  /** Mục tiêu của mọi cách đã chấm — dựng phễu loại dần (AOFP-597); vài nghìn object nhỏ. */
  let seen: Objective[] = [];
  const evaluateCounted = (keys: Float64Array): Evaluated => {
    const e = evaluate(keys);
    seen.push(e.objective);
    if (e.unplacedIdx.length > 0) incomplete += 1;
    else byParcels.set(e.parcels.length, (byParcels.get(e.parcels.length) ?? 0) + 1);
    return e;
  };

  // 2. Vét cạn (n ≤ 3) hoặc BRKGA.
  let best: Evaluated | null = null;
  let strategy: SolveStrategy = 'brkga';
  let evaluations = 0;
  let generations = 0;

  if (options.greedyOnly) {
    best = evaluateCounted(seedFromOrder(orderUnits(0, units), units));
    evaluations = 1;
  }
  if (!best && n <= EXHAUSTIVE_MAX_UNITS) {
    const result = exhaustive(n, ctx, evaluateCounted, compare);
    if (result) {
      best = result.best;
      evaluations = result.evaluations;
      strategy = 'exhaustive';
    } else {
      // Vét cạn vượt trần, bỏ dở → chỉ đếm lượt BRKGA chạy thay.
      byParcels.clear();
      incomplete = 0;
      seen = [];
    }
  }
  let populationSize: number | null = null;
  let bestAt: number | null = null;
  let improvements = 0;
  if (!best) {
    const seeds: Float64Array[] = [];
    for (let o = 0; o < SEED_ORDERINGS; o += 1) seeds.push(seedFromOrder(orderUnits(o, units), units));
    populationSize = Math.min(POPULATION_MAX, Math.max(POPULATION_MIN, POPULATION_PER_UNIT * n));
    const brkga = runBrkga<Evaluated>(
      nKeys(n),
      evaluateCounted,
      compare,
      {
        ...DEFAULT_BRKGA,
        populationSize,
        maxEvaluations: options.maxEvaluations ?? defaultEvaluations(n),
      },
      rand,
      seeds,
      (b) => b.objective.unplaced === 0 && b.objective.parcels <= lowerBound && n <= 3,
    );
    best = brkga.value;
    evaluations = brkga.evaluations;
    generations = brkga.generations;
    bestAt = brkga.bestAt;
    improvements = brkga.improvements;
  }
  const searchEvaluations = evaluations;
  const searchBest = best;

  // 2b. Gộp cặp kiện: giải lại hợp của 2 kiện bằng BRKGA nhỏ, nhận nếu cả kế
  // hoạch tốt hơn (ít kiện hơn hoặc rẻ hơn). Bù cho điểm yếu first-fit của bộ
  // giải mã khi kiện cuối chỉ có vài món.
  if (!options.greedyOnly && best.unplacedIdx.length === 0 && best.parcels.length >= 2) {
    const merged = mergeParcels(best, units, variants, ctx, evaluateWith, compare, seed);
    best = merged.best;
    evaluations += merged.evaluations;
  }

  // 2c. Chia đều: giải lại cặp kiện lệch tải nhất CHỈ với đúng các thùng cặp đó
  // đang dùng (không đổi thùng nên không tăng tiền), nhận khi cả kế hoạch tốt
  // hơn theo mục tiêu bậc — số kiện/tiền/cân quy đổi/số món gập không được xấu
  // đi, chỉ lệch tải giảm.
  if (!options.greedyOnly && options.balance !== false && best.unplacedIdx.length === 0 && best.parcels.length >= 2) {
    const balanced = balanceParcels(best, units, variants, ctx, evaluateWith, compare, seed);
    best = balanced.best;
    evaluations += balanced.evaluations;
  }

  // Món còn lại không đặt được (thường do hết tồn giữa chừng).
  for (const i of best.unplacedIdx) {
    const u = units[i];
    if (u)
      unplaced.push({
        item_key: u.item_key,
        code: 'OUT_OF_STOCK',
        reason: `Không còn thùng trong kho đủ chỗ cho món ${u.sku}.`,
      });
  }

  // 3. Validator độc lập — sai là lỗi lập trình, không được lưu.
  const placedKeys = units
    .filter((_u, i) => !best.unplacedIdx.includes(i))
    .map((u) => u.item_key);
  const problems = validatePlan(best.parcels, placedKeys, stock);
  if (problems.length > 0) {
    throw new Error(`Bộ giải trả phương án sai luật: ${problems.slice(0, 3).join(' | ')}`);
  }

  // 4. Chứng minh (chỉ khi xếp đủ mọi món).
  // Chứng minh cho "ít kiện trước" và (AOFP-597) "đầy thùng nhất", "rẻ nhất", khi đã xếp đủ mọi món.
  const proof =
    options.greedyOnly
      ? { label: 'heuristic' as const, explanation: [] as string[], openCandidates: [] as BoxSpec[][], rejected: 0 }
      : unplaced.length === 0 && prefer === 'fewest_parcels'
      ? proveOptimality(units, variants, boxes, stock, best.parcels, lowerBound, charge)
      : unplaced.length === 0 && prefer === 'fullest'
        ? proveFullest(units, variants, boxes, stock, best.parcels, lowerBound, charge)
        : unplaced.length === 0 && prefer === 'cheapest'
          ? proveCheapest(units, variants, boxes, stock, best.parcels, lowerBound, charge)
          : {
          label: 'heuristic' as const,
          explanation:
            prefer === 'lowest_total_vnd'
              ? ['Chế độ ưu tiên tổng tiền ước tính: không chạy phần chứng minh tối ưu.']
              : [],
          openCandidates: [] as BoxSpec[][],
          rejected: 0,
        };

  const placedCount = best.parcels.reduce((s, p) => s + p.placements.length, 0);
  return {
    status:
      unplaced.length === 0 ? 'ok' : placedCount > 0 ? 'partial' : 'no_fit',
    parcels: best.parcels,
    unplaced,
    lower_bound_parcels: lowerBound,
    proof: proof.label,
    strategy,
    objective: { ...best.objective, unplaced: unplaced.length },
    explanation: proof.explanation,
    open_candidates: proof.openCandidates,
    stats: {
      evaluations,
      generations,
      computation_ms: Date.now() - started,
    },
    search: {
      strategy,
      evaluations: searchEvaluations,
      generations,
      population_size: populationSize,
      best_at: bestAt,
      improvements,
      by_parcels: [...byParcels].sort((a, b) => a[0] - b[0]).map(([parcels, count]) => ({ parcels, count })),
      incomplete,
      rejected_by_measure: proof.rejected,
      open_after_measure: proof.openCandidates.length,
      funnel: eliminationFunnel(seen, searchBest.objective, prefer),
      space: {
        units: n,
        variants: Math.max(...variants.map((v) => v.length), 1),
        boxes: Math.max(1, boxes.length),
        per_unit: units.map((u, i) => {
          const at = (folds: number): number => (variants[i] ?? []).filter((v) => foldCount(v.unit) === folds).length;
          return { sku: u.sku, plain: at(0), half: at(1), quarter: at(2) };
        }),
        box_codes: boxes.map((b) => b.code),
      },
      polished: best !== searchBest,
    },
  };
}

/**
 * Vét cạn không gian giải mã cho đơn rất nhỏ: mọi hoán vị thứ tự × lưới gen
 * biến thể (đủ mịn để chạm mọi lựa chọn) × lưới gen thùng. null nếu vượt trần.
 */
function exhaustive<E>(
  n: number,
  ctx: DecodeContext,
  evaluate: (keys: Float64Array) => E,
  compare: (a: E, b: E) => number,
): { best: E; evaluations: number } | null {
  const variantGrid = Math.max(...ctx.variants.map((v) => v.length), 1);
  const boxGrid = Math.max(1, ctx.boxesBySizeDesc.length);
  const perms: number[][] = [];
  const permute = (rest: number[], acc: number[]): void => {
    if (rest.length === 0) {
      perms.push(acc);
      return;
    }
    rest.forEach((x, i) => {
      permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, x]);
    });
  };
  permute(Array.from({ length: n }, (_, i) => i), []);
  const total = perms.length * variantGrid ** n * boxGrid;
  if (total > EXHAUSTIVE_MAX_EVALUATIONS) return null;

  // Giữ kết quả trong object: TS không theo dõi phép gán bên trong hàm lồng.
  const acc: { best: E | null; evaluations: number } = { best: null, evaluations: 0 };
  const keys = new Float64Array(nKeys(n));
  const choice = new Array<number>(n).fill(0);
  for (const perm of perms) {
    perm.forEach((unitIndex, rank) => {
      keys[unitIndex] = (rank + 0.5) / n;
    });
    const walk = (d: number): void => {
      if (d === n) {
        for (let b = 0; b < boxGrid; b += 1) {
          for (let i = 0; i < n; i += 1) keys[n + i] = ((choice[i] ?? 0) + 0.5) / variantGrid;
          // Gen thùng dùng bình phương trong decoder → lấy căn để phủ đều các thùng.
          keys[2 * n] = Math.sqrt((b + 0.5) / boxGrid);
          const value = evaluate(Float64Array.from(keys));
          acc.evaluations += 1;
          if (acc.best === null || compare(value, acc.best) < 0) acc.best = value;
        }
        return;
      }
      for (let c = 0; c < variantGrid; c += 1) {
        choice[d] = c;
        walk(d + 1);
      }
    };
    walk(0);
  }
  return acc.best === null ? null : { best: acc.best, evaluations: acc.evaluations };
}

/** Trần số lần giải mã cho bước gộp cặp kiện (cả đơn). */
const MERGE_MAX_EVALUATIONS = 3000;
/** Ngân sách BRKGA nhỏ cho MỖI lần giải lại một cặp kiện. */
const MERGE_PAIR_EVALUATIONS = 400;
/** Trần số lần giải mã cho bước chia đều (cả đơn) và cho mỗi cặp. */
const BALANCE_MAX_EVALUATIONS = 2400;
const BALANCE_PAIR_EVALUATIONS = 300;

type EvaluateWith = (c: DecodeContext) => (keys: Float64Array) => Evaluated;

/**
 * Giải lại hợp các món của `pair` (2 kiện) bằng một BRKGA nhỏ, dùng cùng bộ
 * giải mã/validator. `boxCodes` giới hạn thùng được dùng (null = mọi thùng),
 * `stock` = tồn còn lại sau khi trừ các kiện KHÔNG thuộc cặp.
 */
function resolveSubset(
  pair: SolvedParcel[],
  units: PackingUnit[],
  variants: Variant[][],
  ctx: DecodeContext,
  evaluateWith: EvaluateWith,
  compare: (a: Evaluated, b: Evaluated) => number,
  options: {
    stock: Map<string, number> | undefined;
    boxCodes: Set<string> | null;
    maxEvaluations: number;
    seed: number;
  },
): { value: Evaluated; evaluations: number } {
  const keyIndex = new Map(units.map((u, i) => [u.item_key, i]));
  const idxs = pair
    .flatMap((p) => p.placements.map((q) => keyIndex.get(q.item_key)))
    .filter((i): i is number => i !== undefined)
    .sort((a, b) => a - b);
  const subUnits = idxs.map((i) => units[i]).filter((u): u is PackingUnit => u !== undefined);
  const allow = (b: BoxSpec): boolean => options.boxCodes === null || options.boxCodes.has(b.code);
  const subCtx: DecodeContext = {
    ...ctx,
    units: subUnits,
    variants: idxs.map((i) => variants[i] ?? []),
    boxesBySizeDesc: ctx.boxesBySizeDesc.filter(allow),
    boxesByCostAsc: ctx.boxesByCostAsc.filter(allow),
    stock: options.stock,
  };
  const seeds: Float64Array[] = [];
  for (let o = 0; o < SEED_ORDERINGS; o += 1) seeds.push(seedFromOrder(orderUnits(o, subUnits), subUnits));
  const sub = runBrkga<Evaluated>(
    nKeys(subUnits.length),
    evaluateWith(subCtx),
    compare,
    {
      ...DEFAULT_BRKGA,
      populationSize: 30,
      stallGenerations: 10,
      maxEvaluations: options.maxEvaluations,
    },
    mulberry32(options.seed),
    seeds,
  );
  return { value: sub.value, evaluations: sub.evaluations };
}

/** Tồn còn lại cho cặp kiện: tồn của đơn trừ các kiện còn lại của kế hoạch. */
function stockWithout(ctx: DecodeContext, rest: SolvedParcel[]): Map<string, number> | undefined {
  if (!ctx.stock) return undefined;
  const stock = new Map(ctx.stock);
  for (const p of rest) stock.set(p.box.code, (stock.get(p.box.code) ?? 0) - 1);
  return stock;
}

/**
 * Gộp cặp kiện: lần lượt giải lại hợp của từng cặp kiện (vơi nhất trước)
 * bằng một BRKGA nhỏ (cùng bộ giải mã, cùng validator), nhận khi cả kế
 * hoạch tốt hơn theo mục tiêu bậc. Lặp tới khi không cải thiện hoặc hết ngân sách.
 */
function mergeParcels(
  start: Evaluated,
  units: PackingUnit[],
  variants: Variant[][],
  ctx: DecodeContext,
  evaluateWith: EvaluateWith,
  compare: (a: Evaluated, b: Evaluated) => number,
  seed: number,
): { best: Evaluated; evaluations: number } {
  let best = start;
  let evaluations = 0;
  let round = 0;
  let improved = true;
  while (improved && best.parcels.length >= 2 && evaluations < MERGE_MAX_EVALUATIONS) {
    improved = false;
    const current = best;
    // Mọi cặp, cặp vơi nhất (tổng độ đầy nhỏ) trước — trước đây chỉ ghép kiện vơi nhất (audit F4).
    const pairs: [number, number][] = [];
    for (let i = 0; i < current.parcels.length; i += 1)
      for (let j = i + 1; j < current.parcels.length; j += 1) pairs.push([i, j]);
    const fill = (i: number): number => current.parcels[i]?.fill_ratio ?? 0;
    pairs.sort((a, b) => fill(a[0]) + fill(a[1]) - (fill(b[0]) + fill(b[1])) || a[0] - b[0] || a[1] - b[1]);
    for (const [least, other] of pairs) {
      if (evaluations >= MERGE_MAX_EVALUATIONS) break;
      const pair = [current.parcels[least], current.parcels[other]].filter(
        (p): p is SolvedParcel => p !== undefined,
      );
      const rest = current.parcels.filter((_p, i) => i !== least && i !== other);
      round += 1;
      const sub = resolveSubset(pair, units, variants, ctx, evaluateWith, compare, {
        stock: stockWithout(ctx, rest),
        boxCodes: null,
        maxEvaluations: Math.min(MERGE_PAIR_EVALUATIONS, MERGE_MAX_EVALUATIONS - evaluations),
        seed: (seed ^ Math.imul(round, 0x9e3779b1)) >>> 0,
      });
      evaluations += sub.evaluations;
      if (sub.value.unplacedIdx.length > 0) continue;
      const parcels = [...rest, ...sub.value.parcels];
      const candidate: Evaluated = {
        parcels,
        unplacedIdx: [],
        objective: objectiveOf(parcels, 0),
      };
      if (compare(candidate, current) < 0) {
        best = candidate;
        improved = true;
        break;
      }
    }
  }
  return { best, evaluations };
}

/** Tải chuẩn hoá của 1 kiện (cân/tổng cân + thể tích/tổng thể tích) — cùng thước đo với `objectiveOf().imbalance`. */
function loadShares(parcels: SolvedParcel[]): number[] {
  const weights = parcels.map((p) => p.items_weight_g);
  const volumes = parcels.map((p) => p.placements.reduce((s, q) => s + q.dx * q.dy * q.dz, 0));
  const tw = weights.reduce((a, b) => a + b, 0) || 1;
  const tv = volumes.reduce((a, b) => a + b, 0) || 1;
  return parcels.map((_p, i) => (weights[i] ?? 0) / tw + (volumes[i] ?? 0) / tv);
}

/**
 * Chia đều: thử giải lại cặp (kiện nặng nhất, kiện nhẹ nhất), rồi (nặng nhất,
 * nhẹ nhì)… CHỈ với các mã thùng cặp đó đang dùng và đúng số lượng đó — nên
 * không bao giờ thêm kiện hay đổi sang thùng đắt hơn. Nhận khi cả kế hoạch tốt
 * hơn theo mục tiêu bậc (thực tế: cùng số kiện/tiền/cân quy đổi/số gập, lệch
 * tải giảm). Lặp tới khi không cải thiện hoặc hết ngân sách (xác định).
 */
function balanceParcels(
  start: Evaluated,
  units: PackingUnit[],
  variants: Variant[][],
  ctx: DecodeContext,
  evaluateWith: EvaluateWith,
  compare: (a: Evaluated, b: Evaluated) => number,
  seed: number,
): { best: Evaluated; evaluations: number } {
  let best = start;
  let evaluations = 0;
  let round = 0;
  let improved = true;
  while (improved && evaluations < BALANCE_MAX_EVALUATIONS) {
    improved = false;
    const current = best;
    const shares = loadShares(current.parcels);
    const byLoad = shares
      .map((share, i) => ({ i, share }))
      .sort((a, b) => b.share - a.share || a.i - b.i)
      .map((x) => x.i);
    const heaviest = byLoad[0];
    if (heaviest === undefined) break;
    for (const other of [...byLoad.slice(1)].reverse()) {
      if (evaluations >= BALANCE_MAX_EVALUATIONS) break;
      const pair = [current.parcels[heaviest], current.parcels[other]].filter(
        (p): p is SolvedParcel => p !== undefined,
      );
      const rest = current.parcels.filter((_p, i) => i !== heaviest && i !== other);
      // Đúng các thùng cặp đang dùng, đúng số lượng → không thể đắt hơn hay thêm kiện.
      const pairStock = new Map<string, number>();
      for (const p of pair) pairStock.set(p.box.code, (pairStock.get(p.box.code) ?? 0) + 1);
      round += 1;
      const sub = resolveSubset(pair, units, variants, ctx, evaluateWith, compare, {
        stock: pairStock,
        boxCodes: new Set(pairStock.keys()),
        maxEvaluations: Math.min(BALANCE_PAIR_EVALUATIONS, BALANCE_MAX_EVALUATIONS - evaluations),
        seed: (seed ^ Math.imul(round + 7919, 0x85ebca6b)) >>> 0,
      });
      evaluations += sub.evaluations;
      if (sub.value.unplacedIdx.length > 0) continue;
      const parcels = [...rest, ...sub.value.parcels];
      const candidate: Evaluated = { parcels, unplacedIdx: [], objective: objectiveOf(parcels, 0) };
      if (compare(candidate, current) < 0) {
        best = candidate;
        improved = true;
        break;
      }
    }
  }
  return { best, evaluations };
}
