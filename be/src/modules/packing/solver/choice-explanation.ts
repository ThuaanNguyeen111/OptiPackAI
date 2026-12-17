import { formatGAsKg } from '../../../common/utils/measure-format.util';
import type { PlanBoxComparisonRow, PlanOrder, PlanParcel } from '../schemas/packing-plan.schema';
import type { SolvePreference } from './types';

/**
 * AOFP-597 — "Vì sao chọn thùng này" bằng lời: dữ kiện dạng câu (không tên trường) dựng từ kế hoạch đã lưu,
 * bản viết sẵn từ dữ kiện đó, và phép kiểm số cho bản AI viết lại. Hàm thuần — không gọi DB, không gọi AI.
 */

export interface ChoicePoint {
  title: string;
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
  template: ChoiceExplanation;
}

interface PlanLike {
  solver: { options: { prefer: SolvePreference } };
  orders: Pick<PlanOrder, 'order_id' | 'proof' | 'lower_bound_parcels' | 'strategy' | 'search' | 'cp_sat' | 'cp_sat_checks' | 'cp_sat_checked'>[];
  parcels: Pick<PlanParcel, 'parcel_no' | 'order_id' | 'order_ids' | 'box' | 'box_comparison'>[];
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

  // ① Bộ giải thử những gì.
  const s = order?.search;
  if (s) {
    const complete = s.by_parcels.reduce((t, b) => t + b.count, 0);
    const how =
      order.strategy === 'exhaustive'
        ? `Đơn ít món nên bộ giải vét cạn: thử ${n(s.evaluations)} cách xếp (mọi thứ tự xếp, hướng đặt, cách gập và thùng).`
        : `Bộ giải dùng thuật toán di truyền BRKGA: ${
            s.generations > 0 ? `${n(s.generations)} thế hệ, mỗi thế hệ ${n(s.population_size ?? 0)} cá thể, tổng ${n(s.evaluations)} cách xếp` : `dừng ngay ở thế hệ đầu với ${n(s.evaluations)} cách xếp vì không thế hệ sau nào cải thiện được`
          }${s.best_at != null ? `; cách tốt nhất xuất hiện ở lần thử thứ ${n(s.best_at)}` : ''}.`;
    const kept = s.incomplete > 0 ? `Bỏ ${n(s.incomplete)} cách còn sót món; còn ${n(complete)} cách xếp đủ hàng.` : `Cả ${n(complete)} cách đều xếp đủ hàng.`;
    lines.push(how, kept);
    points.push({ title: 'Bộ giải đã thử những gì', body: `${how} ${kept}` });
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
    points.push({ title: `Vì sao là ${code}`, body: [funnel, ...tierLines].join(' ') });
  }

  // ③ Có phương án nào tốt hơn không — chỉ chế độ Ít kiện nhất có phần chứng minh.
  let verdict: string | null = null;
  if (order && prefer === 'fewest_parcels') {
    const proof: string[] = [];
    const lb = order.lower_bound_parcels;
    proof.push(
      `Cận dưới: theo thể tích, cân nặng và kích thước món, đơn cần ít nhất ${n(lb)} kiện; kế hoạch dùng ${n(used)} kiện${used <= lb ? ', không thể ít hơn' : ''}.`,
    );
    if (s) {
      const cand = s.rejected_by_measure + s.open_after_measure;
      proof.push(
        cand === 0
          ? 'Không tổ hợp thùng/túi nào có thể tốt hơn ngay cả ở cận dưới.'
          : `Có ${n(cand)} tổ hợp có thể tốt hơn; phép đo (thể tích, cân, kích thước, diện tích đáy, cước) loại ${n(s.rejected_by_measure)}, còn ${n(s.open_after_measure)}.`,
      );
      if (s.open_after_measure > 0 && order.cp_sat === 'done') {
        const checks = order.cp_sat_checks ?? [];
        const infeasible = checks.filter((c) => c.status === 'infeasible').length;
        proof.push(`CP-SAT (bộ giải ràng buộc của Google OR-Tools) kiểm ${n(order.cp_sat_checked ?? checks.length)} tổ hợp còn lại: ${n(infeasible)} tổ hợp chứng minh không xếp vừa.`);
      }
    }
    verdict =
      order.proof === 'optimal_global'
        ? 'Kết luận: tối ưu toàn cục — mọi phương án có thể tốt hơn đều bị loại bằng điều kiện đúng với mọi cách xếp.'
        : order.proof === 'optimal_in_model'
          ? 'Kết luận: tối ưu trong mô hình — CP-SAT chứng minh các tổ hợp còn lại không xếp được.'
          : 'Kết luận: chưa chứng minh tối ưu — còn tổ hợp có thể tốt hơn chưa loại được.';
    proof.push(verdict);
    lines.push(...proof);
    points.push({ title: 'Có phương án nào tốt hơn không', body: proof.join(' ') });
  } else {
    lines.push(`Chế độ ${PREFER[prefer]} không chạy phần chứng minh tối ưu: chỉ biết ${code} tốt nhất trong các cách bộ giải đã thử, không khẳng định được không còn phương án tốt hơn.`);
  }

  const summary =
    `${unit === 'túi' ? 'Túi' : 'Thùng'} ${code} được chọn cho kiện ${String(parcelNo)} theo chế độ ${PREFER[prefer]}` +
    (deciding.length > 0 ? `: tốt nhất về ${deciding.join(', rồi ')}.` : '.') +
    (verdict ? ` ${verdict}` : '');

  const numbers = new Set(lines.flatMap(numbersIn));
  numbersIn(summary).forEach((x) => numbers.add(x));
  return { lines, numbers, chosenCode: code, proven: order?.proof !== 'heuristic' && prefer === 'fewest_parcels', template: { summary, points } };
}

/** Kiểm bản AI: đúng khuôn, nhắc mã được chọn, không lộ tên trường, không tự chốt tối ưu, mọi số đều có trong dữ kiện. */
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
  if (!summary || summary.length > 600 || points.length < 2 || points.length > 5) return { reason: `độ dài sai (${String(points.length)} ý)` };
  const all = [summary, ...points.flatMap((p) => [p.title, p.body])].join('\n');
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
  // Số nhỏ (thứ tự bước, "2 tiêu chí") được phép; còn lại phải có trong dữ kiện — AI không được bịa số.
  const bad = numbersIn(all).filter((x) => !facts.numbers.has(x) && !(Number.isInteger(Number(x)) && Number(x) <= 10));
  return bad.length === 0 ? { ok: { summary, points } } : { reason: `số không có trong dữ kiện: ${bad.join(', ')}` };
}
