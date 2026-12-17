import type { ReactNode } from 'react'
import { Check, ChevronDown, Minus } from 'lucide-react'
import type { BoxComparisonRow, PackingPlan, PackingPlanParcel, SolvePreference } from '../../types/packing-plan'
import { formatCurrency } from '../../utils/format'
import { formatGAsKg } from '../../utils/units'
import { Button } from '../ui/Button'

/**
 * AOFP-575 — "Vì sao chọn thùng này": từ cả danh mục lọc dần còn đúng một thùng, theo đúng thứ tự bậc của bộ giải.
 * Số liệu từ bảng so sánh thùng của kiện (parcels[].boxComparison) — kế hoạch cũ vẫn có, không cần tính lại.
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
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Vì sao chọn {parcel.box.kind === 'mailer' ? 'túi' : 'thùng'} này</h3>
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
      <ParcelFloor plan={plan} />
      {cmp ? <Funnel rows={cmp.rows} prefer={cmp.prefer} /> : <p className="text-xs text-ink-subtle">Kiện này chưa có bảng so sánh thùng (kế hoạch cũ). Tính lại kế hoạch để thấy lý do chọn.</p>}
    </div>
  )
}

/** Bậc 0, cấp nhóm: số kiện so với cận dưới. */
function ParcelFloor({ plan }: { plan: PackingPlan }) {
  const bounds = plan.orders.map((o) => o.lowerBoundParcels)
  if (!bounds.every((n): n is number => typeof n === 'number')) return null
  const lb = bounds.reduce((s, n) => s + n, 0)
  const used = plan.totals.parcels
  const ok = used <= lb
  return (
    <p className="flex items-start gap-2 text-sm text-ink">
      <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full ${ok ? 'bg-success text-on-primary' : 'bg-warning-soft text-warning'}`}>
        {ok ? <Check className="size-3" strokeWidth={3} /> : <Minus className="size-3" strokeWidth={3} />}
      </span>
      <span>
        Hàng của nhóm cần <b>ít nhất {lb} kiện</b> (tính từ thể tích, cân, kích thước món) — kế hoạch dùng <b>{used} kiện</b>
        {ok ? ', không thể ít hơn.' : `, nhiều hơn mức tối thiểu ${String(used - lb)} kiện.`}
      </span>
    </p>
  )
}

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
    <ol className="space-y-0.5">
      {rungs.map((rung, i) => (
        <li key={i} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3">
          {/* Cột số: còn lại bao nhiêu + vạch theo tỉ lệ, đọc dọc thấy phễu thu hẹp. */}
          <div className="flex flex-col items-end pt-1.5">
            <span className="text-xl leading-none font-semibold tabular-nums text-ink">{rung.count ?? '—'}</span>
            <span className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface-alt" aria-hidden>
              <span className="block h-full rounded-full bg-primary/60" style={{ width: rung.count == null ? 0 : `${String(Math.max(4, (rung.count / Math.max(1, total)) * 100))}%` }} />
            </span>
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

      <li className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-x-3 rounded-lg bg-primary-soft py-2.5 pr-3">
        <span className="text-right text-xl font-semibold tabular-nums text-primary">1</span>
        <span className="text-sm text-ink">
          {isMailer ? 'Túi' : 'Thùng'} được chọn: {l.chosen ? code(l.chosen) : '—'} {l.chosen?.boxName}
          {l.tiedWithChosen.length > 0 ? <span className="text-ink-muted"> — hòa mọi bậc với {l.tiedWithChosen.map((r) => r.boxCode).join(', ')}, chọn theo thứ tự danh mục</span> : null}
          {l.chosen && !l.chosenMatches ? <span className="text-warning"> — đã đổi tay, không phải lựa chọn của bộ giải</span> : null}
        </span>
      </li>
    </ol>
  )
}

function RungHead({ rung }: { rung: Rung }) {
  return (
    <>
      <span className="text-sm font-semibold text-ink">{rung.title}</span>
      <span className="rounded-md bg-surface-alt px-1.5 py-px text-xs text-ink-muted">{rung.method}</span>
    </>
  )
}
