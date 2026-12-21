import type { ArrangementAlternative, ItemRule } from '../../types/packing-plan'
import { formatDimsMmAsCm, formatGAsKg } from '../../utils/units'
import { categoryLabel } from './product-models'

const FOLD = ['để nguyên, không gập', 'gập đôi', 'gập tư']

function where(r: ItemRule): string {
  if (r.onFloor && r.onTop) return 'nằm sát đáy, không gì đè lên'
  if (r.onFloor) return 'nằm sát đáy'
  if (r.onTop) return 'nằm trên cùng'
  return 'nằm giữa chồng'
}

/** Kích thước khi đã đặt (sau gập) của món đầu tiên thuộc mã này. */
function dimsOf(sku: string, placements: ArrangementAlternative['placements']): string | null {
  const p = placements.find((x) => x.sku === sku)
  return p ? formatDimsMmAsCm(p.dx, p.dy, p.dz) : null
}

/** Vì sao: chỉ ghép luật thật của món (hồ sơ SKU) — không suy diễn, không qua AI. */
function reasonsOf(r: ItemRule): string[] {
  const out: string[] = []
  if (r.fragile) out.push(r.maxStackLoadG === null ? 'hàng dễ vỡ → không gập, không cho món nào đè lên' : 'hàng dễ vỡ → không gập')
  else if (r.foldable)
    out.push(
      r.foldCount > 0
        ? 'đồ mềm được gập: máy thử để nguyên trước, hết chỗ mới gập đôi, rồi mới gập tư'
        : 'đồ mềm được gập, nhưng để nguyên đã vừa nên không gập',
    )
  else out.push('hàng không gập được')
  out.push(r.minSupportPct < 100 ? `đáy phải được đỡ ít nhất ${String(r.minSupportPct)}%` : 'đáy phải được đỡ kín 100%')
  if (r.uprightOnly) out.push('phải để đứng → chỉ xoay ngang, không lật')
  if (r.fragile && r.maxStackLoadG !== null)
    out.push(`chỉ quần áo được nằm lên, tối đa ${formatGAsKg(r.maxStackLoadG)}, đang đỡ ${formatGAsKg(r.loadOnTopG)}`)
  if (!r.fragile) {
    out.push(
      r.maxStackLoadG === null ? 'không cho đặt gì lên' : `chịu đè tối đa ${formatGAsKg(r.maxStackLoadG)}, đang đỡ ${formatGAsKg(r.loadOnTopG)}`,
    )
  }
  return out
}

/** AOFP-699 — mỗi mã hàng: được xếp thế nào (gập, vị trí) và vì sao (luật của món). */
export function ItemPlacementReasons({ rules, placements = [] }: { rules: ItemRule[]; placements?: ArrangementAlternative['placements'] }) {
  return (
    <ul className="divide-y divide-line">
      {rules.map((r) => (
        <li key={r.sku} className="space-y-0.5 py-2">
          <p className="text-sm text-ink">
            <span className="font-mono font-semibold">{r.sku}</span>
            <span className="text-ink-muted"> ×{r.quantity}</span>
            {dimsOf(r.sku, placements) ? <span className="tabular-nums text-ink-muted"> · {dimsOf(r.sku, placements)}</span> : null}
            {r.productCategory ? <span className="text-ink-subtle"> · {categoryLabel(r.productCategory, true)}</span> : null}
            {' — '}
            <span className="font-semibold">{r.fragile ? 'để nguyên' : (FOLD[r.foldCount] ?? FOLD[2])}</span>, {where(r)}
          </p>
          <p className="text-xs text-ink-muted">Vì sao: {reasonsOf(r).join('; ')}.</p>
        </li>
      ))}
    </ul>
  )
}
