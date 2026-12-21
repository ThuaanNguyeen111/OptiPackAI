import type {
  BoxSpec,
  DimensionsMm,
  MaterialLine,
  MaterialPlanning,
  NoFitCode,
  Orientation,
  PackingUnit,
  Placement,
} from '../../packaging/engine/types';
import type { ChargeRule } from './objective';

/**
 * ===================================================================
 * Bộ giải đóng gói mới (BRKGA + EMS, chứng minh tối ưu) — kiểu dữ liệu
 * ===================================================================
 * Đơn vị lõi giữ như engine cũ: mm và gram, số nguyên; trục x = dài,
 * y = rộng, z = cao (hướng lên). Hàm thuần, không gọi DB/mạng.
 * ===================================================================
 */

/**
 * Ưu tiên khi so hai phương án: ít kiện trước (mặc định), cước rẻ trước,
 * tổng tiền ước tính (cước theo bậc từng kiện + bao bì + vật tư) trước — đúng
 * §2 PACKAGING_STANDARD (audit 20/11/2026, OPT-4) — hoặc ít kiện rồi đầy thùng
 * nhất (AOFP-540).
 */
export const SOLVE_PREFERENCES = ['fewest_parcels', 'cheapest', 'lowest_total_vnd', 'fullest'] as const;
export type SolvePreference = (typeof SOLVE_PREFERENCES)[number];

// Hai chế độ chi phí chỉ còn dùng khi xem lại hoặc kiểm chứng kế hoạch cũ.
export const ACTIVE_SOLVE_PREFERENCES = ['fewest_parcels', 'fullest'] as const satisfies readonly SolvePreference[];
export type ActiveSolvePreference = (typeof ACTIVE_SOLVE_PREFERENCES)[number];

/** Biểu cước ước tính: bậc đầu + mỗi bậc thêm (VND). */
export interface FeeEstimate {
  firstStepVnd: number;
  perExtraStepVnd: number;
}

/**
 * Nhãn chứng minh — KHÔNG dùng chữ "tối ưu" chung chung:
 *  - optimal_global: số kiện = cận dưới VÀ mọi tổ hợp thùng rẻ hơn bị loại bằng
 *    điều kiện cần (thể tích, cân, kích thước, diện tích sàn) — đúng với mọi mô hình.
 *  - optimal_in_model: CP-SAT chứng minh mọi tổ hợp rẻ hơn không xếp được theo
 *    luật chồng CHẶT HƠN của mô hình (đợt 2).
 *  - heuristic: chưa chứng minh; kèm khoảng cách tới cận dưới.
 */
export type ProofLabel = 'optimal_global' | 'optimal_in_model' | 'heuristic';

export type SolveStrategy = 'exhaustive' | 'brkga';

export interface SolveOptions {
  /** Tồn còn trống theo mã thùng (đã trừ giữ chỗ); bỏ qua = không xét tồn. */
  availability?: Map<string, number>;
  materials?: MaterialPlanning;
  /** Không dùng các thùng này (tính lại có điều kiện). */
  excludeBoxCodes?: string[];
  prefer?: SolvePreference;
  /** Seed PRNG — cùng seed + cùng đầu vào → cùng kết quả. */
  seed?: number;
  /** Trần số lần giải mã (đánh giá) của BRKGA — giới hạn xác định, không dùng đồng hồ. */
  maxEvaluations?: number;
  /** Luật cân tính cước của hãng (divisor + bước làm tròn); bỏ qua = mặc định GHN. */
  charge?: ChargeRule;
  /** Biểu cước ước tính cho bậc `est_total_vnd`; bỏ qua = mặc định. */
  fee?: FeeEstimate;
  /** Bước chia đều cặp kiện lệch tải (v2). Mặc định bật; `false` để so trước/sau. */
  balance?: boolean;
  /** AOFP-699 — chỉ giải mã đúng 1 cách xếp tham lam (thứ tự đồ to trước, chỗ tốt nhất, thùng lớn rồi co lại); không tìm kiếm, không chứng minh. */
  greedyOnly?: boolean;
}

/** Một cách đặt món: dạng (gập hay không) + hướng xoay + kích thước sau xoay. */
export interface Variant {
  unit: PackingUnit;
  orientation: Orientation;
  dx: number;
  dy: number;
  dz: number;
}

export interface SolvedParcel {
  box: BoxSpec;
  /** Món ĐÚNG DẠNG đã đặt (dạng gập nếu phải gập) — dùng để validate lại. */
  units: PackingUnit[];
  placements: Placement[];
  fill_ratio: number;
  items_weight_g: number;
  materials: MaterialLine[];
  materials_weight_g: number;
  materials_cost_vnd: number;
  /** Hàng + bì thùng + vật tư. */
  estimated_package_weight_g: number;
  /** Cân quy đổi theo thể tích NGOÀI thùng. */
  volumetric_weight_g: number;
  /** Cân tính cước: max(cân kiện, quy đổi) làm tròn lên theo bước của hãng. */
  billable_weight_g: number;
  /** Cước ước tính của kiện (VND) theo biểu cước lúc giải; thiếu (kế hoạch cũ) = tính lại theo mặc định. */
  estimated_fee_vnd?: number;
  /** (17/11/2026) Thùng đầy thấp vì danh mục thiếu cỡ: cỡ lòng thùng nhỏ nhất xếp vừa kiện. */
  fill_hint?: FillHint;
}

/** Gợi ý cỡ thùng cho kiện lấp đầy dưới FILL_TARGET (danh mục không có thùng sát hơn). */
export interface FillHint {
  /** Lòng thùng nhỏ nhất (mm, làm tròn lên cm) xếp vừa cả kiện, đúng luật xếp chồng. */
  suggest_inner_mm: DimensionsMm;
  /** Tỉ lệ lấp đầy nếu dùng thùng cỡ đó (0..1). */
  suggest_fill: number;
}

export interface UnplacedUnit {
  item_key: string;
  code: NoFitCode;
  reason: string;
}

/** Mục tiêu theo bậc — so từ trái sang (nhỏ hơn = tốt hơn). */
export interface Objective {
  unplaced: number;
  parcels: number;
  /** Giá thùng + vật tư (VND). */
  packaging_cost_vnd: number;
  /** Tổng cân tính cước (g, đã làm tròn bậc) — đại diện cho cước. */
  billable_g: number;
  /** Tổng tiền ước tính (VND): cước theo bậc từng kiện + bao bì + vật tư. */
  est_total_vnd: number;
  /** Tổng cân quy đổi (g) — phân định khi cùng bậc cước. */
  volumetric_g: number;
  /** Độ lấp đầy chung = tổng thể tích món ÷ tổng thể tích lòng thùng (0–1, CAO là tốt). */
  fill: number;
  /** Số kiện carton lấp đầy dưới FILL_TARGET (thấp là tốt). */
  low_fill: number;
  /** Số thùng phải cắt hạ (thấp là tốt — cắt hạ là lựa chọn cuối). */
  cuts: number;
  folds: number;
  /** Độ lệch tải chuẩn hóa giữa các kiện (0 = đều). */
  imbalance: number;
  /** Trọng tâm tương đối (0 = sát đáy) — càng thấp càng vững. */
  cog: number;
}

/**
 * Vết của bộ giải cho 1 đơn — để người xem thấy bộ giải đã làm gì (AOFP-575).
 * Chỉ số đếm, không lưu từng cách xếp: kích thước cố định, không phình theo đơn.
 */
export interface SolverSearch {
  strategy: SolveStrategy;
  /** Số cách xếp đã giải mã ở bước tìm chính (không tính bước gộp / chia đều kiện). */
  evaluations: number;
  generations: number;
  /** Cỡ quần thể BRKGA; null khi vét cạn. */
  population_size: number | null;
  /** Lần thử (đếm từ 1) sinh ra phương án tốt nhất; null khi vét cạn. */
  best_at: number | null;
  /** Số thế hệ BRKGA tìm được phương án tốt hơn thế hệ trước. */
  improvements: number;
  /** Số cách xếp đủ món, theo số kiện. */
  by_parcels: { parcels: number; count: number }[];
  /** Số cách xếp còn sót món. */
  incomplete: number;
  /** Tổ hợp thùng có thể tốt hơn đã bị phép đo loại (proof.ts). */
  rejected_by_measure: number;
  /** Tổ hợp phép đo chưa loại được — số CP-SAT phải kiểm. */
  open_after_measure: number;
  /** AOFP-597 — phễu loại dần mọi cách đã thử theo thứ tự tiêu chí (chỉ bậc có loại). */
  funnel: SearchFunnelStep[];
  /** Bước gộp/chia đều kiện sau bước tìm đã đổi phương án — phễu là của phương án trước khi chỉnh. */
  polished: boolean;
  /** Cỡ không gian tìm (đúng công thức exhaustive): số món, cách đặt tối đa mỗi món, số loại thùng. */
  space: SearchSpace;
}

/** Không gian vét cạn = n! thứ tự × variants^n cách đặt × boxes thùng (AOFP-597, để giải thích bằng số thật). */
export interface SearchSpace {
  units: number;
  variants: number;
  boxes: number;
  /** Từng món: số hướng xoay khi để nguyên / gập đôi / gập tư (chỉ tính hướng vừa ít nhất một thùng). */
  per_unit: SearchSpaceUnit[];
  /** Mã các loại thùng bộ giải được chọn (đã bỏ thùng bị loại trừ). */
  box_codes: string[];
}

export interface SearchSpaceUnit {
  sku: string;
  plain: number;
  half: number;
  quarter: number;
}

/** Sau khi xét tới bậc `tier`, còn `kept` cách ngang phương án tốt nhất (giá trị `best`). */
export interface SearchFunnelStep {
  tier: keyof Objective;
  best: number;
  kept: number;
}

/** Kết quả CP-SAT cho 1 tổ hợp thùng (theo thứ tự kiểm; dừng ở tổ hợp đầu tiên không phải "infeasible"). */
export interface CpSatCheck {
  boxes: string[];
  status: 'feasible' | 'infeasible' | 'unknown';
  wall_ms: number;
}

export interface SolveResult {
  status: 'ok' | 'partial' | 'no_fit';
  parcels: SolvedParcel[];
  unplaced: UnplacedUnit[];
  lower_bound_parcels: number;
  proof: ProofLabel;
  strategy: SolveStrategy;
  objective: Objective;
  /** Lời giải thích máy sinh (vì sao chọn phương án này / vì sao không rẻ hơn được). */
  explanation: string[];
  /**
   * Tổ hợp thùng tốt hơn (ít kiện hơn / rẻ hơn) chưa loại được bằng kiểm tra
   * nhanh — đầu vào cho CP-SAT. Rỗng khi đã có nhãn tối ưu.
   */
  open_candidates: BoxSpec[][];
  stats: { evaluations: number; generations: number; computation_ms: number };
  /** Vết bộ giải (AOFP-575). Vắng ở kết quả dựng tay (xếp tay, test). */
  search?: SolverSearch;
  /** Các tổ hợp CP-SAT đã kiểm (upgradeWithCpSat). */
  cp_sat_checks?: CpSatCheck[];
}
