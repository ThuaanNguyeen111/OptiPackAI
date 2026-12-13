import type { MailerFitOptions } from '../../packaging/engine/mailer-fit';
import type { BoxSpec, MailerSpec, MaterialPlanning, PackingUnit } from '../../packaging/engine/types';
import {
  DEFAULT_CHARGE_RULE,
  firstObjectiveDifference,
  objectiveOf,
  type ChargeRule,
} from './objective';
import { solveOrder } from './solve-order';
import { packIntoMailers } from './solve-with-mailers';
import type { FeeEstimate, Objective, SolvePreference, SolvedParcel } from './types';
import { formatDimsMmAsCm, formatGAsKg } from '../../../common/utils/measure-format.util';

/**
 * ===================================================================
 * Bảng so sánh thùng cho 1 kiện (05/11/2026) — hàm thuần
 * ===================================================================
 * Trả lời câu hỏi "vì sao thùng này mà không phải thùng khác": xếp ĐÚNG các
 * món của kiện vào từng loại thùng (cùng bộ giải + validator), rồi:
 *  - THỨ HẠNG theo đúng luật bậc của bộ giải (`firstObjectiveDifference`) —
 *    đây là quyết định thật, không phải điểm.
 *  - ĐIỂM 0–10 có trọng số (cân tính cước, giá bao bì, lấp đầy, gập) để người
 *    xem so nhanh. Điểm chỉ là thước đo tham khảo: khi điểm tổng ngược thứ
 *    hạng, `scores_consistent = false` và câu tóm tắt nói rõ — không sửa số.
 *  - Mỗi dòng có câu kết luận: thua/hơn thùng đang chọn ở bậc nào, hoặc vì
 *    sao không dùng được (không vừa, quá tải, hết tồn, bị loại).
 * ===================================================================
 */

export interface BoxComparisonWeights {
  billable: number;
  packaging: number;
  fill: number;
  handling: number;
}

/** Trọng số điểm tổng — cước nặng nhất vì là khoản tiền lớn nhất (PACKAGING_STANDARD §2). */
export const DEFAULT_COMPARISON_WEIGHTS: BoxComparisonWeights = {
  billable: 0.4,
  packaging: 0.3,
  fill: 0.2,
  handling: 0.1,
};

/** Ngân sách giải cho mỗi thùng thay thế (đơn > 3 món; ≤ 3 món vét cạn). */
export const COMPARISON_MAX_EVALUATIONS = 400;

export interface BoxComparisonCriteria {
  /** 10 = cân tính cước thấp nhất trong các thùng dùng được. */
  billable: number;
  /** 10 = giá thùng + vật tư thấp nhất. */
  packaging: number;
  /** 10 = lấp đầy cao nhất (ít khoảng trống thừa). */
  fill: number;
  /** 10 = không phải gập món nào. */
  handling: number;
}

export interface BoxComparisonRow {
  box_code: string;
  box_name: string;
  kind: 'box' | 'mailer';
  is_chosen: boolean;
  /** true = xếp vừa (1 hoặc nhiều thùng cùng loại), đủ tồn, không bị loại. */
  eligible: boolean;
  /** (08/11/2026) Số thùng loại này cần để chứa hết các món; null = không xếp được. */
  parcels: number | null;
  /** 1 = tốt nhất theo luật bậc; null = không dùng được. */
  rank: number | null;
  /** Điểm tổng 0–10 (1 chữ số thập phân); 0 khi không dùng được. */
  score: number;
  criteria: BoxComparisonCriteria | null;
  billable_weight_g: number | null;
  packaging_cost_vnd: number | null;
  fill_ratio: number | null;
  folds: number | null;
  estimated_weight_g: number | null;
  /** Số thùng trống còn lại; null = không xét tồn. */
  available: number | null;
  verdict: string;
  /** AOFP-348: bậc đầu tiên thua thùng xếp ngay trên — lý do của thứ hạng; null = hạng 1 / không dùng được. */
  rank_reason: string | null;
}

export interface BoxComparison {
  prefer: SolvePreference;
  weights: BoxComparisonWeights;
  rows: BoxComparisonRow[];
  /** false = có thùng điểm cao hơn thùng xếp trên nó (điểm chỉ tham khảo). */
  scores_consistent: boolean;
  summary: string;
}

export interface CompareBoxesOptions {
  /** Tồn trống cho thùng THAY THẾ (đã trừ các kiện khác); bỏ qua = không xét tồn. */
  availability?: Map<string, number>;
  materials?: MaterialPlanning;
  charge?: ChargeRule;
  /** Biểu cước ước tính (bậc tổng tiền); bỏ qua = mặc định. */
  fee?: FeeEstimate;
  prefer?: SolvePreference;
  excludeBoxCodes?: string[];
  weights?: BoxComparisonWeights;
  maxEvaluations?: number;
  /** 12/12/2026 — kiện túi niêm phong chỉ so với các túi này (cùng loại), không so với thùng. */
  mailers?: MailerSpec[];
  mailerFit?: MailerFitOptions;
}

interface Candidate {
  box: BoxSpec;
  isChosen: boolean;
  /** 1 kiện, hoặc nhiều kiện cùng loại thùng khi 1 thùng không chứa hết. */
  parcels: SolvedParcel[] | null;
  objective: Objective | null;
  available: number | null;
  ineligibleReason: string | null;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const vnd = (n: number): string => `${Math.round(n).toLocaleString('vi-VN')}đ`;
const grams = (n: number): string => formatGAsKg(n);
const packagingCost = (p: SolvedParcel): number => (p.box.price_vnd ?? 0) + p.materials_cost_vnd;
const foldsOf = (p: SolvedParcel): number => p.placements.filter((q) => q.folded === true).length;
const sumOf = (ps: SolvedParcel[], f: (p: SolvedParcel) => number): number => ps.reduce((s, p) => s + f(p), 0);

/** Số liệu gộp của một phương án (1 hay nhiều kiện): lấp đầy = thể tích hàng ÷ tổng lòng thùng. */
function totalsOf(ps: SolvedParcel[]): {
  billable: number;
  packaging: number;
  fill: number;
  folds: number;
  estimated: number;
} {
  const boxes = sumOf(ps, (p) => p.box.inner.length_mm * p.box.inner.width_mm * p.box.inner.height_mm);
  const goods = sumOf(ps, (p) => p.placements.reduce((s, q) => s + q.dx * q.dy * q.dz, 0));
  return {
    billable: sumOf(ps, (p) => p.billable_weight_g),
    packaging: sumOf(ps, packagingCost),
    fill: boxes > 0 ? goods / boxes : 0,
    folds: sumOf(ps, foldsOf),
    estimated: sumOf(ps, (p) => p.estimated_package_weight_g),
  };
}

/** Tỉ lệ "nhỏ hơn là tốt" → 0–10 so với giá trị tốt nhất. */
function lowerIsBetter(value: number, best: number): number {
  if (value <= 0) return 10;
  return Math.min(10, (10 * best) / value);
}

const TIER_LABEL: Record<keyof Objective, string> = {
  unplaced: 'số món xếp được',
  parcels: 'số kiện',
  billable_g: 'cân tính cước',
  est_total_vnd: 'tổng tiền ước tính (cước + bao bì)',
  packaging_cost_vnd: 'giá thùng + vật tư',
  volumetric_g: 'cân quy đổi',
  fill: 'độ lấp đầy',
  folds: 'số món phải gập',
  imbalance: 'độ lệch tải',
  cog: 'độ vững (trọng tâm)',
};

function tierValue(tier: keyof Objective, n: number): string {
  if (tier === 'billable_g' || tier === 'volumetric_g') return grams(n);
  if (tier === 'packaging_cost_vnd' || tier === 'est_total_vnd') return vnd(n);
  if (tier === 'cog' || tier === 'imbalance' || tier === 'fill') return `${String(Math.round(n * 100))}%`;
  return String(n);
}

/** "cân tính cước 1.500 g so với 500 g" — bậc đầu tiên hai thùng khác nhau. */
function describeDifference(row: Objective, ref: Objective, prefer: SolvePreference): string | null {
  const diff = firstObjectiveDifference(row, ref, prefer);
  if (!diff) return null;
  return `${TIER_LABEL[diff.tier]} ${tierValue(diff.tier, diff.a)} so với ${tierValue(diff.tier, diff.b)}`;
}

const dimsText = (b: BoxSpec): string =>
  formatDimsMmAsCm(b.inner.length_mm, b.inner.width_mm, b.inner.height_mm);

/**
 * Xếp các món vào đúng 1 thùng. Lý do "không dùng được" ưu tiên điều kiện CHẮC
 * CHẮN (quá cỡ, quá tải) trước câu chung của bộ giải; xếp vừa mà hết tồn vẫn
 * trả số liệu để người xem biết "nếu kho có thùng thì thế nào".
 */
function evaluateAlternative(
  units: PackingUnit[],
  box: BoxSpec,
  available: number | null,
  options: CompareBoxesOptions,
): { parcels: SolvedParcel[] | null; reason: string | null } {
  if ((options.excludeBoxCodes ?? []).includes(box.code)) {
    return { parcels: null, reason: 'Đã bị loại khỏi lần tính này (chọn bỏ thùng khi tính lại).' };
  }
  const solved = solveOrder(units, [box], {
    materials: options.materials,
    charge: options.charge,
    ...(options.fee && { fee: options.fee }),
    maxEvaluations: options.maxEvaluations ?? COMPARISON_MAX_EVALUATIONS,
  });
  const skuOf = (key: string): string => units.find((u) => u.item_key === key)?.sku ?? key;
  const tooLarge = solved.unplaced.find((u) => u.code === 'ITEM_TOO_LARGE');
  if (tooLarge) {
    return {
      parcels: null,
      reason: `Món ${skuOf(tooLarge.item_key)} không vừa lòng thùng ${dimsText(box)} (mọi hướng, kể cả khi gập).`,
    };
  }
  const tooHeavy = solved.unplaced.find((u) => u.code === 'ITEM_TOO_HEAVY');
  if (tooHeavy) {
    const weight = units.find((u) => u.item_key === tooHeavy.item_key)?.weight_g ?? 0;
    return {
      parcels: null,
      reason: `Món ${skuOf(tooHeavy.item_key)} nặng ${grams(weight)} vượt tải ${grams(box.max_load_g)} của thùng.`,
    };
  }
  // (08/11/2026) 1 thùng không chứa hết thì chia nhiều thùng CÙNG loại để vẫn có số liệu so sánh.
  if (solved.status !== 'ok' || solved.parcels.length === 0) {
    return { parcels: null, reason: `Bộ giải không xếp được hết ${String(units.length)} món vào thùng này.` };
  }
  const need = solved.parcels.length;
  if (available !== null && available < need) {
    return {
      parcels: solved.parcels,
      reason:
        need === 1
          ? 'Xếp vừa nhưng kho đã hết thùng trống.'
          : `Cần ${String(need)} thùng nhưng kho chỉ còn ${String(available)}.`,
    };
  }
  return { parcels: solved.parcels, reason: null };
}

export function compareBoxes(
  units: PackingUnit[],
  catalog: BoxSpec[],
  chosen: SolvedParcel,
  options: CompareBoxesOptions = {},
): BoxComparison {
  const prefer = options.prefer ?? 'fewest_parcels';
  const weights = options.weights ?? DEFAULT_COMPARISON_WEIGHTS;
  const charge = options.charge ?? DEFAULT_CHARGE_RULE;
  const stock = options.availability;

  const candidates: Candidate[] = [
    {
      box: chosen.box,
      isChosen: true,
      parcels: [chosen],
      objective: objectiveOf([chosen], 0),
      available: stock ? Math.max(0, stock.get(chosen.box.code) ?? 0) : null,
      ineligibleReason: null,
    },
  ];
  if (chosen.box.kind === 'mailer') {
    for (const mailer of options.mailers ?? []) {
      if (mailer.code === chosen.box.code) continue;
      const available = stock ? Math.max(0, stock.get(mailer.code) ?? 0) : null;
      const parcels = packIntoMailers(units, [mailer], { fit: options.mailerFit, charge, materials: options.materials, fee: options.fee });
      const [first] = parcels ?? [];
      candidates.push({
        box: first?.box ?? { code: mailer.code, name: mailer.name, kind: 'mailer', inner: { length_mm: 0, width_mm: 0, height_mm: 0 }, outer: { length_mm: 0, width_mm: 0, height_mm: 0 }, tare_g: mailer.tare_g, max_load_g: mailer.max_load_g, price_vnd: mailer.price_vnd },
        isChosen: false,
        parcels,
        objective: parcels ? objectiveOf(parcels, 0) : null,
        available,
        ineligibleReason: !parcels
          ? 'Chồng hàng không vừa túi này (quá rộng, quá dày hoặc quá nặng).'
          : available !== null && available < parcels.length
            ? 'Vừa túi nhưng kho đã hết túi trống.'
            : null,
      });
    }
  }
  for (const box of chosen.box.kind === 'mailer' ? [] : catalog) {
    if (box.code === chosen.box.code) continue;
    const available = stock ? Math.max(0, stock.get(box.code) ?? 0) : null;
    const { parcels, reason } = evaluateAlternative(units, box, available, { ...options, charge });
    candidates.push({
      box,
      isChosen: false,
      parcels,
      objective: parcels ? objectiveOf(parcels, 0) : null,
      available,
      ineligibleReason: reason,
    });
  }

  const eligible = candidates.filter(
    (c): c is Candidate & { parcels: SolvedParcel[]; objective: Objective } =>
      c.ineligibleReason === null && c.parcels !== null && c.objective !== null,
  );
  const totals = new Map(eligible.map((c) => [c, totalsOf(c.parcels)]));
  const all = [...totals.values()];
  const bestBillable = Math.min(...all.map((t) => t.billable));
  const bestPackaging = Math.min(...all.map((t) => t.packaging));
  const bestFill = Math.max(...all.map((t) => t.fill));
  const unitCount = Math.max(1, units.length);

  const ranked = [...eligible].sort((a, b) => {
    const diff = firstObjectiveDifference(a.objective, b.objective, prefer);
    if (diff) return diff.sign;
    return Number(b.isChosen) - Number(a.isChosen) || a.box.code.localeCompare(b.box.code);
  });
  const chosenObjective = candidates[0]?.objective ?? objectiveOf([chosen], 0);

  const rows: BoxComparisonRow[] = ranked.map((c, i) => {
    const t = totals.get(c) ?? totalsOf(c.parcels);
    const objective = c.objective;
    const n = c.parcels.length;
    const criteria: BoxComparisonCriteria = {
      billable: round1(lowerIsBetter(t.billable, bestBillable)),
      packaging: round1(lowerIsBetter(t.packaging, bestPackaging)),
      fill: round1(bestFill > 0 ? (10 * t.fill) / bestFill : 10),
      handling: round1(10 * (1 - t.folds / unitCount)),
    };
    const score = round1(
      weights.billable * criteria.billable +
        weights.packaging * criteria.packaging +
        weights.fill * criteria.fill +
        weights.handling * criteria.handling,
    );
    let verdict: string;
    if (c.isChosen) {
      verdict = 'Thùng đang chọn.';
    } else {
      const diff = firstObjectiveDifference(objective, chosenObjective, prefer);
      const why = describeDifference(objective, chosenObjective, prefer);
      verdict =
        diff === null || why === null
          ? `Ngang thùng ${chosen.box.code} ở mọi tiêu chí.`
          : diff.sign > 0
            ? `Thua thùng ${chosen.box.code}: ${why}.`
            : n > 1
              ? `Tốt hơn thùng ${chosen.box.code}: ${why} — nhưng phải tách thành ${String(n)} kiện (tính lại để áp dụng).`
              : `Tốt hơn thùng ${chosen.box.code}: ${why} — có thể đổi thùng cho kiện này.`;
      if (n > 1 && diff !== null && diff.sign > 0) verdict = `Cần ${String(n)} thùng. ${verdict}`;
    }
    const above = i > 0 ? ranked[i - 1] : undefined;
    const lost = above ? describeDifference(objective, above.objective, prefer) : null;
    const rankReason = above
      ? `Xếp sau ${above.box.code}: ${lost ?? 'ngang mọi tiêu chí, xếp theo mã'}.`
      : null;
    return {
      box_code: c.box.code,
      box_name: c.box.name,
      kind: c.box.kind ?? 'box',
      is_chosen: c.isChosen,
      eligible: true,
      parcels: n,
      rank: i + 1,
      score,
      criteria,
      billable_weight_g: t.billable,
      packaging_cost_vnd: t.packaging,
      fill_ratio: t.fill,
      folds: t.folds,
      estimated_weight_g: t.estimated,
      available: c.available,
      verdict,
      rank_reason: rankReason,
    };
  });

  for (const c of candidates) {
    if (c.ineligibleReason === null) continue;
    const t = c.parcels ? totalsOf(c.parcels) : null;
    rows.push({
      box_code: c.box.code,
      box_name: c.box.name,
      kind: c.box.kind ?? 'box',
      is_chosen: false,
      eligible: false,
      parcels: c.parcels?.length ?? null,
      rank: null,
      score: 0,
      criteria: null,
      billable_weight_g: t?.billable ?? null,
      packaging_cost_vnd: t?.packaging ?? null,
      fill_ratio: t?.fill ?? null,
      folds: t?.folds ?? null,
      estimated_weight_g: t?.estimated ?? null,
      available: c.available,
      verdict: c.ineligibleReason,
      rank_reason: null,
    });
  }

  const scoresConsistent = rows
    .filter((r) => r.eligible)
    .every((r, i, all) => i === 0 || r.score <= (all[i - 1]?.score ?? Number.POSITIVE_INFINITY));

  return {
    prefer,
    weights,
    rows,
    scores_consistent: scoresConsistent,
    summary: summarize(rows, scoresConsistent, prefer),
  };
}

const scoreText = (n: number): string => `${String(n).replace('.', ',')}/10`;
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

const PREFER_RULE: Record<SolvePreference, string> = {
  fewest_parcels: 'số kiện → cân tính cước → giá thùng + vật tư → cân quy đổi → số món gập',
  cheapest: 'cân tính cước → giá thùng + vật tư → số kiện → cân quy đổi → số món gập',
  lowest_total_vnd: 'tổng tiền ước tính (cước + bao bì + vật tư) → số kiện → cân tính cước → giá thùng + vật tư → cân quy đổi → số món gập',
  fullest: 'số kiện → độ lấp đầy (cao hơn trước) → cân tính cước → giá thùng + vật tư → cân quy đổi → số món gập; nhiều kiện hơn chỉ khi vừa đầy hơn vừa rẻ hơn',
};

/** Câu tóm tắt cho mục "Vì sao chọn thùng này?". */
function summarize(rows: BoxComparisonRow[], consistent: boolean, prefer: SolvePreference): string {
  const ranked = rows.filter((r) => r.eligible);
  const chosen = ranked.find((r) => r.is_chosen);
  const [top, next] = ranked;
  const unusable = rows.length - ranked.length;
  const parts: string[] = [];
  if (!chosen || !top) return 'Chưa có thùng nào xếp vừa để so sánh.';
  if (top.is_chosen) {
    if (next) {
      parts.push(
        `Chọn thùng ${chosen.box_code} (${scoreText(chosen.score)}): đứng đầu theo luật ưu tiên (${PREFER_RULE[prefer]}). ` +
          `Xếp sau: ${next.box_code} (${scoreText(next.score)}) — ${lowerFirst(next.verdict.replace(/\.$/, ''))}.`,
      );
    } else {
      parts.push(`Chọn thùng ${chosen.box_code} (${scoreText(chosen.score)}): là thùng duy nhất dùng được.`);
    }
  } else {
    parts.push(
      `Thùng đang dùng ${chosen.box_code} (${scoreText(chosen.score)}) xếp hạng ${String(chosen.rank)}; ` +
        `thùng ${top.box_code} (${scoreText(top.score)}) tốt hơn theo luật ưu tiên — có thể đổi thùng cho kiện này.`,
    );
  }
  if (unusable > 0) parts.push(`${String(unusable)} thùng khác không dùng được (xem lý do từng dòng).`);
  if (!consistent) {
    parts.push(
      'Lưu ý: điểm tổng chỉ để so nhanh; thứ hạng theo luật ưu tiên của bộ giải nên có thùng điểm cao hơn mà vẫn xếp sau.',
    );
  }
  return parts.join(' ');
}
