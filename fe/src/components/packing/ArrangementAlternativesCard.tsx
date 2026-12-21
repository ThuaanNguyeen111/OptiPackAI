import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Box, CircleCheck, CircleMinus, CircleX, ShieldCheck, TriangleAlert } from 'lucide-react'
import { getArrangementAlternatives } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { packStepsForParcel } from '../../utils/packing-layout'
import { packOptionsFor } from '../../utils/packing-materials'
import type { ArrangementAlternative, ArrangementAlternatives, ArrangementVerdict, PackingPlan } from '../../types/packing-plan'
import { Button } from '../ui/Button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/Dialog'
import { PROOF_VERDICT } from './solver-trace'

const Packing3DBoxViewer = lazy(() =>
  import('./Packing3DBoxViewer').then((module) => ({ default: module.Packing3DBoxViewer })),
)

const VERDICT: Record<ArrangementVerdict, { label: string; Icon: typeof CircleX; tone: string }> = {
  chosen: { label: 'Tối ưu', Icon: ShieldCheck, tone: 'text-success' },
  invalid: { label: 'Sai luật', Icon: CircleX, tone: 'text-danger' },
  worse: { label: 'Kém hơn', Icon: CircleMinus, tone: 'text-warning' },
  tie: { label: 'Ngang bằng', Icon: CircleCheck, tone: 'text-success' },
  better: { label: 'Tốt hơn — cần tính lại', Icon: TriangleAlert, tone: 'text-danger' },
}

/** Bỏ chữ "Sai luật:" / "Đúng luật nhưng kém hơn:" ở đầu — nhãn kết luận đã ghi. */
function detail(reason: string): string {
  return reason.replace(/^(Sai luật|Đúng luật nhưng kém hơn|Tốt hơn cách đang chọn):\s*/, '')
}

type StepPlacement = ArrangementAlternative['placements'][number]

/** Món ở bước nào trong thùng: sát đáy hay đè lên bước nào, nằm bên nào theo chiều dài thùng. */
function whereOf(p: StepPlacement, all: StepPlacement[], innerLengthMm: number | undefined): string {
  const under = all.filter(
    (q) =>
      q.step < p.step &&
      Math.abs(q.z + q.dz - p.z) <= 1 &&
      q.x < p.x + p.dx && p.x < q.x + q.dx &&
      q.y < p.y + p.dy && p.y < q.y + q.dy,
  )
  const rest = p.z <= 1 ? 'sát đáy thùng' : under.length > 0 ? `đè lên ${under.map((q) => `B${String(q.step)}`).join(', ')}` : 'không có gì đỡ bên dưới'
  if (!innerLengthMm) return rest
  const center = (p.x + p.dx / 2) / innerLengthMm
  const side = center < 1 / 3 ? 'bên trái' : center > 2 / 3 ? 'bên phải' : 'ở giữa'
  return `${rest}, ${side}`
}

/** Danh sách dài thì chỉ giữ đầu, quanh bước sai và cuối; phần giữa thu thành một dòng bấm mở. */
const COLLAPSE_OVER = 6

function visibleSteps(total: number, failed: number | null): Set<number> {
  const keep = new Set([1, 2, total])
  if (failed != null) [failed - 1, failed, failed + 1].forEach((n) => n >= 1 && n <= total && keep.add(n))
  return keep
}

/** Tầng = các món cùng độ cao đáy (làm tròn mm); món cùng tầng không chồng nhau nên đánh số rõ được. */
function layersOf(placements: StepPlacement[]): number[] {
  return [...new Set(placements.map((p) => Math.round(p.z)))].sort((a, b) => a - b)
}

/** Sơ đồ nhìn từ trên xuống theo từng tầng: tầng đang xem đánh số, tầng dưới mờ làm nền; món sai tô đỏ. */
function TopView({ row }: { row: ArrangementAlternative }) {
  const inner = row.box?.innerMm
  const layers = useMemo(() => layersOf(row.placements), [row.placements])
  const failedZ = row.failedStep != null ? row.placements[row.failedStep - 1]?.z : undefined
  const [picked, setPicked] = useState<number | null>(null)
  if (!inner) return null
  const current = picked ?? (failedZ != null ? layers.indexOf(Math.round(failedZ)) : 0)
  const z = layers[current] ?? 0
  const bad = new Set(row.failedItemKeys)
  // Khung vẽ ôm cả món lòi ra ngoài lòng thùng (cách xếp sai) để thấy chỗ vượt.
  const minX = Math.min(0, ...row.placements.map((p) => p.x))
  const minY = Math.min(0, ...row.placements.map((p) => p.y))
  const maxX = Math.max(inner.lengthMm, ...row.placements.map((p) => p.x + p.dx))
  const maxY = Math.max(inner.widthMm, ...row.placements.map((p) => p.y + p.dy))
  const pad = Math.max(maxX - minX, maxY - minY) * 0.03
  const base = Math.min(inner.lengthMm, inner.widthMm) * 0.12
  const below = row.placements.filter((p) => Math.round(p.z) < z)
  const here = row.placements.filter((p) => Math.round(p.z) === z)
  return (
    <figure className="w-40 shrink-0 space-y-1.5">
      <svg
        viewBox={`${String(minX - pad)} ${String(minY - pad)} ${String(maxX - minX + pad * 2)} ${String(maxY - minY + pad * 2)}`}
        className="block w-full"
        role="img"
        aria-label={`Nhìn từ trên xuống lòng thùng ${row.box?.code ?? ''}, tầng ${String(current + 1)}/${String(layers.length)}`}
      >
        <rect width={inner.lengthMm} height={inner.widthMm} rx={6} className="fill-surface-sunken stroke-line-strong" strokeWidth={3} />
        {below.map((p) => (
          <rect key={p.itemKey} x={p.x} y={p.y} width={p.dx} height={p.dy} rx={3} className="fill-surface-alt stroke-line" strokeWidth={1.5} />
        ))}
        {here.map((p) => {
          const hit = bad.has(p.itemKey)
          const size = Math.min(base, p.dx * 0.45, p.dy * 0.6)
          return (
            <g key={p.itemKey}>
              <title>{`B${String(p.step)} ${p.sku}`}</title>
              <rect
                x={p.x}
                y={p.y}
                width={p.dx}
                height={p.dy}
                rx={3}
                className={hit ? 'fill-danger-soft stroke-danger' : 'fill-primary-soft stroke-primary'}
                strokeWidth={hit ? 4 : 2}
              />
              <text
                x={p.x + p.dx / 2}
                y={p.y + p.dy / 2}
                dominantBaseline="central"
                textAnchor="middle"
                fontSize={size}
                className={`font-semibold ${hit ? 'fill-danger' : 'fill-ink'}`}
              >
                {p.step}
              </text>
            </g>
          )
        })}
      </svg>
      <figcaption className="text-center text-xs text-ink-subtle">
        Nhìn từ trên · tầng {current + 1}/{layers.length}
      </figcaption>
      {layers.length > 1 && (
        <div className="flex flex-wrap justify-center gap-1" role="group" aria-label="Chọn tầng">
          {layers.map((_, i) => (
            <Button
              key={i}
              size="sm"
              variant={i === current ? 'secondary' : 'ghost'}
              aria-pressed={i === current}
              aria-label={`Tầng ${String(i + 1)}`}
              onClick={() => setPicked(i)}
              className="h-6 min-w-6 px-1.5 text-xs tabular-nums"
            >
              {i + 1}
            </Button>
          ))}
        </div>
      )}
    </figure>
  )
}

/** Từng bước đặt món: số bước, mã hàng, nằm ở đâu. Bước sai tô đỏ, bước sau đó mờ. */
export function StepChain({ row }: { row: ArrangementAlternative }) {
  const [expanded, setExpanded] = useState(false)
  if (row.placements.length === 0) return null
  const failed = row.failedStep
  const total = row.placements.length
  const keep = expanded || total <= COLLAPSE_OVER ? null : visibleSteps(total, failed)
  const inner = row.box?.innerMm?.lengthMm
  const items: ReactNode[] = []
  let hidden = 0
  const flush = (at: number): void => {
    if (hidden === 0) return
    items.push(
      <li key={`gap-${String(at)}`}>
        <Button variant="ghost" size="sm" onClick={() => setExpanded(true)} className="h-7 w-full justify-start rounded-none px-2.5 text-xs font-normal text-ink-subtle">
          … {hidden} bước nữa — hiện đủ
        </Button>
      </li>,
    )
    hidden = 0
  }
  row.placements.forEach((p, i) => {
    const step = i + 1
    if (keep && !keep.has(step)) {
      hidden += 1
      return
    }
    flush(step)
    const bad = failed === step
    const after = failed != null && step > failed
    items.push(
      <li
        key={p.itemKey}
        aria-current={bad ? 'step' : undefined}
        className={`grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-x-2 px-2.5 py-1.5 ${bad ? 'bg-danger-soft' : ''} ${after ? 'opacity-55' : ''}`}
      >
        <span className={`text-right font-semibold tabular-nums ${bad ? 'text-danger' : 'text-ink-subtle'}`}>B{step}</span>
        <span className="min-w-0">
          <span className={`block truncate font-medium ${bad ? 'text-danger' : 'text-ink'}`} title={p.sku}>
            {p.sku}
            {p.foldCount ? <span className="ml-1.5 font-normal text-ink-muted">gập {p.foldCount === 1 ? 'đôi' : 'tư'}</span> : null}
          </span>
          <span className={`block ${bad ? 'text-danger' : 'text-ink-muted'}`}>{whereOf(p, row.placements, inner)}</span>
        </span>
      </li>,
    )
  })
  flush(total + 1)
  return (
    <div className="flex flex-wrap items-start gap-3">
      <TopView row={row} />
      <div className="min-w-56 flex-1">
        <ol className="divide-y divide-line overflow-hidden rounded-md border border-line text-xs" aria-label="Các bước xếp">
          {items}
        </ol>
        {failed == null && (
          <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-success">
            <CircleCheck className="size-3.5 shrink-0" aria-hidden />
            Đặt đủ {total} bước, không bước nào sai luật
          </p>
        )}
      </div>
    </div>
  )
}

function AlternativeRow({ row, onView }: { row: ArrangementAlternative; onView?: (row: ArrangementAlternative) => void }) {
  const v = VERDICT[row.verdict]
  const failedAt = row.failedStep != null ? row.placements[row.failedStep - 1] : undefined
  return (
    <li className="space-y-2.5 border-t border-line py-3 first:border-t-0 first:pt-1">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-ink">
            <span className={`inline-flex items-center gap-1 text-xs font-semibold ${v.tone}`}>
              <v.Icon className="size-4 shrink-0" aria-hidden />
              {v.label}
            </span>
            <span>{row.title}</span>
            {row.fillRatio != null && (
              <span className="text-xs font-normal tabular-nums text-ink-subtle">đầy {Math.round(row.fillRatio * 100)}%</span>
            )}
          </p>
          <p className="text-xs text-ink-muted">
            {failedAt ? (
              <>
                <span className="font-medium text-danger">Sai ở bước {failedAt.step}</span>
                {` — ${failedAt.sku} ${whereOf(failedAt, row.placements, row.box?.innerMm?.lengthMm)}: `}
              </>
            ) : null}
            {detail(row.reason)}
          </p>
        </div>
        {onView && row.box && row.placements.length > 0 && (
          <Button variant="secondary" size="sm" className="shrink-0" onClick={() => onView(row)}>
            <Box className="size-4" aria-hidden />
            Xem 3D
          </Button>
        )}
      </div>
      <StepChain row={row} />
    </li>
  )
}

function Group({ title, rows, onView }: { title: string; rows: ArrangementAlternative[]; onView?: (row: ArrangementAlternative) => void }) {
  if (rows.length === 0) return null
  return (
    <div>
      <h4 className="mb-1 text-xs font-semibold text-ink-muted">{title}</h4>
      <ul>
        {rows.map((r, i) => (
          <AlternativeRow key={i} row={r} onView={onView} />
        ))}
      </ul>
    </div>
  )
}

/** Danh sách cách xếp (thuần, để test): cách đang chọn → cách khác trong cùng thùng → đổi thùng. */
export function AlternativesList({ data, onView }: { data: ArrangementAlternatives; onView?: (row: ArrangementAlternative) => void }) {
  if (data.unavailableReason) return <p className="text-sm text-ink-muted">{data.unavailableReason}</p>
  if (data.rows.length === 0) return <p className="text-sm text-ink-muted">Không có cách xếp khác để so.</p>
  const chosen = data.rows.filter((r) => r.kind === 'chosen')
  const sameBox = data.rows.filter((r) => r.kind !== 'other_box' && r.kind !== 'chosen')
  const otherBox = data.rows.filter((r) => r.kind === 'other_box')
  const proof = data.proof ? PROOF_VERDICT[data.proof] : null
  return (
    <div className="space-y-3">
      <Group title={proof ? `Cách đang chọn — ${proof.title}` : 'Cách đang chọn'} rows={chosen} onView={onView} />
      <Group title="Cách khác trong cùng thùng" rows={sameBox} onView={onView} />
      <Group title="Đổi sang thùng khác (đúng luật nhưng kém hơn)" rows={otherBox} onView={onView} />
      <p className="text-xs text-ink-subtle">
        Mỗi cách được cho qua bộ kiểm tra luật từng bước rồi chấm theo đúng thứ tự ưu tiên của bộ giải. Không cách nào vượt cách đang chọn
        {proof ? `; ${proof.detail}` : '.'}
      </p>
    </div>
  )
}

/** Phát lại một cách xếp trong trình xem 3D, mở sẵn ở bước sai, tô đỏ món vi phạm. */
function AlternativeViewer({ plan, parcelNo, row, onClose }: { plan: PackingPlan; parcelNo: number; row: ArrangementAlternative; onClose: () => void }) {
  const view = useMemo(() => {
    const parcel = plan.parcels.find((p) => p.parcelNo === parcelNo)
    if (!parcel || !row.box) return null
    const orderOf = new Map((parcel.placements ?? []).map((p) => [p.itemKey, p.orderId]))
    const alt = { ...parcel, box: row.box, fillRatio: row.fillRatio ?? undefined, placements: row.placements.map((p) => ({ ...p, orderId: orderOf.get(p.itemKey) ?? parcel.orderId })) }
    const { steps } = packStepsForParcel(alt, plan.itemProfiles, packOptionsFor(alt.materials))
    const failedAt = row.failedStep != null ? steps.findIndex((s) => s.kind === 'place' && s.item === (row.failedStep ?? 0) - 1) : -1
    return { plan: { ...plan, parcels: [alt] }, start: Math.max(failedAt, 0) }
  }, [plan, parcelNo, row])
  const [index, setIndex] = useState<number | null>(null)
  if (!view) return null
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{row.title}</DialogTitle>
          <DialogDescription>
            {VERDICT[row.verdict].label}
            {row.failedStep != null ? ` ở bước ${String(row.failedStep)}` : ''}: {detail(row.reason)}
          </DialogDescription>
        </DialogHeader>
        <Suspense fallback={<div className="h-[380px] animate-pulse rounded-lg bg-surface-alt" />}>
          <Packing3DBoxViewer
            plan={view.plan}
            parcelNo={parcelNo}
            stepIndex={index ?? view.start}
            onStepIndexChange={setIndex}
            highlightKeys={row.failedItemKeys}
          />
        </Suspense>
      </DialogContent>
    </Dialog>
  )
}

/** AOFP-699 — "vì sao xếp thế này mà không xếp thế kia": cách xếp khác trong cùng thùng và kết luận. */
export function ArrangementAlternativesCard({
  groupId,
  planKey,
  parcelNo,
  plan,
}: {
  groupId: string
  planKey: string
  parcelNo: number
  /** Có kế hoạch thì mỗi cách có nút Xem 3D. */
  plan?: PackingPlan
}) {
  const key = `${planKey}:${String(parcelNo)}`
  const [state, setState] = useState<{ key: string; data: ArrangementAlternatives | null; error: string | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [viewing, setViewing] = useState<ArrangementAlternative | null>(null)

  useEffect(() => {
    let alive = true
    getArrangementAlternatives(groupId, parcelNo).then(
      (data) => {
        if (alive) setState({ key, data, error: null })
      },
      (err: unknown) => {
        if (alive) setState({ key, data: null, error: formatApiError(err) })
      },
    )
    return () => {
      alive = false
    }
  }, [groupId, parcelNo, key, attempt])

  const current = state?.key === key ? state : null
  return (
    <section className="rounded-lg border border-line bg-surface p-4" aria-busy={current == null} aria-label="Cách xếp khác bị loại">
      {current == null ? (
        <div className="space-y-2.5" aria-hidden>
          <div className="h-4 w-11/12 animate-pulse rounded-md bg-surface-alt" />
          <div className="h-4 w-3/4 animate-pulse rounded-md bg-surface-alt" />
        </div>
      ) : current.error || !current.data ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-muted">Chưa tải được các cách xếp khác. {current.error}</p>
          <Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Thử lại
          </Button>
        </div>
      ) : (
        <AlternativesList data={current.data} onView={plan ? setViewing : undefined} />
      )}
      {plan && viewing && <AlternativeViewer plan={plan} parcelNo={parcelNo} row={viewing} onClose={() => setViewing(null)} />}
    </section>
  )
}
