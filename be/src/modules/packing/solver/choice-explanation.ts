import { formatGAsKg } from '../../../common/utils/measure-format.util';
import type { PlanAdjustment, PlanBoxComparisonRow, PlanOrder, PlanParcel, PackingPlanStatus } from '../schemas/packing-plan.schema';
import { volumetricWeightG } from '../../../common/utils/units';
import { DEFAULT_BRKGA } from './brkga';
import { DEFAULT_CHARGE_RULE, billableWeightG } from './objective';
import { EXHAUSTIVE_MAX_EVALUATIONS, EXHAUSTIVE_MAX_UNITS, POPULATION_MAX, POPULATION_MIN, POPULATION_PER_UNIT, SEED_ORDERINGS, defaultEvaluations } from './solve-order';
import type { SolvePreference } from './types';

/**
 * AOFP-597 — "Vì sao chọn thùng này" bằng lời: dữ kiện dạng câu (không tên trường) dựng từ kế hoạch đã lưu,
 * bản viết sẵn từ dữ kiện đó, và phép kiểm số cho bản AI viết lại. Hàm thuần — không gọi DB, không gọi AI.
 */

export interface ChoicePoint {
  title: string;
  /** Mục viết sẵn: mỗi dòng (\n) một ý, thường mở bằng "Nhãn: …" — FE hiện thành danh sách. Bản AI: một đoạn. */
  body: string;
}
export interface ChoiceExplanation {
  summary: string;
  points: ChoicePoint[];
}
export interface ChoiceFacts {
  /** Câu dữ kiện gửi AI — chỉ số liệu bộ giải, không thông tin khách. */
  lines: string[];
  /** Số được phép xuất hiện trong bản AI (đã chuẩn hoá). */
  numbers: Set<string>;
  /** Mã thùng/túi được chọn — bản AI phải nhắc tới. */
  chosenCode: string;
  /** Có kết luận đã chứng minh tối ưu — không có thì bản AI không được tự khẳng định. */
  proven: boolean;
  /** Mã thùng/túi CP-SAT đã thật sự kiểm — câu nói CP-SAT chứng minh phải nêu đúng các mã này. */
  cpSatCodes: string[];
  /** true = kế hoạch đóng tay hoặc đã đổi thùng thủ công (rank > 1) → bỏ qua gọi AI, trả thẳng bản mẫu. */
  skipAi: boolean;
  /** Số liệu đối chiếu ngữ nghĩa cho bản AI. */
  usableCount: number | null;
  droppedCount: number | null;
  totalCatalogCount: number | null;
  isMailer: boolean;
  cartonEvaluations: number | null;
  hasSecondaryTieBreaker: boolean;
  canRecompute: boolean;
  template: ChoiceExplanation;
  /** Mục viết cố định từ số liệu (AI không viết lại): thử gì + lược dần, và cắt hạ. */
  fixed: { search: ChoicePoint[]; cut: ChoicePoint | null; better: ChoicePoint | null; conclusion: ChoicePoint };
}

export interface ChoiceOptions {
  /** Chỉ true khi kế hoạch ở trạng thái cho phép tính lại và người xem có quyền. */
  canRecompute?: boolean;
}

/** Bỏ cặp số tiền " X đ so với Y đ" trong câu lý do / tóm tắt đã lưu của kế hoạch cũ. */
export function stripMoneyComparison(text: string): string {
  return text.replace(/ [\d.]+\s*đ so với [\d.]+\s*đ/g, '');
}

interface PlanLike {
  status?: PackingPlanStatus;
  source?: 'solver' | 'manual' | 'edited';
  solver: { options: { prefer: SolvePreference }; inputs?: { volumetric_divisor: number; billing_step_g: number } | null };
  orders: (Pick<PlanOrder, 'order_id' | 'proof' | 'lower_bound_parcels' | 'strategy' | 'search' | 'cp_sat' | 'cp_sat_checks' | 'cp_sat_checked' | 'explanation'> &
    Partial<Pick<PlanOrder, 'platform_order_id' | 'status' | 'unplaced' | 'stock_suggestion'>>)[];
  parcels: Pick<PlanParcel, 'parcel_no' | 'order_id' | 'order_ids' | 'box' | 'box_comparison' | 'estimated_weight_g' | 'volumetric_weight_g'>[];
  adjustments?: Pick<PlanAdjustment, 'kind' | 'detail' | 'reason' | 'note' | 'box_codes' | 'at'>[];
}

/** Chế độ không có phần chứng minh: tiêu chí chưa chứng minh được + "tốt hơn" nghĩa là gì. */
const UNPROVEN: Record<Exclude<SolvePreference, 'fewest_parcels'>, [string, string]> = {
  fullest: ['độ lấp đầy', 'đầy hơn'],
  cheapest: ['cân tính cước và giá vật tư', 'rẻ hơn'],
  lowest_total_vnd: ['tổng tiền', 'rẻ hơn'],
};

/** Chế độ có phần chứng minh tối ưu (solve-order.ts): Tổng tiền thấp nhất chưa có. */
const PROVEN_MODES: ReadonlySet<SolvePreference> = new Set(['fewest_parcels', 'fullest', 'cheapest']);

const cm = (mm: number): string => (mm / 10).toLocaleString('vi-VN');

/** Kế hoạch lưu trước 22/12/2026 (ADR 0005 bỏ cắt hạ). Cắt hạ: vì sao cắt (cân quy đổi/cước trước–sau tính lại theo luật của kế hoạch), luật cắt, cách cắt. null = không cắt. */
function cutStory(plan: PlanLike, parcel: PlanLike['parcels'][number]): string[] | null {
  const { box } = parcel;
  const from = box.cut_from_inner_height_mm;
  if (box.kind === 'mailer' || from == null) return null;
  const to = box.inner_mm.height_mm;
  const divisor = plan.solver.inputs?.volumetric_divisor ?? DEFAULT_CHARGE_RULE.volumetricDivisor;
  const step = plan.solver.inputs?.billing_step_g ?? DEFAULT_CHARGE_RULE.billingStepG;
  const outerFrom = box.cut_from_outer_height_mm ?? box.outer_mm.height_mm + (from - to);
  const volBefore = volumetricWeightG({ length_mm: box.outer_mm.length_mm, width_mm: box.outer_mm.width_mm, height_mm: outerFrom }, divisor);
  const volAfter = parcel.volumetric_weight_g;
  const billBefore = billableWeightG(parcel.estimated_weight_g, volBefore, step);
  const billAfter = billableWeightG(parcel.estimated_weight_g, volAfter, step);
  const floor = box.min_cut_height_mm;
  const outerL = box.outer_mm.length_mm;
  const outerW = box.outer_mm.width_mm;
  const outerTo = box.outer_mm.height_mm;
  return [
    `Vì sao cắt: thùng ${box.code} cao lòng ${cm(from)} cm nhưng chồng hàng cao không quá ${cm(to)} cm, nên cắt bỏ ${cm(from - to)} cm (${cm(from)} − ${cm(to)}) vách trống phía trên.`,
    `Lợi ích: hãng tính cước theo max(cân thật ${formatGAsKg(parcel.estimated_weight_g)}, cân quy đổi) làm tròn lên bội số ${formatGAsKg(step)}. Cân quy đổi = (dài × rộng × cao ngoài cm) / ${n(divisor)}: trước cắt (${cm(outerL)} × ${cm(outerW)} × ${cm(outerFrom)}) / ${n(divisor)} = ${formatGAsKg(volBefore)}, sau cắt (${cm(outerL)} × ${cm(outerW)} × ${cm(outerTo)}) / ${n(divisor)} = ${formatGAsKg(volAfter)}; cân tính cước ${billBefore > billAfter ? `giảm từ ${formatGAsKg(billBefore)} xuống ${formatGAsKg(billAfter)}` : `vẫn ${formatGAsKg(billAfter)}${parcel.estimated_weight_g >= volAfter ? ` vì cân thật ${formatGAsKg(parcel.estimated_weight_g)} nặng hơn cân quy đổi, làm tròn lên ${formatGAsKg(billAfter)}` : ` do làm tròn lên bội số ${formatGAsKg(step)}`}`}; hàng cũng ít xô lệch, ít khoảng trống phải chèn.`,
    'Lưu ý: mọi số của kiện này (cân, cước, độ lấp đầy) đều tính theo thùng đã cắt.',
    `Luật cắt hạ: chỉ cắt khi bỏ được từ 5 cm trở lên; chiều cao mới bằng đỉnh chồng hàng làm tròn lên cm${floor != null ? `, không thấp hơn ${cm(floor)} cm (lòng thùng thấp nhất trong danh mục) để vẫn gập được nắp và che chắn hàng` : ''}.`,
    `Cách cắt: đo từ đáy lòng thùng lên ${cm(to)} cm, kẻ vạch quanh 4 vách; rọc 4 góc từ miệng thùng xuống đúng vạch; miết gấp phần vách phía trên vạch vào trong làm nắp mới; xếp hàng rồi gập nắp và dán băng keo.`,
  ];
}

const PREFER: Record<SolvePreference, string> = {
  fewest_parcels: 'Ít kiện nhất',
  cheapest: 'Rẻ nhất',
  lowest_total_vnd: 'Tổng tiền thấp nhất',
  fullest: 'Đầy thùng nhất',
};

interface Tier {
  label: string;
  get: (r: PlanBoxComparisonRow) => number | null | undefined;
  best: 'min' | 'max';
  /** null = không in con số cụ thể (vd chi phí bao bì đã ẩn khỏi giao diện). */
  fmt: ((n: number) => string) | null;
}
const T = {
  parcels: { label: 'số kiện', get: (r) => r.parcels, best: 'min', fmt: (n) => `${String(n)} kiện` },
  billable: { label: 'cân tính cước', get: (r) => r.billable_weight_g, best: 'min', fmt: (n) => formatGAsKg(n) },
  packaging: { label: 'chi phí bao bì', get: (r) => r.packaging_cost_vnd, best: 'min', fmt: null },
  fill: { label: 'độ lấp đầy', get: (r) => r.fill_ratio, best: 'max', fmt: (n) => `${String(Math.round(n * 100))}%` },
  lowFill: { label: 'số kiện lấp đầy dưới 80%', get: (r) => r.low_fill, best: 'min', fmt: (n) => `${String(n)} kiện` },
  cuts: { label: 'số thùng phải cắt hạ', get: (r) => r.cuts, best: 'min', fmt: (n) => `${String(n)} thùng` },
  folds: { label: 'số món phải gập', get: (r) => r.folds, best: 'min', fmt: (n) => `${String(n)} món` },
} satisfies Record<string, Tier>;
/** Khớp objectiveTierOrder (bỏ bậc bảng so sánh không có số; `fewest_parcels`/`fullest` đã bỏ chi phí bao bì). */
const TIERS: Record<SolvePreference, Tier[]> = {
  fewest_parcels: [T.parcels, T.lowFill, T.cuts, T.billable, T.folds],
  cheapest: [T.billable, T.packaging, T.parcels, T.folds],
  lowest_total_vnd: [T.parcels, T.billable, T.packaging, T.folds],
  fullest: [T.parcels, T.lowFill, T.cuts, T.fill, T.billable, T.folds],
};

const n = (v: number): string => v.toLocaleString('vi-VN');

/** "2.000" → "2000", "1,31" → "1.31" — so số giữa câu dữ kiện và câu AI không lệch vì dấu phân cách. */
export function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((tok) => {
    const groups = tok.split('.');
    const thousands = groups.length > 1 && groups.slice(1).every((g) => g.length === 3);
    return (thousands ? groups.join('') : tok).replace(',', '.').replace(/^0+(?=\d)/, '');
  });
}

/** Tên 7 thứ tự mồi — khớp UNIT_ORDERINGS (greedy-packer.ts), lần thử 1..7 của thế hệ đầu. */
const SEED_NAMES = [
  'thể tích lớn trước',
  'đáy rộng trước',
  'cạnh dài trước',
  'cao trước',
  'chịu tải làm nền, dễ vỡ để cuối',
  'nặng trước',
  'đáy rộng trước, dễ vỡ để cuối',
];

type Search = NonNullable<PlanLike['orders'][number]['search']>;

/** Nhãn + cách đọc số cho từng bậc mục tiêu trong phễu (null = bậc phụ, không nêu số). */
const FUNNEL_TIER: Record<string, [string, ((v: number) => string) | null]> = {
  unplaced: ['xếp đủ hàng (cách nào sót món bị loại trước)', null],
  parcels: ['số kiện', (v) => `${n(v)} kiện`],
  billable_g: ['cân tính cước', formatGAsKg],
  est_total_vnd: ['tổng tiền ước tính', null],
  packaging_cost_vnd: ['chi phí bao bì', null],
  volumetric_g: ['cân quy đổi', formatGAsKg],
  fill: ['độ lấp đầy', (v) => `${String(Math.round(v * 100))}%`],
  low_fill: ['số kiện lấp đầy dưới 80%', (v) => `${n(v)} kiện`],
  cuts: ['số thùng phải cắt hạ', (v) => `${n(v)} thùng`],
  folds: ['số món phải gập', (v) => `${n(v)} món`],
  imbalance: ['độ đều tải giữa các kiện', null],
  cog: ['trọng tâm thấp (kiện vững hơn)', null],
};

/** n! × variants^n × boxes (công thức exhaustive) — tính bằng log để đơn nhiều món không tràn số. */
function spaceOf(sp: { units: number; variants: number; boxes: number }): {
  units: number;
  formula: string;
  short: string;
  total: string;
  ratio: string;
  log10: number;
} {
  const u = sp.units;
  let logFact = 0;
  for (let i = 2; i <= u; i += 1) logFact += Math.log10(i);
  const logPlace = u * Math.log10(Math.max(1, sp.variants));
  const log10 = logFact + logPlace + Math.log10(Math.max(1, sp.boxes));
  return {
    units: u,
    formula: `${n(u)} món → ${big(logFact)} thứ tự đặt (${n(u)}!) × ${big(logPlace)} cách đặt (${n(sp.variants)} cách hướng/gập mỗi món, mũ ${n(u)}) × ${n(sp.boxes)} loại thùng`,
    short: `${big(logFact)} thứ tự đặt × ${big(logPlace)} cách đặt × ${n(sp.boxes)} loại thùng`,
    total: big(log10),
    // Hệ số gấp từ 1 triệu trở lên ghi luỹ thừa: "181.486.634.951 lần" khó đọc hơn "khoảng 1,8 × 10^11 lần".
    ratio: log10 - Math.log10(EXHAUSTIVE_MAX_EVALUATIONS) >= 6 ? sci(log10 - Math.log10(EXHAUSTIVE_MAX_EVALUATIONS)) : big(log10 - Math.log10(EXHAUSTIVE_MAX_EVALUATIONS)),
    log10,
  };
}

/** Mọi thứ tự của danh sách (chỉ dùng cho đơn ≤ 3 món: tối đa 6 dòng). */
function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]));
}

/** Số từ log10: dưới 10^12 ghi đủ, lớn hơn ghi "khoảng a × 10^k". */
function big(log10: number): string {
  if (log10 < 12) return n(Math.round(10 ** log10));
  return sci(log10);
}

function sci(log10: number): string {
  const k = Math.floor(log10);
  return `khoảng ${(10 ** (log10 - k)).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} × 10^${String(k)}`;
}

/** "Thử những gì": vì sao ra con số này, các cách được sinh ra thế nào, chạy bao lâu, vì sao dừng. */
function searchStory(s: Search, strategy: string, lowerBound: number, used: number): string[] {
  const sp = s.space ? spaceOf(s.space) : null;
  if (strategy === 'exhaustive' && sp)
    return [`Phương pháp: vét cạn (thử lần lượt từng tổ hợp, không bỏ sót, rồi chọn cái tốt nhất) — ${sp.formula} = ${n(s.evaluations)} cách, không quá trần ${n(EXHAUSTIVE_MAX_EVALUATIONS)} nên thử hết, không bỏ sót tổ hợp nào trong lưới thử.`];
  if (strategy === 'exhaustive')
    return [
      `Phương pháp: vét cạn (thử lần lượt từng tổ hợp, không bỏ sót, rồi chọn cái tốt nhất) — đơn chỉ tối đa ${n(EXHAUSTIVE_MAX_UNITS)} món nên thử hết ${n(s.evaluations)} cách xếp (mọi thứ tự đặt × hướng đặt, cách gập × loại thùng), không bỏ sót tổ hợp nào trong lưới thử.`,
    ];
  const P = Math.max(4, s.population_size ?? 0);
  const elite = Math.max(1, Math.round(P * DEFAULT_BRKGA.eliteFraction));
  const mutant = Math.max(1, Math.round(P * DEFAULT_BRKGA.mutantFraction));
  const seeds = Math.min(SEED_ORDERINGS, P);
  const size =
    P <= POPULATION_MIN
      ? 'đơn ít món nên lấy mức tối thiểu'
      : P >= POPULATION_MAX
        ? 'đơn nhiều món nên chạm mức tối đa'
        : `${n(POPULATION_PER_UNIT)} cách cho mỗi món × ${n(P / POPULATION_PER_UNIT)} món`;
  const u = sp?.units ?? 0;
  const raw = POPULATION_PER_UNIT * u;
  const why = sp
    ? [u > EXHAUSTIVE_MAX_UNITS ? `có ${n(u)} món (quá ${n(EXHAUSTIVE_MAX_UNITS)})` : '', sp.log10 > Math.log10(EXHAUSTIVE_MAX_EVALUATIONS) ? `${sp.total} cách xếp, gấp ${sp.ratio} lần trần` : ''].filter(Boolean)
    : [];
  // Kế hoạch cũ (chưa lưu cỡ không gian tìm) → câu chung; có thì ghi số thật của đơn.
  const out = sp
    ? [
        `Không gian tìm: ${sp.formula} = ${sp.total} cách xếp.`,
        `Vì sao không vét cạn: vét cạn là thử lần lượt từng cách xếp, mỗi cách phải dựng 3D rồi chấm điểm, nên chỉ dùng khi tối đa ${n(EXHAUSTIVE_MAX_UNITS)} món và dưới ${n(EXHAUSTIVE_MAX_EVALUATIONS)} cách cho kịp thời gian; đơn này ${why.join(' và ')} — nên dùng thuật toán di truyền BRKGA: không thử hết mà chọn có định hướng (cách mồi + lai tạo cách tốt qua từng thế hệ).`,
        `Mỗi cách xếp: một dãy ${n(2 * u + 1)} số — ${n(u)} số quyết định thứ tự đặt, ${n(u)} số chọn hướng/gập cho từng món, 1 số chọn thùng; bộ giải mã dựng thành cách xếp thật (không chồng lấn, không lọt ra ngoài) rồi chấm điểm.`,
        `Vì sao ${n(P)} cách: ${n(POPULATION_PER_UNIT)} cách × ${n(u)} món = ${n(raw)}${raw < POPULATION_MIN ? `, dưới mức tối thiểu nên lấy ${n(POPULATION_MIN)}` : raw > POPULATION_MAX ? `, vượt mức tối đa nên lấy ${n(POPULATION_MAX)}` : ''}.`,
      ]
    : [
        `Phương pháp: thuật toán di truyền BRKGA — đơn có quá nhiều cách xếp (thứ tự × hướng đặt × cách gập × thùng) để thử hết; vét cạn chỉ dùng khi tối đa ${n(EXHAUSTIVE_MAX_UNITS)} món và dưới ${n(EXHAUSTIVE_MAX_EVALUATIONS)} cách.`,
        'Mỗi cách xếp: một dãy số quyết định thứ tự đặt món, hướng đặt, có gập không, dùng thùng nào; bộ giải mã dựng thành cách xếp thật (không chồng lấn, không lọt ra ngoài) rồi chấm điểm.',
        `Vì sao ${n(P)} cách: ${n(POPULATION_PER_UNIT)} cách cho mỗi món, ít nhất ${n(POPULATION_MIN)}, nhiều nhất ${n(POPULATION_MAX)} — ${size}.`,
      ];
  out.push(
    `Thế hệ đầu: ${n(seeds)} cách mồi theo kinh nghiệm (${SEED_NAMES.slice(0, seeds)
      .map((x, i) => `${String(i + 1)}. ${x}`)
      .join('; ')}) + ${n(P - seeds)} cách ngẫu nhiên${sp ? ` — ${n(P)} cách chỉ là một phần rất nhỏ trong ${sp.total} cách xếp, nên phải chọn khôn` : ' để thử cả kiểu xếp không theo lối mòn'}.`,
  );
  if (s.generations > 0)
    out.push(
      `Mỗi thế hệ sau: giữ nguyên ${n(elite)} cách tốt nhất, thêm ${n(mutant)} cách ngẫu nhiên mới để không bị kẹt, còn lại lai một cách tốt với một cách thường (${String(Math.round(DEFAULT_BRKGA.rhoE * 100))}% quyết định theo cách tốt) — cách kém tự rơi khỏi thế hệ sau.`,
      `Đã chạy: ${n(s.generations)} thế hệ, ${n(s.evaluations)} cách xếp; ${s.improvements > 0 ? `${n(s.improvements)} thế hệ tìm được cách tốt hơn thế hệ trước` : 'không thế hệ nào tốt hơn thế hệ đầu'}.`,
    );
  // Mỗi thế hệ chỉ chấm P − elite cách mới (elite giữ nguyên, không chấm lại).
  const bestGen = s.best_at == null ? null : s.best_at <= P ? 0 : Math.ceil((s.best_at - P) / (P - elite));
  if (s.best_at != null && bestGen != null)
    out.push(
      `Cách tốt nhất: lần thử thứ ${n(s.best_at)} — ${bestGen > 0 ? `sinh ra ở thế hệ thứ ${n(bestGen)} nhờ lai tạo` : s.best_at <= seeds ? `cách mồi số ${String(s.best_at)} (${SEED_NAMES[s.best_at - 1] ?? ''})` : `một trong ${n(P - seeds)} cách ngẫu nhiên của thế hệ đầu`}.`,
    );
  // Thứ tự xét khớp điều kiện vòng lặp runBrkga.
  out.push(
    s.generations === 0
      ? `Vì sao dừng ngay: cách tốt nhất của thế hệ đầu đã dùng ${n(lowerBound)} kiện, bằng cận dưới (số kiện ít nhất không thể tránh), nên không cần lai tạo thêm.`
      : bestGen != null && s.generations - bestGen >= DEFAULT_BRKGA.stallGenerations
        ? `Vì sao dừng: ${n(DEFAULT_BRKGA.stallGenerations)} thế hệ liên tiếp sau đó không tìm được cách tốt hơn.`
        : s.generations >= DEFAULT_BRKGA.maxGenerations
          ? `Vì sao dừng: chạm trần ${n(DEFAULT_BRKGA.maxGenerations)} thế hệ.`
          : used <= lowerBound && !BUDGETS.has(s.evaluations)
            ? `Vì sao dừng: cách tốt nhất đã đạt cận dưới ${n(lowerBound)} kiện.`
            : `Vì sao dừng: đã dùng hết ngân sách ${n(s.evaluations)} lần thử dành cho đơn cỡ này.`,
  );
  return out;
}
/** Ngân sách mặc định của defaultEvaluations — chạm đúng số này là dừng vì hết lượt. */
const BUDGETS = new Set([1, 9, 21, 61].map(defaultEvaluations));

/**
 * Tối đa 3 lý do loại (kèm các tổ hợp bị loại vì lý do đó) từ lời chứng minh đã lưu (proof.ts).
 * shortcut: đọc lại câu chữ proof.ts sinh ra; đổi câu ở proof.ts thì ví dụ tự biến mất (không sai), lúc đó lưu lý do có cấu trúc.
 */
function rejectExamples(explanation: string[]): string[] {
  // Gom tổ hợp cùng lý do ("CTN-015, CTN-013: món X không vừa…") để ví dụ không lặp một lý do.
  const byReason = new Map<string, string[]>();
  for (const l of explanation) {
    const m = /^([A-Z0-9-]+(?: \+ [A-Z0-9-]+)*): không thể — (.+?)\.?$/.exec(l);
    if (m?.[1] && m[2]) byReason.set(m[2], [...(byReason.get(m[2]) ?? []), m[1]]);
  }
  return [...byReason].slice(0, 3).map(([reason, combos]) => `${combos.join(', ')} — ${reason}`);
}

const CP_SAT_RESULT: Record<string, string> = {
  infeasible: 'không xếp vừa',
  feasible: 'xếp vừa — tìm được phương án tốt hơn và đã thay vào kế hoạch',
  unknown: 'hết thời gian, chưa kết luận',
};

/** Nêu đúng mã CP-SAT đã kiểm: câu chung "các tổ hợp còn lại" khiến AI gán cả phần phép đo loại cho CP-SAT. */
function modelVerdict(order: PlanLike['orders'][number], chosenCode: string): string {
  const checked = (order.cp_sat_checks ?? [])
    .filter((c) => c.status === 'infeasible')
    .map((c) => c.boxes.map((b) => (b === chosenCode ? `${b} (xếp cách khác)` : b)).join(' + '));
  const rejected = order.search?.rejected_by_measure ?? 0;
  const head = rejected > 0 ? `kiểm nhanh loại ${n(rejected)} phương án, ` : '';
  if (checked.length === 0) return `${head}CP-SAT xác nhận các phương án còn lại không xếp vừa`;
  const shown = checked.slice(0, 3).join(', ');
  const more = checked.length > 3 ? ` và ${n(checked.length - 3)} phương án khác` : '';
  return `${head}CP-SAT xác nhận ${shown}${more} không xếp vừa`;
}

/** Phần CP-SAT cho các tổ hợp phép đo chưa loại được — kể cả khi CP-SAT chưa chạy / không chạy được. */
function cpSatStory(order: PlanLike['orders'][number], used: number, below: string): string {
  if (order.cp_sat === 'pending') return 'CP-SAT: bộ giải ràng buộc của Google OR-Tools đang chạy nền để kiểm các tổ hợp còn lại; lời giải thích sẽ cập nhật khi xong.';
  if (order.cp_sat === 'unavailable') return 'CP-SAT: máy chủ không chạy được lúc tính nên các tổ hợp còn lại chưa được kiểm.';
  if (order.cp_sat === 'skipped') return 'CP-SAT: không chạy cho đơn này nên các tổ hợp còn lại chưa được kiểm.';
  const checks = order.cp_sat_checks ?? [];
  // Gom theo kết quả: "9 bộ không xếp vừa (CTN-002, CTN-027, CTN-030…)" thay vì lặp cùng một câu cho từng bộ.
  const byStatus = new Map<string, string[]>();
  for (const c of checks) byStatus.set(c.status, [...(byStatus.get(c.status) ?? []), c.boxes.join(' + ')]);
  const parts = [...byStatus].map(([st, combos]) => `${n(combos.length)} bộ ${CP_SAT_RESULT[st] ?? st} (${combos.slice(0, 3).join(', ')}${combos.length > 3 ? '…' : ''})`);
  const cutNote = checks.some((c) => c.boxes.length === used) ? ` Thùng cùng số kiện chỉ tính khi cân tính cước ${below}.` : '';
  const left = (order.search?.open_after_measure ?? 0) - checks.length;
  return `CP-SAT (bộ giải ràng buộc của Google OR-Tools) thử xếp chính xác từng bộ còn lại: ${parts.join('; ')}${left > 0 ? `; còn ${n(left)} bộ chưa kịp kiểm` : ''}.${cutNote}`;
}

const CP_SAT_NOT_RUN: Record<string, string> = {
  pending: 'đang chạy nền',
  unavailable: 'không chạy được (máy chủ CP-SAT không phản hồi)',
  skipped: 'không chạy cho đơn này',
};

/**
 * Từng bước từ toàn bộ không gian tìm tới 1 phương án: trước bao nhiêu → sau còn bao nhiêu.
 * Bước "chọn để thử" không phải loại bỏ — phần không thử được phần chứng minh (theo bộ thùng) phủ ở bước cuối.
 * null = kế hoạch cũ chưa có phễu (giữ mục "Bộ giải đã thử những gì" như trước).
 */
function stepsStory(s: Search, strategy: string, prefer: SolvePreference, code: string, order: PlanLike['orders'][number], ranProof: boolean, canRecompute: boolean): string[] | null {
  const steps = s.funnel ?? [];
  if (steps.length === 0) return null;
  const sp = s.space ? spaceOf(s.space) : null;
  const E = s.evaluations;
  const complete = E - s.incomplete;
  const out: string[] = [];
  let no = 0;
  const step = (label: string, text: string): void => {
    no += 1;
    out.push(`Bước ${String(no)} · ${label}: ${text}`);
  };
  /** Dòng con của bước vừa ghi — FE thụt vào ("- " đầu dòng). */
  const sub = (label: string, text: string): void => {
    out.push(`- ${label}: ${text}`);
  };
  // Phần không thử: ghi số đủ khi đếm được, số quá lớn thì nói "gần như toàn bộ".
  const untried = sp && sp.log10 < 12 ? n(Math.round(10 ** sp.log10) - E) : 'gần như toàn bộ';
  if (s.space && sp) {
    const u = s.space.units;
    const per = s.space.per_unit ?? [];
    const names = per.map((x, i) => `${String.fromCharCode(65 + i)} = ${x.sku}`);
    const letters = per.map((_, i) => String.fromCharCode(65 + i));
    step('Toàn bộ', `${sp.total} cách xếp. Mỗi cách xếp là một lựa chọn gồm: thứ tự đặt món + cách đặt từng món + loại thùng.`);
    const bySku = new Map<string, number>();
    for (const x of per) bySku.set(x.sku, (bySku.get(x.sku) ?? 0) + 1);
    const grouped = [...bySku].map(([sku, q]) => (q > 1 ? `${n(q)} × ${sku}` : sku)).join(', ');
    sub(
      'Thứ tự đặt',
      `${n(u)} món${names.length === u ? ` (${u <= 3 ? names.join(', ') : grouped})` : ''}, món nào vào thùng trước → ${Array.from({ length: u }, (_, i) => n(u - i)).join(' × ')} = ${big(Math.log10(Array.from({ length: u }, (_, i) => i + 1).reduce((a, b) => a * b, 1)))} thứ tự${u <= 3 && letters.length === u ? ` (${permutations(letters).map((x) => x.join('→')).join(', ')})` : ''}.`,
    );
    const formOf = (x: (typeof per)[number]): string => {
      const forms = [x.plain > 0 ? `${n(x.plain)} hướng xoay khi để nguyên` : '', x.half > 0 ? `${n(x.half)} khi gập đôi` : '', x.quarter > 0 ? `${n(x.quarter)} khi gập tư` : ''].filter(Boolean);
      return `${forms.join(' + ')} = ${n(x.plain + x.half + x.quarter)} cách${x.half + x.quarter === 0 ? ' (không gập được)' : ''}`;
    };
    if (u <= 3) per.forEach((x, i) => {
      sub(`Cách đặt món ${letters[i] ?? ''} (${x.sku})`, `${formOf(x)}.`);
    });
    else {
      // Món cùng cách đặt nói một lần: 8 dòng giống nhau → 1–2 dòng.
      const byForm = new Map<string, string[]>();
      for (const x of per) {
        const f = formOf(x);
        const skus = byForm.get(f) ?? [];
        if (!skus.includes(x.sku)) skus.push(x.sku);
        byForm.set(f, skus);
      }
      for (const [f, skus] of byForm) sub(`Cách đặt ${skus.join(', ')}`, `${f}.`);
    }
    sub(
      'Cách đặt cả đơn',
      `bộ giải dùng chung lưới ${n(s.space.variants)} cách cho mỗi món (mức của món nhiều cách nhất) → ${Array.from({ length: u }, () => n(s.space?.variants ?? 0)).join(' × ')} = ${big(u * Math.log10(Math.max(1, s.space.variants)))}.`,
    );
    const codes = s.space.box_codes ?? [];
    sub('Loại thùng', `${n(s.space.boxes)} loại trong danh mục${codes.length > 0 && codes.length <= 8 ? ` (${codes.join(', ')})` : ''}.`);
    sub('Nhân lại', `${sp.short.replace(/ thứ tự đặt| cách đặt| loại thùng/g, '')} = ${sp.total} cách xếp.`);
  }
  if (strategy === 'exhaustive') step('Thử', `vét cạn — thử cả ${n(E)} cách xếp, không bỏ cách nào.`);
  else {
    const P = Math.max(4, s.population_size ?? 0);
    const seeds = Math.min(SEED_ORDERINGS, P);
    const elite = Math.max(1, Math.round(P * DEFAULT_BRKGA.eliteFraction));
    const mutant = Math.max(1, Math.round(P * DEFAULT_BRKGA.mutantFraction));
    const u = s.space?.units;
    step('Chọn để thử', `${sp ? `${sp.total} → ` : ''}${n(E)} cách xếp được thử bằng thuật toán di truyền BRKGA.`);
    if (sp)
      sub(
        'Vì sao không thử hết',
        `mỗi cách phải dựng 3D thật rồi chấm điểm; thử hết chỉ làm khi tối đa ${n(EXHAUSTIVE_MAX_UNITS)} món và dưới ${n(EXHAUSTIVE_MAX_EVALUATIONS)} cách — đơn này ${sp.total} cách xếp, gấp ${sp.ratio} lần mức đó.`,
      );
    const raw = u != null ? POPULATION_PER_UNIT * u : null;
    const why =
      raw == null
        ? ''
        : ` (${n(POPULATION_PER_UNIT)} cách × ${n(u ?? 0)} món${raw < POPULATION_MIN ? `, nâng lên mức tối thiểu ${n(POPULATION_MIN)}` : raw > POPULATION_MAX ? `, hạ xuống mức tối đa ${n(POPULATION_MAX)}` : ''})`;
    sub(
      'Thế hệ đầu',
      `${n(P)} cách${why} = ${n(seeds)} cách mồi theo kinh nghiệm (${SEED_NAMES.slice(0, seeds).join('; ')}) + ${n(P - seeds)} cách ngẫu nhiên để thử cả kiểu xếp không theo lối mòn.`,
    );
    sub(
      'Lai tạo',
      s.generations === 0
        ? `không cần — ${s.best_at != null ? `lần thử thứ ${n(s.best_at)}` : 'thế hệ đầu'} đã xếp được ${n(order.lower_bound_parcels)} kiện, bằng số kiện ít nhất không thể tránh, nên dừng ngay sau ${n(E)} lần thử.`
        : `chạy ${n(s.generations)} thế hệ, mỗi thế hệ giữ ${n(elite)} cách tốt nhất, thêm ${n(mutant)} cách ngẫu nhiên, còn lại lai cách tốt với cách thường — tổng ${n(E)} lần thử.`,
    );
    if (sp) sub('Không thử', `${untried} cách xếp — Bước cuối cho biết vì sao vẫn không bỏ lỡ phương án tốt hơn.`);
  }
  step('Xếp đủ hàng', `${n(E)} → ${n(complete)}${s.incomplete > 0 ? ` (bỏ ${n(s.incomplete)} cách còn sót món)` : ' (cách nào cũng xếp đủ)'}.`);
  let prev = complete;
  steps.forEach((f, i) => {
    const [label, fmt] = FUNNEL_TIER[f.tier] ?? [f.tier, null];
    step(`${label}${fmt ? ` (tốt nhất ${fmt(f.best)})` : ''}`, `${n(prev)} → ${n(f.kept)}, bỏ ${n(prev - f.kept)} cách kém hơn${i === 0 && steps.length > 1 ? ' (cách hòa đi tiếp sang tiêu chí sau)' : ''}.`);
    prev = f.kept;
  });
  const at = s.best_at != null ? `lần thử thứ ${n(s.best_at)}` : 'cách tìm thấy sớm nhất';
  if (prev > 1) step('Chọn 1', `${n(prev)} → 1 — ${n(prev)} cách giống hệt nhau ở mọi tiêu chí (cùng thùng, cùng số đo), giữ ${at}: ${code}.`);
  else out.push(`Còn 1: ${at} — ${code}.`);
  if (s.polished === true) out.push('Sau đó: thử gộp hai kiện và chia đều hàng giữa các kiện, tìm được bản tốt hơn — kế hoạch cuối là bản đã chỉnh.');

  // Phần không thử: tổ hợp nào thắng được cũng phải dùng một bộ thùng có thể cho kết quả tốt hơn → xét theo bộ thùng là phủ hết.
  const cand = s.rejected_by_measure + s.open_after_measure;
  const proven = order.proof !== 'heuristic';
  const tried = `${code} là tốt nhất trong ${n(E)} cách đã thử`;
  if (!ranProof) {
    out.push(`Kết quả: ${tried}; ${sp ? `${untried} tổ hợp không thử chưa được kiểm` : 'phần không thử chưa được kiểm'} (chế độ ${PREFER[prefer]} chưa có chứng minh cho kế hoạch này).`);
    return out;
  }
  const infeasibleChecks = (order.cp_sat_checks ?? []).filter((c) => c.status === 'infeasible').length;
  const unchecked = proven ? 0 : order.cp_sat === 'done' ? Math.max(0, s.open_after_measure - infeasibleChecks) : s.open_after_measure;
  if (cand === 0) step('Kiểm phần không thử', `không bộ thùng nào có thể cho kết quả tốt hơn ${code} → không cách xếp chưa thử nào thắng được.`);
  else {
    step(
      'Kiểm phần không thử',
      `cách nào thắng được ${code} cũng phải dùng một bộ thùng có thể tốt hơn. Có ${n(cand)} bộ như vậy: phép đo nhanh loại ${n(s.rejected_by_measure)}${s.open_after_measure === 0 ? '' : order.cp_sat === 'done' ? `, CP-SAT loại ${n(infeasibleChecks)}` : `, CP-SAT ${CP_SAT_NOT_RUN[order.cp_sat] ?? 'chưa chạy'}${order.cp_sat === 'unavailable' && canRecompute ? ' (bật lại máy chủ CP-SAT rồi bấm Tính lại)' : ''}`}${unchecked > 0 ? ` → còn ${n(unchecked)} bộ chưa kiểm xong` : ' → không còn bộ nào'}.`,
    );
  }
  out.push(
    order.proof === 'optimal_global'
      ? `Kết quả: ${code} — trong ${sp ? sp.total : 'mọi'} cách xếp chắc chắn không có phương án tốt hơn.`
      : order.proof === 'optimal_in_model'
        ? `Kết quả: ${code} — trong ${sp ? sp.total : 'mọi'} cách xếp không có phương án tốt hơn, theo mô hình CP-SAT (xem mục "Có phương án nào tốt hơn không").`
        : `Kết quả: ${tried}; còn ${unchecked > 0 ? `${n(unchecked)} bộ thùng` : 'bộ thùng'} có thể tốt hơn chưa kiểm xong nên chưa khẳng định được là tối ưu.`,
  );
  return out;
}

type ParsedRankReason =
  | { kind: 'secondary'; reason: string }
  | { kind: 'true_tie' }
  | { kind: 'missing' };

/** Đọc lý do xếp sau do `box-comparison.ts` lưu (đã cắt số tiền VND nếu có, và đảo vế "X so với Y" về góc nhìn thùng thắng). */
function parseRankReason(row: PlanBoxComparisonRow): ParsedRankReason {
  const raw = row.rank_reason?.trim();
  if (!raw) return { kind: 'missing' };
  const cleaned = stripMoneyComparison(raw).trim();
  if (/ngang mọi tiêu chí,\s*xếp theo mã/i.test(cleaned)) return { kind: 'true_tie' };
  const stripped = cleaned.replace(/^Xếp sau\s+[^:]+:\s*/i, '').replace(/\.$/, '').trim();
  if (!stripped) return { kind: 'missing' };
  const swapped = /^(.+?)\s+([\d.,]+%?|[\d.,]+\s*(?:kg|g|kiện|món))\s+so\s+với\s+([\d.,]+%?|[\d.,]+\s*(?:kg|g|kiện|món))$/i.exec(stripped);
  if (swapped) return { kind: 'secondary', reason: `${swapped[1] ?? ''} ${swapped[3] ?? ''} so với ${swapped[2] ?? ''}` };
  return { kind: 'secondary', reason: stripped };
}

function manualPlanFacts(
  plan: PlanLike,
  parcel: PlanLike['parcels'][number],
  unit: 'túi' | 'thùng',
  parcelOrderCodes: string[],
  isShared: boolean,
  orderCode: string | null,
  canRecompute: boolean,
): ChoiceFacts {
  const code = parcel.box.code;
  const count = Math.max(1, parcelOrderCodes.length);
  const subject = isShared
    ? `${n(count)} đơn${parcelOrderCodes.length > 0 ? ` (${parcelOrderCodes.join(', ')})` : ''} được xếp chung vào ${unit} ${code}`
    : `Đơn${orderCode ? ` ${orderCode}` : ''} được xếp vào ${unit} ${code}`;
  // AOFP-772 — kế hoạch người đóng cấu hình lại: thùng do người chọn, vị trí do bộ giải xếp trong đúng thùng đó.
  const edited = plan.source === 'edited';
  const how = edited ? 'kế hoạch người đóng đã cấu hình lại' : 'kế hoạch đóng tay';
  const manualAdj = [...(plan.adjustments ?? [])].reverse().find((a) => a.kind === (edited ? 'reconfigure' : 'manual_pack'));
  const noteParts = [
    manualAdj?.reason ? `Lý do ghi nhận: ${manualAdj.reason}.` : '',
    manualAdj?.note ? `Ghi chú: ${manualAdj.note}.` : '',
  ].filter(Boolean);
  const summary = `${subject} theo ${how}. Kế hoạch này không lưu phép so sánh với ${unit} khác.`;
  const sourcePoint: ChoicePoint = {
    title: 'Nguồn kế hoạch',
    body: [
      edited ? `${subject} do người đóng chọn khi cấu hình lại; bộ giải chỉ xếp vị trí từng món trong ${unit} đó.` : `${subject} do người xử lý lập kế hoạch thủ công.`,
      ...noteParts,
      edited ? `Bộ giải không chọn ${unit} cho kế hoạch này nên không có bảng so sánh với ${unit} khác.` : `Kế hoạch đóng tay không chạy bộ giải tự động và không lưu bảng so sánh với ${unit} khác.`,
    ].join('\n'),
  };
  const conclusion: ChoicePoint = {
    title: 'Chốt lại',
    body: `Chọn ${unit} ${code} (${parcel.box.name}) cho kiện ${String(parcel.parcel_no)} theo ${how}.\nChưa có số liệu so sánh tự động với ${unit} khác.`,
  };
  const lines = [summary, sourcePoint.body, conclusion.body];
  const numbers = new Set(lines.flatMap(numbersIn));
  return {
    lines,
    numbers,
    chosenCode: code,
    proven: false,
    cpSatCodes: [],
    skipAi: true,
    usableCount: null,
    droppedCount: null,
    totalCatalogCount: null,
    isMailer: parcel.box.kind === 'mailer',
    cartonEvaluations: null,
    hasSecondaryTieBreaker: false,
    canRecompute,
    template: { summary, points: [sourcePoint, conclusion] },
    fixed: { search: [], cut: null, better: null, conclusion },
  };
}

export function choiceFacts(plan: PlanLike, parcelNo: number, options: ChoiceOptions = {}): ChoiceFacts | null {
  const parcel = plan.parcels.find((p) => p.parcel_no === parcelNo);
  if (!parcel) return null;
  const canRecompute = options.canRecompute === true;
  const prefer = plan.solver.options.prefer;
  const order = plan.orders.find((o) => o.order_id.equals(parcel.order_id)) ?? plan.orders.at(0);
  const parcelOrderIds = parcel.order_ids && parcel.order_ids.length > 0 ? parcel.order_ids : [parcel.order_id];
  const parcelOrderCodes = parcelOrderIds
    .map((id) => plan.orders.find((o) => o.order_id.equals(id))?.platform_order_id ?? null)
    .filter((c): c is string => Boolean(c));
  const isShared = parcelOrderIds.length > 1;
  const orderParcels = order
    ? plan.parcels.filter((p) => p.order_id.equals(order.order_id) || p.order_ids?.some((id) => id.equals(order.order_id)))
    : plan.parcels;
  const used = orderParcels.length;
  const isSplit = !isShared && used > 1;
  const parcelIndexInOrder = Math.max(1, orderParcels.findIndex((p) => p.parcel_no === parcelNo) + 1);
  const unit = parcel.box.kind === 'mailer' ? 'túi' : 'thùng';
  const isMailer = parcel.box.kind === 'mailer';
  const code = parcel.box.code;

  if (plan.source === 'manual' || plan.source === 'edited') {
    return manualPlanFacts(plan, parcel, unit, parcelOrderCodes, isShared, order?.platform_order_id ?? null, canRecompute);
  }

  const scopeLabel = isShared
    ? `Kiện chung ${n(parcelOrderIds.length)} đơn${parcelOrderCodes.length > 0 ? ` (${parcelOrderCodes.join(', ')})` : ''} — kiện ${String(parcelNo)}`
    : isSplit
      ? `Kiện ${String(parcelIndexInOrder)}/${String(used)} của đơn${order?.platform_order_id ? ` ${order.platform_order_id}` : ''}`
      : `Kiện ${String(parcelNo)}`;

  // Bậc cắt hạ chỉ còn ở bảng so sánh lưu trước 22/12/2026.
  const tiers = TIERS[prefer].filter((t) => t !== T.cuts || (parcel.box_comparison?.rows ?? []).some((r) => (r.cuts ?? 0) > 0));
  const lines: string[] = [
    `Chế độ tối ưu: ${PREFER[prefer]}. Hai phương án được so theo thứ tự tiêu chí ${tiers.map((t) => t.label).join(' → ')}; chỉ xét tiêu chí sau khi mọi tiêu chí trước hòa nhau.`,
    `${scopeLabel} trên tổng ${String(plan.parcels.length)} kiện dùng ${unit} ${code} (${parcel.box.name}).`,
  ];
  if (isShared) {
    lines.push(`Phạm vi: số liệu và kết luận áp dụng cho cụm ${n(parcelOrderIds.length)} đơn đóng chung${parcelOrderCodes.length > 0 ? ` (${parcelOrderCodes.join(', ')})` : ''}.`);
  } else if (isSplit) {
    lines.push(`Phạm vi: cả đơn cần ${n(used)} kiện; bảng so sánh của kiện này chỉ xét phần hàng nằm trong kiện đang xem.`);
  }
  const points: ChoicePoint[] = [];
  /** Các bậc thực sự loại phương án khác, theo thứ tự. */
  const deciding: string[] = [];
  /** Các bậc hòa trước khi chạm bậc quyết định. */
  const tiedTiers: string[] = [];
  let hasSecondaryTieBreaker = false;
  let usableCount: number | null = null;
  let droppedCount: number | null = null;
  let totalCatalogCount: number | null = null;

  // ① Bộ giải thử những gì + ①b lược dần tới 1 cách — văn bản cố định, AI không viết lại.
  const s = order?.search;
  const cartonEvaluations = s?.evaluations ?? null;
  const fixedSearch: ChoicePoint[] = [];
  if (s) {
    const how = searchStory(s, order.strategy, order.lower_bound_parcels, used);
    const complete = s.by_parcels.reduce((t, b) => t + b.count, 0);
    const split = s.by_parcels.length > 1 ? ` — ${s.by_parcels.map((b) => `${n(b.count)} cách cần ${n(b.parcels)} kiện`).join(', ')}` : s.by_parcels[0] ? ` và đều cần ${n(s.by_parcels[0].parcels)} kiện` : '';
    const kept = s.incomplete > 0 ? `Kết quả: bỏ ${n(s.incomplete)} cách còn sót món; còn ${n(complete)} cách xếp đủ hàng${split}.` : `Kết quả: cả ${n(complete)} cách đều xếp đủ hàng${split}.`;
    const mailerNote = isMailer
      ? [`Lưu ý: ${n(s.evaluations)} cách trên chỉ thử phương án đóng bằng thùng carton (không gồm túi niêm phong). Túi niêm phong được xét riêng rồi so với phương án thùng tốt nhất.`]
      : [];
    const search = [...how, kept, ...mailerNote];
    lines.push(...search);
    fixedSearch.push({ title: isMailer ? 'Bộ giải đã thử những cách carton nào' : 'Bộ giải đã thử những gì', body: search.join('\n') });
    points.push(...fixedSearch);
  }

  // ② Chọn thùng theo bậc.
  const rows = parcel.box_comparison?.rows ?? [];
  const chosenRow = rows.find((r) => r.is_chosen);
  const manualOverride = chosenRow?.rank != null && chosenRow.rank > 1;
  if (rows.length > 0) {
    totalCatalogCount = rows.length;
    const usable = rows.filter((r) => r.eligible);
    usableCount = usable.length;
    droppedCount = rows.length - usable.length;
    const outOfStockRows = rows.filter((r) => !r.eligible && r.available != null && r.available < Math.max(1, r.parcels ?? 1));
    const outOfStock = outOfStockRows.length;
    const noFit = rows.length - usable.length - outOfStock;
    const outStockCodes = outOfStockRows.slice(0, 3).map((r) => r.box_code).join(', ');
    const out = [
      outOfStock > 0 ? `${n(outOfStock)} loại hết tồn${outStockCodes ? ` (${outStockCodes}${outOfStock > 3 ? '…' : ''})` : ''}` : '',
      noFit > 0 ? `${n(noFit)} loại không vừa hàng hoặc quá tải` : '',
    ].filter(Boolean);
    const onlyMailers = isMailer && rows.every((r) => r.kind === 'mailer');
    const catalogWord = onlyMailers ? 'mẫu túi' : 'loại thùng/túi';
    const funnel = out.length > 0
      ? `Danh mục có ${n(rows.length)} ${catalogWord}: ${out.join(', ')}, còn ${n(usable.length)} loại dùng được.`
      : `Cả ${n(rows.length)} ${catalogWord} trong danh mục đều dùng được.`;
    lines.push(funnel);
    const tierLines: string[] = [];
    if (isSplit) {
      tierLines.push(`Phạm vi so sánh: số kiện và độ đầy bên dưới chỉ tính cho phần hàng trong kiện ${String(parcelIndexInOrder)}/${String(used)} của đơn.`);
    }
    if (onlyMailers) {
      tierLines.push(`Lưu ý: bảng so sánh của kiện này chỉ gồm ${n(rows.length)} mẫu túi để chọn cỡ túi; chưa lưu phép so trực tiếp giữa túi và thùng carton.`);
    }
    const missingBoxes = order?.stock_suggestion?.missing ?? [];
    if (missingBoxes.length > 0) {
      tierLines.push(`Kho thiếu bao bì: thiếu ${missingBoxes.map((m) => m.box_code).join(', ')} nên kế hoạch phải dùng phương án thay thế.`);
    }
    if (manualOverride) {
      const rankOne = rows.find((r) => r.rank === 1);
      const changeAdj = [...(plan.adjustments ?? [])]
        .reverse()
        .find((a) => (a.kind === 'change_box' || a.kind === 'change_box_in_session') && (a.box_codes.includes(code) || a.box_codes.length === 0));
      const overrideLines = [
        `Đổi thùng thủ công: kiện đang dùng ${unit} ${code} (xếp hạng ${n(chosenRow.rank ?? 0)} trong bảng so sánh), không phải lựa chọn hạng 1 của bộ giải.`,
        rankOne ? `Phương án hạng 1 theo bộ giải: ${rankOne.box_code} (${rankOne.box_name}).` : '',
        changeAdj?.reason ? `Lý do đổi: ${changeAdj.reason}.` : '',
        changeAdj?.note ? `Ghi chú: ${changeAdj.note}.` : '',
      ].filter(Boolean);
      lines.push(...overrideLines);
      points.push({ title: `Vì sao đang dùng ${code}`, body: [funnel, ...tierLines, ...overrideLines].join('\n') });
    } else {
      let pool = usable;
      for (const tier of tiers) {
        if (pool.length <= 1) break;
        const values = pool.map(tier.get).filter((v): v is number => v != null);
        if (values.length === 0) continue;
        const best = tier.best === 'min' ? Math.min(...values) : Math.max(...values);
        const dropped = pool.filter((r) => tier.get(r) !== best);
        if (dropped.length === 0) {
          const tieText = tier.fmt ? `${tier.label} ${tier.fmt(best)}` : `${tier.label} ngang nhau`;
          if (deciding.length === 0) {
            tiedTiers.push(tieText);
          } else {
            tierLines.push(`Cả ${n(pool.length)} loại còn lại đều hòa ở ${tieText}.`);
          }
          continue;
        }
        const kept = pool.length - dropped.length;
        if (tier.fmt) {
          const eg = dropped
            .slice(0, 3)
            .map((r) => {
              const v = tier.get(r);
              return `${r.box_code} ${v == null ? 'không có số' : tier.fmt?.(v) ?? ''}`;
            })
            .join(', ');
          tierLines.push(
            `Bước ${String(tierLines.filter((l) => l.startsWith('Bước ')).length + 1)} — xét ${tier.label} trong ${n(pool.length)} loại còn lại: tốt nhất ${tier.fmt(best)}; loại ${n(dropped.length)} loại kém hơn (vd ${eg}); còn ${n(kept)} loại cùng ${tier.fmt(best)}${kept === 1 ? ` là ${code}` : ''}.`,
          );
          deciding.push(`${tier.label} ${tier.fmt(best)}`);
        } else {
          const eg = dropped.slice(0, 3).map((r) => r.box_code).join(', ');
          tierLines.push(
            `Bước ${String(tierLines.filter((l) => l.startsWith('Bước ')).length + 1)} — xét ${tier.label} trong ${n(pool.length)} loại còn lại: loại ${n(dropped.length)} loại có ${tier.label} cao hơn (vd ${eg}); còn ${n(kept)} loại có ${tier.label} thấp nhất${kept === 1 ? ` là ${code}` : ''}.`,
          );
          deciding.push(`${tier.label} thấp nhất`);
        }
        pool = pool.filter((r) => tier.get(r) === best);
      }
      if (tiedTiers.length > 0 && deciding.length > 0) {
        tierLines.unshift(`Các loại dùng được đều hòa ở: ${tiedTiers.join(', ')}.`);
      }
      const tiedRows = pool.filter((r) => !r.is_chosen);
      if (tiedRows.length > 0) {
        const parsed = tiedRows.map((r) => ({ code: r.box_code, info: parseRankReason(r) }));
        const secondary = parsed.filter((x): x is { code: string; info: { kind: 'secondary'; reason: string } } => x.info.kind === 'secondary');
        if (secondary.length > 0) {
          hasSecondaryTieBreaker = true;
          for (const x of secondary) {
            tierLines.push(`Phân định ở tiêu chí phụ: các tiêu chí chính hòa nhau; ${code} xếp trên ${x.code} vì ${x.info.reason}.`);
          }
          deciding.push(secondary[0]?.info.reason ?? 'tiêu chí phụ');
        } else if (parsed.every((x) => x.info.kind === 'true_tie')) {
          tierLines.push(`Hòa mọi tiêu chí với ${tiedRows.map((r) => r.box_code).join(', ')} — chọn theo thứ tự danh mục.`);
        } else {
          tierLines.push(`Chưa lưu lý do phân định ở các tiêu chí phụ (cân quy đổi, độ đều tải, trọng tâm) giữa ${code} và ${tiedRows.map((r) => r.box_code).join(', ')}.`);
        }
      } else if (deciding.length > 0) {
        const lastTier = tiers.find((t) => deciding.at(-1)?.startsWith(t.label));
        if (lastTier) tierLines.push(`Tiêu chí quyết định cuối cùng: ${lastTier.label}.`);
      }
      lines.push(...tierLines);
      points.push({ title: `Vì sao là ${code}`, body: [funnel, ...tierLines].join('\n') });
    }
  } else {
    lines.push(`Kế hoạch này chưa có bảng so sánh ${unit} cho kiện ${String(parcelNo)}.`);
    points.push({
      title: `Vì sao là ${code}`,
      body: `Kế hoạch cũ hoặc thiếu dữ liệu chưa lưu bảng so sánh các loại ${unit} cho kiện này.${!s ? ' Đồng thời không lưu dấu vết tìm kiếm của bộ giải.' : ''}`,
    });
  }

  // Món chưa xếp được (partial / no_fit)
  const unplacedItems = order?.unplaced ?? [];
  if (unplacedItems.length > 0) {
    const reasons = [...new Set(unplacedItems.map((u) => u.code))].join(', ');
    lines.push(`Lưu ý: đơn còn ${n(unplacedItems.length)} món chưa xếp được (${reasons}).`);
  }

  // ②b Cắt hạ — việc người đóng phải làm nên phải nói vì sao và cắt thế nào.
  const cut = cutStory(plan, parcel);
  const fixedCut = cut ? { title: 'Vì sao cắt hạ thùng, cắt thế nào', body: cut.join('\n') } : null;
  if (cut && fixedCut) {
    lines.push(...cut);
    points.push(fixedCut);
  }

  // AI viết lại phần chứng minh hay gán nhầm → giữ nguyên bản viết từ số liệu.
  let fixedBetter: ChoicePoint | null = null;
  let verdict: string | null = null;
  const ranProof = !manualOverride && order != null && PROVEN_MODES.has(prefer) && (prefer === 'fewest_parcels' || order.proof !== 'heuristic' || (s != null && s.rejected_by_measure + s.open_after_measure > 0));
  if (order && ranProof) {
    const proof: string[] = [];
    const lb = order.lower_bound_parcels;
    proof.push(
      `Cận dưới: theo thể tích, cân nặng và kích thước món, ${isShared ? 'cụm đơn đóng chung' : 'cả đơn'} cần ít nhất ${n(lb)} kiện; kế hoạch dùng ${n(used)} kiện${used <= lb ? ', không thể ít hơn' : isSplit ? ' (chưa chứng minh bắt buộc phải tách nhiều kiện)' : ''}.`,
    );
    if (s) {
      const cand = s.rejected_by_measure + s.open_after_measure;
      const chosenBill = used === 1 ? chosenRow?.billable_weight_g : null;
      const below = chosenBill != null ? `dưới ${formatGAsKg(chosenBill)}` : 'xuống bậc thấp hơn hiện tại';
      if (cand === 0) proof.push('Không tổ hợp thùng/túi nào có thể tốt hơn.');
      else {
        proof.push(
          `Thế nào là "có thể tốt hơn": ${
            prefer === 'fewest_parcels'
              ? `dùng ít kiện hơn; hoặc cùng số kiện mà cân tính cước có thể ${below}; hoặc cùng cân tính cước mà cân quy đổi thấp hơn`
              : prefer === 'fullest'
                ? 'dùng ít kiện hơn; hoặc cùng số kiện mà có thể đầy hơn'
                : `cân tính cước có thể ${below}; hoặc cùng cước mà chi phí bao bì thấp hơn; hoặc cùng cả hai mà ít kiện hơn`
          }. Có ${n(cand)} bộ thùng như vậy.`,
        );
        const eg = rejectExamples(order.explanation);
        proof.push(`Phép đo nhanh: thể tích, cân, kích thước từng món, diện tích đáy, cước — loại ${n(s.rejected_by_measure)}, còn ${n(s.open_after_measure)} bộ chưa loại được.`);
        if (eg.length > 0) proof.push(`Ví dụ bị loại: ${eg.join('; ')}.`);
      }
      if (s.open_after_measure > 0) proof.push(cpSatStory(order, used, below));
    }
    verdict =
      order.proof === 'optimal_global'
        ? 'Kết luận: chắc chắn tốt nhất (tối ưu toàn cục) — không thùng/túi nào khác có thể ít kiện hơn hay nhẹ cước hơn.'
        : order.proof === 'optimal_in_model'
          ? `Kết luận: tối ưu trong mô hình — ${modelVerdict(order, code)}.`
          : order.cp_sat === 'pending'
            ? 'Kết luận: đang chờ CP-SAT kiểm nốt — kết luận có thể cập nhật sau.'
            : 'Kết luận: chưa chứng minh được là tối ưu — còn bộ thùng có thể tốt hơn chưa kiểm xong.';
    proof.push(verdict);
    if (order.proof === 'optimal_in_model')
      proof.push('"Trong mô hình" nghĩa là: mô hình CP-SAT cố ý chặt hơn luật xếp thật (mỗi món chỉ được đỡ bởi sàn, 1 món, hoặc 2 món phủ kín đáy; tải chồng tính nguyên khối), nên "không xếp được" là theo luật chặt đó — chưa phải chứng minh cho mọi cách xếp.');
    lines.push(...proof);
    fixedBetter = { title: 'Có phương án nào tốt hơn không', body: proof.join('\n') };
    points.push(fixedBetter);
  } else if (!manualOverride && prefer !== 'fewest_parcels') {
    const [criterion, better] = UNPROVEN[prefer];
    const lb = order?.lower_bound_parcels;
    const restText = isMailer
      ? `Phần còn lại: túi ${code} được chọn sau khi xét các túi đủ điều kiện và so với phương án thùng tốt nhất${s ? ` (từ ${n(s.evaluations)} cách xếp carton)` : ''}; có thể còn cách xếp khác ${better} mà bộ giải chưa gặp.`
      : `Phần còn lại: ${code} là tốt nhất trong ${s ? `${n(s.evaluations)} cách xếp` : 'các cách xếp'} bộ giải đã thử; có thể còn cách xếp khác ${better} mà bộ giải chưa gặp.`;
    const body = [
      PROVEN_MODES.has(prefer)
        ? `Chứng minh: chưa chạy cho kế hoạch này (tính trước khi chế độ ${PREFER[prefer]} có phần chứng minh)${canRecompute ? ' — bấm Tính lại để chạy' : ''}; hiện chưa biết chắc.`
        : `Chứng minh: chế độ ${PREFER[prefer]} chưa có — ${criterion} không có phép tính giới hạn như số kiện, nên chưa biết chắc.`,
      tiers[0] === T.parcels && lb != null && used <= lb ? `Về số kiện thì chắc chắn: ${n(used)} kiện bằng số kiện tối thiểu, không thể ít hơn.` : '',
      restText,
    ].filter(Boolean);
    lines.push(...body);
    fixedBetter = { title: 'Có phương án nào tốt hơn không', body: body.join('\n') };
    points.push(fixedBetter);
  }

  // ⓪ Từng bước từ toàn bộ tổ hợp tới 1 phương án — đứng đầu, cần số của phần chứng minh nên dựng sau cùng.
  const steps = !manualOverride && s && !isMailer ? stepsStory(s, order.strategy, prefer, code, order, ranProof, canRecompute) : null;
  if (s && steps) {
    const point = { title: `Từ ${s.space ? `${spaceOf(s.space).total} cách xếp` : `${n(s.evaluations)} cách`} tới 1 phương án`, body: steps.join('\n') };
    lines.push(...steps);
    const old = new Set<ChoicePoint>(fixedSearch);
    fixedSearch.splice(0, fixedSearch.length, point);
    points.splice(0, points.length, point, ...points.filter((x) => !old.has(x)));
  }

  let summary: string;
  if (manualOverride) {
    const rankOne = rows.find((r) => r.rank === 1);
    summary = `${scopeLabel}: đang dùng ${unit} ${code} (hạng ${n(chosenRow.rank ?? 0)}) do đổi thùng thủ công${rankOne ? `, thay vì ${rankOne.box_code} (hạng 1 theo bộ giải)` : ''}.`;
  } else if (tiedTiers.length > 0 && deciding.length > 0 && usableCount != null) {
    summary =
      `${scopeLabel}: ${unit} ${code} được chọn theo chế độ ${PREFER[prefer]}. ` +
      `${n(usableCount)} loại dùng được đều hòa ở ${tiedTiers.join(', ')}; ${code} thắng ở ${deciding.join(', rồi ')}.` +
      (verdict ? ` ${verdict}` : '');
  } else {
    summary =
      `${scopeLabel}: ${unit === 'túi' ? 'túi' : 'thùng'} ${code} được chọn theo chế độ ${PREFER[prefer]}` +
      (deciding.length > 0 ? `: tốt nhất về ${deciding.join(', rồi ')}.` : '.') +
      (verdict ? ` ${verdict}` : '');
  }

  // Mục cuối: chốt chọn gì, số theo thứ tự tiêu chí (không in số tiền VND), chắc chắn tới đâu.
  const values = chosenRow
    ? tiers
        .filter((t) => t !== T.folds && t.fmt != null)
        .flatMap((t) => {
          const v = t.get(chosenRow);
          return v == null || !t.fmt ? [] : [`${t.label} ${t.fmt(v)}`];
        })
    : [];
  const sure = manualOverride
    ? 'Lựa chọn thủ công: không phải phương án hạng 1 của bộ giải.'
    : order?.proof === 'optimal_global'
      ? 'Đã chứng minh: không có phương án nào tốt hơn.'
      : order?.proof === 'optimal_in_model'
        ? 'Đã chứng minh trong mô hình CP-SAT: không có phương án nào tốt hơn.'
        : order?.cp_sat === 'pending'
          ? 'CP-SAT đang kiểm nốt — kết luận có thể cập nhật sau.'
          : isMailer
            ? 'Chưa chứng minh tối ưu: đây là túi được chọn sau khi so với phương án thùng tốt nhất.'
            : !s
              ? 'Kế hoạch cũ không lưu dấu vết tìm kiếm nên chưa kiểm chứng được.'
              : 'Chưa chứng minh tối ưu: đây là phương án tốt nhất bộ giải tìm được.';
  const scopeNote = isSplit ? ` (cả đơn dùng ${n(used)} kiện; số đo trên tính riêng cho kiện này)` : '';
  const conclusion: ChoicePoint = {
    title: 'Chốt lại',
    body: `Chọn ${unit} ${code} (${parcel.box.name}) cho ${scopeLabel}${scopeNote}${values.length > 0 ? `: ${values.join(', ')}` : ''}.\n${sure}`,
  };
  points.push(conclusion);

  const numbers = new Set(lines.flatMap(numbersIn));
  numbersIn(summary).forEach((x) => numbers.add(x));
  const cpSatCodes = [...new Set((order?.cp_sat_checks ?? []).flatMap((c) => c.boxes))];
  return {
    lines,
    numbers,
    chosenCode: code,
    proven: !manualOverride && order != null && order.proof !== 'heuristic',
    cpSatCodes,
    skipAi: manualOverride,
    usableCount,
    droppedCount,
    totalCatalogCount,
    isMailer,
    cartonEvaluations,
    hasSecondaryTieBreaker,
    canRecompute,
    template: { summary, points },
    fixed: { search: fixedSearch, cut: fixedCut, better: fixedBetter, conclusion },
  };
}

/** Ghép bản AI (vì sao thùng này → tốt hơn không) với các mục cố định: thử gì + lược dần trước, cắt hạ sau mục "vì sao". */
export function withFixedPoints(ai: ChoiceExplanation, facts: ChoiceFacts): ChoiceExplanation {
  const [why, ...rest] = ai.points;
  const better = facts.fixed.better ? [facts.fixed.better] : rest;
  return { summary: ai.summary, points: [...facts.fixed.search, ...(why ? [why] : []), ...(facts.fixed.cut ? [facts.fixed.cut] : []), ...better, facts.fixed.conclusion] };
}

/**
 * Câu khẳng định CP-SAT chứng minh / loại phải nêu đúng mã CP-SAT đã kiểm, không kéo theo mã bị phép đo loại.
 */
function cpSatMisattribution(all: string, facts: ChoiceFacts): string | undefined {
  const allowed = new Set([...facts.cpSatCodes, facts.chosenCode]);
  return all.split(/[.;!?\n]/).find((c) => {
    if (!/CP-SAT/i.test(c) || !/chứng minh|không xếp|loại/i.test(c)) return false;
    if (/chưa (được )?(chạy|kiểm)|không chạy|đang chạy/i.test(c)) return false;
    const codes = (c.match(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/g) ?? []).filter((x) => x.toUpperCase() !== 'CP-SAT');
    return !codes.some((x) => facts.cpSatCodes.includes(x)) || codes.some((x) => !allowed.has(x));
  });
}

export function checkAiExplanation(raw: unknown, facts: ChoiceFacts): { ok: ChoiceExplanation } | { reason: string } {
  if (typeof raw !== 'object' || raw === null) return { reason: 'không phải object' };
  const r = raw as Record<string, unknown>;
  if (typeof r.summary !== 'string' || !Array.isArray(r.points)) return { reason: 'thiếu summary/points' };
  const summary = r.summary.trim();
  const points: ChoicePoint[] = [];
  for (const p of r.points) {
    if (typeof p !== 'object' || p === null) return { reason: 'ý không phải object' };
    const { title, body } = p as Record<string, unknown>;
    if (typeof title !== 'string' || typeof body !== 'string' || !title.trim() || !body.trim()) return { reason: 'ý thiếu title/body' };
    points.push({ title: title.trim(), body: body.trim() });
  }
  if (!summary || summary.length > 600 || points.length < 1 || points.length > 3) return { reason: `độ dài sai (${String(points.length)} ý)` };
  // AI hay viết gạch nối không ngắt (CP‑SAT, CTN‑006) → đưa về '-' trước khi so mã.
  const all = [summary, ...points.flatMap((p) => [p.title, p.body])].join('\n').replace(/[\u2010-\u2015\u2212]/g, '-');
  if (!all.includes(facts.chosenCode)) return { reason: `không nhắc ${facts.chosenCode}` };
  const field = /\b[a-z]+_[a-z_]+\b/.exec(all);
  if (field) return { reason: `lộ tên trường ${field[0]}` };
  // Không hiện số tiền VND (đã bỏ chi phí khỏi giao diện). Lưu ý: "đ" không thuộc \w nên không dùng \b.
  const money = /\d[\d.,]*\s*(?:đ|đồng|vnd)(?![a-zA-ZÀ-ỹ0-9])/i.exec(all);
  if (money) return { reason: `lộ số tiền ${money[0]}` };
  // Chặn đảo nghĩa số lượng ứng viên (vd "loại 14 loại dùng được").
  if (/loại\s+(?:bỏ\s+)?\d[\d.,]*\s+loại\s+dùng\s+được/i.test(all)) {
    return { reason: 'đảo nghĩa số loại dùng được thành số loại bị loại' };
  }
  if (facts.usableCount != null && facts.usableCount !== facts.droppedCount) {
    const inverted = [...all.matchAll(/loại\s+(?:bỏ\s+)?(\d[\d.,]*)\s+loại\s+(?:thùng|túi)/gi)].find(
      (m) => numbersIn(m[1] ?? '')[0] === String(facts.usableCount),
    );
    if (inverted) return { reason: `đảo nghĩa: nói loại ${inverted[1] ?? ''} trong khi có ${String(facts.usableCount)} loại dùng được` };
  }
  // Chặn gộp số cách thử carton cho túi (ca 720000057).
  if (facts.isMailer && facts.cartonEvaluations != null) {
    const evalStr = String(facts.cartonEvaluations);
    const badMailer = all.split(/[.;!?\n]/).find((c) => {
      const m = /tốt\s+nhất\s+trong\s+(\d[\d.,]*)\s+cách/i.exec(c);
      if (!m) return false;
      return numbersIn(m[1] ?? '')[0] === evalStr && (c.includes(facts.chosenCode) || /túi/i.test(c));
    });
    if (badMailer) return { reason: `gộp số cách thử carton cho túi: "${badMailer.trim()}"` };
  }
  // Chặn tự khẳng định "hòa mọi tiêu chí" khi có tiêu chí phụ phân định (ca 820000024).
  if (facts.hasSecondaryTieBreaker && /hòa\s+mọi\s+(?:tiêu\s+chí|bậc)/i.test(all)) {
    return { reason: 'nói hòa mọi tiêu chí dù đã có tiêu chí phụ phân định' };
  }
  // Chặn mời "bấm Tính lại" khi trạng thái/quyền không cho phép.
  if (!facts.canRecompute && /bấm\s+tính\s+lại|hãy\s+tính\s+lại|tính\s+lại\s+kế\s+hoạch/i.test(all)) {
    return { reason: 'gợi ý tính lại khi không được phép' };
  }
  // AI hay "chốt" giùm: chưa chứng minh thì không được nói tối ưu / không có phương án tốt hơn.
  const claim = facts.proven
    ? undefined
    : all
        .split(/[.;!?\n]/)
        .find((c) => /tối ưu toàn cục|tối ưu trong mô hình|đã (được )?chứng minh|không (có|còn) (giải pháp|phương án|lựa chọn)[^,]{0,20}tốt hơn/i.test(c) && !/không (thể )?khẳng định|chưa (được )?chứng minh|không chạy|không chứng minh/i.test(c));
  if (claim) return { reason: `tự khẳng định khi chưa chứng minh: "${claim.trim()}"` };
  const cpSat = cpSatMisattribution(all, facts);
  if (cpSat) return { reason: `gán nhầm cho CP-SAT: "${cpSat.trim()}"` };
  // Số nhỏ (thứ tự bước, "2 tiêu chí") được phép; còn lại phải có trong dữ kiện — AI không được bịa số.
  const bad = numbersIn(all).filter((x) => !facts.numbers.has(x) && !(Number.isInteger(Number(x)) && Number(x) <= 10));
  return bad.length === 0 ? { ok: { summary, points } } : { reason: `số không có trong dữ kiện: ${bad.join(', ')}` };
}
