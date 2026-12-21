import type { CpSatCheck, PackingPlan, ProofLabel, SolvePreference } from '../../types/packing-plan'

/**
 * AOFP-597 — đọc vết bộ giải đã lưu (orders[].search, cpSatChecks, proof) thành các bước cho BoxChoiceSteps:
 * ① thử bao nhiêu cách xếp, lọc còn bao nhiêu; ③ có phương án nào tốt hơn không (cận dưới → phép đo → CP-SAT).
 */

type PlanOrder = PackingPlan['orders'][number]
export type TraceStep = {
  key: string
  /** Còn lại sau bước. */
  count: number | null
  /** Trước bước (null = bước không lọc, chỉ đếm). */
  from?: number | null
  /** Đơn vị đếm: cách xếp, loại thùng, tổ hợp, kiện. */
  unit?: string
  /** true = bước lấy mẫu thử (không phải loại bỏ), UI không hiển thị "loại X". */
  sampled?: boolean
  title: string
  method: string
  lines: string[]
  /** Phép đếm chi tiết (số vòng, công thức) — hiện nhạt dưới phần giải thích bằng lời. */
  detail?: string[]
  rule?: string
}

export const PREFER_LABEL: Record<SolvePreference, string> = {
  fewest_parcels: 'Ít kiện nhất',
  cheapest: 'Rẻ nhất',
  lowest_total_vnd: 'Tổng tiền thấp nhất',
  fullest: 'Đầy thùng nhất',
}

export const PROOF_VERDICT: Record<ProofLabel, { title: string; detail: string }> = {
  optimal_global: {
    title: 'Chắc chắn tốt nhất (Tối ưu toàn cục)',
    detail: 'Không có thùng/túi nào khác trong kho có thể ít kiện hơn hay nhẹ cước hơn phương án này.',
  },
  optimal_in_model: {
    title: 'Tốt nhất theo mô hình (CP-SAT)',
    detail: 'Các phương án khác có cửa thắng đều đã được CP-SAT kiểm và xác nhận không xếp vừa theo luật xếp chồng.',
  },
  heuristic: {
    title: 'Chưa chắc đã tốt nhất',
    detail: 'Đây là phương án tốt nhất tìm được; vẫn còn vài lựa chọn khác chưa kiểm hết.',
  },
}

const CHECK: Record<CpSatCheck['status'], string> = {
  infeasible: 'không xếp được → loại',
  feasible: 'xếp được → so theo bậc, tốt hơn thì thay phương án',
  unknown: 'hết giờ, chưa kết luận → dừng, giữ nhãn chưa chứng minh',
}

export const CP_SAT_RULE =
  'CP-SAT không tự chọn thùng. Với từng bộ thùng còn có cửa thắng (tốt nhất trước), nó kiểm chính xác câu hỏi «xếp hết hàng vào đúng các thùng này được không?». Không được → loại. Được và tốt hơn → thay phương án. Hết giờ → dừng.'

const n = (v: number): string => v.toLocaleString('vi-VN')

/** Rút gọn số quá lớn (≥ 10^12) thành "≈10^k" để UI không bung hàng chục chữ số 0. */
/** Số rất lớn ghi "≈a × 10^k" — cùng cách ghi với phần Giải thích bằng lời (BE choice-explanation). */
export const formatCompactCount = (x: number): string => {
  if (x < 1e12) return n(x)
  const k = Math.floor(Math.log10(x))
  return `≈${(x / 10 ** k).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} × 10^${String(k)}`
}

/** Tên 7 cách mồi kinh nghiệm đầu thế hệ 0 — khớp SEED_NAMES bên BE (choice-explanation.ts). */
const SEED_NAMES = [
  'thể tích lớn trước',
  'đáy rộng trước',
  'cạnh dài trước',
  'cao trước',
  'chịu tải làm nền, dễ vỡ để cuối',
  'nặng trước',
  'đáy rộng trước, dễ vỡ để cuối',
]

/**
 * Công thức cỡ không gian vét cạn: n! thứ tự × cách đặt^n × loại thùng (khớp SearchSpace ở BE).
 * null khi kế hoạch chưa lưu `space`.
 */
export function spaceFormula(space: NonNullable<PlanOrder['search']>['space']): { text: string; total: number } | null {
  if (!space) return null
  const { units: u, variants: v, boxes: b } = space
  let orders = 1
  for (let i = 2; i <= u; i++) orders *= i
  const placings = v ** u
  const total = orders * placings * b
  const parts = [
    `${n(u)} món → ${u > 1 ? `${n(u)}! = ` : ''}${formatCompactCount(orders)} thứ tự đặt`,
    `${n(v)} cách đặt mỗi món (xoay / gập)${u > 1 ? ` → ${n(v)}^${n(u)} = ${formatCompactCount(placings)}` : ''}`,
    `${n(b)} loại thùng`,
  ]
  return { text: `${parts.join(' × ')} = ${formatCompactCount(total)} cách xếp`, total }
}

/** ① Bộ giải thử những gì. Rỗng khi kế hoạch không có vết (tính trước AOFP-575 hoặc xếp tay). */
export function searchSteps(order: PlanOrder): TraceStep[] {
  const s = order.search
  if (!s) return []
  const complete = s.byParcels.reduce((t, b) => t + b.count, 0)
  const space = spaceFormula(s.space)
  return [
    order.strategy === 'exhaustive'
      ? {
          key: 'search',
          count: s.evaluations,
          // Vét cạn thử hết: không có gì bị bỏ, chỉ đếm.
          from: null,
          unit: 'cách xếp',
          title: 'Thử mọi cách xếp',
          method: 'Vét cạn',
          lines: [
            `Đơn ít món (≤ 3 món) nên máy thử hết cả ${n(s.evaluations)} cách, không bỏ sót cách nào.`,
          ],
          ...(space ? { rule: `Công thức không gian: ${space.text}.` } : {}),
        }
      : {
          key: 'search',
          count: s.evaluations,
          from: space?.total ?? null,
          unit: 'cách xếp',
          sampled: true,
          title: 'Thử cách xếp',
          method: 'BRKGA',
          ...(() => {
            const pop = Math.max(4, s.populationSize ?? 0)
            const elite = Math.max(1, Math.round(pop * 0.15))
            const mutant = Math.max(1, Math.round(pop * 0.15))
            const crossed = Math.max(0, pop - elite - mutant)
            const fresh = mutant + crossed
            const seeds = Math.min(SEED_NAMES.length, pop)
            const randInit = Math.max(0, pop - seeds)
            const initial = Math.min(pop, s.evaluations)
            const rest = Math.max(0, s.evaluations - initial)
            const fullRounds = fresh > 0 ? Math.floor(rest / fresh) : 0
            const rem = fresh > 0 ? rest - fullRounds * fresh : 0
            const units = s.space?.units
            const popFormula = units != null ? ` (= min(120, max(40, 10 × ${n(units)})))` : ''
            const budget =
              units == null
                ? ''
                : units <= 8 && s.evaluations === 4000
                  ? 'trần 4.000 cách cho đơn ≤ 8 món'
                  : units >= 9 && units <= 20 && s.evaluations === 3000
                    ? 'trần 3.000 cách cho đơn 9–20 món'
                    : units >= 21 && units <= 60 && s.evaluations === 1500
                      ? 'trần 1.500 cách cho đơn 21–60 món'
                      : units > 60 && s.evaluations === 600
                        ? 'trần 600 cách cho đơn > 60 món'
                        : ''
            const sumParts = [
              `${n(initial)} (vòng 1)`,
              ...(fullRounds > 0 ? [`${n(fullRounds)} × ${n(fresh)} (vòng ${fullRounds === 1 ? '2' : `2–${String(fullRounds + 1)}`})`] : []),
              ...(rem > 0 ? [`${n(rem)} (vòng ${String(fullRounds + 2)} dừng khi đủ trần)`] : []),
            ]
            const divNote =
              rest > 0 && fresh > 0
                ? `${budget ? `${budget}; ` : ''}sau vòng 1 còn ${n(s.evaluations)} − ${n(initial)} = ${n(rest)}, chia ${n(fresh)} được ${n(fullRounds)} vòng đủ${rem > 0 ? ` dư ${n(rem)}` : ''}`
                : budget
            const roundLines =
              s.generations > 0
                ? [
                    `Vòng 1: bày ra ${n(pop)} cách${popFormula} gồm ${n(seeds)} mẹo kinh nghiệm + ${n(randInit)} ngẫu nhiên (${n(pop)} − ${n(seeds)}) → chấm hết ${n(initial)} cách.`,
                    `Mỗi vòng sau vẫn có ${n(pop)} cách gồm: ${n(elite)} cách giỏi nhất giữ nguyên (15% × ${n(pop)}, khỏi chấm lại) + ${n(mutant)} cách mới tinh (15% × ${n(pop)}) + ${n(crossed)} cách lai (${n(pop)} − ${n(elite)} − ${n(mutant)}; 70% từ cách giỏi, 30% từ cách thường) → chỉ chấm ${n(fresh)} cách mới (${n(mutant)} + ${n(crossed)}).`,
                    `Tổng số cách đã chấm: ${sumParts.join(' + ')} = ${n(s.evaluations)} cách${divNote ? ` (${divNote})` : ''}.`,
                  ]
                : [`Vòng 1: bày ra ${n(s.evaluations)} cách${popFormula} gồm ${n(seeds)} mẹo kinh nghiệm + ${n(Math.max(0, s.evaluations - seeds))} ngẫu nhiên → chấm hết ${n(s.evaluations)} cách.`]
            const rounds = s.generations > 0 ? 1 + fullRounds + (rem > 0 ? 1 : 0) : 1
            const after = s.bestAt != null ? Math.max(0, s.evaluations - s.bestAt) : 0
            const bestLabel =
              s.bestAt != null
                ? [
                    `Kết quả: cách tốt nhất tìm ra ở lần thử thứ ${n(s.bestAt)}${s.bestAt <= SEED_NAMES.length ? ` (mẹo: ${SEED_NAMES[s.bestAt - 1]})` : ''}${after > 0 ? `; ${n(after)} lần thử sau đó không có cách nào hơn` : ''}.`,
                  ]
                : []
            // Lời trước, phép đếm sau: người xem hiểu máy làm gì rồi mới cần đến con số.
            return {
              lines: [
                ...(s.space ? [`Đơn có ${n(s.space.units)} món nên có ${formatCompactCount(space?.total ?? 0)} cách xếp — thử hết từng cách thì không bao giờ xong.`] : []),
                `Máy làm như chọn giống: mỗi vòng có ${n(pop)} cách xếp; giữ những cách tốt nhất, ghép chúng với nhau thành cách mới, thêm vài cách ngẫu nhiên để khỏi bỏ sót, rồi chấm điểm lại. Sau ${n(rounds)} vòng, máy đã chấm ${n(s.evaluations)} cách.`,
                ...bestLabel,
              ],
              detail: roundLines,
            }
          })(),
          ...(space ? { rule: `Công thức không gian: ${space.text}.` } : {}),
        },
    // Không cách nào sót món thì bước lọc này không loại gì: bỏ cho gọn.
    ...(s.incomplete === 0 ? [] : [{
      key: 'complete',
      count: complete,
      from: s.evaluations,
      unit: 'cách xếp',
      title: 'Còn đủ hàng',
      method: 'Lọc',
      lines: [
        `Từ ${n(s.evaluations)} cách đã chấm, bỏ ${n(s.incomplete)} cách còn sót món → còn ${n(s.evaluations)} − ${n(s.incomplete)} = ${n(complete)} cách xếp đủ.`,
        ...(s.byParcels.length > 0
          ? [
              `Phân loại: ${s.byParcels.map((b) => `${n(b.count)} cách ${String(b.parcels)} kiện`).join(' + ')}${s.byParcels.length > 1 ? ` = ${n(complete)} cách` : ''}.`,
            ]
          : []),
      ],
    }]),
  ]
}

/**
 * Phần chứng minh có chạy cho đơn này không: Ít kiện nhất luôn có; Đầy thùng nhất và Rẻ nhất có từ 17/12/2026
 * (AOFP-597), trừ kế hoạch tính trước đó — BE ghi câu "không chạy phần chứng minh" vào giải thích của đơn.
 */
export function proofRan(order: Pick<PlanOrder, 'explanation'>, prefer: SolvePreference): boolean {
  if (prefer === 'fewest_parcels') return true
  if (prefer === 'lowest_total_vnd') return false
  return !(order.explanation ?? []).some((line) => line.includes('không chạy phần chứng minh'))
}

/** ③ Có phương án nào tốt hơn không. `usedParcels` = số kiện của đơn trong kế hoạch. */
export function proofSteps(order: PlanOrder, prefer: SolvePreference, cpSatPending: boolean, usedParcels: number): TraceStep[] {
  if (!proofRan(order, prefer)) {
    return [{ key: 'off', count: null, title: 'Chứng minh tối ưu', method: 'Không chạy', lines: [`Chế độ «${PREFER_LABEL[prefer]}» không chạy phần chứng minh — chỉ «Ít kiện nhất», «Đầy thùng nhất» và «Rẻ nhất» có.`] }]
  }
  const fullest = prefer === 'fullest'
  const steps: TraceStep[] = []
  const lb = order.lowerBoundParcels
  if (lb != null) {
    steps.push({
      key: 'bound',
      count: lb,
      unit: 'kiện',
      title: 'Số kiện ít nhất có thể',
      method: 'Tính',
      lines: [
        `Dựa trên cỡ và cân của hàng, đơn này không thể đóng ít hơn ${String(lb)} kiện. Kế hoạch đang dùng ${String(usedParcels)} kiện${usedParcels <= lb ? ', không thể ít hơn' : ''}.`,
      ],
    })
  }
  const s = order.search
  if (!s) return steps

  const candidates = s.rejectedByMeasure + s.openAfterMeasure
  steps.push({
    key: 'measure',
    count: s.openAfterMeasure,
    // Không có phương án nào có cửa thắng thì không có gì "loại", chỉ đếm 0.
    from: candidates > 0 ? candidates : null,
    unit: 'cửa thắng',
    title: 'Phương án khác có cửa thắng',
    method: 'Kiểm nhanh',
    lines:
      candidates === 0
        ? [
            fullest
              ? 'Đã kiểm toàn bộ các thùng/túi khác: không loại nào ít kiện hơn hoặc đầy hơn được.'
              : prefer === 'cheapest'
                ? 'Đã kiểm toàn bộ các thùng/túi khác: không loại nào nhẹ cước hơn, hoặc cùng cước mà chi phí bao bì thấp hơn, hoặc ít kiện hơn.'
                : 'Đã kiểm toàn bộ các thùng/túi khác (kể cả khi cắt hạ thấp nhất): không loại nào ít kiện hơn, nhẹ cước hơn, hoặc cùng cước mà cân quy đổi thấp hơn.',
          ]
        : [
            `Có ${n(candidates)} (= ${n(s.rejectedByMeasure)} + ${n(s.openAfterMeasure)}) phương án khác có khả năng thắng${fullest ? ' (ít kiện hơn, hoặc đầy hơn khi cắt hạ thấp nhất)' : ''}. Kiểm nhanh theo thể tích, cân, cỡ món, diện tích đáy${fullest ? '' : ', cước'} loại được ${n(s.rejectedByMeasure)} → còn ${n(candidates)} − ${n(s.rejectedByMeasure)} = ${n(s.openAfterMeasure)} cần kiểm tiếp.`,
          ],
  })
  if (s.openAfterMeasure === 0) return steps

  const checks = order.cpSatChecks ?? []
  const checkedCount = order.cpSatChecked ?? checks.length
  const infeasibleCount = checks.filter((c) => c.status === 'infeasible').length
  const lines: string[] =
    cpSatPending || order.cpSat === 'pending'
      ? [`Đang kiểm tiếp ${n(s.openAfterMeasure)} phương án còn lại…`]
      : order.cpSat === 'unavailable'
        ? ['Dịch vụ CP-SAT không phản hồi — giữ nhãn chưa chắc đã tốt nhất.']
        : order.cpSat === 'done'
          ? [
              `Đã kiểm ${n(checkedCount)} / ${n(s.openAfterMeasure)} phương án${infeasibleCount > 0 ? ` (loại ${n(infeasibleCount)} → còn ${n(Math.max(0, s.openAfterMeasure - infeasibleCount))})` : ''}:`,
              ...checks.map((c) => `${c.boxes.join(' + ')}: ${CHECK[c.status]} (${n(c.wallMs)} ms)`),
            ]
          : ['Không chạy (đơn vượt ngưỡng món hoặc có kiện gộp với đơn khác).']
  steps.push({ key: 'cpsat', count: order.cpSatChecked ?? checks.length, unit: 'đã kiểm', title: 'Kiểm các phương án còn lại', method: 'CP-SAT', lines, rule: CP_SAT_RULE })
  return steps
}
