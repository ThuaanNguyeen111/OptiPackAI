import { useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { BoxComparisonRow, PackingPlan, PackingPlanParcel, SolvePreference } from '../../types/packing-plan'
import { ArrangementAlternativesCard } from './ArrangementAlternativesCard'
import { ChoiceExplanationCard } from './ChoiceExplanationCard'
import { SearchEffort } from './SearchEffort'
import { TechnicalDetails } from './TechnicalDetails'
import { formatCompactCount, PREFER_LABEL, searchSteps, type TraceStep } from './solver-trace'
import { formatCm, formatGAsKg, mmToCm } from '../../utils/units'
import { Button } from '../ui/Button'

/**
 * AOFP-575/597/619 — "Vì sao chọn thùng này", một luồng mở sẵn theo kiện đang chọn: kết luận (thùng nào, số liệu)
 * → đầu vào (hàng, danh mục, mục tiêu, thuật toán) → từng bước loại dần, đơn vị đếm nối liền: cách xếp → mỗi loại
 * thùng giữ cách tốt nhất → loại thùng qua kho / vừa hàng / từng bậc → kiểm chứng (nhãn chứng minh, cận dưới →
 * phép đo → CP-SAT) → lời AI.
 */

type Tier = { label: string; get: (r: BoxComparisonRow) => number | null; best: 'min' | 'max'; fmt: ((n: number) => string) | null }

const T = {
  parcels: { label: 'Số kiện', get: (r) => r.parcels ?? null, best: 'min', fmt: (n) => `${String(n)} kiện` },
  billable: { label: 'Cân tính cước', get: (r) => r.billableWeightG, best: 'min', fmt: (n) => formatGAsKg(n) },
  packaging: { label: 'Chi phí bao bì', get: (r) => r.packagingCostVnd, best: 'min', fmt: null },
  fill: { label: 'Độ lấp đầy', get: (r) => r.fillRatio, best: 'max', fmt: (n) => `${String(Math.round(n * 100))}%` },
  folds: { label: 'Số món gập', get: (r) => r.folds, best: 'min', fmt: (n) => `${String(n)} món` },
} satisfies Record<string, Tier>

/** Thứ tự bậc khớp RANK_ORDER của BoxComparisonTable (`fewest_parcels`/`fullest` đã bỏ chi phí bao bì). */
const TIERS: Record<SolvePreference, Tier[]> = {
  fewest_parcels: [T.parcels, T.billable, T.folds],
  cheapest: [T.billable, T.packaging, T.parcels, T.folds],
  lowest_total_vnd: [T.parcels, T.billable, T.packaging, T.folds],
  fullest: [T.parcels, T.fill, T.billable, T.folds],
}

type TieNote = { label: string; value: string | null }
type Step = { tier: Tier; bestValue: number; kept: BoxComparisonRow[]; dropped: BoxComparisonRow[]; tiesBefore: TieNote[] }

function parseTieReason(row: BoxComparisonRow): { kind: 'secondary'; reason: string } | { kind: 'true_tie' } | { kind: 'missing' } {
  const raw = row.rankReason?.trim()
  if (!raw) return { kind: 'missing' }
  const cleaned = raw.replace(/ [\d.]+\s*đ so với [\d.]+\s*đ/g, '').trim()
  if (/ngang mọi tiêu chí,\s*xếp theo mã/i.test(cleaned)) return { kind: 'true_tie' }
  const stripped = cleaned.replace(/^Xếp sau\s+[^:]+:\s*/i, '').replace(/\.$/, '').trim()
  if (!stripped) return { kind: 'missing' }
  const swapped = /^(.+?)\s+([\d.,]+%?|[\d.,]+\s*(?:kg|g|kiện|món))\s+so\s+với\s+([\d.,]+%?|[\d.,]+\s*(?:kg|g|kiện|món))$/i.exec(stripped)
  if (swapped) return { kind: 'secondary', reason: `${swapped[1]} ${swapped[3]} so với ${swapped[2]}` }
  return { kind: 'secondary', reason: stripped }
}

/** Loại dần theo bậc; bậc nào mọi thùng hòa nhau thì bỏ qua. Xuất ra để test. */
// eslint-disable-next-line react-refresh/only-export-components
export function ladder(rows: BoxComparisonRow[], prefer: SolvePreference) {
  const usable = rows.filter((r) => r.eligible)
  const unusable = rows.filter((r) => !r.eligible)
  const steps: Step[] = []
  let pendingTies: TieNote[] = []
  let pool = usable
  for (const tier of TIERS[prefer]) {
    if (pool.length <= 1) break
    const values = pool.map(tier.get).filter((v): v is number => v != null)
    if (values.length === 0) continue
    const bestValue = tier.best === 'min' ? Math.min(...values) : Math.max(...values)
    const kept = pool.filter((r) => tier.get(r) === bestValue)
    const dropped = pool.filter((r) => tier.get(r) !== bestValue)
    if (dropped.length === 0) {
      pendingTies.push({ label: tier.label, value: tier.fmt ? tier.fmt(bestValue) : null })
      continue
    }
    steps.push({ tier, bestValue, kept, dropped, tiesBefore: pendingTies })
    pendingTies = []
    pool = kept
  }
  const chosen = rows.find((r) => r.isChosen) ?? null
  const otherInPool = pool.length > 1 ? pool.filter((r) => !r.isChosen) : []
  const secondaryReasons: { boxCode: string; reason: string }[] = []
  const tiedWithChosen: BoxComparisonRow[] = []
  const missingTieReason: BoxComparisonRow[] = []
  for (const r of otherInPool) {
    const info = parseTieReason(r)
    if (info.kind === 'secondary') secondaryReasons.push({ boxCode: r.boxCode, reason: info.reason })
    else if (info.kind === 'true_tie') tiedWithChosen.push(r)
    else missingTieReason.push(r)
  }
  const chosenMatches = chosen != null && pool.some((r) => r.isChosen)
  return { usable, unusable, steps, chosen, tiedWithChosen, secondaryReasons, missingTieReason, remainingTies: pendingTies, chosenMatches }
}

type Rung = {
  /** Còn lại sau bước; null = bước không đếm. */
  count: number | null
  /** Trước bước; null = bước đầu / không lọc. */
  from?: number | null
  unit?: string
  /** Đơn vị trước bước khi bước đổi cách đếm (gom, không loại): "30 cách xếp → 15 loại thùng". */
  fromUnit?: string
  /** true = bước lấy mẫu thử (không phải loại bỏ). */
  sampled?: boolean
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
  const parcelOrderIds = parcel.orderIds && parcel.orderIds.length > 0 ? parcel.orderIds : orderId ? [orderId] : []
  const parcelOrderCodes = parcelOrderIds
    .map((id) => plan.orders.find((o) => o.orderId === id)?.platformOrderId ?? null)
    .filter((c): c is string => Boolean(c))
  const isShared = parcelOrderIds.length > 1
  const orderParcels = order
    ? plan.parcels.filter((p) => p.orderId === order.orderId || (order.orderId != null && p.orderIds?.includes(order.orderId)))
    : plan.parcels
  const used = orderParcels.length
  const isSplit = !isShared && used > 1
  const parcelIndexInOrder = Math.max(1, orderParcels.findIndex((p) => p.parcelNo === parcel.parcelNo) + 1)
  const isManual = plan.source === 'manual'
  const canRecompute = ['ready', 'failed', 'rejected'].includes(plan.status)
  const tried = order && !isManual ? searchSteps(order) : []
  // Chế độ không chứng minh: dòng kết luận đã nói, phần kiểm chứng không lặp lại.
  const unit = parcel.box.kind === 'mailer' ? 'túi' : 'thùng'
  const funnel = cmp && !isManual ? funnelRungs(cmp.rows, cmp.prefer) : null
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
            note: `${formatCompactCount(arrangements)} cách xếp ở trên đều thuộc một trong ${String(cmp.rows.length)} loại ${funnel.unit}. Gom theo từng loại và chỉ giữ 1 cách xếp tốt nhất làm đại diện cho mỗi loại → còn ${String(cmp.rows.length)} phương án để so công bằng ở các bước sau.`,
            dropped: [],
          },
        ]
      : []
  const steps = [...tried.map(toRung), ...bridge, ...(funnel?.rungs ?? [])]
  const items = orderItems(plan, order?.orderId)
  const algo =
    order?.strategy === 'exhaustive'
      ? { name: 'Vét cạn', note: 'đơn ít món — thử hết mọi cách xếp' }
      : order?.search
        ? { name: 'BRKGA', note: 'thuật toán di truyền — đơn nhiều món, thử có chọn lọc' }
        : null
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
      {funnel?.ladder.chosen ? (
        <Result
          row={funnel.ladder.chosen}
          parcel={parcel}
          tied={funnel.ladder.tiedWithChosen}
          secondaryReasons={funnel.ladder.secondaryReasons}
          missingTieReason={funnel.ladder.missingTieReason}
          matches={funnel.ladder.chosenMatches}
        />
      ) : null}
      {isShared ? (
        <p className="text-xs text-ink-subtle">
          Kiện chung {parcelOrderIds.length} đơn{parcelOrderCodes.length > 0 ? `: ${parcelOrderCodes.join(', ')}` : ''}.
        </p>
      ) : isSplit ? (
        <p className="text-xs text-ink-subtle">
          Kiện {parcelIndexInOrder}/{used} của đơn{order?.platformOrderId ? ` ${order.platformOrderId}` : ''} — bảng so sánh chỉ xét phần hàng của kiện này.
        </p>
      ) : plan.orders.length > 1 && order?.platformOrderId ? (
        <p className="text-xs text-ink-subtle">Kiện {parcel.parcelNo} thuộc đơn {order.platformOrderId}.</p>
      ) : null}

      {isManual ? (
        <p className="rounded-lg bg-surface-alt px-3 py-2.5 text-sm text-ink">
          Kế hoạch đóng tay — không có bảng so sánh tự động của bộ giải.
        </p>
      ) : (
        <>
          <Phase title="Đầu vào">
            <InputSummary items={items} catalog={cmp ? `${String(cmp.rows.length)} loại ${funnel?.unit ?? unit}` : null} algo={algo} prefer={prefer} />
          </Phase>

        </>
      )}

      <ArrangementAlternativesCard
        groupId={plan.orderGroupId}
        planKey={`${plan.id}:${String(plan.version)}`}
        parcelNo={parcel.parcelNo}
        effort={isManual ? undefined : <SearchEffort search={order?.search} strategy={order?.strategy} />}
      />

      {isManual ? null : (
        <Phase title="Chi tiết kỹ thuật" collapsible defaultOpen={false}>
          <TechnicalDetails
            proof={order?.proof}
            cpSat={order?.cpSat}
            cpSatChecks={order?.cpSatChecks}
            cpSatChecked={order?.cpSatChecked}
            brkga={order?.strategy === 'brkga'}
          >
            <h5 className="text-xs font-semibold text-ink-muted">Từng bước loại dần</h5>
            {steps.length > 0 ? (
              <RungList rungs={steps} />
            ) : (
              <Muted>
                Kế hoạch tính trước khi bộ giải lưu vết (hoặc đã xếp tay).{canRecompute ? ' Tính lại để xem từng bước.' : ''}
              </Muted>
            )}
            {steps.length > 0 && !cmp ? (
              <Muted>
                Kiện này chưa có bảng so sánh thùng (kế hoạch cũ).{canRecompute ? ' Tính lại kế hoạch để thấy lý do chọn.' : ''}
              </Muted>
            ) : null}
          </TechnicalDetails>
        </Phase>
      )}

      <Phase title="Giải thích bằng lời" collapsible defaultOpen={false}>
        <ChoiceExplanationCard groupId={plan.orderGroupId} planKey={`${plan.id}:${String(plan.version)}`} parcelNo={parcel.parcelNo} />
      </Phase>
    </div>
  )
}

function Phase({ title, collapsible = false, defaultOpen = true, children }: { title: string; collapsible?: boolean; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  if (!collapsible) {
    return (
      <section className="space-y-1.5">
        <h4 className="text-xs font-semibold tracking-wide text-ink-muted">{title}</h4>
        {children}
      </section>
    )
  }
  return (
    <section className="space-y-1.5">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-auto w-full items-center justify-start gap-1.5 px-0 py-0.5 text-left text-xs font-semibold tracking-wide text-ink-muted hover:bg-transparent hover:text-ink"
      >
        <ChevronRight className={`size-3.5 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
        <span>{title}</span>
        <span className="ml-auto font-normal text-primary">{open ? 'Ẩn' : 'Hiện'}</span>
      </Button>
      {open ? children : null}
    </section>
  )
}

const Muted = ({ children }: { children: ReactNode }) => <p className="text-xs text-ink-subtle">{children}</p>

const toRung = (st: TraceStep): Rung => ({
  count: st.count,
  from: st.from ?? null,
  unit: st.unit,
  sampled: st.sampled,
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

/** Đầu vào của bộ giải: hàng trong kiện, danh mục thùng, thuật toán, mục tiêu theo bậc. */
export function InputSummary({
  items,
  catalog,
  algo,
  prefer,
}: {
  items: { sku: string; qty: number; dims: string }[]
  catalog: string | null
  algo: { name: string; note: string } | null
  prefer: SolvePreference
}) {
  return (
    <div className="space-y-3 rounded-lg bg-surface-alt px-4 py-3 text-ink">
      <div>
        <p className="text-xs text-ink-muted">Hàng trong kiện</p>
        {items.length === 0 ? (
          <p className="text-sm">—</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {items.map((it) => (
              <li key={it.sku} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-mono font-semibold">{it.sku}</span>
                <span className="tabular-nums text-ink-muted">× {it.qty}</span>
                <span className="tabular-nums text-ink-muted">· {it.dims}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 border-t border-line pt-2.5">
        {catalog ? (
          <div>
            <dt className="text-xs text-ink-muted">Danh mục</dt>
            <dd className="text-sm font-semibold">
              {catalog} <span className="font-normal text-ink-muted">đang bật</span>
            </dd>
          </div>
        ) : null}
        {algo ? (
          <div className="min-w-0">
            <dt className="text-xs text-ink-muted">Thuật toán</dt>
            <dd className="text-sm font-semibold">
              {algo.name} <span className="font-normal text-ink-muted">· {algo.note}</span>
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="border-t border-line pt-2.5">
        <p className="text-xs text-ink-muted">
          Mục tiêu · <span className="font-semibold text-ink">{PREFER_LABEL[prefer]}</span>
        </p>
        <ol className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
          {TIERS[prefer].map((t, n) => (
            <li key={t.label} className="flex items-center gap-1.5">
              {n > 0 ? <span className="text-ink-subtle" aria-hidden>→</span> : null}
              <span className="rounded-full bg-surface px-2 py-0.5">
                <span className="mr-1 text-xs font-semibold tabular-nums text-ink-subtle">{n + 1}</span>
                {t.label}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-1.5 text-xs text-ink-muted">So từ bậc 1; bậc sau chỉ xét khi bậc trước hòa.</p>
      </div>
    </div>
  )
}

/** Tên thùng bỏ phần kích thước "300×200×150 mm lọt lòng" — kích thước đã có ở ô Lòng thùng. */
function shortBoxName(name: string): string {
  return name
    .split('·')
    .map((part) => part.trim())
    .filter((part) => part && !/\d+\s*[×x]\s*\d+\s*[×x]\s*\d+/.test(part))
    .join(' · ')
}

/** Kết luận (đầu tab): thùng được chọn và các con số quyết định. */
function Result({
  row,
  parcel,
  tied,
  secondaryReasons,
  missingTieReason,
  matches,
}: {
  row: BoxComparisonRow
  parcel: PackingPlanParcel
  tied: BoxComparisonRow[]
  secondaryReasons: { boxCode: string; reason: string }[]
  missingTieReason: BoxComparisonRow[]
  matches: boolean
}) {
  const inner = parcel.box.innerMm
  const cutFrom = parcel.box.cutFromInnerHeightMm
  const stats: { label: string; value: string }[] = [
    inner ? { label: 'Lòng thùng', value: `${cm(inner.lengthMm)} × ${cm(inner.widthMm)} × ${cm(inner.heightMm)} cm` } : null,
    inner && cutFrom != null ? { label: 'Cắt hạ', value: `${cm(cutFrom)} → ${cm(inner.heightMm)} cm` } : null,
    row.fillRatio != null ? { label: 'Lấp đầy', value: `${String(Math.round(row.fillRatio * 100))}%` } : null,
    row.billableWeightG != null ? { label: 'Cân tính cước', value: formatGAsKg(row.billableWeightG) } : null,
  ].filter((x): x is { label: string; value: string } => x != null)
  const notes: { text: string; warn?: boolean }[] = [
    ...secondaryReasons.map((s) => ({ text: `Các bậc chính hòa với ${s.boxCode}; xếp trên nhờ ${s.reason}.` })),
    ...(tied.length > 0 ? [{ text: `Hòa mọi bậc với ${tied.map((r) => r.boxCode).join(', ')} — chọn theo thứ tự danh mục.` }] : []),
    ...(missingTieReason.length > 0 ? [{ text: `Chưa lưu lý do phân định phụ với ${missingTieReason.map((r) => r.boxCode).join(', ')}.` }] : []),
    ...(!matches ? [{ text: 'Đã đổi tay, không phải lựa chọn của bộ giải.', warn: true }] : []),
  ]
  return (
    <section className="space-y-1.5">
      <h4 className="text-xs font-semibold tracking-wide text-ink-muted">Kết luận</h4>
      <div className="rounded-lg bg-primary-soft px-4 py-3 text-ink">
        <p className="text-xs text-ink-muted">Chọn thùng</p>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-mono text-lg font-semibold">{row.boxCode}</span>
          <span className="text-sm text-ink-muted">{shortBoxName(row.boxName)}</span>
        </p>
        {stats.length > 0 && (
          <dl className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-2.5">
            {stats.map((st) => (
              <div key={st.label}>
                <dt className="text-xs text-ink-muted">{st.label}</dt>
                <dd className="text-sm font-semibold whitespace-nowrap tabular-nums">{st.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {notes.length > 0 && (
          <ul className="mt-2.5 space-y-0.5 border-t border-line pt-2 text-xs">
            {notes.map((n) => (
              <li key={n.text} className={n.warn ? 'text-warning' : 'text-ink-muted'}>
                {n.text}
              </li>
            ))}
          </ul>
        )}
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
      note:
        outOfStock.length > 0
          ? `Kiểm xem kho còn đủ ${unit} trống không (loại nào hết sẽ bị bỏ). Từ ${String(total)} loại, bỏ ${String(outOfStock.length)} loại hết tồn → còn ${String(total)} − ${String(outOfStock.length)} = ${String(inStock)} loại.${mixed ? ' Hàng mềm nên xét cả túi niêm phong lẫn thùng carton.' : ''}`
          : `Kiểm xem kho còn đủ ${unit} trống không (loại nào hết sẽ bị bỏ). Cả ${String(total)} loại đều còn đủ tồn nên giữ nguyên cả ${String(total)} loại.${mixed ? ' Hàng mềm nên xét cả túi niêm phong lẫn thùng carton.' : ''}`,
      dropped: outOfStock,
      why: (r) => r.verdict,
    },
    {
      count: l.usable.length,
      from: inStock,
      unit: kinds,
      title: 'Vừa hàng và chịu được tải',
      method: 'Điều kiện cần',
      note: (
        <>
          {mixed
            ? 'Kiểm điều kiện tối thiểu: túi phải chứa vừa chồng hàng gập và không quá tải; thùng phải lọt lòng hàng (tính cả xoay/gập) và không quá tải. '
            : isMailer
              ? 'Kiểm điều kiện tối thiểu: gập hàng thành một chồng, chồng phải lọt túi (không quá rộng, quá dày) và không quá tải túi. '
              : 'Kiểm điều kiện tối thiểu: hàng phải lọt lòng thùng (tính cả xoay/gập) và tổng cân không vượt tải tối đa của thùng. '}
          {noFit.length > 0
            ? `Từ ${String(inStock)} loại còn tồn, bỏ ${String(noFit.length)} loại không đạt → còn ${String(inStock)} − ${String(noFit.length)} = ${String(l.usable.length)} loại dùng được.`
            : `Cả ${String(inStock)} loại đều đạt nên giữ nguyên cả ${String(inStock)} loại.`}
        </>
      ),
      dropped: noFit,
      why: (r) => r.verdict,
    },
    ...l.steps.map((s, i) => {
      const before = s.kept.length + s.dropped.length
      const tiePrefix =
        s.tiesBefore.length > 0
          ? `Cả ${String(before)} loại còn lại đều hòa ở ${s.tiesBefore.map((t) => (t.value ? `${t.label} ${t.value}` : t.label)).join(', ')} → xét tiếp `
          : 'So '
      return {
        count: s.kept.length,
        from: before,
        unit: kinds,
        title: `Bậc ${String(i + 1)} · ${s.tier.label} ${s.tier.best === 'min' ? 'thấp nhất' : 'cao nhất'}`,
        method: 'So theo bậc',
        note: (
          <>
            {tiePrefix}
            {s.tier.label}
            {s.tier.fmt ? ` (tốt nhất ${s.tier.fmt(s.bestValue)})` : ''}: bỏ {String(s.dropped.length)} loại kém hơn → còn {String(before)} − {String(s.dropped.length)} = {String(s.kept.length)} loại ({s.kept.map((r) => r.boxCode).join(', ')}).
            {s.kept.length === 1 ? ` Chỉ còn đúng 1 loại nên chốt ${s.kept[0]?.boxCode ?? ''}.` : ''}
          </>
        ),
        dropped: s.dropped,
        why: (r: BoxComparisonRow) => {
          const keptNames = s.kept.slice(0, 2).map((x) => x.boxCode).join(', ')
          if (!s.tier.fmt) return `${s.tier.label} cao hơn${keptNames ? ` ${keptNames}` : ''}`
          const v = s.tier.get(r)
          if (v == null) return `không có số ${s.tier.label.toLowerCase()}`
          const bestText = s.tier.fmt(s.bestValue)
          const valText = s.tier.fmt(v)
          if (s.tier === T.parcels) {
            return `cần ${valText} (nhiều hơn mức tốt nhất ${bestText})`
          }
          if (s.tier === T.billable) {
            return `cân tính cước ${valText} (cao hơn mức tốt nhất ${bestText})`
          }
          if (s.tier === T.fill) {
            return `độ lấp đầy ${valText} (thấp hơn mức tốt nhất ${bestText})`
          }
          return `${s.tier.label.toLowerCase()} ${valText} (kém hơn mức tốt nhất ${bestText})`
        },
      }
    }),
    ...(l.chosen && l.chosenMatches && (l.secondaryReasons.length > 0 || l.tiedWithChosen.length > 0 || l.missingTieReason.length > 0)
      ? (() => {
          const remaining = l.secondaryReasons.length + l.tiedWithChosen.length + l.missingTieReason.length + 1
          const otherCodes = new Set([
            ...l.secondaryReasons.map((s) => s.boxCode),
            ...l.tiedWithChosen.map((r) => r.boxCode),
            ...l.missingTieReason.map((r) => r.boxCode),
          ])
          const dropped = l.usable.filter((r) => otherCodes.has(r.boxCode))
          const reasonMap = new Map(l.secondaryReasons.map((s) => [s.boxCode, s.reason]))
          const tiePrefix =
            l.remainingTies.length > 0
              ? `Cả ${String(remaining)} loại còn lại đều hòa ở ${l.remainingTies.map((t) => (t.value ? `${t.label} ${t.value}` : t.label)).join(', ')} → `
              : ''
          const detail =
            l.secondaryReasons.length > 0
              ? `phân định theo tiêu chí phụ: giữ ${l.chosen.boxCode}, loại ${dropped.length} loại (${l.secondaryReasons.map((s) => `${s.boxCode} thua ở ${s.reason}`).join('; ')}).`
              : l.tiedWithChosen.length > 0
                ? `hòa mọi tiêu chí nên chọn theo thứ tự danh mục: giữ ${l.chosen.boxCode}.`
                : `kế hoạch cũ chưa lưu lý do phân định phụ nên giữ ${l.chosen.boxCode}.`
          return [
            {
              count: 1,
              from: remaining,
              unit: kinds,
              title: l.secondaryReasons.length > 0 ? 'Phân định tiêu chí phụ' : 'Chốt giữa các loại hòa',
              method: l.secondaryReasons.length > 0 ? 'Tiêu chí phụ' : 'Thứ tự',
              note: (
                <>
                  {tiePrefix}
                  {detail}
                </>
              ),
              dropped,
              why: (r: BoxComparisonRow) => reasonMap.get(r.boxCode) ?? 'hòa mọi tiêu chí',
            },
          ]
        })()
      : []),
  ]
  return { rungs, unit, ladder: l }
}

/** Danh sách bước đánh số: mỗi bước ghi rõ trước → còn lại, loại bao nhiêu; danh sách bị loại bấm mới mở. */
function RungList({ rungs, numbered = true }: { rungs: Rung[]; numbered?: boolean }) {
  const num = formatCompactCount
  return (
    <ol className="space-y-0.5">
      {rungs.map((rung, i) => {
        const removed = rung.from != null && rung.count != null && !rung.fromUnit && !rung.sampled ? rung.from - rung.count : null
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
                  {rung.from != null ? `${num(rung.from)}${rung.fromUnit ? ` ${rung.fromUnit}` : ''} → ${rung.fromUnit ? '' : rung.sampled ? 'thử ' : 'còn '}` : ''}
                  {num(rung.count)} {rung.unit ?? ''}
                  {rung.sampled ? <span className="text-ink-subtle"> · chọn thử</span> : null}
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
