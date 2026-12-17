import type { CpSatCheck, PackingPlan, ProofLabel, SolvePreference } from '../../types/packing-plan'

/**
 * AOFP-597 — "Bộ giải đã làm gì": thử bao nhiêu cách xếp, lọc còn bao nhiêu, chọn cái nào,
 * phép đo loại bao nhiêu tổ hợp thùng, CP-SAT kiểm gì và quyết định ra sao. Chỉ đọc vết BE đã lưu (orders[].search).
 */

type PlanOrder = PackingPlan['orders'][number]
export type TraceStep = { key: string; count: number | null; title: string; method: string; lines: string[] }

const PREFER: Record<SolvePreference, string> = {
  fewest_parcels: 'Ít kiện nhất',
  cheapest: 'Rẻ nhất',
  lowest_total_vnd: 'Tổng tiền thấp nhất',
  fullest: 'Đầy thùng nhất',
}
const TIERS: Record<SolvePreference, string> = {
  fewest_parcels: 'số kiện → cân tính cước → giá thùng + vật tư',
  cheapest: 'cân tính cước → giá thùng + vật tư → số kiện',
  lowest_total_vnd: 'tổng tiền → số kiện → cân tính cước',
  fullest: 'số kiện → độ lấp đầy → cân tính cước',
}
const PROOF: Record<ProofLabel, string> = {
  optimal_global: 'Tối ưu toàn cục — mọi tổ hợp có thể tốt hơn đã bị loại bằng điều kiện đúng với mọi cách xếp.',
  optimal_in_model: 'Tối ưu trong mô hình — CP-SAT chứng minh mọi tổ hợp còn lại không xếp được.',
  heuristic: 'Heuristic — tốt nhất bộ giải tìm được, chưa chứng minh không có phương án tốt hơn.',
}
const CHECK: Record<CpSatCheck['status'], string> = {
  infeasible: 'không xếp được → loại',
  feasible: 'xếp được → so theo bậc, tốt hơn thì thay phương án',
  unknown: 'hết giờ, chưa kết luận → dừng, giữ nhãn heuristic',
}
const CP_SAT_RULE =
  'CP-SAT không tự chọn thùng. Với từng tổ hợp còn mở (tốt nhất trước), nó giải chính xác câu hỏi «xếp hết hàng vào đúng các thùng này được không?». Không được → loại. Được và tốt hơn theo bậc → thay phương án. Hết giờ → dừng.'

const n = (v: number): string => v.toLocaleString('vi-VN')

/** Các bước của một đơn; null khi kế hoạch không có vết (cũ, hoặc xếp tay). Xuất ra để test. */
// eslint-disable-next-line react-refresh/only-export-components -- hàm thuần, xuất cho test như ladder ở BoxChoiceSteps
export function traceSteps(order: PlanOrder, boxCodes: string[], prefer: SolvePreference, cpSatPending: boolean): TraceStep[] | null {
  const s = order.search
  if (!s) return null
  const steps: TraceStep[] = []
  const complete = s.byParcels.reduce((t, b) => t + b.count, 0)

  steps.push(
    order.strategy === 'exhaustive'
      ? { key: 'search', count: s.evaluations, title: 'Thử cách xếp', method: 'Vét cạn', lines: [`Đơn ít món nên thử hết: mọi thứ tự xếp × hướng đặt / gập × thùng — ${n(s.evaluations)} cách xếp.`] }
      : {
          key: 'search',
          count: s.evaluations,
          title: 'Thử cách xếp',
          method: 'BRKGA',
          lines: [
            `Thuật toán di truyền: ${n(s.generations)} thế hệ × ${n(s.populationSize ?? 0)} cá thể = ${n(s.evaluations)} cách xếp.`,
            ...(s.bestAt != null ? [`Phương án tốt nhất xuất hiện ở lần thử thứ ${n(s.bestAt)}; ${n(s.improvements)} thế hệ tìm ra cách tốt hơn thế hệ trước.`] : []),
          ],
        },
  )
  steps.push({
    key: 'complete',
    count: complete,
    title: 'Còn đủ hàng',
    method: 'Lọc',
    lines: [
      `Bỏ ${n(s.incomplete)} cách còn sót món.`,
      ...(s.byParcels.length > 0 ? [`Còn ${n(complete)} cách xếp đủ hàng: ${s.byParcels.map((b) => `${n(b.count)} cách ${String(b.parcels)} kiện`).join(' · ')}.`] : []),
    ],
  })
  // Kiện túi: câu so túi/thùng BE viết sẵn ("Túi niêm phong … tốt hơn phương án thùng tốt nhất …").
  const versus = (order.explanation ?? []).filter((l) => l.startsWith('Túi niêm phong') || l.startsWith('Thùng '))
  steps.push({
    key: 'pick',
    count: 1,
    title: `Chọn ${boxCodes.join(' + ') || '—'}`,
    method: 'So theo bậc',
    lines: [`So các cách đủ hàng theo chế độ «${PREFER[prefer]}»: ${TIERS[prefer]}. Giữ cách đứng đầu.`, ...versus],
  })

  if (prefer !== 'fewest_parcels') {
    steps.push({ key: 'proof', count: null, title: 'Chứng minh tối ưu', method: 'Không chạy', lines: [`Chế độ «${PREFER[prefer]}» không chạy phần chứng minh.`] })
    return steps
  }

  const lb = order.lowerBoundParcels
  if (lb != null) {
    steps.push({ key: 'bound', count: lb, title: 'Cận dưới số kiện', method: 'Tính', lines: [`Theo thể tích, cân nặng và kích thước món, đơn cần ít nhất ${String(lb)} kiện — không cách xếp nào dùng ít hơn được.`] })
  }
  const candidates = s.rejectedByMeasure + s.openAfterMeasure
  steps.push({
    key: 'measure',
    count: s.openAfterMeasure,
    title: 'Còn tổ hợp nào tốt hơn?',
    method: 'Phép đo',
    lines:
      candidates === 0
        ? ['Không tổ hợp thùng/túi nào có thể tốt hơn ngay cả ở cận dưới (ít kiện hơn, cước thấp hơn, hoặc cùng cước mà rẻ hơn).']
        : [
            `${n(candidates)} tổ hợp có thể tốt hơn. Phép đo (thể tích, cân, kích thước, diện tích đáy, cước) loại ${n(s.rejectedByMeasure)}, còn ${n(s.openAfterMeasure)} chưa loại được.`,
          ],
  })

  const checks = order.cpSatChecks ?? []
  const cpLines: string[] =
    s.openAfterMeasure === 0
      ? ['Không cần — phép đo đã loại hết.']
      : cpSatPending || order.cpSat === 'pending'
        ? [`Đang kiểm ${n(s.openAfterMeasure)} tổ hợp còn mở…`]
        : order.cpSat === 'unavailable'
          ? ['Dịch vụ CP-SAT không phản hồi — giữ nhãn heuristic.']
          : order.cpSat === 'done'
            ? [
                `Đã kiểm ${n(order.cpSatChecked ?? checks.length)} / ${n(s.openAfterMeasure)} tổ hợp:`,
                ...checks.map((c) => `${c.boxes.join(' + ')}: ${CHECK[c.status]} (${n(c.wallMs)} ms)`),
              ]
            : ['Không chạy (đơn vượt ngưỡng món hoặc có kiện gộp với đơn khác).']
  steps.push({ key: 'cpsat', count: s.openAfterMeasure === 0 ? 0 : (order.cpSatChecked ?? checks.length), title: 'Kiểm tổ hợp còn mở', method: 'CP-SAT', lines: [...cpLines, CP_SAT_RULE] })
  if (order.proof) steps.push({ key: 'proof', count: null, title: 'Kết luận', method: 'Nhãn', lines: [PROOF[order.proof]] })
  return steps
}

export function SolverTrace({ plan }: { plan: PackingPlan }) {
  const prefer = plan.solver?.options.prefer ?? 'fewest_parcels'
  const orders = plan.orders.map((o) => {
    const boxes = plan.parcels.filter((p) => p.orderId === o.orderId || (o.orderId != null && p.orderIds?.includes(o.orderId))).map((p) => p.box.code)
    return { o, steps: traceSteps(o, boxes, prefer, plan.cpSatPending === true) }
  })
  if (orders.every((x) => x.steps == null)) {
    return <p className="text-xs text-ink-subtle">Kế hoạch này tính trước khi bộ giải lưu vết (hoặc đã xếp tay). Tính lại kế hoạch để xem bộ giải đã thử và lọc những gì.</p>
  }
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-ink">Bộ giải đã làm gì</h3>
      {orders.map(({ o, steps }, i) =>
        steps ? (
          <div key={o.orderId ?? i} className="space-y-1">
            {plan.orders.length > 1 ? <p className="text-xs font-medium text-ink-muted">Đơn {o.platformOrderId ?? String(i + 1)}</p> : null}
            <ol className="space-y-0.5">
              {steps.map((st) => (
                <li key={st.key} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3">
                  <span className="pt-1.5 text-right text-xl leading-none font-semibold tabular-nums text-ink">{st.count == null ? '—' : n(st.count)}</span>
                  <div className="min-w-0 border-b border-line pb-2.5">
                    <div className="flex items-baseline gap-2 pt-1.5">
                      <span className="text-sm font-semibold text-ink">{st.title}</span>
                      <span className="rounded-md bg-surface-alt px-1.5 py-px text-xs text-ink-muted">{st.method}</span>
                    </div>
                    {st.lines.map((l, j) => (
                      <p key={j} className={`mt-0.5 text-xs leading-relaxed ${l === CP_SAT_RULE ? 'italic text-ink-subtle' : 'text-ink-muted'}`}>
                        {l}
                      </p>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : null,
      )}
    </div>
  )
}
