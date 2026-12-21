import type { ComparedSide, GreedyCompare } from '../../types/packing-plan'
import { formatGAsKg } from '../../utils/units'

const pct = (r: number): string => `${String(Math.round(r * 100))}%`

type Row = { label: string; get: (s: ComparedSide) => string; better: (g: ComparedSide, c: ComparedSide) => boolean }

const ROWS: Row[] = [
  { label: 'Số thùng', get: (s) => String(s.parcels), better: (g, c) => c.parcels < g.parcels },
  { label: 'Thùng', get: (s) => s.boxCodes.join(' + '), better: () => false },
  { label: 'Đầy', get: (s) => pct(s.fillRatio), better: (g, c) => Math.round(c.fillRatio * 100) > Math.round(g.fillRatio * 100) },
  { label: 'Cân tính cước', get: (s) => formatGAsKg(s.billableG), better: (g, c) => c.billableG < g.billableG },
]

function conclusion({ greedy: g, chosen: c, verdict }: GreedyCompare): string {
  if (verdict === 'tie') return 'Đơn này xếp kiểu thông thường đã tốt nhất; máy xác nhận không có cách nào hơn.'
  if (verdict === 'better') return 'Cách thông thường tốt hơn cách đang chọn — cần tính lại kế hoạch.'
  const gains = [
    g.parcels > c.parcels ? `tiết kiệm ${String(g.parcels - c.parcels)} thùng` : null,
    g.billableG > c.billableG ? `cân tính cước giảm ${formatGAsKg(g.billableG - c.billableG)}` : null,
    Math.round(c.fillRatio * 100) > Math.round(g.fillRatio * 100) ? `đầy hơn ${String(Math.round((c.fillRatio - g.fillRatio) * 100))} điểm %` : null,
  ].filter((x): x is string => x !== null)
  const text = gains.length > 0 ? gains.join(', ') : 'hơn ở tiêu chí phụ (vd ít món phải gập)'
  return `Cách hệ thống chọn: ${text}.`
}

/** AOFP-699 — "nếu tự xếp theo cách thông thường (đồ to trước) thì sao": 2 cột, ô hệ thống hơn tô xanh. */
export function GreedyVsChosen({ data }: { data: GreedyCompare }) {
  return (
    <div className="space-y-2">
      <dl className="grid max-w-md grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-x-6 gap-y-1.5 text-sm">
        <dt className="sr-only">Tiêu chí</dt>
        <dd className="col-start-2 text-xs font-semibold text-ink-muted">Cách thông thường</dd>
        <dd className="text-xs font-semibold text-ink-muted">Cách hệ thống chọn</dd>
        {ROWS.map((r) => {
          const win = r.better(data.greedy, data.chosen)
          return (
            <div key={r.label} className="contents">
              <dt className="text-xs leading-5 text-ink-muted">{r.label}</dt>
              <dd className="tabular-nums text-ink">{r.get(data.greedy)}</dd>
              <dd className={`tabular-nums ${win ? 'font-semibold text-success' : 'text-ink'}`} data-win={win || undefined}>
                {r.get(data.chosen)}
              </dd>
            </div>
          )
        })}
      </dl>
      <p className={`pt-1 text-sm font-semibold ${data.verdict === 'better' ? 'text-danger' : 'text-ink'}`}>{conclusion(data)}</p>
      <p className="text-xs text-ink-subtle">
        Cách thông thường: xếp đồ to trước, mỗi món vào góc trống sát đáy nhất, rồi co về thùng nhỏ nhất còn vừa.
      </p>
    </div>
  )
}
