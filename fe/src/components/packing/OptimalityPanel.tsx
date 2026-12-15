import { useEffect, useState, type ReactNode } from 'react'
import { CheckCircle2, ChevronDown, MinusCircle, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react'
import { getPlanVerification } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import type { PackingPlan, PlanVerification, ProofLabel, SolvePreference } from '../../types/packing-plan'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Spinner } from '../ui/Spinner'

const PREFER_LABELS: Record<SolvePreference, { vi: string; en: string }> = {
  fewest_parcels: { vi: 'Ít kiện nhất', en: 'Fewest parcels' },
  cheapest: { vi: 'Rẻ nhất', en: 'Cheapest' },
  lowest_total_vnd: { vi: 'Tổng tiền thấp nhất', en: 'Lowest total cost' },
  fullest: { vi: 'Đầy thùng nhất', en: 'Fullest box' },
}

/** Ý nghĩa từng nhãn — khớp `ProofLabel` ở be/src/modules/packing/solver/types.ts. */
const PROOF_MEANING: Record<ProofLabel, { vi: string; en: string }> = {
  optimal_global: {
    vi: 'Mọi phương án có thể tốt hơn đều bị loại bằng điều kiện cần (thể tích, cân, kích thước, diện tích đáy). Điều kiện này đúng với mọi cách xếp, nên không phụ thuộc thuật toán tìm kiếm.',
    en: 'Every possibly better option is ruled out by necessary conditions (volume, weight, size, floor area). These hold for any arrangement, so the result does not depend on the search algorithm.',
  },
  optimal_in_model: {
    vi: 'Các phương án còn lại được CP-SAT (OR-Tools) chứng minh không xếp được theo luật chồng của mô hình.',
    en: 'The remaining options were proven unpackable by CP-SAT (OR-Tools) under the model’s stacking rules.',
  },
  heuristic: {
    vi: 'Chưa chứng minh: còn phương án có thể tốt hơn chưa loại được, hoặc chế độ chọn thùng không chạy phần chứng minh.',
    en: 'Not proven: some possibly better option is still open, or the box mode does not run the proof.',
  },
}

/** Bỏ dẫn chiếu tài liệu nội bộ, VD "(PACKAGING_STANDARD §4)" — như PlanExplanation. */
const cleanLine = (line: string): string => line.replace(/\s*\([A-Z_]+ §[\d.]+\)/g, '')
/** Số đủ chính xác để bấm lại tay: kg tới gam. */
const kg = (g: number, vi: boolean): string =>
  (g / 1000).toLocaleString(vi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 3 })
const cm = (mm: number, vi: boolean): string => (mm / 10).toLocaleString(vi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 1 })

function headline(plan: PackingPlan, prefer: SolvePreference | undefined, vi: boolean) {
  const lowerBounds = plan.orders.map((o) => o.lowerBoundParcels)
  const lowerBound = lowerBounds.every((n): n is number => typeof n === 'number')
    ? lowerBounds.reduce((s, n) => s + n, 0)
    : null
  const used = plan.totals.parcels
  if (prefer && prefer !== 'fewest_parcels') {
    const mode = PREFER_LABELS[prefer][vi ? 'vi' : 'en']
    return {
      tone: 'neutral' as const,
      label: vi ? 'Chưa chứng minh tối ưu' : 'Optimality not proven',
      detail: vi ? `Chế độ «${mode}» không chạy phần chứng minh tối ưu.` : `The “${mode}” mode does not run the optimality proof.`,
    }
  }
  if (plan.proof === 'optimal_global' || plan.proof === 'optimal_in_model') {
    return {
      tone: 'success' as const,
      label:
        plan.proof === 'optimal_global'
          ? vi ? 'Đã chứng minh tối ưu' : 'Proven optimal'
          : vi ? 'Tối ưu theo mô hình (CP-SAT)' : 'Optimal in model (CP-SAT)',
      detail: vi
        ? 'Ít kiện nhất, rồi cân tính cước thấp nhất, rồi giá thùng thấp nhất.'
        : 'Fewest parcels, then lowest billable weight, then lowest box price.',
    }
  }
  return {
    tone: 'warning' as const,
    label: vi ? 'Chưa chứng minh tối ưu' : 'Optimality not proven',
    detail:
      lowerBound === null
        ? null
        : used <= lowerBound
          ? vi
            ? `Số kiện đã bằng cận dưới (${String(lowerBound)}); chưa chứng minh được phần cước và giá thùng.`
            : `Parcel count equals the lower bound (${String(lowerBound)}); billable weight and box price are not proven.`
          : vi
            ? `Đang dùng ${String(used)} kiện, cận dưới ${String(lowerBound)} kiện.`
            : `Using ${String(used)} parcels; lower bound is ${String(lowerBound)}.`,
  }
}

/**
 * AOFP-575 — nhãn chứng minh tối ưu (mọi vai trò) + bằng chứng 3 tầng cho Admin:
 * kiểm lại hợp lệ, công thức cước có số thật, chứng chỉ loại trừ phương án tốt hơn.
 */
export function OptimalityPanel({ plan, isAdmin, vi }: { plan: PackingPlan; isAdmin: boolean; vi: boolean }) {
  if (!plan.proof) return null
  const prefer = plan.solver?.options.prefer
  const head = headline(plan, prefer, vi)
  const Icon = head.tone === 'success' ? ShieldCheck : ShieldAlert

  return (
    <section className="mt-3 border-t border-line pt-3" aria-label={vi ? 'Chứng minh tối ưu' : 'Optimality proof'}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge tone={head.tone} className="gap-1">
          <Icon className="size-3.5" aria-hidden />
          {head.label}
        </Badge>
        {plan.cpSatPending ? (
          <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
            <Spinner label="" className="size-3.5" />
            {vi ? 'Đang kiểm chứng thêm bằng CP-SAT' : 'CP-SAT check running'}
          </span>
        ) : null}
      </div>
      {head.detail ? <p className="mt-1 text-xs text-ink-muted">{head.detail}</p> : null}
      {isAdmin ? <Evidence plan={plan} prefer={prefer} vi={vi} /> : null}
    </section>
  )
}

function Evidence({ plan, prefer, vi }: { plan: PackingPlan; prefer: SolvePreference | undefined; vi: boolean }) {
  const [open, setOpen] = useState(false)
  const key = `${plan.id}:${String(plan.version)}`
  const [result, setResult] = useState<{ key: string; data: PlanVerification | null; error: string | null } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!open || result?.key === key) return
    let alive = true
    getPlanVerification(plan.orderGroupId)
      .then((data) => alive && setResult({ key, data, error: null }))
      .catch((err: unknown) => alive && setResult({ key, data: null, error: formatApiError(err) }))
    return () => {
      alive = false
    }
    // `attempt` = bấm Thử lại.
  }, [open, key, plan.orderGroupId, result?.key, attempt])

  const current = result?.key === key ? result : null
  const retry = (): void => {
    setResult(null)
    setAttempt((n) => n + 1)
  }

  return (
    <details
      className="group mt-2 rounded-lg border border-line text-xs"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 font-medium text-ink hover:bg-surface-alt focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        {vi ? 'Bằng chứng (Admin)' : 'Evidence (Admin)'}
        <ChevronDown className="size-3.5 text-ink-subtle transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 border-t border-line px-3 py-3 leading-snug">
        {!current ? (
          <p className="inline-flex items-center gap-1.5 text-ink-muted">
            <Spinner label="" className="size-3.5" />
            {vi ? 'Đang kiểm lại kế hoạch…' : 'Re-checking the plan…'}
          </p>
        ) : current.error || !current.data ? (
          <div className="flex flex-wrap items-center gap-2 text-danger">
            <span>{current.error ?? (vi ? 'Không kiểm lại được.' : 'Could not re-check.')}</span>
            <Button size="sm" variant="secondary" onClick={retry}>
              {vi ? 'Thử lại' : 'Retry'}
            </Button>
          </div>
        ) : (
          <>
            <Validity data={current.data} vi={vi} />
            <Formula data={current.data} vi={vi} />
          </>
        )}
        <Certificate plan={plan} prefer={prefer} vi={vi} />
      </div>
    </details>
  )
}

function Block({ title, lead, aside, children }: { title: string; lead: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-medium text-ink">{title}</h4>
        {aside}
      </div>
      <p className="mt-0.5 max-w-prose text-ink-muted">{lead}</p>
      <div className="mt-2">{children}</div>
    </section>
  )
}

function Validity({ data, vi }: { data: PlanVerification; vi: boolean }) {
  const checked = data.parcels.filter((p) => p.violations !== null)
  const passed = checked.filter((p) => p.violations?.length === 0).length
  return (
    <Block
      title={vi ? 'Hợp lệ' : 'Valid'}
      lead={
        vi
          ? 'Tọa độ đã lưu được kiểm lại bằng bộ kiểm độc lập với thuật toán tìm kiếm: nằm trong lòng thùng, không chồng lấn, đúng hướng xoay, đáy được đỡ đủ, không vượt tải chồng và tải thùng.'
          : 'Saved coordinates are re-checked by a validator independent of the search: inside the box, no overlap, allowed rotation, enough support, stack and box load within limits.'
      }
      aside={
        <span className={`tabular-nums ${passed === checked.length ? 'text-success' : 'text-danger'}`}>
          {vi ? `${String(passed)}/${String(checked.length)} kiện đạt` : `${String(passed)}/${String(checked.length)} parcels pass`}
        </span>
      }
    >
      <ul className="space-y-1">
        {data.parcels.map((p) => {
          const name = `${vi ? 'Kiện' : 'Parcel'} ${String(p.parcelNo)} · ${p.boxCode} · ${String(p.itemCount)} ${vi ? 'món' : 'items'}`
          if (p.violations === null)
            return (
              <li key={p.parcelNo} className="flex items-start gap-1.5 text-ink-muted">
                <MinusCircle className="mt-px size-3.5 shrink-0 text-ink-subtle" aria-hidden />
                <span>
                  {name}: {p.uncheckedReason}
                </span>
              </li>
            )
          if (p.violations.length === 0)
            return (
              <li key={p.parcelNo} className="flex items-start gap-1.5 text-ink">
                <CheckCircle2 className="mt-px size-3.5 shrink-0 text-success" aria-hidden />
                <span>
                  {name}: {vi ? 'đạt' : 'pass'}
                </span>
              </li>
            )
          return (
            <li key={p.parcelNo} className="flex items-start gap-1.5 text-danger">
              <XCircle className="mt-px size-3.5 shrink-0" aria-hidden />
              <div>
                {name}: {vi ? `${String(p.violations.length)} lỗi` : `${String(p.violations.length)} issues`}
                <ul className="mt-0.5 list-disc pl-4">
                  {p.violations.map((v, i) => (
                    <li key={`${v.code}-${String(i)}`}>
                      {v.itemKey ? `${v.itemKey}: ` : ''}
                      {v.message}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          )
        })}
      </ul>
    </Block>
  )
}

function Formula({ data, vi }: { data: PlanVerification; vi: boolean }) {
  const [first] = data.parcels
  if (!first) return null
  const { divisor, stepG } = first.formula
  return (
    <Block
      title={vi ? 'Công thức cước' : 'Billing formula'}
      lead={
        vi
          ? `Cân tính cước = max(cân thật, dài × rộng × cao ngoài ÷ ${String(divisor)}), làm tròn lên bậc ${kg(stepG, vi)} kg. Số dưới đây tính lại từ kích thước thùng, bấm lại bằng máy tính được.`
          : `Billable = max(actual, outer L × W × H ÷ ${String(divisor)}), rounded up to ${kg(stepG, vi)} kg steps. Recomputed from box size; check it with a calculator.`
      }
    >
      <ul className="divide-y divide-line rounded-md border border-line">
        {data.parcels.map(({ parcelNo, boxCode, formula: f }) => (
          <li key={parcelNo} className="space-y-0.5 px-2.5 py-2 tabular-nums">
            <p className="font-medium text-ink">
              {vi ? 'Kiện' : 'Parcel'} {parcelNo} · {boxCode}
            </p>
            <p className="text-ink-muted">
              {vi ? 'Quy đổi' : 'Volumetric'}: {cm(f.outerMm.lengthMm, vi)} × {cm(f.outerMm.widthMm, vi)} × {cm(f.outerMm.heightMm, vi)} cm ÷{' '}
              {f.divisor} = <span className="text-ink">{kg(f.volumetricG, vi)} kg</span>{' '}
              {f.matches ? (
                <span className="text-success">{vi ? '· khớp số đã lưu' : '· matches saved value'}</span>
              ) : !f.ruleSnapshot ? (
                <span className="text-warning">
                  {vi
                    ? `· số đã lưu ${kg(f.storedVolumetricG, vi)} kg: kế hoạch cũ chưa lưu hệ số chia lúc tính, số trên dùng hệ số hiện tại`
                    : `· saved ${kg(f.storedVolumetricG, vi)} kg: older plan without the divisor it used; this line uses today's divisor`}
                </span>
              ) : (
                <span className="text-danger">
                  {vi ? `· lệch số đã lưu ${kg(f.storedVolumetricG, vi)} kg` : `· differs from saved ${kg(f.storedVolumetricG, vi)} kg`}
                </span>
              )}
            </p>
            <p className="text-ink-muted">
              {f.weightSource === 'actual' ? (vi ? 'Cân thật lúc đóng' : 'Weighed') : vi ? 'Cân ước tính (hàng + thùng + vật tư)' : 'Estimated weight (items + box + materials)'}:{' '}
              <span className="text-ink">{kg(f.weightG, vi)} kg</span>
            </p>
            <p className="text-ink-muted">
              {vi ? 'Cân tính cước' : 'Billable'}: max({kg(f.weightG, vi)}; {kg(f.volumetricG, vi)}) → {vi ? 'làm tròn lên' : 'round up'} ={' '}
              <span className="font-medium text-ink">{kg(f.billableG, vi)} kg</span>
            </p>
          </li>
        ))}
      </ul>
    </Block>
  )
}

function Certificate({ plan, prefer, vi }: { plan: PackingPlan; prefer: SolvePreference | undefined; vi: boolean }) {
  const tiers = vi ? ['Số kiện', 'Cân tính cước', 'Giá thùng'] : ['Parcels', 'Billable weight', 'Box price']
  const many = plan.orders.length > 1
  return (
    <Block
      title={vi ? 'Chứng chỉ tối ưu' : 'Optimality certificate'}
      lead={
        prefer && prefer !== 'fewest_parcels'
          ? vi
            ? `Phần chứng minh chỉ chạy ở chế độ «Ít kiện nhất»; kế hoạch này tính theo «${PREFER_LABELS[prefer].vi}».`
            : `The proof only runs in “Fewest parcels” mode; this plan used “${PREFER_LABELS[prefer].en}”.`
          : vi
            ? 'Tối ưu nghĩa là không phương án nào thắng khi so lần lượt, hơn ở tiêu chí trước thì thắng:'
            : 'Optimal means no option wins when compared in order; the first difference wins:'
      }
    >
      {!prefer || prefer === 'fewest_parcels' ? (
        <ol className="mb-2 flex flex-wrap items-center gap-1 text-ink">
          {tiers.map((label, i) => (
            <li key={label} className="flex items-center gap-1">
              {i > 0 ? <span className="text-ink-subtle" aria-hidden>›</span> : null}
              <span className="rounded bg-surface-alt px-1.5 py-0.5">{label}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="space-y-3">
        {plan.orders.map((o, i) => {
          const proof = o.proof ?? 'heuristic'
          const lines = [...new Set((o.explanation ?? []).map(cleanLine))]
          return (
            <div key={o.orderId ?? i}>
              {many ? (
                <p className="font-medium text-ink">
                  {vi ? 'Đơn' : 'Order'} {o.platformOrderId ?? o.recipientName ?? String(i + 1)}
                </p>
              ) : null}
              <p className="text-ink">
                <span className={proof === 'heuristic' ? 'text-warning' : 'text-success'}>
                  {proof === 'optimal_global'
                    ? vi ? 'Đã chứng minh tối ưu' : 'Proven optimal'
                    : proof === 'optimal_in_model'
                      ? vi ? 'Tối ưu theo mô hình' : 'Optimal in model'
                      : vi ? 'Chưa chứng minh' : 'Not proven'}
                </span>
                {typeof o.lowerBoundParcels === 'number'
                  ? vi
                    ? ` · cận dưới ${String(o.lowerBoundParcels)} kiện`
                    : ` · lower bound ${String(o.lowerBoundParcels)} parcels`
                  : null}
              </p>
              <p className="mt-0.5 max-w-prose text-ink-muted">{PROOF_MEANING[proof][vi ? 'vi' : 'en']}</p>
              {lines.length > 0 ? (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-ink-muted">
                  {lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          )
        })}
      </div>
    </Block>
  )
}
