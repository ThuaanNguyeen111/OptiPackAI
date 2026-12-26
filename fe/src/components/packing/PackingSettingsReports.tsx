import { useEffect, useState } from 'react'
import { getPackingFeedback } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { type PackingFeedbackReport, type PackingReport } from '../../types/packing-plan'
import { vnToday } from '../../lib/dashboard-range'
import { dayRange } from '../dashboard/overview-format'
import { Spinner } from '../ui/Spinner'

function pct(value: number | null): string {
  if (value == null) return '—'
  return `${Math.round(value * 1000) / 10}%`
}

export function PackingReportsPanel({
  vi,
  from,
  to,
  report,
}: {
  vi: boolean
  from: string
  to: string
  report: PackingReport | null
}) {
  const [feedback, setFeedback] = useState<PackingFeedbackReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void getPackingFeedback({ from, to })
        .then(setFeedback)
        .catch((err: unknown) => setError(formatApiError(err)))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [from, to])

  return (
    <section className="space-y-3">
      <h2 className="dash-section-title">
        {vi ? 'Kết quả đóng gói' : 'Packing results'}{' '}
        <span className="text-xs font-normal text-ink-muted">
          {dayRange(vnToday(new Date(from)), vnToday(new Date(Date.parse(to) - 1)))}
        </span>
      </h2>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {!report ? (
        <p className="flex items-center gap-2 text-xs text-ink-muted">
          <Spinner label="" className="size-3.5" />
          {vi ? 'Đang tải…' : 'Loading…'}
        </p>
      ) : (
        <dl className="dash-metrics dash-metrics-3">
          <div className="dash-metric">
            <dt className="dash-metric-top">{vi ? 'Nhóm' : 'Groups'}</dt>
            <dd className="dash-metric-value">{report.groups}</dd>
          </div>
          <div className="dash-metric">
            <dt className="dash-metric-top">{vi ? 'Kiện' : 'Parcels'}</dt>
            <dd className="dash-metric-value">{report.parcels}</dd>
          </div>
          <div className="dash-metric">
            <dt className="dash-metric-top">{vi ? 'Đơn' : 'Orders'}</dt>
            <dd className="dash-metric-value">{report.orders}</dd>
          </div>
        </dl>
      )}
      {feedback ? (
        <p className="text-xs text-ink-muted">
          {vi
            ? `Làm theo gợi ý ${pct(feedback.followedRate)} · chỉnh ${String(feedback.adjustedPlans)} · từ chối ${String(feedback.rejectedPlans)}`
            : `Followed ${pct(feedback.followedRate)} · adjusted ${String(feedback.adjustedPlans)} · rejected ${String(feedback.rejectedPlans)}`}
        </p>
      ) : null}
      {feedback && feedback.suggestions.length > 0 ? (
        <ul className="space-y-1 text-xs text-ink">
          {feedback.suggestions.slice(0, 5).map((item) => (
            <li key={`${item.reason}-${item.message}`}>{item.message}</li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
