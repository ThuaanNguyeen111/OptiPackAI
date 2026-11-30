import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const DELAY_MS = 300

const PLACEMENT = { top: '-translate-x-1/2 -translate-y-full', bottom: '-translate-x-1/2', right: '-translate-y-1/2' }

type Position = { top: number; left: number; placement: 'top' | 'bottom' | 'right' }

/** Phần lõi của Tooltip, dùng được khi không muốn bọc thêm thẻ quanh điều khiển. */
export function useTooltip(content: ReactNode, side: 'top' | 'right' = 'top') {
  const id = useId()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [position, setPosition] = useState<Position | null>(null)

  const hide = useCallback(() => {
    clearTimeout(timer.current)
    setPosition(null)
  }, [])

  const show = useCallback(
    (anchor: Element) => {
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        const rect = anchor.getBoundingClientRect()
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
    },
    [side],
  )

  useEffect(() => () => clearTimeout(timer.current), [])

  const node = position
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
    : null

  return { show, hide, node, describedBy: position ? id : undefined }
}
