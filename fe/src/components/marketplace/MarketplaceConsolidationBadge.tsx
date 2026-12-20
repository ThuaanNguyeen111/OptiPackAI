import { Layers } from 'lucide-react'
import { cn } from '../../lib/cn'
import { consolidationBadgeLabel } from '../../lib/consolidation-display'
import { Button } from '../ui/Button'

type MarketplaceConsolidationBadgeProps = {
  grouped?: boolean
  orderCount?: number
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
  multiPlatform,
  platformOrderIdsText,
  compact = true,
  showOrderIds = false,
  locale = 'vi',
  onClick,
}: MarketplaceConsolidationBadgeProps) {
  let label: string
  let tone: 'primary' | 'default' | 'info'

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

  const titleParts = [
    platformOrderIdsText,
    grouped
      ? locale === 'vi'
        ? 'Bấm để lọc các đơn cùng nhóm'
        : 'Click to filter this group'
      : undefined,
  ].filter(Boolean)
  const title = titleParts.length > 0 ? titleParts.join(' · ') : undefined

  // 21/12/2026 — "Loại đơn" là chữ kèm biểu tượng, không phải nhãn tô màu: cột Trạng thái bên cạnh
  // đã có nhãn màu, thêm một nhãn nữa làm hàng rối. Đơn gộp: chữ đậm + biểu tượng xếp chồng; đơn lẻ: chữ mờ.
  const isGrouped = tone !== 'default'
  const body = (
    <>
      <span
        className={cn(
          'inline-flex items-center gap-1 whitespace-nowrap text-xs',
          isGrouped ? 'font-medium text-ink' : 'text-ink-subtle',
        )}
      >
        {isGrouped ? <Layers aria-hidden className="size-3.5 text-primary" /> : null}
        {label}
      </span>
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
