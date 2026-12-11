import { Badge } from '../ui/Badge'
import { consolidationBadgeLabel } from '../../lib/consolidation-display'
import { Button } from '../ui/Button'

type MarketplaceConsolidationBadgeProps = {
  grouped?: boolean
  orderCount?: number
  /** Số nền tảng khác nhau (giữ cho caller; nhãn list luôn «Gộp đa sàn»). */
  platformCount?: number
  multiPlatform?: boolean
  /** Chỉ dùng cho tooltip — không hiện dòng chữ phụ trên list (tránh rối UI) */
  platformOrderIdsText?: string
  /** List = true (mặc định): nhãn ngắn, 1 dòng. Detail = false: nhãn đầy đủ + có thể hiện IDs */
  compact?: boolean
  showOrderIds?: boolean
  locale?: 'vi' | 'en'
  onClick?: () => void
}

export function MarketplaceConsolidationBadge({
  grouped = false,
  orderCount,
  platformCount,
  multiPlatform,
  platformOrderIdsText,
  compact = true,
  showOrderIds = false,
  locale = 'vi',
  onClick,
}: MarketplaceConsolidationBadgeProps) {
  let label: string
  let tone: 'primary' | 'default' | 'warning'

  if (multiPlatform !== undefined) {
    // `orderCount` của danh sách chỉ đếm các đơn đã tải về; đơn cùng nhóm có thể ở trang sau.
    // BE đã báo đơn gộp thì nhóm có ít nhất 2 đơn — không được hạ xuống "Đơn lẻ".
    const count = grouped ? Math.max(orderCount ?? 2, 2) : (orderCount ?? 1)
    const resolved = consolidationBadgeLabel(
      multiPlatform,
      count,
      locale,
      compact,
      platformCount,
    )
    label = resolved.label
    tone = resolved.tone
  } else if (grouped) {
    label = locale === 'vi' ? 'Đơn gộp' : 'Grouped'
    tone = 'primary'
  } else {
    label = locale === 'vi' ? 'Đơn lẻ' : 'Standalone'
    tone = 'default'
  }

  const titleParts = [
    platformOrderIdsText,
    grouped
      ? locale === 'vi'
        ? 'Bấm để lọc các đơn cùng nhóm'
        : 'Click to filter this group'
      : undefined,
  ].filter(Boolean)
  const title = titleParts.length > 0 ? titleParts.join(' · ') : undefined

  const badgeClass =
    multiPlatform && grouped
      ? 'whitespace-nowrap rounded-full border border-warning/40 bg-warning-soft font-medium text-warning'
      : 'whitespace-nowrap'

  const body = (
    <>
      <Badge tone={tone} className={badgeClass}>
        {label}
      </Badge>
      {showOrderIds && platformOrderIdsText ? (
        <span className="mt-0.5 max-w-[220px] truncate font-mono text-xs leading-snug text-ink-muted">
          {platformOrderIdsText}
        </span>
      ) : null}
    </>
  )

  if (!onClick) {
    return (
      <span className="inline-flex flex-col items-start gap-0.5" title={title}>
        {body}
      </span>
    )
  }

  return (
    <Button
      variant="ghost"
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      title={title}
      className="inline-flex h-auto max-w-full flex-col items-start gap-0 rounded-full p-0 text-left hover:bg-transparent"
    >
      {body}
    </Button>
  )
}
