import { formatDimsMmAsCm, formatGAsKg, formatMmAsCm } from '../../../common/utils/measure-format.util';
import { foldCount, foldFields, foldTimes, minSupportPct, orientedDims } from '../../packaging/engine/units';
import { computeLoadsOnTop, validateCandidate } from '../../packaging/engine/validator';
import type { BoxSpec, MaterialLine, MaterialPlanning, PackingUnit, Placement, Violation, ViolationCode } from '../../packaging/engine/types';
import {
  DEFAULT_CHARGE_RULE,
  describeDifference,
  firstObjectiveDifference,
  objectiveOf,
  summarizePlacements,
  type ChargeRule,
} from './objective';
import type { Objective, SolvedParcel, SolvePreference } from './types';
import { variantsOf } from './solve-order';

/**
 * ===================================================================
 * AOFP-699 — "Vì sao xếp thế này mà không xếp thế kia" (hàm thuần)
 * ===================================================================
 * Bảng so sánh thùng trả lời "vì sao thùng này". Ở đây giữ NGUYÊN thùng, dựng
 * vài cách xếp khác từ chính kiện đã chọn (đè lên hàng dễ vỡ, hàng cứng lên đồ
 * mềm, bớt gập, xoay, lật đối xứng, bỏ vật tư), cho qua validator độc lập rồi
 * chấm theo đúng luật bậc của bộ giải. Kết luận không ép: sai luật / thua ở
 * bậc nào / ngang bằng / tốt hơn (= bộ giải bỏ sót, nên tính lại).
 * ===================================================================
 */

export type AlternativeKind =
  | 'chosen'
  | 'stack_on_fragile'
  | 'hard_on_soft'
  | 'less_fold'
  | 'rotate'
  | 'mirror'
  | 'drop_material'
  | 'other_box'
  | 'greedy';

export type AlternativeVerdict = 'chosen' | 'invalid' | 'worse' | 'tie' | 'better';

export interface ArrangementAlternative {
  kind: AlternativeKind;
  /** Cách xếp thay thế, bằng lời. */
  title: string;
  verdict: AlternativeVerdict;
  /** Vì sao: luật bị vi phạm, bậc thua/hơn, hoặc vì sao ngang bằng. */
  reason: string;
  /** Mã lỗi validator (rỗng khi hợp lệ). */
  violation_codes: ViolationCode[];
  /** Độ lấp đầy của cách thay thế khi hợp lệ (0–1). */
  fill_ratio: number | null;
  /** Bậc đầu tiên khác cách đang chọn (null = sai luật hoặc ngang bằng). */
  tier: keyof Objective | null;
  /** Thùng của cách này — null khi không có cách xếp 3D (bỏ vật tư, đổi thùng chưa giải). */
  box: BoxSpec | null;
  /** Tọa độ theo thứ tự bước (step 1..n); món bị dời được đặt sau cùng. */
  placements: Placement[];
  /** Bước đầu tiên sai luật (1-based); null = đi hết mọi bước. */
  failed_step: number | null;
  /** Món dính lỗi ở bước sai (món vừa đặt và/hoặc món bên dưới). */
  failed_item_keys: string[];
}

export interface AlternativesInput {
  /** Thùng của kiện đúng như đã lưu; cách thay thế xếp trong cùng thùng này. */
  box: BoxSpec;
  /** Món gốc (chưa gập) theo thứ tự đặt. */
  units: PackingUnit[];
  /** Món đúng dạng như tọa độ (đã gập nếu có). */
  shaped: PackingUnit[];
  placements: Placement[];
  prefer: SolvePreference;
  /** Vật tư đã chọn cho kiện — mỗi dòng sinh một cách "bỏ vật tư". */
  chosenMaterials: (Pick<MaterialLine, 'name' | 'quantity' | 'unit'> & { type: string })[];
  materials?: MaterialPlanning;
  charge?: ChargeRule;
}

/** Tối đa số hướng xoay thử cho mỗi kiện — bảng gọn cho người xem. */
const MAX_ROTATIONS = 2;

/** Lý do vật tư là bắt buộc — đúng các luật ở material-selector.ts. */
const MATERIAL_REASONS: Record<string, string> = {
  bubble_wrap: 'hàng dễ vỡ phải bọc xốp hơi từng món',
  fragile_tape: 'kiện có hàng dễ vỡ hoặc hộp giày phải dán tem cảnh báo bên ngoài',
  air_pillow: 'kiện có hàng dễ vỡ phải chèn kín khoảng trống để hàng không xô lệch',
  foam_corner: 'hộp giày, hộp hãng phải có góc xốp bảo vệ',
  tamper_tape: 'hàng có hộp hãng phải dán băng keo chống bóc ở miệng thùng ngoài',
  corrugated_divider: 'nhiều hộp giày chung thùng phải có tấm ngăn',
  tissue_paper: 'đầm, túi xách phải lót giấy pelure chống nhăn, chống trầy',
  kraft_paper: 'túi xách phải nhồi giấy giữ form',
};

export function arrangementAlternatives(input: AlternativesInput): ArrangementAlternative[] {
  const { box, shaped, placements, prefer } = input;
  if (placements.length === 0 || shaped.length !== placements.length) return [];
  const charge = input.charge ?? DEFAULT_CHARGE_RULE;
  const chosenSummary = summarizePlacements(box, shaped, placements, input.materials, charge);
  const chosen = objectiveOf([chosenSummary], 0);
  const judge = (
    kind: AlternativeKind,
    title: string,
    unordered: PackingUnit[],
    unorderedLayout: Placement[],
    movedLast?: number,
  ): ArrangementAlternative => {
    const order = unorderedLayout.map((_, i) => i);
    if (movedLast !== undefined) order.push(...order.splice(movedLast, 1));
    const units = order.map((i) => unordered[i]).filter((u): u is PackingUnit => u !== undefined);
    const layout = order
      .map((i) => unorderedLayout[i])
      .filter((p): p is Placement => p !== undefined)
      .map((p, i) => ({ ...p, step: i + 1 }));
    const scene = { box, placements: layout, failed_step: null, failed_item_keys: [] };
    const violations = validateCandidate(units, box, layout);
    if (violations.length > 0) {
      const unitOf = new Map(units.map((u) => [u.item_key, u]));
      const rules = [...new Set(violations.map((v) => ruleText(v, v.item_key ? unitOf.get(v.item_key) : undefined)))];
      return {
        kind,
        title,
        verdict: 'invalid',
        reason: `Sai luật: ${rules.join('; ')}.`,
        violation_codes: [...new Set(violations.map((v) => v.code))],
        fill_ratio: null,
        tier: null,
        ...scene,
        ...firstFailedStep(units, box, layout),
      };
    }
    const solved = summarizePlacements(box, units, layout, input.materials, charge);
    const objective = objectiveOf([solved], 0);
    const diff = firstObjectiveDifference(objective, chosen, prefer);
    const text = describeDifference(objective, chosen, prefer) ?? '';
    if (!diff) {
      return {
        kind,
        title,
        verdict: 'tie',
        reason: 'Đúng luật và ngang bằng cách đang chọn ở mọi tiêu chí — cũng là cách tốt nhất; bộ giải giữ cách tìm thấy trước.',
        violation_codes: [],
        fill_ratio: solved.fill_ratio,
        tier: null,
        ...scene,
      };
    }
    return {
      kind,
      title,
      verdict: diff.sign > 0 ? 'worse' : 'better',
      reason:
        diff.sign > 0
          ? `Đúng luật nhưng kém hơn: ${text}.`
          : `Tốt hơn cách đang chọn: ${text} — bộ giải đã bỏ sót, nên tính lại kế hoạch.`,
      violation_codes: [],
      fill_ratio: solved.fill_ratio,
      tier: diff.tier,
      ...scene,
    };
  };

  const out: ArrangementAlternative[] = [
    {
      kind: 'chosen',
      title: 'Cách đang chọn',
      verdict: 'chosen',
      reason: 'Đúng luật ở mọi bước và tốt nhất theo thứ tự ưu tiên của bộ giải.',
      violation_codes: [],
      fill_ratio: chosenSummary.fill_ratio,
      tier: null,
      box,
      placements: placements.map((p, i) => ({ ...p, step: i + 1 })),
      failed_step: null,
      failed_item_keys: [],
    },
  ];
  const moveOnto = (from: number, onto: number): Placement[] =>
    placements.map((p, i) => {
      const base = placements[onto];
      return i === from && base ? { ...p, x: base.x, y: base.y, z: base.z + base.dz } : p;
    });

  // 1. Đặt món khác lên trên hàng dễ vỡ (ưu tiên đồ mềm — cách "tiết kiệm chỗ" hay gặp nhất).
  const fragile = shaped.findIndex((u) => u.is_fragile);
  if (fragile >= 0) {
    const others = shaped.map((u, i) => ({ u, i })).filter(({ i }) => i !== fragile);
    const mover = others.find(({ u }) => isSoft(u)) ?? others[0];
    if (mover) {
      out.push(
        judge(
          'stack_on_fragile',
          `Đặt ${sku(mover.i)} lên trên ${sku(fragile)} (hàng dễ vỡ)`,
          shaped,
          moveOnto(mover.i, fragile),
          mover.i,
        ),
      );
    }
  }

  // 2. Đặt hàng cứng lên trên đồ mềm.
  const soft = shaped.findIndex(isSoft);
  const hard = shaped.findIndex((u) => !isSoft(u));
  if (soft >= 0 && hard >= 0) {
    out.push(
      judge('hard_on_soft', `Đặt ${sku(hard)} lên trên ${sku(soft)} (đồ mềm)`, shaped, moveOnto(hard, soft), hard),
    );
  }

  // 3. Bớt gập: món đã gập, thử ít lần gập hơn ngay tại chỗ đang đặt (mọi hướng cho phép, giữ cách tốt nhất).
  shaped.forEach((u, i) => {
    const original = input.units[i];
    const at = placements[i];
    if (!original || !at) return;
    for (let count = foldCount(u) - 1; count >= 0; count -= 1) {
      const shape = foldTimes(original, count);
      const tries = shape.orientations.map((orientation) => {
        const [dx, dy, dz] = orientedDims(shape, orientation);
        const moved: Placement = { ...at, dx, dy, dz, orientation, folded: undefined, fold_count: undefined, ...foldFields(shape) };
        const layout = placements.map((p, j) => (j === i ? moved : p));
        const units = shaped.map((s, j) => (j === i ? shape : s));
        return judge('less_fold', `${sku(i)} ${foldLabel(count)} thay vì ${foldLabel(foldCount(u))}, đặt đúng chỗ cũ`, units, layout);
      });
      const best = pickBest(tries);
      if (best) out.push(best);
    }
  });

  // 4. Xoay hàng cứng sang hướng khác tại chỗ (mỗi SKU một lần, tối đa MAX_ROTATIONS hướng).
  const rotatedSkus = new Set<string>();
  shaped.forEach((u, i) => {
    const at = placements[i];
    if (!at || isSoft(u) || rotatedSkus.has(u.sku)) return;
    rotatedSkus.add(u.sku);
    const seen = new Set([dimsKey(at.dx, at.dy, at.dz)]);
    let added = 0;
    for (const orientation of u.orientations) {
      if (added >= MAX_ROTATIONS) break;
      const [dx, dy, dz] = orientedDims(u, orientation);
      if (seen.has(dimsKey(dx, dy, dz))) continue;
      seen.add(dimsKey(dx, dy, dz));
      added += 1;
      const layout = placements.map((p, j) => (j === i ? { ...p, dx, dy, dz, orientation } : p));
      out.push(judge('rotate', `Xoay ${sku(i)} thành ${formatDimsMmAsCm(dx, dy, dz)} (cao ${formatMmAsCm(dz)}), đặt đúng chỗ cũ`, shaped, layout));
    }
  });

  // 5. Lật đối xứng trái ↔ phải trong cùng lòng thùng.
  const length = box.inner.length_mm;
  out.push(
    judge(
      'mirror',
      'Lật đối xứng trái ↔ phải (đổi chỗ món bên trái và bên phải)',
      shaped,
      placements.map((p) => ({ ...p, x: length - p.x - p.dx })),
    ),
  );

  // 6. Bỏ vật tư bắt buộc — sai quy chuẩn đóng gói, không thuộc phần chấm hình học.
  for (const m of input.chosenMaterials) {
    out.push({
      kind: 'drop_material',
      title: `Bỏ ${m.name} (${String(m.quantity)} ${m.unit})`,
      verdict: 'invalid',
      reason: `Sai quy chuẩn đóng gói: ${MATERIAL_REASONS[m.type] ?? 'luật vật tư của kho yêu cầu vật tư này'}.`,
      violation_codes: [],
      fill_ratio: null,
      tier: null,
      box: null,
      placements: [],
      failed_step: null,
      failed_item_keys: [],
    });
  }
  return out;

  function sku(i: number): string {
    return placements[i]?.sku ?? shaped[i]?.sku ?? '';
  }
}

function isSoft(u: PackingUnit): boolean {
  return minSupportPct(u) < 100;
}

function foldLabel(count: number): string {
  return count === 0 ? 'để nguyên không gập' : count === 1 ? 'gập đôi' : 'gập tư';
}

function dimsKey(dx: number, dy: number, dz: number): string {
  return `${String(dx)}x${String(dy)}x${String(dz)}`;
}

/** Tối đa số thùng khác đưa vào danh sách — đủ thấy "đúng luật nhưng kém hơn", bảng so sánh thùng có đủ. */
export const MAX_OTHER_BOXES = 5;

/**
 * Cách "đổi sang thùng khác" lấy từ bảng so sánh thùng đã lưu: chỉ thùng xếp được (có hạng, không phải thùng
 * đang chọn) — đúng luật nhưng thua thùng đang chọn ở bậc ghi trong `verdict`.
 */
export interface StoredBoxRow {
  box_code: string;
  box_name: string;
  is_chosen: boolean;
  rank: number | null;
  parcels?: number | null;
  fill_ratio: number | null;
  verdict: string;
}

/** Kiện đổi thùng giải lại được tọa độ khi không quá ngần này món (mỗi thùng một lần giải BRKGA ngắn). */
export const MAX_RESOLVE_UNITS = 12;

/**
 * Cách "đổi sang thùng khác" lấy từ bảng so sánh thùng đã lưu: chỉ thùng xếp được (có hạng, không phải thùng
 * đang chọn) — đúng luật nhưng thua thùng đang chọn ở bậc ghi trong `verdict`. `layoutOf` (nếu có) trả cách xếp
 * kiện đầu tiên trong thùng đó để xem từng bước; null = chỉ có chữ.
 */
export function otherBoxAlternatives(
  rows: readonly StoredBoxRow[],
  layoutOf?: (boxCode: string) => { box: BoxSpec; placements: Placement[] } | null,
): ArrangementAlternative[] {
  return rows
    .filter((r) => !r.is_chosen && r.rank !== null)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .slice(0, MAX_OTHER_BOXES)
    .map((r) => {
      const scene = layoutOf?.(r.box_code) ?? null;
      return {
        kind: 'other_box',
        title: `Dùng ${r.box_name}${r.parcels && r.parcels > 1 ? ` (tách ${String(r.parcels)} kiện)` : ''}`,
        verdict: 'worse',
        reason: `Đúng luật nhưng kém hơn: ${r.verdict.replace(/^Cần \d+ thùng\.\s*/, '').replace(/^Thua thùng [^:]+:\s*/, '')}`,
        violation_codes: [],
        fill_ratio: r.fill_ratio,
        tier: null,
        box: scene?.box ?? null,
        placements: scene?.placements.map((p, i) => ({ ...p, step: i + 1 })) ?? [],
        failed_step: null,
        failed_item_keys: [],
      };
    });
}

/** Bước đầu tiên sai luật: cho validator chạy trên các món đã đặt tới bước k (k = 1..n). */
function firstFailedStep(
  units: PackingUnit[],
  box: BoxSpec,
  layout: Placement[],
): { failed_step: number | null; failed_item_keys: string[] } {
  for (let k = 1; k <= layout.length; k += 1) {
    const violations = validateCandidate(units.slice(0, k), box, layout.slice(0, k));
    if (violations.length > 0) {
      const keys = violations.map((v) => v.item_key).filter((key): key is string => key !== undefined);
      return { failed_step: k, failed_item_keys: [...new Set([layout[k - 1]?.item_key ?? '', ...keys])].filter(Boolean) };
    }
  }
  return { failed_step: null, failed_item_keys: [] };
}

/** Luật bị vi phạm, một câu ngắn theo mã lỗi validator (chi tiết từng món nằm ở violation_codes). */
function ruleText(v: Violation, unit: PackingUnit | undefined): string {
  switch (v.code) {
    case 'STACK_LOAD_EXCEEDED':
      if (unit?.is_fragile && unit.max_stack_load_g !== null) return 'hàng dễ vỡ chỉ đỡ được quần áo, trong mức chịu đè đã khai';
      return unit?.is_fragile ? 'không được đặt lên hàng dễ vỡ' : 'món bên dưới không chịu nổi sức đè';
    case 'NO_SUPPORT':
      return unit && isSoft(unit) ? 'đáy đồ mềm phải được đỡ ít nhất 80%' : 'đáy hàng cứng phải được đỡ kín 100%';
    case 'OUT_OF_BOUNDS':
      return 'vượt ra ngoài lòng thùng';
    case 'OVERLAP':
      return 'chiếm chỗ của món khác';
    case 'ORIENTATION_NOT_ALLOWED':
      return 'món không được đặt theo hướng này';
    case 'BOX_LOAD_EXCEEDED':
      return 'vượt tải trọng của thùng';
    default:
      return v.message;
  }
}

/** AOFP-848 — các luật an toàn mà một cách xếp đang sai (câu ngắn, không lặp); rỗng = đúng luật. */
export function brokenRules(shaped: PackingUnit[], box: BoxSpec, placements: Placement[]): string[] {
  const unitOf = new Map(shaped.map((u) => [u.item_key, u]));
  return [...new Set(validateCandidate(shaped, box, placements).map((v) => ruleText(v, v.item_key ? unitOf.get(v.item_key) : undefined)))];
}

const VERDICT_RANK: Record<AlternativeVerdict, number> = { chosen: 0, better: 0, tie: 1, worse: 2, invalid: 3 };

/** Cách tốt nhất trong các hướng đã thử: hợp lệ trước, rồi ít lỗi. */
function pickBest(tries: ArrangementAlternative[]): ArrangementAlternative | undefined {
  return [...tries].sort(
    (a, b) => VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict] || a.violation_codes.length - b.violation_codes.length,
  )[0];
}

/**
 * AOFP-699 — luật của từng mã hàng trong kiện + cách nó đang được đặt, để nói bằng lời "vì sao xếp thế này"
 * (dễ vỡ → không gập, không cho đè; đồ mềm → được gập, đỡ ≥ 80%; chỉ để đứng → không lật). Số đều lấy từ hồ sơ món.
 */
export interface ItemRule {
  sku: string;
  quantity: number;
  product_category: string | null;
  fragile: boolean;
  foldable: boolean;
  /** Chỉ được xoay quanh trục đứng (không lật). */
  upright_only: boolean;
  /** Tải tối đa được đè lên (g); null = không cho đặt gì lên. */
  max_stack_load_g: number | null;
  min_support_pct: number;
  /** Số lần gập lớn nhất đang dùng (0 = để nguyên). */
  fold_count: number;
  /** Tải lớn nhất đang đè lên một món của mã này (g). */
  load_on_top_g: number;
  /** true = có món nằm sát đáy thùng. */
  on_floor: boolean;
  /** true = có món nằm trên cùng (không gì đè lên). */
  on_top: boolean;
}

export function itemRules(units: PackingUnit[], shaped: PackingUnit[], placements: Placement[]): ItemRule[] {
  const loads = computeLoadsOnTop(placements, shaped.map((u) => u.weight_g));
  const bySku = new Map<string, ItemRule>();
  shaped.forEach((u, i) => {
    const p = placements[i];
    const original = units[i] ?? u;
    if (!p) return;
    const load = loads[i] ?? 0;
    const prev = bySku.get(u.sku);
    if (prev) {
      prev.quantity += 1;
      prev.fold_count = Math.max(prev.fold_count, foldCount(u));
      prev.load_on_top_g = Math.max(prev.load_on_top_g, load);
      prev.on_floor ||= p.z === 0;
      prev.on_top ||= load === 0;
      return;
    }
    bySku.set(u.sku, {
      sku: u.sku,
      quantity: 1,
      product_category: original.product_category ?? null,
      fragile: original.is_fragile,
      foldable: original.foldable === true,
      upright_only: original.orientations.every((o) => o === 'LWH' || o === 'WLH'),
      max_stack_load_g: original.max_stack_load_g,
      min_support_pct: minSupportPct(original),
      fold_count: foldCount(u),
      load_on_top_g: load,
      on_floor: p.z === 0,
      on_top: load === 0,
    });
  });
  return [...bySku.values()].map((r) => ({ ...r, load_on_top_g: Math.round(r.load_on_top_g) }));
}

/** AOFP-699 — luật cứng của cách đang chọn, kiểm lại bằng validator độc lập; câu viết cho người không biết kỹ thuật. */
export interface HardCheck {
  code: ViolationCode;
  label: string;
  pass: boolean;
}

export function hardChecks(shaped: PackingUnit[], box: BoxSpec, placements: Placement[]): HardCheck[] {
  const failed = new Set(validateCandidate(shaped, box, placements).map((v) => v.code));
  const weight = shaped.reduce((sum, u) => sum + u.weight_g, 0);
  const rows: [ViolationCode, string][] = [
    ['OUT_OF_BOUNDS', 'Không món nào thò ra ngoài lòng thùng'],
    ['OVERLAP', 'Không món nào chiếm chỗ của món khác'],
    ['ORIENTATION_NOT_ALLOWED', 'Món phải để đứng không bị lật'],
    ['NO_SUPPORT', 'Mọi món có đủ chỗ đỡ bên dưới (hàng cứng kín 100%, đồ mềm từ 80%)'],
    ['STACK_LOAD_EXCEEDED', 'Không món nào bị đè quá sức chịu; trên hàng dễ vỡ chỉ có quần áo, và chỉ khi đã khai mức chịu đè'],
    ['BOX_LOAD_EXCEEDED', `Tổng cân hàng ${formatGAsKg(weight)} trong mức chịu ${formatGAsKg(box.max_load_g)} của thùng`],
  ];
  return rows.map(([code, label]) => ({ code, label, pass: !failed.has(code) }));
}

/** Một phía của so sánh "cách thông thường | cách hệ thống chọn". */
export interface ComparedSide {
  parcels: number;
  box_codes: string[];
  fill_ratio: number;
  billable_g: number;
}

export interface GreedyCompare {
  greedy: ComparedSide;
  chosen: ComparedSide;
  verdict: 'worse' | 'tie' | 'better';
  /** Tiêu chí đầu tiên hai cách khác nhau (theo luật bậc) — cho FE nói rõ "hơn ở đâu" khi 4 số chính bằng nhau; null = hòa. */
  decided_by: { tier: keyof Objective; greedy: number; chosen: number } | null;
}

/**
 * AOFP-699 — "nếu tự xếp theo cách thông thường (đồ to trước) thì sao": 1 cách tham lam giải mã từ cùng món, cùng
 * danh mục thùng, so theo đúng luật bậc. Dòng vào danh sách để bấm xem sơ đồ kiện đầu của cách đó.
 */
export function greedyAlternative(
  input: AlternativesInput,
  greedy: { parcels: SolvedParcel[]; objective: Objective },
): { row: ArrangementAlternative; compare: GreedyCompare } | null {
  const first = greedy.parcels[0];
  if (!first || greedy.objective.unplaced > 0) return null;
  const charge = input.charge ?? DEFAULT_CHARGE_RULE;
  const summary = summarizePlacements(input.box, input.shaped, input.placements, input.materials, charge);
  const chosen = objectiveOf([summary], 0);
  const diff = firstObjectiveDifference(greedy.objective, chosen, input.prefer);
  const text = describeDifference(greedy.objective, chosen, input.prefer) ?? '';
  const verdict = !diff ? 'tie' : diff.sign > 0 ? 'worse' : 'better';
  const codes = greedy.parcels.map((p) => p.box.code);
  return {
    compare: {
      greedy: { parcels: greedy.parcels.length, box_codes: codes, fill_ratio: greedy.objective.fill, billable_g: greedy.objective.billable_g },
      chosen: { parcels: 1, box_codes: [input.box.code], fill_ratio: chosen.fill, billable_g: chosen.billable_g },
      verdict,
      decided_by: diff ? { tier: diff.tier, greedy: diff.a, chosen: diff.b } : null,
    },
    row: {
      kind: 'greedy',
      title: `Cách xếp thông thường: đồ to trước (${codes.join(' + ')})`,
      verdict,
      reason:
        verdict === 'tie'
          ? 'Đúng luật và ngang bằng cách đang chọn — đơn này xếp kiểu thông thường đã tốt nhất.'
          : verdict === 'worse'
            ? `Đúng luật nhưng kém hơn: ${text}.`
            : `Tốt hơn cách đang chọn: ${text} — bộ giải đã bỏ sót, nên tính lại kế hoạch.`,
      violation_codes: [],
      fill_ratio: first.fill_ratio,
      tier: diff?.tier ?? null,
      box: first.box,
      placements: first.placements.map((p, i) => ({ ...p, step: i + 1 })),
      failed_step: null,
      failed_item_keys: [],
    },
  };
}

/**
 * AOFP-699 — "dùng thùng nhỏ hơn được không?": mỗi thùng lòng nhỏ hơn thùng đang chọn (gần nhất trước), kèm số đo
 * người thường hiểu được (thể tích hàng / lòng thùng, cân / tải, món dài nhất / cạnh dài nhất). Kết luận lấy từ bảng
 * so sánh thùng đã lưu (không xếp được, phải tách kiện, hay vừa nhưng kém hơn) — không suy đoán thêm.
 */
export interface SmallerBox {
  box_code: string;
  box_name: string;
  inner_volume_mm3: number;
  items_volume_mm3: number;
  max_load_g: number;
  items_weight_g: number;
  longest_inner_mm: number;
  /** Cạnh dài nhất của món "khó nhất" sau khi đã gập hết mức cho phép. */
  longest_item_mm: number;
  /** null = không xếp được vào 1 thùng; số = số kiện khi dùng thùng này. */
  parcels: number | null;
  reason: string;
}

/** Số thùng nhỏ hơn tối đa đưa ra — đủ thấy "nhỏ hơn thì không vừa". */
export const MAX_SMALLER_BOXES = 4;

export function smallerBoxes(
  units: PackingUnit[],
  chosen: BoxSpec,
  rows: readonly StoredBoxRow[],
  catalog: ReadonlyMap<string, BoxSpec>,
): SmallerBox[] {
  const vol = (b: BoxSpec): number => b.inner.length_mm * b.inner.width_mm * b.inner.height_mm;
  const itemsVolume = units.reduce((sum, u) => sum + u.length_mm * u.width_mm * u.height_mm, 0);
  const itemsWeight = units.reduce((sum, u) => sum + u.weight_g, 0);
  const longestItem = Math.max(0, ...units.map((u) => Math.min(...variantsOf(u).map((v) => Math.max(v.dx, v.dy, v.dz)))));
  return rows
    .filter((r) => !r.is_chosen)
    .flatMap((r) => {
      const box = catalog.get(r.box_code);
      return box && vol(box) < vol(chosen) ? [{ r, box }] : [];
    })
    .sort((a, b) => vol(b.box) - vol(a.box))
    .slice(0, MAX_SMALLER_BOXES)
    .map(({ r, box }) => ({
      box_code: r.box_code,
      box_name: r.box_name,
      inner_volume_mm3: vol(box),
      items_volume_mm3: itemsVolume,
      max_load_g: box.max_load_g,
      items_weight_g: itemsWeight,
      longest_inner_mm: Math.max(box.inner.length_mm, box.inner.width_mm, box.inner.height_mm),
      longest_item_mm: longestItem,
      parcels: r.rank === null ? null : (r.parcels ?? null),
      reason: r.verdict,
    }));
}
