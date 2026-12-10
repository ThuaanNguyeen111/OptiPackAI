import { Badge } from '../ui/Badge'
import { consolidationBadgeLabel } from '../../lib/consolidation-display'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'

type MarketplaceConsolidationBadgeProps = {
  grouped?: boolean
  orderCount?: number
  /** Số nền tảng khác nhau — tooltip, không đưa vào nhãn */
  platformCount?: number
  multiPlatform?: boolean
  /** Chỉ dùng cho tooltip — không hiện dòng chữ phụ trên list (tránh rối UI) */
  platformOrderIdsText?: string
  /** List = true (mặc định): nhãn ngắn với đơn cùng sàn. Đa sàn luôn "Gộp đa sàn (N đơn)". */
  compact?: boolean
  showOrderIds?: boolean
  locale?: 'vi' | 'en'
  onClick?: () => void
}

const CHIP =
  'whitespace-nowrap rounded-full px-2.5 py-px text-[11px] font-medium leading-5 tracking-tight tabular-nums'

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

  const platformsHint =
    multiPlatform && grouped
      ? locale === 'vi'
        ? `${platformCount ?? Math.max(orderCount ?? 2, 2)} nền tảng`
        : `${platformCount ?? Math.max(orderCount ?? 2, 2)} platforms`
      : undefined
  const titleParts = [
    platformsHint,
    platformOrderIdsText,
    grouped
      ? locale === 'vi'
        ? 'Bấm để lọc các đơn cùng nhóm'
        : 'Click to filter this group'
      : undefined,
  ].filter(Boolean)
  const title = titleParts.length > 0 ? titleParts.join(' · ') : undefined

  const badgeClass = cn(
    CHIP,
    multiPlatform && grouped && 'border border-warning/35',
    grouped && !multiPlatform && 'border border-primary/25',
    !grouped && 'border border-line',
  )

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
