import { useEffect, useState, type ReactNode } from 'react'
import { Check, ChevronDown, CircleCheck, CircleMinus, CircleX, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import { getArrangementAlternatives } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import type { ArrangementAlternative, ArrangementAlternatives, ArrangementVerdict, HardCheck } from '../../types/packing-plan'
import { IsoStackView } from './IsoStackView'
import { GreedyVsChosen } from './GreedyVsChosen'
import { ItemPlacementReasons } from './ItemPlacementReasons'
import { SmallerBoxProof } from './SmallerBoxProof'
import { Button } from '../ui/Button'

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
    (q) => q.step < p.step && Math.abs(q.z + q.dz - p.z) <= 1 && q.x < p.x + p.dx && p.x < q.x + q.dx && q.y < p.y + p.dy && p.y < q.y + q.dy,
  )
  const rest =
    p.z <= 1 ? 'sát đáy thùng' : under.length > 0 ? `đè lên ${under.map((q) => `B${String(q.step)}`).join(', ')}` : 'không có gì đỡ bên dưới'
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
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setExpanded(true)}
          className="h-7 w-full justify-start rounded-none px-2.5 text-xs font-normal text-ink-subtle"
        >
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
        className={`grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-x-2 py-1.5 pr-2 ${bad ? 'bg-danger-soft' : ''} ${after ? 'opacity-55' : ''}`}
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
    <div>
      <div>
        <ol className="divide-y divide-line border-y border-line text-xs" aria-label="Các bước xếp">
          {items}
        </ol>
        {failed == null && <p className="mt-1.5 text-xs font-medium text-success">Đặt đủ {total} bước, không bước nào sai luật</p>}
      </div>
    </div>
  )
}

type Select = {
  selected: ArrangementAlternative | null
  onSelect: (row: ArrangementAlternative) => void
}

/** Một dòng gọn: kết luận + tên cách + lý do. Có sơ đồ thì bấm dòng để mở sơ đồ + từng bước ngay bên dưới. */
function AlternativeRow({ row, select, label, note }: { row: ArrangementAlternative; select?: Select; label?: string; note?: string }) {
  const v = VERDICT[row.verdict]
  const failedAt = row.failedStep != null ? row.placements[row.failedStep - 1] : undefined
  const viewable = select != null && row.box != null && row.placements.length > 0
  const active = viewable && select.selected === row
  const body = (
    <span className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 text-left whitespace-normal">
      <span className="min-w-0">
        <span className={`block text-sm leading-snug font-medium ${active ? 'text-primary' : 'text-ink'}`}>{label ?? row.title}</span>
        <span className={`mt-0.5 block text-xs leading-snug font-normal whitespace-normal text-ink-muted ${active ? '' : 'line-clamp-2'}`}>
          {note ?? (
            <>
              <span className={`font-semibold ${v.tone}`}>{v.label}</span>
              {failedAt ? (
                <>
                  {' · '}
                  <span className="font-medium text-danger">Sai ở bước {failedAt.step}</span>
                  {` — ${failedAt.sku} ${whereOf(failedAt, row.placements, row.box?.innerMm?.lengthMm)}: `}
                </>
              ) : (
                ' · '
              )}
              {detail(row.reason)}
            </>
          )}
        </span>
      </span>
      {row.fillRatio != null ? (
        <span className="pt-0.5 text-xs font-medium tabular-nums text-ink-subtle">{Math.round(row.fillRatio * 100)}%</span>
      ) : (
        <span />
      )}
    </span>
  )
  if (!viewable) {
    return (
      <li>
        <div className="py-2.5 pr-7">{body}</div>
      </li>
    )
  }
  return (
    <li>
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={active}
        aria-pressed={active}
        onClick={() => select.onSelect(row)}
        className="h-auto w-full min-w-0 justify-start gap-3 rounded-none px-0 py-2.5 font-normal hover:bg-transparent hover:[&_span]:text-primary"
      >
        {body}
        <ChevronDown className={`mt-0.5 size-4 shrink-0 self-start text-ink-subtle transition-transform ${active ? 'rotate-180' : ''}`} aria-hidden />
      </Button>
      {active && (
        <div className="space-y-3 pb-4">
          <IsoStackView row={row} />
          <StepChain row={row} />
        </div>
      )}
    </li>
  )
}

function Group({ title, rows, select, label, note }: { title: string; rows: ArrangementAlternative[]; select?: Select; label?: string; note?: string }) {
  if (rows.length === 0) return null
  return (
    <div>
      {title ? <h4 className="pt-1 text-xs font-semibold text-ink-subtle">{title}</h4> : null}
      <ul className="divide-y divide-line">
        {rows.map((r, i) => (
          <AlternativeRow key={i} row={r} select={select} label={label} note={note} />
        ))}
      </ul>
    </div>
  )
}

/** Dòng kết luận trên cùng: đã so bao nhiêu cách, mấy cách sai luật, mấy cách kém hơn. */
function Summary({ rows: others }: { rows: ArrangementAlternative[] }) {
  const count = (v: ArrangementVerdict): number => others.filter((r) => r.verdict === v).length
  const better = count('better')
  const parts = [
    count('invalid') ? `${String(count('invalid'))} sai luật` : '',
    count('worse') ? `${String(count('worse'))} kém hơn` : '',
    count('tie') ? `${String(count('tie'))} ngang bằng` : '',
  ].filter(Boolean)
  return (
    <div>
      <div className="min-w-0">
        <p className={`text-sm font-semibold ${better ? 'text-danger' : 'text-ink'}`}>
          {better ? `Có ${String(better)} cách tốt hơn — cần tính lại kế hoạch` : 'Không cách nào vượt cách đang chọn'}
        </p>
        <p className="text-xs text-ink-muted">
          Đã so {others.length} cách{parts.length ? `: ${parts.join(', ')}` : ''}
        </p>
      </div>
    </div>
  )
}

/** Cách mở sẵn trên sơ đồ: cách sai luật đầu tiên (thấy lỗi ngay), không có thì cách đang chọn. */
function defaultViewRow(rows: ArrangementAlternative[]): ArrangementAlternative | null {
  const viewable = rows.filter((r) => r.box != null && r.placements.length > 0)
  return viewable.find((r) => r.verdict === 'invalid' && r.failedStep != null) ?? viewable[0] ?? null
}

/** Một trong 3 câu hỏi lớn của tab — mốc để lướt trên trang dài. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t border-line pt-5">
      <h3 className="text-base font-semibold text-balance text-ink">{title}</h3>
      {children}
    </section>
  )
}

/** Mục con trong một câu hỏi lớn: bấm tiêu đề để ẩn/hiện, mặc định mở. */
function Sub({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="space-y-1">
      <h4>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="h-auto w-full justify-start gap-1.5 px-0 py-1 text-sm font-semibold text-ink hover:bg-transparent hover:text-primary"
        >
          <ChevronDown className={`size-4 shrink-0 text-ink-subtle transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden />
          {title}
        </Button>
      </h4>
      {open ? children : null}
    </div>
  )
}

/** Luật cứng của cách đang chọn — validator độc lập chạy lại trên đúng tọa độ đã lưu. */
function HardChecks({ checks }: { checks: HardCheck[] }) {
  if (checks.length === 0) return null
  return (
    <ul className="space-y-1.5 pb-2" aria-label="Kiểm luật cứng">
      {checks.map((c) => (
        <li key={c.code} className={`flex items-start gap-2 text-xs ${c.pass ? 'text-ink' : 'text-danger'}`}>
          {c.pass ? (
            <Check className="mt-px size-3.5 shrink-0 text-success" aria-label="Đạt" />
          ) : (
            <X className="mt-px size-3.5 shrink-0 text-danger" aria-label="Không đạt" />
          )}
          <span>{c.label}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * AOFP-699 — tab theo 3 câu hỏi: vì sao thùng này (thùng nhỏ hơn không vừa, thùng khác kém hơn) → vì sao xếp thế này
 * (từng món, cách đang chọn + ✓, cách khác cùng thùng, so cách thông thường) → máy đã thử đủ chưa. Mỗi ý chỉ ở một chỗ.
 */
export function ExplainSections({ data, effort }: { data: ArrangementAlternatives; effort?: ReactNode }) {
  // undefined = chưa bấm gì (mở sẵn cách mặc định); null = đã đóng hết.
  const [picked, setPicked] = useState<ArrangementAlternative | null | undefined>(undefined)
  const open = picked === undefined ? defaultViewRow(data.rows) : picked
  const select: Select = { selected: open, onSelect: (row) => setPicked(row === open ? null : row) }
  const chosen = data.rows.filter((r) => r.kind === 'chosen')
  const greedy = data.rows.filter((r) => r.kind === 'greedy')
  const sameBox = data.rows.filter((r) => r.kind !== 'other_box' && r.kind !== 'chosen' && r.kind !== 'greedy')
  const otherBox = data.rows.filter((r) => r.kind === 'other_box')
  const smaller = data.smallerBoxes ?? []
  return (
    <div className="space-y-8">
      {data.unavailableReason ? null : smaller.length > 0 || otherBox.length > 0 ? (
        <Part title="Vì sao thùng này?">
          {smaller.length > 0 ? (
            <Sub title="Thùng nhỏ hơn">
              <SmallerBoxProof boxes={smaller} />
            </Sub>
          ) : null}
          {otherBox.length > 0 ? (
            <Sub title="Thùng khác vừa hàng, nhưng kém hơn">
              <Group title="" rows={otherBox} select={select} />
            </Sub>
          ) : null}
        </Part>
      ) : null}
      <Part title="Vì sao xếp thế này?">
        {data.unavailableReason ? <p className="text-sm text-ink-muted">{data.unavailableReason}</p> : null}
        {data.itemRules && data.itemRules.length > 0 ? (
          <Sub title="Từng món">
            <ItemPlacementReasons rules={data.itemRules} placements={chosen[0]?.placements ?? []} />
          </Sub>
        ) : null}
        {chosen.length > 0 ? (
          <Sub title="Cách đang chọn">
            <HardChecks checks={data.checks ?? []} />
            <Group title="" rows={chosen} select={select} label="Sơ đồ 3D và từng bước" />
          </Sub>
        ) : null}
        {sameBox.length > 0 ? (
          <Sub title="Cách xếp khác trong cùng thùng">
            <Summary rows={sameBox} />
            <Group title="" rows={sameBox} select={select} />
          </Sub>
        ) : null}
        {data.greedyCompare ? (
          <Sub title="So với cách xếp thông thường">
            <GreedyVsChosen data={data.greedyCompare} />
            <Group title="" rows={greedy} select={select} label="Xem sơ đồ cách xếp thông thường" note="Bấm để xem từng bước xếp theo cách thông thường." />
          </Sub>
        ) : null}
      </Part>
      {effort ? <Part title="Máy đã thử đủ chưa?">{effort}</Part> : null}
    </div>
  )
}

export function ArrangementAlternativesCard({
  groupId,
  planKey,
  parcelNo,
  effort,
}: {
  groupId: string
  planKey: string
  parcelNo: number
  effort?: ReactNode
}) {
  const key = `${planKey}:${String(parcelNo)}`
  const [state, setState] = useState<{
    key: string
    data: ArrangementAlternatives | null
    error: string | null
  } | null>(null)
  const [attempt, setAttempt] = useState(0)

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
    <section className="" aria-busy={current == null} aria-label="Vì sao cách xếp này">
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
        <ExplainSections key={key} data={current.data} effort={effort} />
      )}
    </section>
  )
}
