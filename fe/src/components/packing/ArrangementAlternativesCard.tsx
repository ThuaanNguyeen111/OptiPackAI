import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { CircleCheck, CircleMinus, CircleX, ShieldCheck, TriangleAlert } from 'lucide-react'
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

/** Gộp các bước liền nhau cùng mã thành một ô (B1–B15 ×15); bước sai luôn đứng riêng. */
function runsOf(placements: StepPlacement[], failed: number | null): { from: number; to: number; sku: string }[] {
  const runs: { from: number; to: number; sku: string }[] = []
  placements.forEach((p, i) => {
    const step = i + 1
    const last = runs.at(-1)
    if (last && last.sku === p.sku && step !== failed && last.to !== failed) last.to = step
    else runs.push({ from: step, to: step, sku: p.sku })
  })
  return runs
}

/** Chuỗi bước: bước sai tô đỏ ✗, bước sau mờ; đi hết bước thì kết bằng ✓. Bên dưới là vị trí từng bước. */
export function StepChain({ row }: { row: ArrangementAlternative }) {
  if (row.placements.length === 0) return null
  const failed = row.failedStep
  const inner = row.box?.innerMm?.lengthMm
  return (
    <div className="space-y-1">
      <ol className="flex flex-wrap items-center gap-1 text-xs" aria-label="Các bước xếp">
        {runsOf(row.placements, failed).map((r, i) => {
          const bad = failed === r.from && r.from === r.to
          const after = failed != null && r.from > failed
          const count = r.to - r.from + 1
          return (
            <li key={r.from} className="flex items-center gap-1">
              {i > 0 && <span className="text-ink-subtle" aria-hidden>→</span>}
              <span
                className={`rounded-md border px-1.5 py-0.5 ${
                  bad ? 'border-danger bg-danger-soft font-semibold text-danger' : after ? 'border-line text-ink-subtle' : 'border-line text-ink'
                }`}
                aria-current={bad ? 'step' : undefined}
              >
                {count > 1 ? `B${String(r.from)}–B${String(r.to)} ${r.sku} ×${String(count)}` : `B${String(r.from)} ${r.sku}`}
                {bad ? ' ✗' : ''}
              </span>
            </li>
          )
        })}
        {failed == null && <li className="font-semibold text-success">✓ hết bước</li>}
      </ol>
      <details className="text-xs">
        <summary className="cursor-pointer text-ink-muted">Vị trí từng bước trong thùng</summary>
        <ol className="mt-1 space-y-0.5">
          {row.placements.map((p, i) => (
            <li key={p.itemKey} className={i + 1 === failed ? 'font-semibold text-danger' : 'text-ink-muted'}>
              B{i + 1} {p.sku}
              {p.foldCount ? ` (gập ${p.foldCount === 1 ? 'đôi' : 'tư'})` : ''}: {whereOf(p, row.placements, inner)}
              {i + 1 === failed ? ' ✗' : ''}
            </li>
          ))}
        </ol>
      </details>
    </div>
  )
}

function AlternativeRow({ row, onView }: { row: ArrangementAlternative; onView?: (row: ArrangementAlternative) => void }) {
  const v = VERDICT[row.verdict]
  const failedAt = row.failedStep != null ? row.placements[row.failedStep - 1] : undefined
  const fill = row.fillRatio != null ? ` · đầy ${String(Math.round(row.fillRatio * 100))}%` : ''
  return (
    <li className="space-y-1.5 border-t border-line py-2.5 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm text-ink">
          <span className={`mr-1.5 inline-flex items-center gap-1 font-semibold ${v.tone}`}>
            <v.Icon className="size-4 shrink-0" aria-hidden />
            {v.label}
          </span>
          {row.title}
          <span className="text-ink-subtle">{fill}</span>
        </p>
        {onView && row.box && row.placements.length > 0 && (
          <Button variant="secondary" size="sm" onClick={() => onView(row)}>
            Xem 3D
          </Button>
        )}
      </div>
      <StepChain row={row} />
      <p className="text-xs text-ink-muted">
        {failedAt ? `Sai ở bước ${String(failedAt.step)} (${failedAt.sku} ${whereOf(failedAt, row.placements, row.box?.innerMm?.lengthMm)}): ` : ''}
        {detail(row.reason)}
      </p>
    </li>
  )
}

function Group({ title, rows, onView }: { title: string; rows: ArrangementAlternative[]; onView?: (row: ArrangementAlternative) => void }) {
  if (rows.length === 0) return null
  return (
    <div>
      <h4 className="text-xs font-semibold text-ink-muted">{title}</h4>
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
