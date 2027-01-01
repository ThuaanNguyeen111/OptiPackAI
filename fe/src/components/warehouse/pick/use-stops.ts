import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import { railTravel } from './pick-rail'

/** Phần món kế ló ra và mờ dần ở mép phải, để biết còn nữa. */
export const PEEK = 36

/** Mỗi lúc hiện trọn bao nhiêu món và mỗi món rộng bao nhiêu, để mép dải luôn trùng mép một món. */
export function stopFit(width: number, count: number): { shown: number; stop: number } {
  if (count * 180 <= width) return { shown: count, stop: Math.min(420, width / count) }
  let shown = Math.max(1, Math.round((width - PEEK) / 200))
  if (shown > 1 && (width - PEEK) / shown < 180) shown -= 1
  return { shown, stop: (width - PEEK) / shown }
}

/** Món đầu dải: giữ nguyên nếu món cần xem đã nằm trọn trong dải, không thì để món liền trước nó đứng đầu. */
export function stopStart(start: number, at: number, shown: number, count: number): number {
  const last = Math.max(0, count - shown)
  const keep = at < 0 || (at >= start && at < start + shown)
  return Math.max(0, Math.min(last, keep ? start : shown > 1 ? at - 1 : at))
}

/** Dải món: bề rộng món và chỗ cuộn đặt thẳng lên phần tử, không qua React, nên thu mở nhóm chờ dải co giãn theo từng khung hình. */
export function useStops(count: number): { track: RefObject<HTMLOListElement | null>; show: (at: number, smooth: boolean) => void } {
  const track = useRef<HTMLOListElement>(null)
  const start = useRef(0)
  const focus = useRef(0)
  const move = useRef<{ from: number; to: number; a: { stop: number; start: number }; b: { stop: number; start: number } } | null>(null)
  const place = useCallback(
    (stop: number, at: number) => {
      const box = track.current
      if (!box) return
      box.style.setProperty('--stop', `${stop.toFixed(3)}px`)
      box.scrollLeft = at * stop
    },
    [],
  )
  const edge = useCallback(() => {
    const box = track.current
    if (!box) return
    const { shown } = stopFit(box.clientWidth, count)
    box.toggleAttribute('data-more', start.current < count - shown)
    box.toggleAttribute('data-long', shown < count)
  }, [count])
  const show = useCallback(
    (at: number, smooth: boolean) => {
      const box = track.current
      if (!box || at < 0) return
      focus.current = at
      const width = move.current ? move.current.to : box.clientWidth
      const { shown, stop } = stopFit(width, count)
      const next = stopStart(start.current, at, shown, count)
      const same = next === start.current
      start.current = next
      if (move.current) {
        move.current.b = { stop, start: next }
        return
      }
      edge()
      if (!same && smooth && typeof box.scrollTo === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) box.scrollTo({ left: next * stop, behavior: 'smooth' })
      else place(stop, next)
    },
    [count, edge, place],
  )
  useLayoutEffect(() => {
    const box = track.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const settle = (): void => {
      const { shown, stop } = stopFit(box.clientWidth, count)
      start.current = stopStart(start.current, focus.current, shown, count)
      place(stop, start.current)
      box.removeAttribute('data-move')
      edge()
    }
    const begin = (): void => {
      const width = box.getBoundingClientRect().width
      const to = width + railTravel(box)
      if (Math.abs(to - width) < 1) return
      if (move.current) {
        // Đổi chiều: hai đầu đã có sẵn, chỉ quay lại đầu kia.
        const { from, a, b } = move.current
        move.current = { from: move.current.to, to: from, a: b, b: a }
        start.current = a.start
        return
      }
      const now = stopFit(width, count)
      const end = stopFit(to, count)
      const a = { stop: now.stop, start: start.current }
      const b = { stop: end.stop, start: stopStart(start.current, focus.current, end.shown, count) }
      start.current = b.start
      move.current = { from: width, to, a, b }
      box.setAttribute('data-move', '')
      box.setAttribute('data-more', '')
      box.setAttribute('data-long', '')
    }
    const resize = (): void => {
      const run = move.current
      if (!run) return settle()
      const t = Math.max(0, Math.min(1, (box.getBoundingClientRect().width - run.from) / (run.to - run.from)))
      const mix = (a: number, b: number): number => a + (b - a) * t
      place(mix(run.a.stop, run.b.stop), mix(run.a.start, run.b.start))
      if (Math.abs(railTravel(box)) > 0.5) return
      move.current = null
      settle()
    }
    let wait = 0
    const scrolled = (): void => {
      window.clearTimeout(wait)
      wait = window.setTimeout(() => {
        if (move.current) return
        const { shown, stop } = stopFit(box.clientWidth, count)
        start.current = Math.max(0, Math.min(Math.max(0, count - shown), Math.round(box.scrollLeft / stop)))
        edge()
      }, 120)
    }
    settle()
    const observer = new ResizeObserver(resize)
    observer.observe(box)
    const body = box.closest('.pk-body')
    body?.addEventListener('pk-rail', begin)
    box.addEventListener('scroll', scrolled, { passive: true })
    return () => {
      window.clearTimeout(wait)
      observer.disconnect()
      body?.removeEventListener('pk-rail', begin)
      box.removeEventListener('scroll', scrolled)
    }
  }, [count, edge, place])
  return { track, show }
}
