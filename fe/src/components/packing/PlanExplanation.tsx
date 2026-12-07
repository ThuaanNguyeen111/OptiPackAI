import type { PackingPlan } from '../../types/packing-plan'

/** Câu BE giải thích kế hoạch; câu báo thùng đầy dưới 80% tô vàng và mở sẵn khối. */
export function PlanExplanation({ orders, vi }: { orders: PackingPlan['orders']; vi: boolean }) {
  // Bỏ phần dẫn chiếu tài liệu nội bộ, VD "(PACKAGING_STANDARD §4)".
  const lines = [
    ...new Set(orders.flatMap((order) => order.explanation ?? []).map((line) => line.replace(/\s*\([A-Z_]+ §[\d.]+\)/g, ''))),
  ]
  if (lines.length === 0) return null
  const lowFill = (line: string) => line.includes('< 80%')

  return (
    <details className="mt-3 border-t border-line pt-3" open={lines.some(lowFill)}>
      <summary className="cursor-pointer text-xs font-medium text-ink-muted hover:text-ink">
        {vi ? 'Vì sao chọn phương án này' : 'Why this plan'}
      </summary>
      <ul className="mt-1.5 space-y-1 text-xs">
        {lines.map((line) => (
          <li key={line} className={lowFill(line) ? 'rounded-md bg-warning-soft px-2 py-1 text-warning' : 'text-ink-muted'}>
            {line}
          </li>
        ))}
      </ul>
    </details>
  )
}
