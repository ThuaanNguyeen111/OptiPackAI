import { DEFAULT_VOLUMETRIC_DIVISOR, volumetricWeightG } from '../../../common/utils/units';
import { selectMaterials } from '../../packaging/engine/material-selector';
import { formatGAsKg } from '../../../common/utils/measure-format.util';
import type {
  BoxSpec,
  MaterialPlanning,
  PackingUnit,
  Placement,
} from '../../packaging/engine/types';
import type { ParcelState } from './parcel-state';
import type { FeeEstimate, Objective, SearchFunnelStep, SolvePreference, SolvedParcel } from './types';

/**
 * Luật tính cân tính cước của hãng (AOFP-224, docs/PACKAGING_STANDARD.md §2):
 * cân tính cước = max(cân thật, thể tích ngoài cm³ / divisor) rồi làm tròn LÊN
 * bội số `billingStepG`. Mặc định theo GHN: divisor 5000, bước 500 g.
 */
export interface ChargeRule {
  volumetricDivisor: number;
  billingStepG: number;
}

export const DEFAULT_BILLING_STEP_G = 500;
export const DEFAULT_CHARGE_RULE: ChargeRule = {
  volumetricDivisor: DEFAULT_VOLUMETRIC_DIVISOR,
  billingStepG: DEFAULT_BILLING_STEP_G,
};

export const DEFAULT_FEE_ESTIMATE: FeeEstimate = { firstStepVnd: 22000, perExtraStepVnd: 2500 };

/** Cước ước tính 1 kiện: bậc đầu + mỗi bậc thêm. */
export function estimateFeeVnd(billableG: number, stepG: number, fee: FeeEstimate): number {
  const steps = stepG > 0 ? Math.max(1, Math.ceil(billableG / stepG)) : 1;
  return fee.firstStepVnd + (steps - 1) * fee.perExtraStepVnd;
}

/** Cân tính cước (g): max(thật, quy đổi) làm tròn lên bội số bước; bước ≤ 0 = không làm tròn. */
export function billableWeightG(actualG: number, volumetricG: number, stepG: number): number {
  const raw = Math.max(actualG, volumetricG);
  if (stepG <= 0) return Math.ceil(raw);
  return Math.max(stepG, Math.ceil(raw / stepG) * stepG);
}

const innerVolume = (b: BoxSpec): number =>
  b.inner.length_mm * b.inner.width_mm * b.inner.height_mm;

/**
 * (08/11/2026, user chốt) Cắt hạ thùng carton: chỉ cắt khi bỏ được ≥ 5 cm; chiều cao
 * lòng sau cắt = đỉnh chồng hàng làm tròn LÊN cm chẵn. Túi niêm phong không cắt.
 */
export const MIN_BOX_CUT_MM = 50;

/**
 * (21/12/2026, user chốt) Mục tiêu lấp đầy mỗi thùng carton. Cắt hạ là lựa chọn CUỐI: chỉ cắt khi
 * cắt xong đạt mức này; bộ giải xếp thùng nguyên ≥ mức này trước thùng cắt (bậc `low_fill`, `cuts`).
 */
export const FILL_TARGET = 0.8;

/** Kiện carton dưới FILL_TARGET (so ở 3 chữ số như bậc `fill`). */
export const isLowFill = (box: BoxSpec, fill: number): boolean =>
  box.kind !== 'mailer' && Math.round(fill * 1000) < Math.round(FILL_TARGET * 1000);

/** Thùng gốc trong danh mục (bỏ phần cắt hạ nếu có). */
export function uncutBox(box: BoxSpec): BoxSpec {
  if (!box.cut_from && box.catalog_max_load_g === undefined) return box;
  const { cut_from: from, catalog_max_load_g: load, ...rest } = box;
  return {
    ...rest,
    max_load_g: load ?? box.max_load_g,
    inner: { ...box.inner, height_mm: from?.inner_height_mm ?? box.inner.height_mm },
    outer: { ...box.outer, height_mm: from?.outer_height_mm ?? box.outer.height_mm },
  };
}

/** Thùng cắt hạ xuống sát chồng hàng; không đáng cắt (bỏ < 5 cm, hoặc cắt xong vẫn dưới FILL_TARGET) thì trả thùng gốc. */
export function cutBoxToLoad(box: BoxSpec, placements: Placement[]): BoxSpec {
  const base = uncutBox(box);
  if (base.kind === 'mailer' || placements.length === 0) return base;
  const top = Math.max(...placements.map((p) => p.z + p.dz));
  // ADR 0002: cắt hạ để giảm cước cho đơn kẹt giữa 2 cỡ thùng, không ép thùng dẹt hơn thùng thấp nhất.
  const height = Math.min(base.inner.height_mm, Math.max(Math.ceil(top / 10) * 10, base.min_cut_height_mm ?? 0));
  const saved = base.inner.height_mm - height;
  if (saved < MIN_BOX_CUT_MM) return base;
  const itemsVolume = placements.reduce((s, p) => s + p.dx * p.dy * p.dz, 0);
  if (isLowFill(base, itemsVolume / (base.inner.length_mm * base.inner.width_mm * height))) return base;
  return {
    ...base,
    inner: { ...base.inner, height_mm: height },
    outer: { ...base.outer, height_mm: base.outer.height_mm - saved },
    cut_from: { inner_height_mm: base.inner.height_mm, outer_height_mm: base.outer.height_mm },
  };
}

/** Dựng kết quả 1 kiện từ trạng thái giải mã. */
export function summarizeParcel(
  state: ParcelState,
  materials: MaterialPlanning | undefined,
  charge: ChargeRule = DEFAULT_CHARGE_RULE,
  fee: FeeEstimate = DEFAULT_FEE_ESTIMATE,
): SolvedParcel {
  return summarizePlacements(
    state.box,
    state.units,
    state.placements,
    materials,
    charge,
    fee,
  );
}

/** Dựng kết quả 1 kiện từ thùng + món (đúng dạng) + tọa độ: cân, độ đầy, vật tư, cân quy đổi — theo thùng đã cắt hạ. */
export function summarizePlacements(
  catalogBox: BoxSpec,
  units: PackingUnit[],
  placements: Placement[],
  materials: MaterialPlanning | undefined,
  charge: ChargeRule = DEFAULT_CHARGE_RULE,
  fee: FeeEstimate = DEFAULT_FEE_ESTIMATE,
): SolvedParcel {
  const box = cutBoxToLoad(catalogBox, placements);
  const itemsWeight = units.reduce((s, u) => s + u.weight_g, 0);
  const itemsVolume = placements.reduce((s, p) => s + p.dx * p.dy * p.dz, 0);
  const fill = itemsVolume / innerVolume(box);
  // Túi niêm phong ôm sát hàng: không chèn gối hơi (luật void_fill chỉ cho thùng).
  const lines = materials
    ? selectMaterials(units, fill, materials, box.kind === 'mailer' ? 0 : innerVolume(box))
    : [];
  const materialsWeight = lines.reduce((s, m) => s + m.weight_g, 0);
  const materialsCost = lines.reduce((s, m) => s + m.cost_vnd, 0);
  const packageWeight = itemsWeight + box.tare_g + materialsWeight;
  const volumetricWeight = volumetricWeightG(box.outer, charge.volumetricDivisor);
  const billable = billableWeightG(packageWeight, volumetricWeight, charge.billingStepG);
  return {
    box,
    units: [...units],
    placements: placements.map((p) => ({ ...p })),
    fill_ratio: fill,
    items_weight_g: itemsWeight,
    materials: lines,
    materials_weight_g: materialsWeight,
    materials_cost_vnd: materialsCost,
    estimated_package_weight_g: packageWeight,
    volumetric_weight_g: volumetricWeight,
    billable_weight_g: billable,
    estimated_fee_vnd: estimateFeeVnd(billable, charge.billingStepG, fee),
  };
}

export function objectiveOf(
  parcels: SolvedParcel[],
  unplaced: number,
): Objective {
  const weights = parcels.map((p) => p.items_weight_g);
  const volumes = parcels.map((p) =>
    p.placements.reduce((s, q) => s + q.dx * q.dy * q.dz, 0),
  );
  let imbalance = 0;
  if (parcels.length >= 2) {
    const tw = weights.reduce((a, b) => a + b, 0) || 1;
    const tv = volumes.reduce((a, b) => a + b, 0) || 1;
    imbalance =
      (Math.max(...weights) - Math.min(...weights)) / tw +
      (Math.max(...volumes) - Math.min(...volumes)) / tv;
  }
  const inner = parcels.reduce((s, p) => s + innerVolume(p.box), 0);
  const fill = inner > 0 ? volumes.reduce((a, b) => a + b, 0) / inner : 0;
  let cog = 0;
  for (const p of parcels) {
    const w = p.units.reduce((s, u) => s + u.weight_g, 0) || 1;
    const moment = p.placements.reduce(
      (s, q, i) => s + (p.units[i]?.weight_g ?? 0) * (q.z + q.dz / 2),
      0,
    );
    cog += moment / w / p.box.inner.height_mm;
  }
  return {
    unplaced,
    parcels: parcels.length,
    packaging_cost_vnd: parcels.reduce(
      (s, p) => s + (p.box.price_vnd ?? 0) + p.materials_cost_vnd,
      0,
    ),
    billable_g: parcels.reduce((s, p) => s + p.billable_weight_g, 0),
    est_total_vnd: parcels.reduce(
      (s, p) =>
        s +
        (p.estimated_fee_vnd ??
          estimateFeeVnd(p.billable_weight_g, DEFAULT_CHARGE_RULE.billingStepG, DEFAULT_FEE_ESTIMATE)) +
        (p.box.price_vnd ?? 0) +
        p.materials_cost_vnd,
      0,
    ),
    volumetric_g: parcels.reduce((s, p) => s + p.volumetric_weight_g, 0),
    fill,
    low_fill: parcels.filter((p) => isLowFill(p.box, p.fill_ratio)).length,
    cuts: parcels.filter((p) => p.box.cut_from !== undefined).length,
    folds: parcels.reduce(
      (s, p) => s + p.placements.filter((q) => q.folded === true).length,
      0,
    ),
    imbalance: parcels.length === 0 ? 0 : imbalance,
    cog: parcels.length === 0 ? 0 : cog / parcels.length,
  };
}

/** Làm tròn số thực trước khi so (tránh nhiễu dấu phẩy động làm kết quả không ổn định). */
const r3 = (n: number): number => Math.round(n * 1000);

/**
 * < 0 nếu `a` tốt hơn `b`. So theo bậc; `prefer` đổi chỗ bậc số kiện / độ lấp đầy.
 * Hai chế độ đang dùng (`fewest_parcels`, `fullest`) KHÔNG còn xét chi phí bao bì —
 * sau cân tính cước là cân quy đổi, số món gập, lệch tải, trọng tâm.
 * Hai chế độ cũ (`cheapest`, `lowest_total_vnd`) chỉ giữ để đọc/kiểm chứng kế hoạch cũ.
 */
export function compareObjective(
  a: Objective,
  b: Objective,
  prefer: SolvePreference = 'fewest_parcels',
): number {
  const diff = firstObjectiveDifference(a, b, prefer);
  return diff === null ? 0 : diff.sign;
}

/** Thứ tự bậc so sánh của bộ giải — nguồn DUY NHẤT cho cả `compareObjective` lẫn lời giải thích. */
export function objectiveTierOrder(prefer: SolvePreference = 'fewest_parcels'): (keyof Objective)[] {
  const head: (keyof Objective)[] =
    prefer === 'cheapest'
      ? ['billable_g', 'packaging_cost_vnd', 'parcels']
      : prefer === 'lowest_total_vnd'
        ? ['est_total_vnd', 'parcels', 'billable_g', 'packaging_cost_vnd']
        : prefer === 'fullest'
          ? ['parcels', 'low_fill', 'cuts', 'fill', 'billable_g']
          : ['parcels', 'low_fill', 'cuts', 'billable_g'];
  return ['unplaced', ...head, 'volumetric_g', 'folds', 'imbalance', 'cog'];
}

/** Bậc làm tròn trước khi so (số thực). */
const ROUNDED_TIERS: ReadonlySet<keyof Objective> = new Set(['imbalance', 'cog', 'fill']);
/** Bậc CAO là tốt (các bậc còn lại thấp là tốt). */
const HIGHER_BETTER: ReadonlySet<keyof Objective> = new Set(['fill']);

export interface ObjectiveDifference {
  /** Bậc ĐẦU TIÊN hai phương án khác nhau — chính là lý do bộ giải xếp hạng. */
  tier: keyof Objective;
  /** < 0 nếu `a` tốt hơn `b` ở bậc này. */
  sign: number;
  a: number;
  b: number;
}

/** Bậc đầu tiên `a` và `b` khác nhau theo luật bậc; null = ngang nhau ở mọi bậc. */
export function firstObjectiveDifference(
  a: Objective,
  b: Objective,
  prefer: SolvePreference = 'fewest_parcels',
): ObjectiveDifference | null {
  for (const tier of objectiveTierOrder(prefer)) {
    const x = ROUNDED_TIERS.has(tier) ? r3(a[tier]) : a[tier];
    const y = ROUNDED_TIERS.has(tier) ? r3(b[tier]) : b[tier];
    if (x !== y) return { tier, sign: HIGHER_BETTER.has(tier) ? y - x : x - y, a: a[tier], b: b[tier] };
  }
  return null;
}

/**
 * AOFP-597 — phễu loại dần: xét lần lượt từng bậc, đếm còn bao nhiêu cách ngang `best` ở mọi bậc đã xét.
 * Chỉ ghi bậc thực sự loại bớt. Dùng đúng firstObjectiveDifference nên khớp cách bộ giải xếp hạng.
 */
export function eliminationFunnel(all: Objective[], best: Objective, prefer: SolvePreference): SearchFunnelStep[] {
  const order = objectiveTierOrder(prefer);
  const diffAt = all.map((o) => {
    const d = firstObjectiveDifference(o, best, prefer);
    return d ? order.indexOf(d.tier) : order.length;
  });
  const steps: SearchFunnelStep[] = [];
  let prev = all.length;
  order.forEach((tier, i) => {
    const kept = diffAt.filter((d) => d > i).length;
    if (kept < prev) steps.push({ tier, best: best[tier], kept });
    prev = kept;
  });
  return steps;
}

const TIER_LABEL: Record<keyof Objective, string> = {
  unplaced: 'số món xếp được',
  parcels: 'số kiện',
  billable_g: 'cân tính cước',
  est_total_vnd: 'tổng tiền ước tính (cước + bao bì)',
  packaging_cost_vnd: 'giá thùng + vật tư',
  volumetric_g: 'cân quy đổi',
  fill: 'độ lấp đầy',
  low_fill: 'số kiện lấp đầy dưới 80%',
  cuts: 'số thùng phải cắt hạ',
  folds: 'số món phải gập',
  imbalance: 'độ lệch tải',
  cog: 'độ vững (trọng tâm)',
};

function tierValue(tier: keyof Objective, n: number): string {
  if (tier === 'billable_g' || tier === 'volumetric_g') return formatGAsKg(n);
  if (tier === 'packaging_cost_vnd' || tier === 'est_total_vnd') return `${Math.round(n).toLocaleString('vi-VN')}đ`;
  if (tier === 'cog' || tier === 'imbalance' || tier === 'fill') return `${String(Math.round(n * 100))}%`;
  return String(n);
}

/** "cân tính cước 1.500 g so với 500 g" — bậc đầu tiên hai thùng khác nhau. */
export function describeDifference(row: Objective, ref: Objective, prefer: SolvePreference): string | null {
  const diff = firstObjectiveDifference(row, ref, prefer);
  if (!diff) return null;
  return `${TIER_LABEL[diff.tier]} ${tierValue(diff.tier, diff.a)} so với ${tierValue(diff.tier, diff.b)}`;
}
