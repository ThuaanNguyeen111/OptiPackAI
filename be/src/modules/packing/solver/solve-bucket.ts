import type { BoxSpec, PackingUnit } from '../../packaging/engine/types';
import type { PlanStockSuggestion } from '../schemas/packing-plan.schema';
import { suggestStock } from '../utils/stock-suggestion.util';
import { compareBoxes, type BoxComparison, type CompareBoxesOptions } from './box-comparison';
import { applyBoxPreference, type BoxPreferenceRule } from './box-preference';
import { solveWithMailers, type MailerSolveOptions } from './solve-with-mailers';
import { objectiveOf } from './objective';
import type { ProofLabel, SolvedParcel, SolveOptions, SolveResult } from './types';

/**
 * AOFP-681 — toàn bộ phần TÍNH NẶNG của 1 bài (1 đơn, hoặc nhiều đơn AURELLE cùng người nhận) khi lập kế hoạch:
 * giải → áp góp ý đã duyệt → bảng so sánh thùng từng kiện → gợi ý kho. Hàm thuần, đầu vào/ra chỉ là dữ liệu
 * (không hàm, không class) để chạy được trong worker thread (solve-bucket.runner.ts) mà không chặn API.
 */
export interface BucketInput {
  units: PackingUnit[];
  boxes: BoxSpec[];
  /** `availability` = tồn trống của bài này (đã trừ các bài trước). */
  solveOptions: SolveOptions & { availability: Map<string, number> };
  mailerOptions: MailerSolveOptions;
  preference: BoxPreferenceRule | null;
  /** Tuỳ chọn bảng so sánh thùng (trừ tồn — tính theo từng kiện). */
  compare: Omit<CompareBoxesOptions, 'availability'>;
  /** AOFP-763 — ước tính chạy thử chỉ cần lời giải: bỏ bảng so sánh thùng và gợi ý kho (phần tốn thời gian nhất). */
  skipCompare?: boolean;
}

export interface BucketOutput {
  result: SolveResult;
  /** Bảng so sánh thùng, cùng thứ tự `result.parcels`. */
  comparisons: BoxComparison[];
  suggestion: PlanStockSuggestion | null;
}

export function solveBucket(input: BucketInput): BucketOutput {
  const { units, boxes, solveOptions, mailerOptions, preference } = input;
  const solveNormally = (part: PackingUnit[], options: SolveOptions): SolveResult => {
    const normal = solveWithMailers(part, boxes, options, mailerOptions);
    // AOFP-490 — luật ưu tiên thùng học từ góp ý nhân viên (Admin đã duyệt), cùng tập loại sản phẩm.
    if (!preference) return normal;
    const tried = applyBoxPreference(part, boxes, options, mailerOptions, normal, preference);
    return tried.note ? { ...tried.result, explanation: [...tried.result.explanation, tried.note] } : tried.result;
  };

  // AOFP-763 — món có hộp hãng luôn là kiện riêng: giải phần còn lại như thường, rồi mỗi món hộp hãng một bài một món
  // (thùng ngoài = thùng nhỏ nhất vừa món), trừ dần tồn thùng để hai kiện không giành một thùng cuối.
  const branded = units.filter((u) => u.brand_box === true);
  const rest = branded.length === 0 ? units : units.filter((u) => u.brand_box !== true);
  let result: SolveResult;
  /** Phần giải như thường (không gồm món hộp hãng): gợi ý kho chỉ xét phần này. */
  let main: SolveResult | null;
  if (branded.length === 0) {
    result = main = solveNormally(units, solveOptions);
  } else {
    const stock = new Map(solveOptions.availability);
    const take = (solved: SolveResult): SolveResult => {
      for (const p of solved.parcels) stock.set(p.box.code, (stock.get(p.box.code) ?? 0) - 1);
      return solved;
    };
    main = rest.length > 0 ? take(solveNormally(rest, { ...solveOptions, availability: stock })) : null;
    const singles = branded.map((u) => take(solveWithMailers([u], boxes, { ...solveOptions, availability: new Map(stock) }, mailerOptions)));
    result = mergeBrandBoxResults(main, singles);
  }
  if (input.skipCompare) return { result, comparisons: [], suggestion: null };
  const stock = solveOptions.availability;
  const byKey = new Map(units.map((u) => [u.item_key, u]));
  const comparisons = result.parcels.map((p, index) =>
    compareBoxes(unitsOfSolved(p, byKey), boxes, p, {
      ...input.compare,
      availability: stockForAlternatives(stock, result.parcels, index),
    }),
  );
  // Gợi ý kho thùng: chỉ khi kho thiếu thùng vừa hơn mới làm phương án xấu đi.
  const suggestion = main ? suggestStock(rest, boxes, main, stock, solveOptions) : null;
  return { result, comparisons, suggestion };
}

const PROOF_RANK: Record<ProofLabel, number> = { optimal_global: 2, optimal_in_model: 1, heuristic: 0 };

/**
 * Ghép lời giải phần thường với các kiện hộp hãng thành một kết quả của cả bài. Số kiện tối thiểu cộng lại được vì món hộp hãng
 * BẮT BUỘC đứng riêng. `open_candidates` để rỗng: CP-SAT xét cả bài nên có thể gộp món hộp hãng với đồ khác.
 */
export function mergeBrandBoxResults(main: SolveResult | null, singles: SolveResult[]): SolveResult {
  const parts = main ? [main, ...singles] : singles;
  const parcels = parts.flatMap((p) => p.parcels);
  const unplaced = parts.flatMap((p) => p.unplaced);
  const [first] = parts;
  if (!first) throw new Error('mergeBrandBoxResults cần ít nhất một lời giải');
  return {
    status: unplaced.length === 0 ? 'ok' : parcels.length === 0 ? 'no_fit' : 'partial',
    parcels,
    unplaced,
    lower_bound_parcels: parts.reduce((sum, p) => sum + p.lower_bound_parcels, 0),
    proof: parts.reduce<ProofLabel>((worst, p) => (PROOF_RANK[p.proof] < PROOF_RANK[worst] ? p.proof : worst), 'optimal_global'),
    strategy: first.strategy,
    objective: objectiveOf(parcels, unplaced.length),
    explanation: [
      ...(main?.explanation ?? []),
      `${String(singles.length)} món có hộp hãng được đóng riêng, mỗi món một kiện, không đóng chung với đồ khác để hộp hãng không móp, trầy (PACKAGING_STANDARD §12).`,
    ],
    open_candidates: [],
    stats: {
      evaluations: parts.reduce((sum, p) => sum + p.stats.evaluations, 0),
      generations: parts.reduce((sum, p) => sum + p.stats.generations, 0),
      computation_ms: parts.reduce((sum, p) => sum + p.stats.computation_ms, 0),
    },
    search: main?.search,
  };
}

/** Món gốc của 1 kiện vừa giải, theo thứ tự đặt. */
export function unitsOfSolved(solved: SolvedParcel, byKey: ReadonlyMap<string, PackingUnit>): PackingUnit[] {
  return solved.placements.map((q) => byKey.get(q.item_key)).filter((u): u is PackingUnit => u !== undefined);
}

/**
 * Tồn trống cho THÙNG THAY THẾ của kiện `index`: tồn đầu vào trừ các kiện KHÁC trong
 * cùng danh sách đang dùng mã đó (kiện này đổi thùng thì trả lại thùng của chính nó).
 */
export function stockForAlternatives(
  stock: ReadonlyMap<string, number> | undefined,
  parcels: readonly { box: { code: string } }[],
  index: number,
): Map<string, number> | undefined {
  if (!stock) return undefined;
  const left = new Map(stock);
  parcels.forEach((p, i) => {
    if (i !== index) left.set(p.box.code, (left.get(p.box.code) ?? 0) - 1);
  });
  return left;
}
