import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getDashboardSummary, type DashboardActionQueue } from '../../api/dashboard.api'
import { getIncidentSummary, type IncidentSummary } from '../../api/order-groups.api'
import { cn } from '../../lib/cn'
import { NO_FILTER, buildSummaryCards, type CardTone, type GroupFilter } from './group-summary'

const TONE_CLASS: Record<CardTone, string> = {
  danger: 'border-danger/40 bg-danger-soft text-danger',
  warning: 'border-warning/40 bg-warning-soft text-warning',
  neutral: 'border-line bg-surface text-ink-muted',
}

function sameFilter(a: GroupFilter, b: GroupFilter): boolean {
  return (Object.keys(NO_FILTER) as (keyof GroupFilter)[]).every((key) => a[key] === b[key])
}

/**
 * Hàng thẻ tóm tắt việc kẹt ở đầu trang. Chỉ Admin và Chủ cửa hàng gọi được 2 API số đếm
 * (vai trò khác bị 403) nên component này chỉ dựng khi `enabled`. Lỗi thì ẩn cả hàng, không báo đỏ.
 */
export function GroupSummaryCards({
  enabled,
  vi,
  filter,
  onApply,
  reloadKey,
  incidentsPath,
}: {
  enabled: boolean
  vi: boolean
  filter: GroupFilter
  onApply: (next: GroupFilter) => void
  /** Đổi giá trị này để tải lại số đếm (VD sau khi tải lại danh sách). */
  reloadKey: number
  /** Đường dẫn trang Sự cố nếu tài khoản vào được; null = thẻ không bấm được. */
  incidentsPath: string | null
}) {
  const [queue, setQueue] = useState<DashboardActionQueue | null>(null)
  const [incidents, setIncidents] = useState<IncidentSummary | null>(null)
  const { platform } = filter

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    // Số đếm việc chờ không phụ thuộc khoảng ngày, nhưng API bắt `from` < `to`: lấy 24 giờ gần nhất.
    const now = Date.now()
    void getDashboardSummary({ from: new Date(now - 24 * 60 * 60 * 1000).toISOString(), to: new Date(now).toISOString(), ...(platform ? { platform } : {}) })
      .then((summary) => {
        if (!cancelled) setQueue(summary.actionQueue)
      })
      .catch(() => undefined)
    void getIncidentSummary()
      .then((summary) => {
        if (!cancelled) setIncidents(summary)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [enabled, reloadKey, platform])

  if (!enabled) return null
  const cards = buildSummaryCards(queue, incidents, vi, incidentsPath, platform)
  if (cards.length === 0) return null

  return (
    <div
      role="group"
      aria-label={vi ? 'Việc cần chú ý' : 'Needs attention'}
      className="grid grid-cols-2 gap-2 xl:grid-cols-4"
    >
      {cards.map((card) => {
        const active = card.filter ? sameFilter(filter, card.filter) : false
        const tone: CardTone = card.value > 0 ? card.tone : 'neutral'
        // Số và nhãn nằm cạnh nhau cho thẻ thấp, nhường chỗ cho bảng. Thẻ số 0 mờ đi để việc thật nổi lên.
        const body = (
          <span className="flex items-center gap-2.5">
            <span className="min-w-6 text-xl leading-none font-semibold tabular-nums">{card.value}</span>
            <span className="min-w-0">
              <span className={cn('block text-xs leading-tight font-medium', card.value > 0 ? 'text-ink' : 'text-ink-muted')}>
                {card.label}
              </span>
              {card.hint ? <span className="mt-0.5 block text-xs leading-tight text-ink-muted">{card.hint}</span> : null}
            </span>
          </span>
        )
        const className = cn(
          'rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          TONE_CLASS[tone],
          active && 'ring-2 ring-primary',
          (card.filter || card.to) && card.value > 0 && 'cursor-pointer hover:brightness-95',
        )
        if (card.to && card.value > 0) {
          return (
            <Link key={card.key} to={card.to} className={className} title={card.description}>
              {body}
            </Link>
          )
        }
        if (card.filter) {
          const next = active ? { ...NO_FILTER, platform } : card.filter
          return (
            // eslint-disable-next-line no-restricted-syntax -- thẻ số liệu bấm được để lọc, không phải nút lệnh
            <button
              key={card.key}
              type="button"
              aria-pressed={active}
              disabled={card.value === 0 && !active}
              className={cn(className, 'disabled:cursor-default')}
              title={card.description}
              onClick={() => onApply(next)}
            >
              {body}
            </button>
          )
        }
        return (
          <div key={card.key} className={className} title={card.description}>
            {body}
          </div>
        )
      })}
    </div>
  )
}
