import { cloneElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const DELAY_MS = 300

const PLACEMENT = { top: '-translate-x-1/2 -translate-y-full', bottom: '-translate-x-1/2', right: '-translate-y-1/2' }

type Position = { top: number; left: number; placement: 'top' | 'bottom' | 'right' }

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
  const id = useId()
  const anchor = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [position, setPosition] = useState<Position | null>(null)

  const hide = () => {
    clearTimeout(timer.current)
    setPosition(null)
  }
  const show = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const rect = anchor.current?.getBoundingClientRect()
      if (!rect) return
      if (side === 'right') {
        setPosition({ top: rect.top + rect.height / 2, left: rect.right + 8, placement: 'right' })
        return
      }
      const below = rect.top < 48
      // Chú thích rộng tối đa 256 px: giữ tâm cách mép ít nhất một nửa.
      const center = rect.left + rect.width / 2
      const left = Math.min(Math.max(center, 136), Math.max(136, window.innerWidth - 136))
      setPosition({ top: below ? rect.bottom + 6 : rect.top - 6, left, placement: below ? 'bottom' : 'top' })
    }, DELAY_MS)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <span
      ref={anchor}
      className={className ?? 'inline-flex'}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(e) => {
        if (e.key === 'Escape') hide()
      }}
    >
      {cloneElement(children, { 'aria-describedby': position ? id : children.props['aria-describedby'] })}
      {position
        ? createPortal(
            <span
              id={id}
              role="tooltip"
              style={{ top: position.top, left: position.left }}
              className={`pointer-events-none fixed z-[90] max-w-64 rounded-md bg-ink px-2 py-1 text-xs text-surface shadow-lg ${PLACEMENT[position.placement]}`}
            >
              {content}
            </span>,
            document.body,
          )
        : null}
    </span>
  )
}
