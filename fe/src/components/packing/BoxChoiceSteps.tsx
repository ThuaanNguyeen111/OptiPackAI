import type { ReactNode } from 'react'
import { ChevronDown, ChevronRight, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { BoxComparisonRow, PackingPlan, PackingPlanParcel, ProofLabel, SolvePreference } from '../../types/packing-plan'
import { ChoiceExplanationCard } from './ChoiceExplanationCard'
import { PREFER_LABEL, PROOF_VERDICT, proofRan, proofSteps, searchSteps, type TraceStep } from './solver-trace'
import { formatCurrency } from '../../utils/format'
import { formatGAsKg } from '../../utils/units'
import { Button } from '../ui/Button'

/**
 * AOFP-575/597 — "Vì sao chọn thùng này", một luồng theo kiện đang chọn: kết luận trước, rồi
 * ① bộ giải thử những gì (orders[].search), ② phễu chọn thùng theo bậc (parcels[].boxComparison),
 * ③ có phương án nào tốt hơn không (cận dưới → phép đo → CP-SAT).
 */

type Tier = { label: string; get: (r: BoxComparisonRow) => number | null; best: 'min' | 'max'; fmt: (n: number) => string }

const T = {
  parcels: { label: 'Số kiện', get: (r) => r.parcels ?? null, best: 'min', fmt: (n) => `${String(n)} kiện` },
  billable: { label: 'Cân tính cước', get: (r) => r.billableWeightG, best: 'min', fmt: (n) => formatGAsKg(n) },
  packaging: { label: 'Giá thùng + vật tư', get: (r) => r.packagingCostVnd, best: 'min', fmt: (n) => formatCurrency(n) },
  fill: { label: 'Độ lấp đầy', get: (r) => r.fillRatio, best: 'max', fmt: (n) => `${String(Math.round(n * 100))}%` },
  folds: { label: 'Số món gập', get: (r) => r.folds, best: 'min', fmt: (n) => `${String(n)} món` },
} satisfies Record<string, Tier>

/** Thứ tự bậc khớp RANK_ORDER của BoxComparisonTable (bỏ bậc BE không trả số: tổng tiền, cân quy đổi). */
const TIERS: Record<SolvePreference, Tier[]> = {
  fewest_parcels: [T.parcels, T.billable, T.packaging, T.folds],
  cheapest: [T.billable, T.packaging, T.parcels, T.folds],
  lowest_total_vnd: [T.parcels, T.billable, T.packaging, T.folds],
  fullest: [T.parcels, T.fill, T.billable, T.packaging, T.folds],
}

type Step = { tier: Tier; bestValue: number; kept: BoxComparisonRow[]; dropped: BoxComparisonRow[] }

/** Loại dần theo bậc; bậc nào mọi thùng hòa nhau thì bỏ qua. Xuất ra để test. */
// eslint-disable-next-line react-refresh/only-export-components
export function ladder(rows: BoxComparisonRow[], prefer: SolvePreference) {
  const usable = rows.filter((r) => r.eligible)
  const unusable = rows.filter((r) => !r.eligible)
  const steps: Step[] = []
  let pool = usable
  for (const tier of TIERS[prefer]) {
    if (pool.length <= 1) break
    const values = pool.map(tier.get).filter((v): v is number => v != null)
    if (values.length === 0) continue
    const bestValue = tier.best === 'min' ? Math.min(...values) : Math.max(...values)
    const kept = pool.filter((r) => tier.get(r) === bestValue)
    const dropped = pool.filter((r) => tier.get(r) !== bestValue)
    if (dropped.length === 0) continue
    steps.push({ tier, bestValue, kept, dropped })
    pool = kept
  }
  const chosen = rows.find((r) => r.isChosen) ?? null
  // Còn hòa sau mọi bậc → bộ giải chọn theo thứ tự danh mục; nói thẳng là hòa.
  const tiedWithChosen = pool.length > 1 ? pool.filter((r) => !r.isChosen) : []
  const chosenMatches = chosen != null && pool.some((r) => r.isChosen)
  return { usable, unusable, steps, chosen, tiedWithChosen, chosenMatches }
}

type Rung = { count: number | null; title: string; method: string; note: ReactNode; dropped: BoxComparisonRow[]; why?: (r: BoxComparisonRow) => string }

const code = (r: BoxComparisonRow): ReactNode => <span className="font-mono font-semibold">{r.boxCode}</span>

export function BoxChoiceSteps({
  plan,
  parcel,
  onParcelChange,
}: {
  plan: PackingPlan
  parcel: PackingPlanParcel
  onParcelChange?: (parcelNo: number) => void
}) {
  const cmp = parcel.boxComparison
  const prefer = plan.solver?.options.prefer ?? cmp?.prefer ?? 'fewest_parcels'
  const orderId = parcel.orderId ?? parcel.orderIds?.[0]
  const order = plan.orders.find((o) => orderId != null && o.orderId === orderId) ?? plan.orders[0]
  const used = order ? plan.parcels.filter((p) => p.orderId === order.orderId || (order.orderId != null && p.orderIds?.includes(order.orderId))).length : plan.totals.parcels
  const tried = order ? searchSteps(order) : []
  // Chế độ không chứng minh: dòng kết luận đã nói, ③ không lặp lại.
  const proof = order ? proofSteps(order, prefer, plan.cpSatPending === true, used).filter((st) => st.key !== 'off') : []
  const unit = parcel.box.kind === 'mailer' ? 'túi' : 'thùng'
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Vì sao chọn {unit} này</h3>
        {onParcelChange && plan.parcels.length > 1 ? (
          <div className="flex flex-wrap gap-1">
            {plan.parcels.map((p) => (
              <Button key={p.parcelNo} size="sm" variant={p.parcelNo === parcel.parcelNo ? 'secondary' : 'ghost'} aria-pressed={p.parcelNo === parcel.parcelNo} onClick={() => onParcelChange(p.parcelNo)}>
                Kiện {p.parcelNo} · <span className="font-mono">{p.box.code}</span>
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      {order && proofRan(order, prefer) ? <Verdict proof={order.proof ?? plan.proof ?? null} prefer={prefer} pending={plan.cpSatPending === true} /> : null}
      {plan.orders.length > 1 && order?.platformOrderId ? <p className="text-xs text-ink-subtle">Kiện {parcel.parcelNo} thuộc đơn {order.platformOrderId}.</p> : null}
      <ChoiceExplanationCard groupId={plan.orderGroupId} planKey={`${plan.id}:${String(plan.version)}`} parcelNo={parcel.parcelNo} />
      {/* Số liệu gốc cho ai cần kiểm: thử bao nhiêu, lọc ra sao, chứng minh thế nào. */}
      <details className="group rounded-lg border border-line">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
          Xem số liệu chi tiết
          <ChevronDown className="size-4 text-ink-subtle transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-4 border-t border-line px-4 pt-3 pb-4">
          <Phase no="①" title="Bộ giải thử những gì">
            {tried.length > 0 ? <RungList rungs={tried.map(toRung)} scale={tried[0]?.count ?? null} /> : <Muted>Kế hoạch tính trước khi bộ giải lưu vết (hoặc đã xếp tay). Tính lại để xem đã thử bao nhiêu cách xếp.</Muted>}
          </Phase>
          <Phase no="②" title={`Chọn ${unit} cho kiện ${String(parcel.parcelNo)}`}>
            {cmp ? <Funnel rows={cmp.rows} prefer={cmp.prefer} /> : <Muted>Kiện này chưa có bảng so sánh thùng (kế hoạch cũ). Tính lại kế hoạch để thấy lý do chọn.</Muted>}
          </Phase>
          {proof.length > 0 ? (
            <Phase no="③" title="Có phương án nào tốt hơn không?">
              <RungList rungs={proof.map(toRung)} scale={null} />
            </Phase>
          ) : null}
        </div>
      </details>
    </div>
  )
}

function Verdict({ proof, prefer, pending }: { proof: PackingPlan['proof']; prefer: SolvePreference; pending: boolean }) {
  // Chỉ gọi khi phần chứng minh đã chạy (proofRan) — chế độ khác không có gì để kết luận.
  if (!proof) return null
  const proven = proof !== 'heuristic'
  const v = PROOF_VERDICT[proof]
  const detail = pending ? 'Đang kiểm thêm bằng CP-SAT…' : v.detail
  const Icon = proven ? ShieldCheck : ShieldAlert
  return (
    <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${proven ? 'bg-success-soft text-ink' : 'bg-warning-soft text-ink'}`}>
      <Icon className={`mt-0.5 size-4 shrink-0 ${proven ? 'text-success' : 'text-warning'}`} aria-hidden />
      <span>
        <b>{v.title}</b> · {PREFER_LABEL[prefer]}
        <span className="block text-xs text-ink-muted">{detail}</span>
      </span>
    </p>
  )
}

function Phase({ no, title, children }: { no: string; title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="text-xs font-semibold tracking-wide text-ink-muted">
        {no} {title}
      </h4>
      {children}
    </section>
  )
}

const Muted = ({ children }: { children: ReactNode }) => <p className="text-xs text-ink-subtle">{children}</p>

const toRung = (st: TraceStep): Rung => ({
  count: st.count,
  title: st.title,
  method: st.method,
  note: (
    <>
      {st.lines.map((l, i) => (
        <span key={i} className="block">
          {l}
        </span>
      ))}
      {st.rule ? <span className="mt-1 block italic text-ink-subtle">{st.rule}</span> : null}
    </>
  ),
  dropped: [],
})

function Funnel({ rows, prefer }: { rows: BoxComparisonRow[]; prefer: SolvePreference }) {
  const l = ladder(rows, prefer)
  const total = rows.length
  const outOfStock = l.unusable.filter((r) => r.available != null && r.available < Math.max(1, r.parcels ?? 1))
  const noFit = l.unusable.filter((r) => !outOfStock.includes(r))
  const isMailer = l.chosen?.kind === 'mailer'
  // Kế hoạch tính từ 17/12: bảng của kiện túi có cả thùng carton, so chung một thang bậc. Kế hoạch cũ chỉ có túi.
  const mixed = isMailer && rows.some((r) => r.kind !== 'mailer')
  const unit = mixed ? 'túi/thùng' : isMailer ? 'túi' : 'thùng'

  const rungs: Rung[] = [
    ...(isMailer && !mixed
      ? [
          {
            count: null,
            title: 'Thùng carton hay túi?',
            method: 'Chọn loại bao bì',
            note: 'Hàng trong kiện đều mềm, đi túi niêm phong được. Bộ giải xếp thử bằng thùng carton rồi so với túi: túi không làm tăng số kiện nên chọn túi. Từ đây chỉ so các túi với nhau.',
            dropped: [],
          },
        ]
      : []),
    {
      count: total,
      title: mixed ? 'Danh mục túi niêm phong + thùng carton' : isMailer ? 'Danh mục túi niêm phong' : 'Danh mục thùng carton',
      method: 'Dữ liệu',
      note: mixed
        ? 'Hàng trong kiện đều mềm nên xét cả túi niêm phong lẫn thùng carton đang bật, so chung theo các bậc bên dưới.'
        : `Mọi ${isMailer ? 'túi niêm phong' : 'thùng carton'} đang bật trong danh mục vật tư.`,
      dropped: [],
    },
    { count: total - outOfStock.length, title: 'Còn trong kho', method: 'Lọc tồn', note: `Bỏ loại không còn đủ ${unit} trống để dùng.`, dropped: outOfStock, why: (r) => r.verdict },
    {
      count: l.usable.length,
      title: 'Vừa hàng và chịu được tải',
      method: 'Điều kiện cần',
      note: mixed
        ? 'Túi: chồng hàng gập phải lọt túi và không quá tải. Thùng: món phải lọt lòng thùng ở ít nhất một hướng đặt, tổng cân không vượt tải.'
        : isMailer
          ? 'Gập hàng thành một chồng; chồng phải lọt túi (không quá rộng, quá dày) và không quá tải túi.'
          : 'Món phải lọt lòng thùng ở ít nhất một hướng đặt (kể cả gập), tổng cân không vượt tải thùng.',
      dropped: noFit,
      why: (r) => r.verdict,
    },
    ...l.steps.map((s, i) => ({
      count: s.kept.length,
      title: `Bậc ${String(i + 1)} · ${s.tier.label} ${s.tier.best === 'min' ? 'thấp nhất' : 'cao nhất'}`,
      method: 'So theo bậc',
      note: <>Tốt nhất: {s.tier.fmt(s.bestValue)}. Chỉ xét bậc này khi các bậc trước hòa nhau.</>,
      dropped: s.dropped,
      why: (r: BoxComparisonRow) => {
        const v = s.tier.get(r)
        return v == null ? 'không có số' : s.tier.fmt(v)
      },
    })),
  ]

  return (
    <RungList rungs={rungs} scale={total}>
        <li className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-x-3 rounded-lg bg-primary-soft py-2.5 pr-3">
          <span className="text-right text-xl font-semibold tabular-nums text-primary">1</span>
          <span className="text-sm text-ink">
            {isMailer ? 'Túi' : 'Thùng'} được chọn: {l.chosen ? code(l.chosen) : '—'} {l.chosen?.boxName}
            {l.tiedWithChosen.length > 0 ? <span className="text-ink-muted"> — hòa mọi bậc với {l.tiedWithChosen.map((r) => r.boxCode).join(', ')}, chọn theo thứ tự danh mục</span> : null}
            {l.chosen && !l.chosenMatches ? <span className="text-warning"> — đã đổi tay, không phải lựa chọn của bộ giải</span> : null}
          </span>
        </li>
    </RungList>
  )
}

/** Danh sách bậc kiểu phễu. `scale` = số ở bậc đầu để vẽ vạch tỉ lệ; null = không vẽ vạch. */
function RungList({ rungs, scale, children }: { rungs: Rung[]; scale: number | null; children?: ReactNode }) {
  return (
    <ol className="space-y-0.5">
      {rungs.map((rung, i) => (
        <li key={i} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3">
          {/* Cột số: còn lại bao nhiêu + vạch theo tỉ lệ, đọc dọc thấy phễu thu hẹp. */}
          <div className="flex flex-col items-end pt-1.5">
            <span className="text-xl leading-none font-semibold tabular-nums text-ink">{rung.count == null ? '—' : rung.count.toLocaleString('vi-VN')}</span>
            {scale != null ? (
              <span className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface-alt" aria-hidden>
                <span className="block h-full rounded-full bg-primary/60" style={{ width: rung.count == null ? 0 : `${String(Math.max(4, Math.min(100, (rung.count / Math.max(1, scale)) * 100)))}%` }} />
              </span>
            ) : null}
          </div>
          <div className="min-w-0 border-b border-line pb-2.5">
            {rung.dropped.length > 0 ? (
              <details className="group">
                <summary className="flex cursor-pointer list-none items-baseline gap-2 pt-1.5 [&::-webkit-details-marker]:hidden">
                  <RungHead rung={rung} />
                  <span className="ml-auto flex shrink-0 items-center gap-1 text-xs font-medium text-danger">
                    −{rung.dropped.length}
                    <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
                  </span>
                </summary>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{rung.note}</p>
                <ul className="mt-1.5 space-y-0.5 border-l-2 border-danger/30 pl-2.5 text-xs text-ink-muted">
                  {rung.dropped.map((r) => (
                    <li key={r.boxCode}>
                      {code(r)} {r.boxName} — {rung.why?.(r)}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <>
                <div className="flex items-baseline gap-2 pt-1.5">
                  <RungHead rung={rung} />
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{rung.note}</p>
              </>
            )}
          </div>
        </li>
      ))}

      {children}
    </ol>
  )
}

function RungHead({ rung }: { rung: Rung }) {
  return (
    <>
      <span className="text-sm font-semibold text-ink">{rung.title}</span>
      <span className="shrink-0 whitespace-nowrap rounded-md bg-surface-alt px-1.5 py-px text-xs text-ink-muted">{rung.method}</span>
    </>
  )
}

const CHIP: Record<ProofLabel, { vi: string; en: string }> = {
  optimal_global: { vi: 'Tối ưu toàn cục', en: 'Proven optimal' },
  optimal_in_model: { vi: 'Tối ưu (CP-SAT)', en: 'Optimal (CP-SAT)' },
  heuristic: { vi: 'Chưa chứng minh', en: 'Not proven' },
}

/** Nhãn chứng minh gọn cạnh tiêu đề kế hoạch; bấm mở tab "Vì sao chọn" (khi có tab). */
export function ProofChip({ proof, vi, onOpen }: { proof: ProofLabel; vi: boolean; onOpen?: () => void }) {
  const proven = proof !== 'heuristic'
  const Icon = proven ? ShieldCheck : ShieldAlert
  const cls = `inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${proven ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`
  const body = (
    <>
      <Icon className="size-3.5" aria-hidden />
      {CHIP[proof][vi ? 'vi' : 'en']}
    </>
  )
  return onOpen ? (
    <Button variant="ghost" size="sm" onClick={onOpen} className={`${cls} h-auto gap-1 hover:brightness-95`} aria-label={`${CHIP[proof][vi ? 'vi' : 'en']} — ${vi ? 'xem vì sao chọn thùng này' : 'see why this box'}`}>
      {body}
      <ChevronRight className="size-3.5" aria-hidden />
    </Button>
  ) : (
    <span className={cls}>{body}</span>
  )
}
