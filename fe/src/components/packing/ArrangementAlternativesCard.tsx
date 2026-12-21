import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Box, ChevronLeft, ChevronRight, CircleCheck, CircleMinus, CircleX, ShieldCheck, TriangleAlert } from 'lucide-react'
import { getArrangementAlternatives } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { packStepsForParcel } from '../../utils/packing-layout'
import { packOptionsFor } from '../../utils/packing-materials'
import type { ArrangementAlternative, ArrangementAlternatives, ArrangementVerdict, PackingPlan } from '../../types/packing-plan'
import { Button } from '../ui/Button'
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

/** Tầng = các món cùng độ cao đáy (làm tròn mm). */
function layersOf(placements: StepPlacement[]): number[] {
  return [...new Set(placements.map((p) => Math.round(p.z)))].sort((a, b) => a - b)
}

const COS30 = Math.cos(Math.PI / 6)
/** Chiếu đẳng trắc: x theo chiều dài, y theo chiều rộng, z lên trên (mm → toạ độ SVG). */
const iso = (x: number, y: number, z: number): [number, number] => [(x - y) * COS30, (x + y) * 0.5 - z]
const pts = (list: [number, number][]): string => list.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')

/** Ba mặt nhìn thấy của một khối (trên, mặt x cuối, mặt y cuối) khi nhìn từ góc +x +y. */
function cuboidFaces(p: StepPlacement): { top: string; side: string; front: string } {
  const [x0, y0, z0, x1, y1, z1] = [p.x, p.y, p.z, p.x + p.dx, p.y + p.dy, p.z + p.dz]
  return {
    top: pts([iso(x0, y0, z1), iso(x1, y0, z1), iso(x1, y1, z1), iso(x0, y1, z1)]),
    side: pts([iso(x1, y0, z0), iso(x1, y1, z0), iso(x1, y1, z1), iso(x1, y0, z1)]),
    front: pts([iso(x0, y1, z0), iso(x1, y1, z0), iso(x1, y1, z1), iso(x0, y1, z1)]),
  }
}

/** Hình phối cảnh nhỏ theo tầng: tầng đang xem tô màu và đánh số, tầng dưới xám, tầng trên ẩn; món sai đỏ. */
function IsoView({ row }: { row: ArrangementAlternative }) {
  const inner = row.box?.innerMm
  const layers = useMemo(() => layersOf(row.placements), [row.placements])
  const failedZ = row.failedStep != null ? row.placements[row.failedStep - 1]?.z : undefined
  const [picked, setPicked] = useState<number | null>(null)
  if (!inner || layers.length === 0) return null
  const current = picked ?? (failedZ != null ? layers.indexOf(Math.round(failedZ)) : layers.length - 1)
  const z = layers[current] ?? 0
  const bad = new Set(row.failedItemKeys)
  const { lengthMm: L, widthMm: W, heightMm: H } = inner
  // Vẽ món xa trước, gần sau (tổng toạ độ tâm tăng dần) để món gần che món xa.
  const shown = row.placements
    .filter((p) => Math.round(p.z) <= z)
    .sort((a, b) => a.x + a.dx / 2 + a.y + a.dy / 2 + a.z + a.dz / 2 - (b.x + b.dx / 2 + b.y + b.dy / 2 + b.z + b.dz / 2))
  const corners = [
    ...[0, L].flatMap((x) => [0, W].flatMap((y) => [0, H].map((zz) => iso(x, y, zz)))),
    ...row.placements.flatMap((p) => [iso(p.x, p.y + p.dy, p.z), iso(p.x + p.dx, p.y, p.z), iso(p.x + p.dx, p.y + p.dy, p.z), iso(p.x, p.y, p.z + p.dz)]),
  ]
  const xs = corners.map((c) => c[0])
  const ys = corners.map((c) => c[1])
  const pad = (Math.max(...xs) - Math.min(...xs)) * 0.04
  const box = `${String(Math.min(...xs) - pad)} ${String(Math.min(...ys) - pad)} ${String(Math.max(...xs) - Math.min(...xs) + pad * 2)} ${String(Math.max(...ys) - Math.min(...ys) + pad * 2)}`
  const label = Math.min(L, W) * 0.1
  return (
    <figure className="w-44 shrink-0 space-y-1">
      <svg viewBox={box} className="block w-full" role="img" aria-label={`Phối cảnh thùng ${row.box?.code ?? ''}, tầng ${String(current + 1)}/${String(layers.length)}`}>
        {/* Sàn và hai vách sau của lòng thùng. */}
        <polygon points={pts([iso(0, 0, 0), iso(L, 0, 0), iso(L, W, 0), iso(0, W, 0)])} className="fill-surface-sunken stroke-line-strong" strokeWidth={2} />
        <polygon points={pts([iso(0, 0, 0), iso(L, 0, 0), iso(L, 0, H), iso(0, 0, H)])} className="fill-surface-alt stroke-line" strokeWidth={1.5} />
        <polygon points={pts([iso(0, 0, 0), iso(0, W, 0), iso(0, W, H), iso(0, 0, H)])} className="fill-surface-alt stroke-line" strokeWidth={1.5} />
        {shown.map((p) => {
          const f = cuboidFaces(p)
          const here = Math.round(p.z) === z
          const hit = bad.has(p.itemKey)
          const tone = hit ? 'fill-danger-soft stroke-danger' : here ? 'fill-primary-soft stroke-primary' : 'fill-surface stroke-line-strong'
          const [cx, cy] = iso(p.x + p.dx / 2, p.y + p.dy / 2, p.z + p.dz)
          return (
            <g key={p.itemKey} strokeWidth={hit ? 3 : 1.5} strokeLinejoin="round">
              <title>{`B${String(p.step)} ${p.sku}`}</title>
              <polygon points={f.front} className={tone} />
              <polygon points={f.front} className="fill-ink" fillOpacity={0.14} />
              <polygon points={f.side} className={tone} />
              <polygon points={f.side} className="fill-ink" fillOpacity={0.07} />
              <polygon points={f.top} className={tone} />
              {here && (
                <text x={cx} y={cy} dominantBaseline="central" textAnchor="middle" fontSize={Math.min(label, p.dx * 0.4, p.dy * 0.4)} className={`font-semibold ${hit ? 'fill-danger' : 'fill-ink'}`}>
                  {p.step}
                </text>
              )}
            </g>
          )
        })}
        {/* Miệng thùng vẽ sau cùng: thấy món nhô cao hay lòi ra khỏi lòng thùng. */}
        <polyline points={pts([iso(0, W, H), iso(L, W, H), iso(L, 0, H)])} className="fill-none stroke-line-strong" strokeWidth={2} strokeDasharray="6 5" />
        <polyline points={pts([iso(L, W, 0), iso(L, W, H)])} className="fill-none stroke-line-strong" strokeWidth={2} strokeDasharray="6 5" />
      </svg>
      {layers.length > 1 && (
        <div className="flex items-center justify-center gap-1" role="group" aria-label="Chọn tầng">
          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" aria-label="Tầng dưới" disabled={current === 0} onClick={() => setPicked(current - 1)}>
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <figcaption className="min-w-20 text-center text-xs tabular-nums text-ink-muted">
            Tầng {current + 1}/{layers.length}
          </figcaption>
          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" aria-label="Tầng trên" disabled={current === layers.length - 1} onClick={() => setPicked(current + 1)}>
            <ChevronRight className="size-4" aria-hidden />
          </Button>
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
      <IsoView row={row} />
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

type Select = { selected: ArrangementAlternative | null; onSelect: (row: ArrangementAlternative) => void }

function AlternativeRow({ row, select }: { row: ArrangementAlternative; select?: Select }) {
  const v = VERDICT[row.verdict]
  const failedAt = row.failedStep != null ? row.placements[row.failedStep - 1] : undefined
  const viewable = select != null && row.box != null && row.placements.length > 0
  const active = viewable && select.selected === row
  return (
    <li
      className={`space-y-2.5 border-t border-line px-3 py-3 first:border-t-0 ${active ? 'rounded-md bg-primary-soft' : ''}`}
      aria-current={active ? 'true' : undefined}
    >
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
        {viewable && (
          <Button
            variant={active ? 'primary' : 'secondary'}
            size="sm"
            className="shrink-0"
            aria-pressed={active}
            onClick={() => select.onSelect(row)}
          >
            <Box className="size-4" aria-hidden />
            {active ? 'Đang xem' : 'Xem 3D'}
          </Button>
        )}
      </div>
      <StepChain row={row} />
    </li>
  )
}

function Group({ title, rows, select }: { title: string; rows: ArrangementAlternative[]; select?: Select }) {
  if (rows.length === 0) return null
  return (
    <div>
      <h4 className="mb-1 text-xs font-semibold text-ink-muted">{title}</h4>
      <ul>
        {rows.map((r, i) => (
          <AlternativeRow key={i} row={r} select={select} />
        ))}
      </ul>
    </div>
  )
}

/** Danh sách cách xếp (thuần, để test): cách đang chọn → cách khác trong cùng thùng → đổi thùng. */
export function AlternativesList({ data, select }: { data: ArrangementAlternatives; select?: Select }) {
  if (data.unavailableReason) return <p className="text-sm text-ink-muted">{data.unavailableReason}</p>
  if (data.rows.length === 0) return <p className="text-sm text-ink-muted">Không có cách xếp khác để so.</p>
  const chosen = data.rows.filter((r) => r.kind === 'chosen')
  const sameBox = data.rows.filter((r) => r.kind !== 'other_box' && r.kind !== 'chosen')
  const otherBox = data.rows.filter((r) => r.kind === 'other_box')
  const proof = data.proof ? PROOF_VERDICT[data.proof] : null
  return (
    <div className="space-y-3">
      <Group title={proof ? `Cách đang chọn — ${proof.title}` : 'Cách đang chọn'} rows={chosen} select={select} />
      <Group title="Cách khác trong cùng thùng" rows={sameBox} select={select} />
      <Group title="Đổi sang thùng khác (đúng luật nhưng kém hơn)" rows={otherBox} select={select} />
      <p className="text-xs text-ink-subtle">
        Mỗi cách được cho qua bộ kiểm tra luật từng bước rồi chấm theo đúng thứ tự ưu tiên của bộ giải. Không cách nào vượt cách đang chọn
        {proof ? `; ${proof.detail}` : '.'}
      </p>
    </div>
  )
}

/** Cách mở sẵn trên khung 3D: cách sai luật đầu tiên (thấy lỗi ngay), không có thì cách đang chọn. */
function defaultViewRow(rows: ArrangementAlternative[]): ArrangementAlternative | null {
  const viewable = rows.filter((r) => r.box != null && r.placements.length > 0)
  return viewable.find((r) => r.verdict === 'invalid' && r.failedStep != null) ?? viewable[0] ?? null
}

/** Khung 3D dùng chung: phát lại cách đang xem, mở sẵn ở bước sai, tô đỏ món vi phạm. */
function SharedViewer({ plan, parcelNo, row }: { plan: PackingPlan; parcelNo: number; row: ArrangementAlternative }) {
  const view = useMemo(() => {
    const parcel = plan.parcels.find((p) => p.parcelNo === parcelNo)
    if (!parcel || !row.box) return null
    const orderOf = new Map((parcel.placements ?? []).map((p) => [p.itemKey, p.orderId]))
    const alt = { ...parcel, box: row.box, fillRatio: row.fillRatio ?? undefined, fillHint: null, placements: row.placements.map((p) => ({ ...p, orderId: orderOf.get(p.itemKey) ?? parcel.orderId })) }
    const { steps } = packStepsForParcel(alt, plan.itemProfiles, packOptionsFor(alt.materials))
    const failedAt = row.failedStep != null ? steps.findIndex((s) => s.kind === 'place' && s.item === (row.failedStep ?? 0) - 1) : -1
    return { plan: { ...plan, parcels: [alt] }, start: failedAt >= 0 ? failedAt : steps.length - 1 }
  }, [plan, parcelNo, row])
  const [index, setIndex] = useState<number | null>(null)
  if (!view) return null
  const v = VERDICT[row.verdict]
  return (
    <div className="min-w-0 space-y-2">
      <div className="min-w-0">
        <p className="flex items-start gap-1.5 text-sm font-medium text-ink">
          <v.Icon className={`mt-0.5 size-4 shrink-0 ${v.tone}`} aria-hidden />
          <span className="min-w-0">{row.title}</span>
        </p>
        <p className="text-xs text-ink-muted">
          <span className={`font-semibold ${v.tone}`}>{v.label}</span>
          {row.failedStep != null ? ` ở bước ${String(row.failedStep)}` : ''} · {detail(row.reason)}
        </p>
      </div>
      <Suspense fallback={<div className="h-[380px] animate-pulse rounded-lg bg-surface-alt" />}>
        <Packing3DBoxViewer
          plan={view.plan}
          parcelNo={parcelNo}
          stepIndex={index ?? view.start}
          onStepIndexChange={setIndex}
          highlightKeys={row.failedItemKeys}
        />
      </Suspense>
    </div>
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
  /** Có kế hoạch thì có khung 3D chung: bấm cách nào xem cách đó. */
  plan?: PackingPlan
}) {
  const key = `${planKey}:${String(parcelNo)}`
  const [state, setState] = useState<{ key: string; data: ArrangementAlternatives | null; error: string | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [picked, setPicked] = useState<{ key: string; row: ArrangementAlternative } | null>(null)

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
  const rows = current?.data?.rows ?? []
  const viewing = picked?.key === key ? picked.row : defaultViewRow(rows)
  const select: Select | undefined = plan ? { selected: viewing, onSelect: (row) => setPicked({ key, row }) } : undefined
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
        <div className="@container">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @3xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @3xl:items-start">
            {plan && viewing && (
              <div className="min-w-0 @3xl:sticky @3xl:top-4">
                <SharedViewer key={`${key}:${String(rows.indexOf(viewing))}`} plan={plan} parcelNo={parcelNo} row={viewing} />
              </div>
            )}
            <AlternativesList data={current.data} select={select} />
          </div>
        </div>
      )}
    </section>
  )
}
