import type { BoxSpec, PackingUnit } from '../../packaging/engine/types';
import type { PlanStockSuggestion } from '../schemas/packing-plan.schema';
import { suggestStock } from '../utils/stock-suggestion.util';
import { compareBoxes, type BoxComparison, type CompareBoxesOptions } from './box-comparison';
import { applyBoxPreference, type BoxPreferenceRule } from './box-preference';
import { solveWithMailers, type MailerSolveOptions } from './solve-with-mailers';
import type { SolvedParcel, SolveOptions, SolveResult } from './types';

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
  let result = solveWithMailers(units, boxes, solveOptions, mailerOptions);
  // AOFP-490 — luật ưu tiên thùng học từ góp ý nhân viên (Admin đã duyệt), cùng tập loại sản phẩm.
  if (preference) {
    const tried = applyBoxPreference(units, boxes, solveOptions, mailerOptions, result, preference);
    result = tried.note ? { ...tried.result, explanation: [...tried.result.explanation, tried.note] } : tried.result;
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
  const suggestion = suggestStock(units, boxes, result, stock, solveOptions);
  return { result, comparisons, suggestion };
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
