import { useState, type KeyboardEvent, type PointerEvent } from 'react'

/**
 * Rê chuột, chạm, hoặc phím mũi tên để xem số từng ngày. Cả biểu đồ chỉ một điểm Tab.
 * `points`: các ngày nằm ở điểm từ mép trái tới mép phải; bỏ trống thì mỗi ngày là một ô đều nhau.
 */
export function useColumns(count: number, name: string, say: (at: number) => string, points = false) {
  const [picked, setAt] = useState<number | null>(null)
  const at = picked !== null && picked < count ? picked : null
  const under = (event: PointerEvent): number => {
    const box = event.currentTarget.getBoundingClientRect()
    const share = (event.clientX - box.left) / Math.max(1, box.width)
    return Math.max(0, Math.min(count - 1, points ? Math.round(share * (count - 1)) : Math.floor(share * count)))
  }
  const shown = at ?? count - 1
  return {
    at,
    area: {
      className: 'rp-hit',
      tabIndex: 0,
      role: 'slider',
      'aria-label': name,
      'aria-valuemin': 1,
      'aria-valuemax': count,
      'aria-valuenow': shown + 1,
      'aria-valuetext': say(shown),
      onPointerMove: (event: PointerEvent): void => { if (event.pointerType === 'mouse') setAt(under(event)) },
      onPointerDown: (event: PointerEvent): void => setAt(under(event)),
      onPointerLeave: (event: PointerEvent): void => { if (event.pointerType === 'mouse') setAt(null) },
      onFocus: (event: { currentTarget: Element }): void => { if (event.currentTarget.matches(':focus-visible')) setAt((now) => now ?? count - 1) },
      onBlur: (): void => setAt(null),
      onKeyDown: (event: KeyboardEvent): void => {
        const next = { ArrowRight: shown + 1, ArrowUp: shown + 1, ArrowLeft: shown - 1, ArrowDown: shown - 1, Home: 0, End: count - 1 }[event.key]
        if (next === undefined) return
        event.preventDefault()
        setAt(Math.max(0, Math.min(count - 1, next)))
      },
    } as const,
  }
}

/** Vạch chia đều: tối đa `most / step` vạch, bước là số tròn. */
export function roundStep(most: number, lines: number): number {
  const unit = 10 ** Math.floor(Math.log10(most / lines))
  return [1, 2, 2.5, 5, 10].map((k) => k * unit).find((k) => most / k <= lines * 1.2) ?? most

}
