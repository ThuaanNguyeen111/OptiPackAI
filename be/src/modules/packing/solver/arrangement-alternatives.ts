import { formatDimsMmAsCm, formatMmAsCm } from '../../../common/utils/measure-format.util';
import { foldCount, foldFields, foldTimes, minSupportPct, orientedDims } from '../../packaging/engine/units';
import { validateCandidate } from '../../packaging/engine/validator';
import type { BoxSpec, MaterialLine, MaterialPlanning, PackingUnit, Placement, Violation, ViolationCode } from '../../packaging/engine/types';
import {
  DEFAULT_CHARGE_RULE,
  describeDifference,
  firstObjectiveDifference,
  objectiveOf,
  summarizePlacements,
  type ChargeRule,
  cutBoxToLoad,
} from './objective';
import type { Objective, SolvePreference } from './types';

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
  | 'other_box';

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
  /** Thùng của cách này (đã cắt hạ theo chồng hàng) — null khi không có cách xếp 3D (bỏ vật tư, đổi thùng chưa giải). */
  box: BoxSpec | null;
  /** Tọa độ theo thứ tự bước (step 1..n); món bị dời được đặt sau cùng. */
  placements: Placement[];
  /** Bước đầu tiên sai luật (1-based); null = đi hết mọi bước. */
  failed_step: number | null;
  /** Món dính lỗi ở bước sai (món vừa đặt và/hoặc món bên dưới). */
  failed_item_keys: string[];
}

export interface AlternativesInput {
  /** Thùng GỐC trong danh mục (chưa cắt hạ): cách thay thế được cắt lại theo chồng hàng của nó. */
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
  foam_corner: 'hộp giày phải có góc xốp bảo vệ',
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
    const scene = { box: cutBoxToLoad(box, layout), placements: layout, failed_step: null, failed_item_keys: [] };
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
      box: cutBoxToLoad(box, placements),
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

const VERDICT_RANK: Record<AlternativeVerdict, number> = { chosen: 0, better: 0, tie: 1, worse: 2, invalid: 3 };

/** Cách tốt nhất trong các hướng đã thử: hợp lệ trước, rồi ít lỗi. */
function pickBest(tries: ArrangementAlternative[]): ArrangementAlternative | undefined {
  return [...tries].sort(
    (a, b) => VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict] || a.violation_codes.length - b.violation_codes.length,
  )[0];
}
