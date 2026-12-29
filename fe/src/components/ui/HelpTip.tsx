import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'

export type HelpContent = {
  title: string
  text: string
  /** Bỏ trống khi thiếu số để làm ví dụ. */
  example?: string
  /** Có thì hiện từng phần kèm nhãn đậm (Ý nghĩa, Cách tính, Cần lưu ý khi) thay cho `text` và `example`. */
  parts?: readonly { name: string; text: string }[]
}

const OPEN_DELAY_MS = 150
/** Đủ để đưa chuột từ biểu tượng sang bảng. */
const CLOSE_DELAY_MS = 180
const GAP = 6
const EDGE = 8

/** Mỗi lúc chỉ một bảng: bảng mới mở thì bảng cũ đóng. */
let current: { id: string; close: () => void } | null = null

type Place = { left: number; top: number; arrow: number; below: boolean }

/**
 * Biểu tượng "?" giải thích một dòng số. Rê chuột, chạm hoặc Tab tới là hiện; Esc hay chạm ra ngoài thì tắt.
 * Bảng vẽ ở body nên không đẩy nội dung và không bị khung cắt.
 */
export function HelpTip({ help, label = 'Giải thích' }: { help: HelpContent; label?: string }) {
  const id = useId()
  const anchor = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<Place | null>(null)

  const close = useCallback(() => {
    clearTimeout(timer.current)
    setOpen(false)
    setPlace(null)
    if (current?.id === id) current = null
  }, [id])

  const show = useCallback(() => {
    clearTimeout(timer.current)
    if (current && current.id !== id) current.close()
    current = { id, close }
    setOpen(true)
  }, [id, close])

  const leave = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (!anchor.current?.matches(':focus-visible')) close()
    }, CLOSE_DELAY_MS)
  }, [close])

  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (current?.id === id) current = null
    },
    [id],
  )

  useLayoutEffect(() => {
    if (!open) return
    const update = (): void => {
      const at = anchor.current?.getBoundingClientRect()
      const box = panel.current?.getBoundingClientRect()
      if (!at || !box) return
      if (at.bottom < 0 || at.top > window.innerHeight) {
        close()
        return
      }
      const center = at.left + at.width / 2
      const width = document.documentElement.clientWidth
      const left = Math.min(width - box.width - EDGE, Math.max(EDGE, center - box.width / 2))
      const below = at.top - box.height - GAP < EDGE && window.innerHeight - at.bottom > at.top
      setPlace({
        left,
        top: below ? at.bottom + GAP : at.top - box.height - GAP,
        arrow: Math.min(box.width - 14, Math.max(14, center - left)),
        below,
      })
    }
    update()
    window.addEventListener('scroll', update, { passive: true, capture: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, { capture: true })
      window.removeEventListener('resize', update)
    }
  }, [open, close, help])

  useEffect(() => {
    if (!open) return
    const outside = (event: Event): void => {
      const target = event.target as Node
      if (!anchor.current?.contains(target) && !panel.current?.contains(target)) close()
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    // window chạy trước document: trong hộp thoại, Esc chỉ tắt bảng này, không đóng cả hộp.
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open, close])

  const enter = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return
    clearTimeout(timer.current)
    if (!open) timer.current = setTimeout(show, OPEN_DELAY_MS)
  }

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="help-tip"
        aria-label={`${label}: ${help.title}`}
        aria-describedby={open ? id : undefined}
        onPointerEnter={enter}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') leave()
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) show()
        }}
        onClick={(event) => {
          event.stopPropagation()
          if (open && (event.nativeEvent as globalThis.PointerEvent).pointerType === 'touch') close()
          else show()
        }}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
          <circle cx="8" cy="8" r="7.25" />
          <path d="M6.1 6.3a1.95 1.95 0 1 1 2.75 1.8c-.55.27-.85.6-.85 1.2" />
          <circle className="help-tip-dot" cx="8" cy="11.4" r=".8" />
        </svg>
      </button>
      {open
        ? createPortal(
            <div
              ref={panel}
              id={id}
              role="tooltip"
              className="help-tip-panel"
              data-below={place?.below || undefined}
              data-parts={help.parts ? true : undefined}
              // Hộp thoại đang mở tắt chuột ở ngoài hộp: bật lại, nếu không chạm vào bảng là đóng hộp.
              style={
                place
                  ? ({ left: place.left, top: place.top, pointerEvents: 'auto', '--help-arrow': `${place.arrow}px` } as React.CSSProperties)
                  : { left: 0, top: 0, visibility: 'hidden' }
              }
              onPointerEnter={() => clearTimeout(timer.current)}
              onPointerLeave={leave}
            >
              <strong>{help.title}</strong>
              {help.parts ? (
                <dl>
                  {help.parts.map((part) => <div key={part.name}><dt>{part.name}</dt><dd>{part.text}</dd></div>)}
                </dl>
              ) : (
                <>
                  <p>{help.text}</p>
                  {help.example ? <p className="help-tip-example">{help.example}</p> : null}
                </>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

/** Tên dòng kèm "?". Chữ cuối dính với biểu tượng để biểu tượng không rớt một mình xuống dòng. */
export function HelpLabel({ children, help, label }: { children: string; help: HelpContent; label?: string }) {
  const cut = children.lastIndexOf(' ') + 1
  return (
    <>
      {children.slice(0, cut)}
      <span className="whitespace-nowrap">
        {children.slice(cut)}
        <HelpTip help={help} label={label} />
      </span>
    </>
  )
}
