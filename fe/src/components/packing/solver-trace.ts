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
  title: string
  method: string
  lines: string[]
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
    title: 'Tối ưu toàn cục',
    detail: 'Mọi tổ hợp có thể tốt hơn đều bị loại bằng điều kiện đúng với mọi cách xếp — không phụ thuộc thuật toán tìm.',
  },
  optimal_in_model: {
    title: 'Tối ưu trong mô hình',
    detail: 'CP-SAT chứng minh mọi tổ hợp còn lại không xếp được theo luật chồng của mô hình.',
  },
  heuristic: {
    title: 'Chưa chứng minh tối ưu',
    detail: 'Tốt nhất bộ giải tìm được; còn tổ hợp có thể tốt hơn chưa loại được.',
  },
}

const CHECK: Record<CpSatCheck['status'], string> = {
  infeasible: 'không xếp được → loại',
  feasible: 'xếp được → so theo bậc, tốt hơn thì thay phương án',
  unknown: 'hết giờ, chưa kết luận → dừng, giữ nhãn chưa chứng minh',
}

export const CP_SAT_RULE =
  'CP-SAT không tự chọn thùng. Với từng tổ hợp còn mở (tốt nhất trước), nó giải chính xác câu hỏi «xếp hết hàng vào đúng các thùng này được không?». Không được → loại. Được và tốt hơn theo bậc → thay phương án. Hết giờ → dừng.'

const n = (v: number): string => v.toLocaleString('vi-VN')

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
  const big = (x: number): string => (x >= 1e12 ? `≈10^${String(Math.round(Math.log10(x)))}` : n(x))
  const parts = [
    `${n(u)} món → ${u > 1 ? `${n(u)}! = ` : ''}${big(orders)} thứ tự đặt`,
    `${n(v)} cách đặt mỗi món (xoay / gập)${u > 1 ? ` → ${n(v)}^${n(u)} = ${big(placings)}` : ''}`,
    `${n(b)} loại thùng`,
  ]
  return { text: `${parts.join(' × ')} = ${big(total)} cách xếp`, total }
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
            space ? `Không gian: ${space.text}.` : 'Mọi thứ tự xếp × hướng đặt / gập × thùng.',
            `Đơn ít món nên thử hết cả ${n(s.evaluations)} cách, không bỏ cách nào.`,
          ],
        }
      : {
          key: 'search',
          count: s.evaluations,
          from: space?.total ?? null,
          unit: 'cách xếp',
          title: 'Thử cách xếp',
          method: 'BRKGA',
          lines: [
            ...(space ? [`Không gian: ${space.text} — quá nhiều để thử hết.`] : []),
            `Thuật toán di truyền: ${n(s.generations)} thế hệ × ${n(s.populationSize ?? 0)} cá thể = ${n(s.evaluations)} cách xếp được thử, mỗi thế hệ giữ cách tốt và lai ra cách mới.`,
            ...(s.bestAt != null ? [`Cách tốt nhất xuất hiện ở lần thử thứ ${n(s.bestAt)}; ${n(s.improvements)} thế hệ tìm ra cách tốt hơn thế hệ trước.`] : []),
          ],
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
        `Bỏ ${n(s.incomplete)} cách còn sót món.`,
        ...(s.byParcels.length > 0 ? [`Còn ${n(complete)} cách: ${s.byParcels.map((b) => `${n(b.count)} cách ${String(b.parcels)} kiện`).join(' · ')}.`] : []),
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
      title: 'Cận dưới số kiện',
      method: 'Tính',
      lines: [`Theo thể tích, cân nặng và kích thước món, đơn cần ít nhất ${String(lb)} kiện — kế hoạch dùng ${String(usedParcels)} kiện${usedParcels <= lb ? ', không thể ít hơn' : ''}.`],
    })
  }
  const s = order.search
  if (!s) return steps

  const candidates = s.rejectedByMeasure + s.openAfterMeasure
  steps.push({
    key: 'measure',
    count: s.openAfterMeasure,
    // Không có tổ hợp nào để đo thì không có gì "loại", chỉ đếm 0.
    from: candidates > 0 ? candidates : null,
    unit: 'tổ hợp',
    title: 'Tổ hợp có thể tốt hơn',
    method: 'Phép đo',
    lines:
      candidates === 0
        ? [
            fullest
              ? 'Không tổ hợp thùng nào có thể tốt hơn ngay cả ở cận trên độ lấp đầy (ít kiện hơn, hoặc cùng số kiện mà đầy hơn).'
              : prefer === 'cheapest'
                ? 'Không tổ hợp thùng nào có thể tốt hơn ngay cả ở cận dưới (cước thấp hơn, cùng cước mà giá thùng thấp hơn, hoặc cùng cả hai mà ít kiện hơn).'
                : 'Không tổ hợp thùng/túi nào có thể tốt hơn ngay cả ở cận dưới (ít kiện hơn, cước thấp hơn, hoặc cùng cước mà rẻ hơn).',
          ]
        : [
            `${n(candidates)} tổ hợp có thể tốt hơn${fullest ? ' (ít kiện hơn, hoặc đầy hơn khi cắt hạ đủ thấp)' : ''}. Phép đo (thể tích, cân, kích thước, diện tích đáy${fullest ? '' : ', cước'}) loại ${n(s.rejectedByMeasure)}, còn ${n(s.openAfterMeasure)} chưa loại được.`,
          ],
  })
  if (s.openAfterMeasure === 0) return steps

  const checks = order.cpSatChecks ?? []
  const lines: string[] =
    cpSatPending || order.cpSat === 'pending'
      ? [`Đang kiểm ${n(s.openAfterMeasure)} tổ hợp còn mở…`]
      : order.cpSat === 'unavailable'
        ? ['Dịch vụ CP-SAT không phản hồi — giữ nhãn chưa chứng minh.']
        : order.cpSat === 'done'
          ? [`Đã kiểm ${n(order.cpSatChecked ?? checks.length)} / ${n(s.openAfterMeasure)} tổ hợp:`, ...checks.map((c) => `${c.boxes.join(' + ')}: ${CHECK[c.status]} (${n(c.wallMs)} ms)`)]
          : ['Không chạy (đơn vượt ngưỡng món hoặc có kiện gộp với đơn khác).']
  steps.push({ key: 'cpsat', count: order.cpSatChecked ?? checks.length, unit: 'tổ hợp đã kiểm', title: 'Kiểm tổ hợp còn mở', method: 'CP-SAT', lines, rule: CP_SAT_RULE })
  return steps
}
