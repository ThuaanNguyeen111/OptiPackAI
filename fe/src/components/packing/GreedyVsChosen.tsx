import type { ComparedSide, GreedyCompare } from '../../types/packing-plan'
import { formatGAsKg } from '../../utils/units'

const pct = (r: number): string => `${String(Math.round(r * 100))}%`
const vnd = (n: number): string => `${Math.round(n).toLocaleString('vi-VN')}đ`

type Row = { label: string; get: (s: ComparedSide) => string; better: (g: ComparedSide, c: ComparedSide) => boolean }

const ROWS: Row[] = [
  { label: 'Số thùng', get: (s) => String(s.parcels), better: (g, c) => c.parcels < g.parcels },
  { label: 'Thùng', get: (s) => s.boxCodes.join(' + '), better: () => false },
  { label: 'Đầy', get: (s) => pct(s.fillRatio), better: (g, c) => Math.round(c.fillRatio * 100) > Math.round(g.fillRatio * 100) },
  { label: 'Cân tính cước', get: (s) => formatGAsKg(s.billableG), better: (g, c) => c.billableG < g.billableG },
]

/** Tiêu chí phụ (sau số thùng/cước/độ đầy) nói bằng lời thường: tên dòng, cách ghi số, câu "hơn ở đâu". */
const TIE_BREAK: Record<string, { label: string; hint: string; fmt: (n: number) => string; say: (g: string, c: string) => string }> = {
  cog: {
    label: 'Độ cao trọng tâm',
    hint: 'thấp hơn = vững hơn',
    fmt: (n) => `${pct(n)} chiều cao`,
    say: (g, c) => `kiện vững hơn: phần nặng của hàng nằm thấp hơn (trọng tâm ở ${c} thùng thay vì ${g}), nên ít bị lật, xô khi vận chuyển`,
  },
  folds: {
    label: 'Số món phải gập',
    hint: 'ít hơn = ít nhàu',
    fmt: (n) => `${String(n)} món`,
    say: (g, c) => `ít phải gập quần áo hơn (${c} thay vì ${g})`,
  },
  imbalance: {
    label: 'Độ lệch tải',
    hint: 'thấp hơn = cân đều hơn',
    fmt: pct,
    say: (g, c) => `hàng dàn đều hơn trong thùng (lệch ${c} thay vì ${g})`,
  },
  volumetric_g: { label: 'Cân quy đổi', hint: 'nhẹ hơn = rẻ hơn', fmt: formatGAsKg, say: (g, c) => `cân quy đổi nhẹ hơn (${c} thay vì ${g})` },
  packaging_cost_vnd: { label: 'Giá thùng + vật tư', hint: 'thấp hơn = rẻ hơn', fmt: vnd, say: (g, c) => `bao bì rẻ hơn (${c} thay vì ${g})` },
  est_total_vnd: { label: 'Tổng tiền ước tính', hint: 'thấp hơn = rẻ hơn', fmt: vnd, say: (g, c) => `tổng tiền rẻ hơn (${c} thay vì ${g})` },
}

function conclusion(data: GreedyCompare): string {
  const { greedy: g, chosen: c, verdict, decidedBy } = data
  if (verdict === 'tie') return 'Đơn này xếp kiểu thông thường đã tốt nhất; máy xác nhận không có cách nào hơn.'
  if (verdict === 'better') return 'Cách thông thường tốt hơn cách đang chọn — cần tính lại kế hoạch.'
  const gains = [
    g.parcels > c.parcels ? `tiết kiệm ${String(g.parcels - c.parcels)} thùng` : null,
    g.billableG > c.billableG ? `cân tính cước giảm ${formatGAsKg(g.billableG - c.billableG)}` : null,
    Math.round(c.fillRatio * 100) > Math.round(g.fillRatio * 100) ? `đầy hơn ${String(Math.round((c.fillRatio - g.fillRatio) * 100))} điểm %` : null,
  ].filter((x): x is string => x !== null)
  if (gains.length > 0) return `Cách hệ thống chọn: ${gains.join(', ')}.`
  const tb = decidedBy ? TIE_BREAK[decidedBy.tier] : undefined
  const same = 'Số thùng, cỡ thùng, độ đầy và cước như nhau'
  return tb && decidedBy
    ? `${same}. Cách hệ thống chọn hơn ở chỗ ${tb.say(tb.fmt(decidedBy.greedy), tb.fmt(decidedBy.chosen))}.`
    : `${same}; cách hệ thống chọn hơn ở một tiêu chí phụ.`
}

/** AOFP-699 — "nếu tự xếp theo cách thông thường (đồ to trước) thì sao": 2 cột, ô hệ thống hơn tô xanh. */
export function GreedyVsChosen({ data }: { data: GreedyCompare }) {
  const d = data.decidedBy
  const tb = d ? TIE_BREAK[d.tier] : undefined
  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-subtle">
        Cách thông thường = cách người đóng gói hay làm: xếp đồ to trước, mỗi món đặt vào góc trống sát đáy nhất, rồi chọn thùng nhỏ nhất còn vừa.
      </p>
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
        {tb && d ? (
          <div className="contents">
            <dt className="text-xs leading-5 text-ink-muted">
              {tb.label}
              <span className="block text-ink-subtle">{tb.hint}</span>
            </dt>
            <dd className="tabular-nums text-ink">{tb.fmt(d.greedy)}</dd>
            <dd
              className={`tabular-nums ${data.verdict === 'worse' ? 'font-semibold text-success' : 'text-ink'}`}
              data-win={data.verdict === 'worse' || undefined}
            >
              {tb.fmt(d.chosen)}
            </dd>
          </div>
        ) : null}
      </dl>
      <p className={`max-w-md pt-1 text-sm leading-relaxed ${data.verdict === 'better' ? 'font-semibold text-danger' : 'text-ink'}`}>
        {conclusion(data)}
      </p>
    </div>
  )
}
