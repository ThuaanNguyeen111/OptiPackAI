import { formatGAsKg } from '../../../common/utils/measure-format.util';
import type { PlanBoxComparisonRow, PlanOrder, PlanParcel } from '../schemas/packing-plan.schema';
import { volumetricWeightG } from '../../../common/utils/units';
import { DEFAULT_BRKGA } from './brkga';
import { DEFAULT_CHARGE_RULE, MIN_BOX_CUT_MM, billableWeightG } from './objective';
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
  template: ChoiceExplanation;
  /** Mục viết cố định từ số liệu (AI không viết lại): thử gì + lược dần, và cắt hạ. */
  fixed: { search: ChoicePoint[]; cut: ChoicePoint | null; better: ChoicePoint | null; conclusion: ChoicePoint };
}

interface PlanLike {
  solver: { options: { prefer: SolvePreference }; inputs?: { volumetric_divisor: number; billing_step_g: number } | null };
  orders: Pick<PlanOrder, 'order_id' | 'proof' | 'lower_bound_parcels' | 'strategy' | 'search' | 'cp_sat' | 'cp_sat_checks' | 'cp_sat_checked' | 'explanation'>[];
  parcels: Pick<PlanParcel, 'parcel_no' | 'order_id' | 'order_ids' | 'box' | 'box_comparison' | 'estimated_weight_g' | 'volumetric_weight_g'>[];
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

/** Cắt hạ: vì sao cắt (cân quy đổi/cước trước–sau tính lại theo luật của kế hoạch), luật cắt, cách cắt. null = không cắt. */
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
  return [
    `Vì sao cắt: thùng ${box.code} cao lòng ${cm(from)} cm nhưng chồng hàng cao không quá ${cm(to)} cm, nên cắt bỏ ${cm(from - to)} cm vách trống phía trên.`,
    `Lợi ích: hãng tính cước theo số lớn hơn giữa cân thật và cân quy đổi (thể tích ngoài chia ${n(divisor)}); thùng thấp hơn thì cân quy đổi giảm từ ${formatGAsKg(volBefore)} xuống ${formatGAsKg(volAfter)}, cân tính cước ${billBefore > billAfter ? `giảm từ ${formatGAsKg(billBefore)} xuống ${formatGAsKg(billAfter)}` : `giữ ở ${formatGAsKg(billAfter)} (cân thật hoặc bậc làm tròn ${formatGAsKg(step)} đã quyết định)`}; hàng cũng ít xô lệch, ít khoảng trống phải chèn.`,
    'Lưu ý: mọi số của kiện này (cân, cước, độ lấp đầy) đều tính theo thùng đã cắt.',
    `Luật cắt hạ: chỉ cắt khi bỏ được từ ${cm(MIN_BOX_CUT_MM)} cm trở lên; chiều cao mới bằng đỉnh chồng hàng làm tròn lên cm${floor != null ? `, không thấp hơn ${cm(floor)} cm (lòng thùng thấp nhất trong danh mục) để vẫn gập được nắp và che chắn hàng` : ''}.`,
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
  fmt: (n: number) => string;
}
const vnd = (n: number): string => `${Math.round(n).toLocaleString('vi-VN')} đ`;
const T = {
  parcels: { label: 'số kiện', get: (r) => r.parcels, best: 'min', fmt: (n) => `${String(n)} kiện` },
  billable: { label: 'cân tính cước', get: (r) => r.billable_weight_g, best: 'min', fmt: (n) => formatGAsKg(n) },
  packaging: { label: 'giá thùng + vật tư', get: (r) => r.packaging_cost_vnd, best: 'min', fmt: vnd },
  fill: { label: 'độ lấp đầy', get: (r) => r.fill_ratio, best: 'max', fmt: (n) => `${String(Math.round(n * 100))}%` },
  folds: { label: 'số món phải gập', get: (r) => r.folds, best: 'min', fmt: (n) => `${String(n)} món` },
} satisfies Record<string, Tier>;
/** Khớp objectiveTierOrder (bỏ bậc bảng so sánh không có số). */
const TIERS: Record<SolvePreference, Tier[]> = {
  fewest_parcels: [T.parcels, T.billable, T.packaging, T.folds],
  cheapest: [T.billable, T.packaging, T.parcels, T.folds],
  lowest_total_vnd: [T.parcels, T.billable, T.packaging, T.folds],
  fullest: [T.parcels, T.fill, T.billable, T.packaging, T.folds],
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
  est_total_vnd: ['tổng tiền ước tính', (v) => `${Math.round(v).toLocaleString('vi-VN')} đ`],
  packaging_cost_vnd: ['giá thùng + vật tư', (v) => `${Math.round(v).toLocaleString('vi-VN')} đ`],
  volumetric_g: ['cân quy đổi', formatGAsKg],
  fill: ['độ lấp đầy', (v) => `${String(Math.round(v * 100))}%`],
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
    ratio: big(log10 - Math.log10(EXHAUSTIVE_MAX_EVALUATIONS)),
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
    ? [u > EXHAUSTIVE_MAX_UNITS ? `có ${n(u)} món (quá ${n(EXHAUSTIVE_MAX_UNITS)})` : '', sp.log10 > Math.log10(EXHAUSTIVE_MAX_EVALUATIONS) ? `${sp.total} tổ hợp, gấp ${sp.ratio} lần trần` : ''].filter(Boolean)
    : [];
  // Kế hoạch cũ (chưa lưu cỡ không gian tìm) → câu chung; có thì ghi số thật của đơn.
  const out = sp
    ? [
        `Không gian tìm: ${sp.formula} = ${sp.total} tổ hợp.`,
        `Vì sao không vét cạn: vét cạn là thử lần lượt từng tổ hợp, mỗi tổ hợp phải dựng cách xếp 3D rồi chấm điểm, nên chỉ dùng khi tối đa ${n(EXHAUSTIVE_MAX_UNITS)} món và dưới ${n(EXHAUSTIVE_MAX_EVALUATIONS)} tổ hợp cho kịp thời gian; đơn này ${why.join(' và ')} — nên dùng thuật toán di truyền BRKGA: không thử hết mà chọn có định hướng (cách mồi + lai tạo cách tốt qua từng thế hệ).`,
        `Mỗi cách xếp: một dãy ${n(2 * u + 1)} số — ${n(u)} số quyết định thứ tự đặt, ${n(u)} số chọn hướng/gập cho từng món, 1 số chọn thùng; bộ giải mã dựng thành cách xếp thật (không chồng lấn, không lọt ra ngoài) rồi chấm điểm.`,
        `Vì sao ${n(P)} cách: ${n(POPULATION_PER_UNIT)} cách × ${n(u)} món = ${n(raw)}${raw < POPULATION_MIN ? `, dưới mức tối thiểu nên lấy ${n(POPULATION_MIN)}` : raw > POPULATION_MAX ? `, vượt mức tối đa nên lấy ${n(POPULATION_MAX)}` : ''}.`,
      ]
    : [
        `Phương pháp: thuật toán di truyền BRKGA — đơn có quá nhiều tổ hợp (thứ tự × hướng đặt × cách gập × thùng) để thử hết; vét cạn chỉ dùng khi tối đa ${n(EXHAUSTIVE_MAX_UNITS)} món và dưới ${n(EXHAUSTIVE_MAX_EVALUATIONS)} cách.`,
        'Mỗi cách xếp: một dãy số quyết định thứ tự đặt món, hướng đặt, có gập không, dùng thùng nào; bộ giải mã dựng thành cách xếp thật (không chồng lấn, không lọt ra ngoài) rồi chấm điểm.',
        `Vì sao ${n(P)} cách: ${n(POPULATION_PER_UNIT)} cách cho mỗi món, ít nhất ${n(POPULATION_MIN)}, nhiều nhất ${n(POPULATION_MAX)} — ${size}.`,
      ];
  out.push(
    `Thế hệ đầu: ${n(seeds)} cách mồi theo kinh nghiệm (${SEED_NAMES.slice(0, seeds)
      .map((x, i) => `${String(i + 1)}. ${x}`)
      .join('; ')}) + ${n(P - seeds)} cách ngẫu nhiên${sp ? ` — ${n(P)} cách chỉ là một phần rất nhỏ trong ${sp.total} tổ hợp, nên phải chọn khôn` : ' để thử cả kiểu xếp không theo lối mòn'}.`,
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
  infeasible: 'chứng minh không xếp vừa',
  feasible: 'xếp vừa — tìm được phương án tốt hơn và đã thay vào kế hoạch',
  unknown: 'hết thời gian, chưa kết luận',
};

/** Nêu đúng mã CP-SAT đã kiểm: câu chung "các tổ hợp còn lại" khiến AI gán cả phần phép đo loại cho CP-SAT. */
function modelVerdict(order: PlanLike['orders'][number]): string {
  const checked = (order.cp_sat_checks ?? []).filter((c) => c.status === 'infeasible').map((c) => c.boxes.join(' + '));
  const rejected = order.search?.rejected_by_measure ?? 0;
  const head = rejected > 0 ? `phép đo nhanh loại ${n(rejected)} tổ hợp, ` : '';
  if (checked.length === 0) return `${head}CP-SAT chứng minh các tổ hợp còn lại không xếp được`;
  const shown = checked.slice(0, 3).join(', ');
  const more = checked.length > 3 ? ` và ${n(checked.length - 3)} tổ hợp khác` : '';
  return `${head}CP-SAT chứng minh ${shown}${more} không xếp được`;
}

/** Phần CP-SAT cho các tổ hợp phép đo chưa loại được — kể cả khi CP-SAT chưa chạy / không chạy được. */
function cpSatStory(order: PlanLike['orders'][number], used: number, below: string): string {
  if (order.cp_sat === 'pending') return 'CP-SAT: bộ giải ràng buộc của Google OR-Tools đang chạy nền để kiểm các tổ hợp còn lại; lời giải thích sẽ cập nhật khi xong.';
  if (order.cp_sat === 'unavailable') return 'CP-SAT: máy chủ không chạy được lúc tính nên các tổ hợp còn lại chưa được kiểm.';
  if (order.cp_sat === 'skipped') return 'CP-SAT: không chạy cho đơn này nên các tổ hợp còn lại chưa được kiểm.';
  const checks = order.cp_sat_checks ?? [];
  const each = checks.slice(0, 3).map((c) => {
    // Cùng số kiện với kế hoạch: proof.ts gửi CP-SAT bản đã cắt hạ tới mức cước tụt bậc, không phải thùng nguyên.
    const what = c.boxes.length === used ? `${c.boxes.join(' + ')} cắt hạ đủ thấp để cân tính cước ${below}` : `${c.boxes.join(' + ')} (ít kiện hơn)`;
    return `${what}: ${CP_SAT_RESULT[c.status] ?? c.status}`;
  });
  const more = (order.cp_sat_checked ?? checks.length) - each.length;
  return `CP-SAT: bộ giải ràng buộc của Google OR-Tools dựng mô hình xếp chính xác cho từng tổ hợp còn lại — ${each.join('; ')}${more > 0 ? `; và ${n(more)} tổ hợp khác` : ''}.`;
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
function stepsStory(s: Search, strategy: string, prefer: SolvePreference, code: string, order: PlanLike['orders'][number], ranProof: boolean): string[] | null {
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
    step('Toàn bộ', `${sp.total} tổ hợp. Mỗi tổ hợp là một lựa chọn gồm: thứ tự đặt món + cách đặt từng món + loại thùng.`);
    sub(
      'Thứ tự đặt',
      `${n(u)} món${names.length === u ? ` (${names.join(', ')})` : ''}, món nào vào thùng trước → ${Array.from({ length: u }, (_, i) => n(u - i)).join(' × ')} = ${big(Math.log10(Array.from({ length: u }, (_, i) => i + 1).reduce((a, b) => a * b, 1)))} thứ tự${u <= 3 && letters.length === u ? ` (${permutations(letters).map((x) => x.join('→')).join(', ')})` : ''}.`,
    );
    per.forEach((x, i) => {
      const forms = [x.plain > 0 ? `${n(x.plain)} hướng xoay khi để nguyên` : '', x.half > 0 ? `${n(x.half)} khi gập đôi` : '', x.quarter > 0 ? `${n(x.quarter)} khi gập tư` : ''].filter(Boolean);
      sub(`Cách đặt món ${letters[i] ?? ''} (${x.sku})`, `${forms.join(' + ')} = ${n(x.plain + x.half + x.quarter)} cách${x.half + x.quarter === 0 ? ' (không gập được)' : ''}.`);
    });
    sub(
      'Cách đặt cả đơn',
      `bộ giải dùng chung lưới ${n(s.space.variants)} cách cho mỗi món (mức của món nhiều cách nhất) → ${Array.from({ length: u }, () => n(s.space?.variants ?? 0)).join(' × ')} = ${big(u * Math.log10(Math.max(1, s.space.variants)))}.`,
    );
    const codes = s.space.box_codes ?? [];
    sub('Loại thùng', `${n(s.space.boxes)} loại trong danh mục${codes.length > 0 ? ` (${codes.join(', ')})` : ''}.`);
    sub('Nhân lại', `${sp.short.replace(/ thứ tự đặt| cách đặt| loại thùng/g, '')} = ${sp.total} tổ hợp.`);
  }
  if (strategy === 'exhaustive') step('Thử', `vét cạn — thử cả ${n(E)} tổ hợp, không bỏ cái nào.`);
  else {
    const P = Math.max(4, s.population_size ?? 0);
    const seeds = Math.min(SEED_ORDERINGS, P);
    const elite = Math.max(1, Math.round(P * DEFAULT_BRKGA.eliteFraction));
    const mutant = Math.max(1, Math.round(P * DEFAULT_BRKGA.mutantFraction));
    const u = s.space?.units;
    step('Chọn để thử', `${sp ? `${sp.total} → ` : ''}${n(E)} tổ hợp được thử bằng thuật toán di truyền BRKGA.`);
    if (sp)
      sub(
        'Vì sao không thử hết',
        `mỗi tổ hợp phải dựng cách xếp 3D thật rồi chấm điểm; thử hết chỉ làm khi tối đa ${n(EXHAUSTIVE_MAX_UNITS)} món và dưới ${n(EXHAUSTIVE_MAX_EVALUATIONS)} tổ hợp — đơn này ${sp.total} tổ hợp, gấp ${sp.ratio} lần mức đó.`,
      );
    if (u != null) {
      const raw = POPULATION_PER_UNIT * u;
      sub(`Vì sao mỗi thế hệ ${n(P)} cách`, `${n(POPULATION_PER_UNIT)} cách × ${n(u)} món = ${n(raw)}${raw < POPULATION_MIN ? `, dưới mức tối thiểu nên lấy ${n(POPULATION_MIN)}` : raw > POPULATION_MAX ? `, vượt mức tối đa nên lấy ${n(POPULATION_MAX)}` : ''}.`);
    }
    sub(`${n(seeds)} cách mồi (lần thử 1–${n(seeds)})`, `xếp theo kinh nghiệm — ${SEED_NAMES.slice(0, seeds).map((x, i) => `${String(i + 1)}. ${x}`).join('; ')}.`);
    sub(`${n(P - seeds)} cách ngẫu nhiên (lần thử ${n(seeds + 1)}–${n(P)})`, 'thứ tự, cách đặt và thùng chọn ngẫu nhiên, để thử cả kiểu xếp không theo lối mòn.');
    sub(
      'Lai tạo',
      s.generations === 0
        ? `không cần — ${s.best_at != null ? `lần thử thứ ${n(s.best_at)}` : 'thế hệ đầu'} đã xếp được ${n(order.lower_bound_parcels)} kiện, bằng số kiện ít nhất không thể tránh, nên dừng ngay sau ${n(E)} lần thử.`
        : `chạy ${n(s.generations)} thế hệ, mỗi thế hệ giữ ${n(elite)} cách tốt nhất, thêm ${n(mutant)} cách ngẫu nhiên, còn lại lai cách tốt với cách thường — tổng ${n(E)} lần thử.`,
    );
    if (sp) sub('Không thử', `${untried} tổ hợp — Bước cuối cho biết vì sao vẫn không bỏ lỡ phương án tốt hơn.`);
  }
  step('Xếp đủ hàng', `${n(E)} → ${n(complete)}${s.incomplete > 0 ? ` (bỏ ${n(s.incomplete)} cách còn sót món)` : ' (cách nào cũng xếp đủ)'}.`);
  let prev = complete;
  for (const f of steps) {
    const [label, fmt] = FUNNEL_TIER[f.tier] ?? [f.tier, null];
    step(`${label}${fmt ? ` (tốt nhất ${fmt(f.best)})` : ''}`, `${n(prev)} → ${n(f.kept)} — loại ${n(prev - f.kept)} cách kém hơn; cách hòa mới so tiếp tiêu chí sau.`);
    prev = f.kept;
  }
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
  if (cand === 0) step('Kiểm phần không thử', `không bộ thùng nào có thể cho kết quả tốt hơn ${code}, kể cả cắt hạ thấp nhất → không tổ hợp không thử nào thắng được.`);
  else {
    const infeasible = (order.cp_sat_checks ?? []).filter((c) => c.status === 'infeasible').length;
    const left = proven ? 0 : Math.max(0, s.open_after_measure - infeasible);
    step(
      'Kiểm phần không thử',
      `tổ hợp nào thắng được ${code} cũng phải dùng một bộ thùng có thể cho kết quả tốt hơn — có ${n(cand)} bộ như vậy; phép đo nhanh loại ${n(s.rejected_by_measure)} → còn ${n(s.open_after_measure)}${s.open_after_measure === 0 ? '' : order.cp_sat === 'done' ? `; CP-SAT loại ${n(infeasible)} → còn ${n(left)}` : `; CP-SAT ${CP_SAT_NOT_RUN[order.cp_sat] ?? 'chưa chạy'} → còn ${n(s.open_after_measure)} bộ chưa kiểm${order.cp_sat === 'unavailable' ? ' (bật lại máy chủ CP-SAT rồi bấm Tính lại)' : ''}`}.`,
    );
  }
  out.push(
    order.proof === 'optimal_global'
      ? `Kết quả: ${code} — trong ${sp ? sp.total : 'mọi'} tổ hợp chắc chắn không có phương án tốt hơn.`
      : order.proof === 'optimal_in_model'
        ? `Kết quả: ${code} — trong ${sp ? sp.total : 'mọi'} tổ hợp không có phương án tốt hơn, theo mô hình CP-SAT (xem mục "Có phương án nào tốt hơn không").`
        : `Kết quả: ${tried}; còn bộ thùng có thể tốt hơn chưa loại được nên chưa chắc là tối ưu.`,
  );
  return out;
}

export function choiceFacts(plan: PlanLike, parcelNo: number): ChoiceFacts | null {
  const parcel = plan.parcels.find((p) => p.parcel_no === parcelNo);
  if (!parcel) return null;
  const prefer = plan.solver.options.prefer;
  const order = plan.orders.find((o) => o.order_id.equals(parcel.order_id)) ?? plan.orders.at(0);
  const used = order ? plan.parcels.filter((p) => p.order_id.equals(order.order_id) || p.order_ids?.some((id) => id.equals(order.order_id))).length : plan.parcels.length;
  const unit = parcel.box.kind === 'mailer' ? 'túi' : 'thùng';
  const code = parcel.box.code;

  const lines: string[] = [
    `Chế độ tối ưu: ${PREFER[prefer]}. Hai phương án được so theo thứ tự tiêu chí ${TIERS[prefer].map((t) => t.label).join(' → ')}; chỉ xét tiêu chí sau khi mọi tiêu chí trước hòa nhau.`,
    `Kiện ${String(parcelNo)} trên ${String(plan.parcels.length)} kiện dùng ${unit} ${code} (${parcel.box.name}).`,
  ];
  const points: ChoicePoint[] = [];
  /** Các bậc thực sự loại phương án khác, theo thứ tự — "vì sao" ngắn gọn cho câu tóm tắt. */
  const deciding: string[] = [];

  // ① Bộ giải thử những gì + ①b lược dần tới 1 cách — văn bản cố định, AI không viết lại (AI hay rút gọn mất ý).
  const s = order?.search;
  const fixedSearch: ChoicePoint[] = [];
  if (s) {
    const how = searchStory(s, order.strategy, order.lower_bound_parcels, used);
    const complete = s.by_parcels.reduce((t, b) => t + b.count, 0);
    const split = s.by_parcels.length > 1 ? ` — ${s.by_parcels.map((b) => `${n(b.count)} cách cần ${n(b.parcels)} kiện`).join(', ')}` : s.by_parcels[0] ? ` và đều cần ${n(s.by_parcels[0].parcels)} kiện` : '';
    const kept = s.incomplete > 0 ? `Kết quả: bỏ ${n(s.incomplete)} cách còn sót món; còn ${n(complete)} cách xếp đủ hàng${split}.` : `Kết quả: cả ${n(complete)} cách đều xếp đủ hàng${split}.`;
    // Túi thắng: bước tìm là của phương án đóng thùng (solve-with-mailers), nói rõ để không hiểu nhầm.
    const mailerNote = parcel.box.kind === 'mailer' ? [`Lưu ý: các cách trên là phương án đóng thùng carton; túi niêm phong được xét riêng rồi so với phương án thùng tốt nhất (xem mục Vì sao là ${code}).`] : [];
    const search = [...how, kept, ...mailerNote];
    lines.push(...search);
    fixedSearch.push({ title: 'Bộ giải đã thử những gì', body: search.join('\n') });
    points.push(...fixedSearch);
  }

  // ② Chọn thùng theo bậc.
  const rows = parcel.box_comparison?.rows ?? [];
  if (rows.length > 0) {
    const usable = rows.filter((r) => r.eligible);
    const outOfStock = rows.filter((r) => !r.eligible && r.available != null && r.available < Math.max(1, r.parcels ?? 1)).length;
    const noFit = rows.length - usable.length - outOfStock;
    const out = [outOfStock > 0 ? `${n(outOfStock)} loại hết tồn` : '', noFit > 0 ? `${n(noFit)} loại không vừa hàng hoặc quá tải` : ''].filter(Boolean);
    const funnel = out.length > 0 ? `Danh mục có ${n(rows.length)} loại thùng/túi: ${out.join(', ')}, còn ${n(usable.length)} loại dùng được.` : `Cả ${n(rows.length)} loại thùng/túi trong danh mục đều dùng được.`;
    lines.push(funnel);
    const tierLines: string[] = [];
    let pool = usable;
    for (const tier of TIERS[prefer]) {
      if (pool.length <= 1) break;
      const values = pool.map(tier.get).filter((v): v is number => v != null);
      if (values.length === 0) continue;
      const best = tier.best === 'min' ? Math.min(...values) : Math.max(...values);
      const dropped = pool.filter((r) => tier.get(r) !== best);
      if (dropped.length === 0) continue;
      const eg = dropped
        .slice(0, 3)
        .map((r) => {
          const v = tier.get(r);
          return `${r.box_code} ${v == null ? 'không có số' : tier.fmt(v)}`;
        })
        .join(', ');
      const kept = pool.length - dropped.length;
      tierLines.push(
        `Bước ${String(tierLines.length + 1)} — xét ${tier.label} trong ${n(pool.length)} loại còn lại: tốt nhất ${tier.fmt(best)}; loại ${n(dropped.length)} loại kém hơn (vd ${eg}); còn ${n(kept)} loại cùng ${tier.fmt(best)}${kept === 1 ? ` là ${code}` : ''}.`,
      );
      deciding.push(`${tier.label} ${tier.fmt(best)}`);
      pool = pool.filter((r) => tier.get(r) === best);
    }
    const tied = pool.filter((r) => !r.is_chosen).map((r) => r.box_code);
    if (tied.length > 0) tierLines.push(`Hòa mọi tiêu chí với ${tied.join(', ')} — chọn theo thứ tự danh mục.`);
    else if (deciding.length > 0) tierLines.push(`Tiêu chí quyết định cuối cùng: ${TIERS[prefer].find((t) => deciding.at(-1)?.startsWith(t.label))?.label ?? ''}.`);
    lines.push(...tierLines);
    points.push({ title: `Vì sao là ${code}`, body: [funnel, ...tierLines].join('\n') });
  }

  // ②b Cắt hạ — việc người đóng phải làm nên phải nói vì sao và cắt thế nào.
  const cut = cutStory(plan, parcel);
  const fixedCut = cut ? { title: 'Vì sao cắt hạ thùng, cắt thế nào', body: cut.join('\n') } : null;
  if (cut && fixedCut) {
    lines.push(...cut);
    points.push(fixedCut);
  }

  // AI viết lại phần chứng minh hay gán nhầm (vd cả phần phép đo loại thành "CP-SAT chứng minh") → giữ nguyên bản viết từ số liệu.
  let fixedBetter: ChoicePoint | null = null;
  // ③ Có phương án nào tốt hơn không — chỉ chế độ Ít kiện nhất có phần chứng minh.
  let verdict: string | null = null;
  // Có chứng minh: Ít kiện nhất / Đầy thùng nhất / Rẻ nhất (AOFP-597). Kế hoạch cũ của 2 chế độ sau chưa chạy chứng minh
  // (nhãn heuristic, không tổ hợp nào được đo) → nói rõ là chưa chạy, đừng kể như "chứng minh thất bại".
  const ranProof = order != null && PROVEN_MODES.has(prefer) && (prefer === 'fewest_parcels' || order.proof !== 'heuristic' || (s != null && s.rejected_by_measure + s.open_after_measure > 0));
  if (order && ranProof) {
    const proof: string[] = [];
    const lb = order.lower_bound_parcels;
    proof.push(
      `Cận dưới: theo thể tích, cân nặng và kích thước món, đơn cần ít nhất ${n(lb)} kiện; kế hoạch dùng ${n(used)} kiện${used <= lb ? ', không thể ít hơn' : ''}.`,
    );
    if (s) {
      const cand = s.rejected_by_measure + s.open_after_measure;
      const chosenBill = used === 1 ? parcel.box_comparison?.rows.find((r) => r.is_chosen)?.billable_weight_g : null;
      const below = chosenBill != null ? `dưới ${formatGAsKg(chosenBill)}` : 'xuống bậc thấp hơn hiện tại';
      if (cand === 0) proof.push('Không tổ hợp thùng/túi nào có thể tốt hơn, kể cả khi cắt hạ thấp nhất.');
      else {
        proof.push(
          `Thế nào là "có thể tốt hơn": ${
            prefer === 'fewest_parcels'
              ? `dùng ít kiện hơn; hoặc cùng số kiện nhưng nếu cắt hạ thấp nhất thì cân tính cước có thể ${below}; hoặc cùng cân tính cước mà thùng rẻ hơn`
              : prefer === 'fullest'
                ? 'dùng ít kiện hơn; hoặc cùng số kiện mà có thể đầy hơn'
                : `cân tính cước có thể ${below}; hoặc cùng cước mà thùng rẻ hơn; hoặc cùng cả hai mà ít kiện hơn`
          }. Có ${n(cand)} tổ hợp như vậy.`,
        );
        const eg = rejectExamples(order.explanation);
        proof.push(`Phép đo nhanh: thể tích, cân, kích thước từng món, diện tích đáy, cước — loại ${n(s.rejected_by_measure)}, còn ${n(s.open_after_measure)} tổ hợp chưa loại được.`);
        if (eg.length > 0) proof.push(`Ví dụ bị loại: ${eg.join('; ')}.`);
      }
      if (s.open_after_measure > 0) proof.push(cpSatStory(order, used, below));
    }
    verdict =
      order.proof === 'optimal_global'
        ? 'Kết luận: tối ưu toàn cục — mọi phương án có thể tốt hơn đều bị loại bằng điều kiện đúng với mọi cách xếp.'
        : order.proof === 'optimal_in_model'
          ? `Kết luận: tối ưu trong mô hình — ${modelVerdict(order)}.`
          : 'Kết luận: chưa chứng minh tối ưu — còn tổ hợp có thể tốt hơn chưa loại được.';
    proof.push(verdict);
    if (order.proof === 'optimal_in_model')
      proof.push('"Trong mô hình" nghĩa là: mô hình CP-SAT cố ý chặt hơn luật xếp thật (mỗi món chỉ được đỡ bởi sàn, 1 món, hoặc 2 món phủ kín đáy; tải chồng tính nguyên khối), nên "không xếp được" là theo luật chặt đó — chưa phải chứng minh cho mọi cách xếp.');
    lines.push(...proof);
    fixedBetter = { title: 'Có phương án nào tốt hơn không', body: proof.join('\n') };
    points.push(fixedBetter);
  } else if (prefer !== 'fewest_parcels') {
    const [criterion, better] = UNPROVEN[prefer];
    const lb = order?.lower_bound_parcels;
    const body = [
      PROVEN_MODES.has(prefer)
        ? `Chứng minh: chưa chạy cho kế hoạch này (tính trước khi chế độ ${PREFER[prefer]} có phần chứng minh) — bấm Tính lại để chạy; hiện chưa biết chắc.`
        : `Chứng minh: chế độ ${PREFER[prefer]} chưa có — ${criterion} không có phép tính giới hạn như số kiện, nên chưa biết chắc.`,
      // Số kiện đứng bậc đầu thì vẫn nói được phần chắc chắn: đã bằng cận dưới.
      TIERS[prefer][0] === T.parcels && lb != null && used <= lb ? `Về số kiện thì chắc chắn: ${n(used)} kiện bằng số kiện tối thiểu, không thể ít hơn.` : '',
      `Phần còn lại: ${code} là tốt nhất trong ${s ? `${n(s.evaluations)} cách xếp` : 'các cách xếp'} bộ giải đã thử; có thể còn cách xếp khác ${better} mà bộ giải chưa gặp.`,
    ].filter(Boolean);
    lines.push(...body);
    fixedBetter = { title: 'Có phương án nào tốt hơn không', body: body.join('\n') };
    points.push(fixedBetter);
  }

  // ⓪ Từng bước từ toàn bộ tổ hợp tới 1 phương án — đứng đầu, cần số của phần chứng minh nên dựng sau cùng.
  const steps = s && parcel.box.kind !== 'mailer' ? stepsStory(s, order.strategy, prefer, code, order, ranProof) : null;
  if (s && steps) {
    const point = { title: `Từ ${s.space ? `${spaceOf(s.space).total} tổ hợp` : `${n(s.evaluations)} cách`} tới 1 phương án`, body: steps.join('\n') };
    lines.push(...steps);
    // Chuỗi bước đã kể đủ phần "thử gì" (Bước 1–2) → thay mục cũ, không lặp.
    const old = new Set<ChoicePoint>(fixedSearch);
    fixedSearch.splice(0, fixedSearch.length, point);
    points.splice(0, points.length, point, ...points.filter((x) => !old.has(x)));
  }

  const summary =
    `${unit === 'túi' ? 'Túi' : 'Thùng'} ${code} được chọn cho kiện ${String(parcelNo)} theo chế độ ${PREFER[prefer]}` +
    (deciding.length > 0 ? `: tốt nhất về ${deciding.join(', rồi ')}.` : '.') +
    (verdict ? ` ${verdict}` : '');

  // Mục cuối: chốt chọn gì, số của nó theo thứ tự tiêu chí, chắc chắn tới đâu — viết từ số liệu, AI không viết lại.
  const chosenRow = parcel.box_comparison?.rows.find((r) => r.is_chosen);
  const values = chosenRow
    ? TIERS[prefer].filter((t) => t !== T.folds).flatMap((t) => {
        const v = t.get(chosenRow);
        return v == null ? [] : [`${t.label} ${t.fmt(v)}`];
      })
    : [];
  const sure =
    order?.proof === 'optimal_global'
      ? 'Đã chứng minh: không có phương án nào tốt hơn.'
      : order?.proof === 'optimal_in_model'
        ? 'Đã chứng minh trong mô hình CP-SAT: không có phương án nào tốt hơn.'
        : order?.cp_sat === 'pending'
          ? 'CP-SAT đang kiểm nốt — kết luận có thể cập nhật sau.'
          : 'Chưa chứng minh tối ưu: đây là phương án tốt nhất bộ giải tìm được.';
  const conclusion: ChoicePoint = {
    title: 'Chốt lại',
    body: `Chọn ${unit} ${code} (${parcel.box.name}) cho kiện ${String(parcelNo)}${values.length > 0 ? `: ${values.join(', ')}` : ''}.\n${sure}`,
  };
  points.push(conclusion);

  const numbers = new Set(lines.flatMap(numbersIn));
  numbersIn(summary).forEach((x) => numbers.add(x));
  const cpSatCodes = [...new Set((order?.cp_sat_checks ?? []).flatMap((c) => c.boxes))];
  return { lines, numbers, chosenCode: code, proven: order != null && order.proof !== 'heuristic', cpSatCodes, template: { summary, points }, fixed: { search: fixedSearch, cut: fixedCut, better: fixedBetter, conclusion } };
}

/** Ghép bản AI (vì sao thùng này → tốt hơn không) với các mục cố định: thử gì + lược dần trước, cắt hạ sau mục "vì sao". */
export function withFixedPoints(ai: ChoiceExplanation, facts: ChoiceFacts): ChoiceExplanation {
  const [why, ...rest] = ai.points;
  const better = facts.fixed.better ? [facts.fixed.better] : rest;
  return { summary: ai.summary, points: [...facts.fixed.search, ...(why ? [why] : []), ...(facts.fixed.cut ? [facts.fixed.cut] : []), ...better, facts.fixed.conclusion] };
}

/** Kiểm bản AI: đúng khuôn, nhắc mã được chọn, không lộ tên trường, không tự chốt tối ưu, mọi số đều có trong dữ kiện. */
/**
 * Câu khẳng định CP-SAT chứng minh / loại phải nêu đúng mã CP-SAT đã kiểm, không kéo theo mã bị phép đo loại
 * (đơn thật NG-261210-00A6902D68: AI viết "các loại còn lại … CP-SAT chứng minh chúng không xếp được" khi CP-SAT chỉ kiểm CTN-007).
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
  // AI hay "chốt" giùm: chưa chứng minh thì không được nói tối ưu / không có phương án tốt hơn.
  // Câu phủ định ("không khẳng định được…", "chưa chứng minh…") là đúng, chỉ chặn câu khẳng định.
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
