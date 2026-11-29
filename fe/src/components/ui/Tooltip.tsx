import { cloneElement, type ReactElement, type ReactNode } from 'react'
import { useTooltip } from './use-tooltip'

/** B18 — chú thích hiện sau 300 ms khi rê chuột hoặc focus bàn phím. */
export function Tooltip({
  content,
  children,
  side = 'top',
  className,
}: {
  content: ReactNode
  /** `right` cho menu thu gọn; mặc định phía trên, sát mép trên thì xuống dưới. */
  side?: 'top' | 'right'
  className?: string
  /** Một điều khiển nhận focus được (nút, liên kết). */
  children: ReactElement<{ 'aria-describedby'?: string }>
}) {
  const { show, hide, node, describedBy } = useTooltip(content, side)

  return (
    <span
      className={className ?? 'inline-flex'}
      onMouseEnter={(e) => show(e.currentTarget)}
      onMouseLeave={hide}
      onFocus={(e) => show(e.currentTarget)}
      onBlur={hide}
      onKeyDown={(e) => {
        if (e.key === 'Escape') hide()
      }}
    >
      {cloneElement(children, { 'aria-describedby': describedBy ?? children.props['aria-describedby'] })}
      {node}
    </span>
  )
}
