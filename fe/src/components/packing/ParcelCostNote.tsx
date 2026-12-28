import type { ReactNode } from 'react'
import { parcelCost } from '../../lib/parcel-cost'
import { vnd } from '../../lib/packing-estimate-view'
import type { PackingPlanParcel } from '../../types/packing-plan'

/**
 * AOFP-881 — "tiền bao bì của kiện này gồm gì, và đã tối ưu chưa": phép cộng từng khoản + một câu so với các thùng
 * khác cũng xếp vừa (lấy từ bảng so sánh thùng đã lưu). Không hiện khi tài khoản không được xem tiền.
 */
export function ParcelCostNote({ parcel, vi }: { parcel: PackingPlanParcel | null | undefined; vi: boolean }): ReactNode {
  const cost = parcel ? parcelCost(parcel) : null
  if (!cost) return null
  const t = (a: string, b: string): string => (vi ? a : b)
  const [best] = cost.compare?.cheaper ?? []
  return (
    <section className="space-y-1.5 rounded-lg border border-line bg-surface-alt px-3 py-2 text-sm" aria-label={t('Tiền bao bì của kiện', 'Packaging cost of this parcel')}>
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-ink">{t('Tiền bao bì của kiện', 'Packaging cost of this parcel')}</span>
        <span className="font-semibold tabular-nums text-ink">{vnd(cost.totalVnd, vi)}</span>
      </p>
      <dl className="space-y-0.5 text-xs text-ink-muted">
        {cost.lines.map((line) => (
          <div key={line.label} className="flex items-baseline justify-between gap-3">
            <dt className="min-w-0 truncate">{line.label}</dt>
            <dd className="shrink-0 tabular-nums">{vnd(line.costVnd, vi)}</dd>
          </div>
        ))}
      </dl>
      {cost.compare ? (
        <p className="text-xs text-ink">
          {best
            ? t(
                `Trong ${String(cost.compare.fitting)} thùng xếp vừa cả kiện, có ${String(cost.compare.cheaper.length)} thùng tiền bao bì thấp hơn; rẻ nhất là ${best.code} (bớt ${vnd(best.savesVnd, vi)}).`,
                `Of ${String(cost.compare.fitting)} boxes that hold the whole parcel, ${String(cost.compare.cheaper.length)} cost less; the cheapest is ${best.code} (saves ${vnd(best.savesVnd, vi)}).`,
              )
            : t(
                `Trong ${String(cost.compare.fitting)} thùng xếp vừa cả kiện, đây là thùng có tiền bao bì thấp nhất.`,
                `Of ${String(cost.compare.fitting)} boxes that hold the whole parcel, this one has the lowest packaging cost.`,
              )}
          {best?.reason ? ` ${t('Hệ thống không chọn vì:', 'Not chosen because:')} ${best.reason}` : ''}
        </p>
      ) : (
        <p className="text-xs text-ink-muted">
          {t(
            'Kiện này do người đóng cấu hình nên chưa có bảng so sánh với các thùng khác; bấm Tính lại để hệ thống so sánh.',
            'This parcel was configured by hand, so there is no comparison with other boxes; press Recompute to compare.',
          )}
        </p>
      )}
    </section>
  )
}
