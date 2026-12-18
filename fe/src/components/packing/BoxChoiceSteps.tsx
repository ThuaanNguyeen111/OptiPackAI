import type { ReactNode } from 'react'
import { ChevronRight, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { BoxComparisonRow, PackingPlan, PackingPlanParcel, ProofLabel, SolvePreference } from '../../types/packing-plan'
import { ChoiceExplanationCard } from './ChoiceExplanationCard'
import { PREFER_LABEL, PROOF_VERDICT, proofRan, proofSteps, searchSteps, type TraceStep } from './solver-trace'
import { formatCurrency } from '../../utils/format'
import { formatCm, formatGAsKg, mmToCm } from '../../utils/units'
import { Button } from '../ui/Button'

/**
 * AOFP-575/597/619 — "Vì sao chọn thùng này", một luồng mở sẵn theo kiện đang chọn: kết luận (thùng nào, số liệu)
 * → đầu vào (hàng, danh mục, mục tiêu, thuật toán) → từng bước loại dần, đơn vị đếm nối liền: cách xếp → mỗi loại
 * thùng giữ cách tốt nhất → loại thùng qua kho / vừa hàng / từng bậc → kiểm chứng (nhãn chứng minh, cận dưới →
 * phép đo → CP-SAT) → lời AI.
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

type Rung = {
  /** Còn lại sau bước; null = bước không đếm. */
  count: number | null
  /** Trước bước; null = bước đầu / không lọc. */
  from?: number | null
  unit?: string
  /** Đơn vị trước bước khi bước đổi cách đếm (gom, không loại): "30 cách xếp → 15 loại thùng". */
  fromUnit?: string
  title: string
  method: string
  note: ReactNode
  dropped: BoxComparisonRow[]
  why?: (r: BoxComparisonRow) => string
}

const code = (r: BoxComparisonRow): ReactNode => <span className="font-mono font-semibold">{r.boxCode}</span>
const cm = (mm: number): string => formatCm(mmToCm(mm))

/** Món của đơn gộp theo SKU, số đo theo chỗ đặt (đã xoay) — đủ để người đọc hình dung đầu vào. */
function orderItems(plan: PackingPlan, orderId: string | null | undefined): { sku: string; qty: number; dims: string }[] {
  const parcels = plan.parcels.filter((p) => orderId == null || p.orderId === orderId || p.orderIds?.includes(orderId))
  const by = new Map<string, { sku: string; qty: number; dims: string }>()
  for (const p of parcels) {
    for (const pl of p.placements ?? []) {
      const row = by.get(pl.sku)
      if (row) row.qty += 1
      else by.set(pl.sku, { sku: pl.sku, qty: 1, dims: `${cm(pl.dx)} × ${cm(pl.dy)} × ${cm(pl.dz)} cm` })
    }
  }
  return [...by.values()].sort((a, b) => a.sku.localeCompare(b.sku))
}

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
  // Chế độ không chứng minh: dòng kết luận đã nói, phần kiểm chứng không lặp lại.
  const proof = order ? proofSteps(order, prefer, plan.cpSatPending === true, used).filter((st) => st.key !== 'off') : []
  const unit = parcel.box.kind === 'mailer' ? 'túi' : 'thùng'
  const funnel = cmp ? funnelRungs(cmp.rows, cmp.prefer) : null
  // Nối hai đơn vị đếm: cách xếp (bộ giải) → loại thùng (bảng so sánh), mỗi loại giữ cách xếp tốt nhất của nó.
  const arrangements = order?.search ? order.search.byParcels.reduce((t, b) => t + b.count, 0) : null
  const bridge: Rung[] =
    cmp && funnel && arrangements != null && tried.length > 0
      ? [
          {
            count: cmp.rows.length,
            from: arrangements,
            fromUnit: 'cách xếp',
            unit: `loại ${funnel.unit}`,
            title: `Mỗi loại ${funnel.unit} giữ cách xếp tốt nhất`,
            method: 'Gom',
            note: `Mỗi cách xếp dùng một loại ${funnel.unit}. Gom theo loại, mỗi loại giữ cách xếp tốt nhất của nó → ${String(cmp.rows.length)} phương án, các bước sau so chúng với nhau.`,
            dropped: [],
          },
        ]
      : []
  const steps = [...tried.map(toRung), ...bridge, ...(funnel?.rungs ?? [])]
  const items = orderItems(plan, order?.orderId)
  const algo = order?.strategy === 'exhaustive' ? 'Vét cạn (đơn ít món: thử hết mọi cách xếp)' : order?.search ? 'BRKGA — thuật toán di truyền (đơn nhiều món: thử có chọn lọc)' : null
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
      {funnel?.ladder.chosen ? <Result row={funnel.ladder.chosen} parcel={parcel} tied={funnel.ladder.tiedWithChosen} matches={funnel.ladder.chosenMatches} /> : null}
      {plan.orders.length > 1 && order?.platformOrderId ? <p className="text-xs text-ink-subtle">Kiện {parcel.parcelNo} thuộc đơn {order.platformOrderId}.</p> : null}

      <Phase title="Đầu vào">
        <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-lg bg-surface-alt px-3 py-2.5 text-xs">
          <dt className="text-ink-subtle">Hàng</dt>
          <dd className="text-ink">
            {items.length === 0 ? '—' : items.map((it) => (
              <span key={it.sku} className="block">
                <span className="font-mono">{it.sku}</span> × {it.qty} · {it.dims}
              </span>
            ))}
          </dd>
          {cmp ? (
            <>
              <dt className="text-ink-subtle">Danh mục</dt>
              <dd className="text-ink">{cmp.rows.length} loại {funnel?.unit ?? unit} đang bật</dd>
            </>
          ) : null}
          <dt className="text-ink-subtle">Mục tiêu</dt>
          <dd className="text-ink">
            {PREFER_LABEL[prefer]} — so lần lượt {TIERS[prefer].map((t) => t.label.toLowerCase()).join(' → ')}; bậc sau chỉ xét khi bậc trước hòa.
          </dd>
          {algo ? (
            <>
              <dt className="text-ink-subtle">Thuật toán</dt>
              <dd className="text-ink">{algo}; kiểm chứng bằng cận dưới + phép đo{order?.cpSat && order.cpSat !== 'skipped' ? ' + CP-SAT' : ''}.</dd>
            </>
          ) : null}
        </dl>
      </Phase>

      <Phase title="Từng bước loại dần">
        {steps.length > 0 ? (
          <RungList rungs={steps} />
        ) : (
          <Muted>Kế hoạch tính trước khi bộ giải lưu vết (hoặc đã xếp tay). Tính lại để xem từng bước.</Muted>
        )}
        {steps.length > 0 && !cmp ? <Muted>Kiện này chưa có bảng so sánh thùng (kế hoạch cũ). Tính lại kế hoạch để thấy lý do chọn.</Muted> : null}
      </Phase>

      {proof.length > 0 ? (
        <Phase title="Kiểm chứng — có phương án nào tốt hơn không?">
          {order && proofRan(order, prefer) ? <Verdict proof={order.proof ?? plan.proof ?? null} prefer={prefer} pending={plan.cpSatPending === true} /> : null}
          <RungList rungs={proof.map(toRung)} numbered={false} />
        </Phase>
      ) : null}

      <Phase title="Giải thích bằng lời">
        <ChoiceExplanationCard groupId={plan.orderGroupId} planKey={`${plan.id}:${String(plan.version)}`} parcelNo={parcel.parcelNo} />
      </Phase>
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

function Phase({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="text-xs font-semibold tracking-wide text-ink-muted">{title}</h4>
      {children}
    </section>
  )
}

const Muted = ({ children }: { children: ReactNode }) => <p className="text-xs text-ink-subtle">{children}</p>

const toRung = (st: TraceStep): Rung => ({
  count: st.count,
  from: st.from ?? null,
  unit: st.unit,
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

/** Kết luận (đầu tab): thùng được chọn và các con số quyết định. */
function Result({ row, parcel, tied, matches }: { row: BoxComparisonRow; parcel: PackingPlanParcel; tied: BoxComparisonRow[]; matches: boolean }) {
  const inner = parcel.box.innerMm
  const facts = [
    inner ? `lòng ${cm(inner.lengthMm)} × ${cm(inner.widthMm)} × ${cm(inner.heightMm)} cm` : null,
    row.fillRatio != null ? `lấp đầy ${String(Math.round(row.fillRatio * 100))}%` : null,
    row.billableWeightG != null ? `cân tính cước ${formatGAsKg(row.billableWeightG)}` : null,
    row.packagingCostVnd != null ? `thùng + vật tư ${formatCurrency(row.packagingCostVnd)}` : null,
  ].filter(Boolean)
  return (
    <section className="space-y-1.5">
      <h4 className="text-xs font-semibold tracking-wide text-ink-muted">Kết luận</h4>
      <div className="rounded-lg bg-primary-soft px-3 py-2.5 text-sm text-ink">
        Chọn {code(row)} <span className="text-ink-muted">{row.boxName}</span>
        <span className="mt-0.5 block text-xs text-ink-muted">{facts.join(' · ')}</span>
        {tied.length > 0 ? <span className="mt-0.5 block text-xs text-ink-muted">Hòa mọi bậc với {tied.map((r) => r.boxCode).join(', ')} — chọn theo thứ tự danh mục.</span> : null}
        {!matches ? <span className="mt-0.5 block text-xs text-warning">Đã đổi tay, không phải lựa chọn của bộ giải.</span> : null}
      </div>
    </section>
  )
}

/** Các bước lọc thùng: tồn kho → vừa hàng → từng bậc ưu tiên. */
function funnelRungs(rows: BoxComparisonRow[], prefer: SolvePreference): { rungs: Rung[]; unit: string; ladder: ReturnType<typeof ladder> } {
  const l = ladder(rows, prefer)
  const total = rows.length
  const outOfStock = l.unusable.filter((r) => r.available != null && r.available < Math.max(1, r.parcels ?? 1))
  const noFit = l.unusable.filter((r) => !outOfStock.includes(r))
  const isMailer = l.chosen?.kind === 'mailer'
  // Kế hoạch tính từ 17/12: bảng của kiện túi có cả thùng carton, so chung một thang bậc. Kế hoạch cũ chỉ có túi.
  const mixed = isMailer && rows.some((r) => r.kind !== 'mailer')
  const unit = mixed ? 'túi/thùng' : isMailer ? 'túi' : 'thùng'
  const kinds = `loại ${unit}`
  const inStock = total - outOfStock.length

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
      count: inStock,
      from: total,
      unit: kinds,
      title: 'Còn trong kho',
      method: 'Lọc tồn',
      note: `Bỏ loại không còn đủ ${unit} trống để dùng.${mixed ? ' Hàng mềm nên xét cả túi niêm phong lẫn thùng carton.' : ''}`,
      dropped: outOfStock,
      why: (r) => r.verdict,
    },
    {
      count: l.usable.length,
      from: inStock,
      unit: kinds,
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
      from: s.kept.length + s.dropped.length,
      unit: kinds,
      title: `Bậc ${String(i + 1)} · ${s.tier.label} ${s.tier.best === 'min' ? 'thấp nhất' : 'cao nhất'}`,
      method: 'So theo bậc',
      note: (
        <>
          Tốt nhất {s.tier.fmt(s.bestValue)} — giữ {s.kept.map((r) => r.boxCode).join(', ')}; loại các {unit} kém hơn.
        </>
      ),
      dropped: s.dropped,
      why: (r: BoxComparisonRow) => {
        const v = s.tier.get(r)
        return v == null ? 'không có số' : s.tier.fmt(v)
      },
    })),
  ]
  return { rungs, unit, ladder: l }
}

/** Danh sách bước đánh số: mỗi bước ghi rõ trước → còn lại, loại bao nhiêu; danh sách bị loại bấm mới mở. */
function RungList({ rungs, numbered = true }: { rungs: Rung[]; numbered?: boolean }) {
  const num = (v: number): string => v.toLocaleString('vi-VN')
  return (
    <ol className="space-y-0.5">
      {rungs.map((rung, i) => {
        const removed = rung.from != null && rung.count != null && !rung.fromUnit ? rung.from - rung.count : null
        return (
          <li key={i} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3">
            <div className="flex flex-col items-end pt-1.5">
              <span className="text-xl leading-none font-semibold tabular-nums text-ink">{rung.count == null ? '—' : num(rung.count)}</span>
              {rung.unit ? <span className="mt-0.5 text-right text-[0.65rem] leading-tight text-ink-subtle">{rung.unit}</span> : null}
            </div>
            <div className="min-w-0 border-b border-line pb-2.5">
              <div className="flex items-baseline gap-2 pt-1.5">
                <span className="text-sm font-semibold text-ink">
                  {numbered ? `Bước ${String(i + 1)} · ` : ''}
                  {rung.title}
                </span>
                <span className="ml-auto shrink-0 whitespace-nowrap rounded-md bg-surface-alt px-1.5 py-px text-xs text-ink-muted">{rung.method}</span>
              </div>
              {rung.count == null ? null : (
                <p className="mt-0.5 text-xs font-medium text-ink tabular-nums">
                  {rung.from != null ? `${num(rung.from)}${rung.fromUnit ? ` ${rung.fromUnit}` : ''} → ${rung.fromUnit ? '' : 'còn '}` : ''}
                  {num(rung.count)} {rung.unit ?? ''}
                  {removed != null ? <span className={removed > 0 ? 'text-danger' : 'text-ink-subtle'}> · {removed > 0 ? `loại ${num(removed)}` : 'không loại'}</span> : null}
                </p>
              )}
              <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{rung.note}</p>
              {rung.dropped.length > 0 ? (
                <details className="group mt-1">
                  <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-primary [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
                    Xem {rung.dropped.length} loại bị loại
                  </summary>
                  <ul className="mt-1.5 space-y-0.5 border-l-2 border-danger/30 pl-2.5 text-xs text-ink-muted">
                    {rung.dropped.map((r) => (
                      <li key={r.boxCode}>
                        {code(r)} {r.boxName} — {rung.why?.(r)}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          </li>
        )
      })}
    </ol>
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
