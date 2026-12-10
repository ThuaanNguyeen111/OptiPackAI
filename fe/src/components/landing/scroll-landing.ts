function findLandingTarget(id: string): HTMLElement | null {
  const main = document.querySelector('.landing-main')
  if (main instanceof HTMLElement) {
    const nested = main.querySelector(`#${CSS.escape(id)}`)
    if (nested instanceof HTMLElement) return nested
  }
  const global = document.getElementById(id)
  return global instanceof HTMLElement ? global : null
}

export function scrollLandingSection(hash: string): void {
  const id = hash.replace(/^#/, '')
  const main = document.querySelector('.landing-main')
  const usesNestedScroller = main instanceof HTMLElement
  const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'

  if (!id || id === 'top') {
    if (usesNestedScroller) {
      main.scrollTo({ top: 0, behavior })
    } else {
      window.scrollTo({ top: 0, behavior })
    }
    return
  }

  const target = findLandingTarget(id)
  if (target) {
    target.scrollIntoView({ behavior, block: 'start' })
  }
}

export function handleLandingHashClick(
  event: { preventDefault: () => void },
  href: string,
): void {
  event.preventDefault()
  const url = new URL(window.location.href)
  url.hash = href.startsWith('#') ? href : `#${href}`
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  scrollLandingSection(href)
}

/** Vị trí cuộn để `#id` nằm đầu màn (đã trừ scroll-margin-top). */
export function landingScrollTop(id: string): number | null {
  const target = findLandingTarget(id)
  if (!target) return null
  const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0
  const main = document.querySelector('.landing-main')
  if (main instanceof HTMLElement) {
    return target.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop - margin
  }
  return target.getBoundingClientRect().top + window.scrollY - margin
}

const STOP_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/**
 * Tự cuộn đều tới `toY` trong `durationMs` ("Đi theo một đơn hàng"). Người xem tự cuộn, chạm hay bấm phím là dừng.
 * Trả hàm dừng.
 */
export function autoScrollTo(toY: number, durationMs: number): () => void {
  const main = document.querySelector('.landing-main')
  const scroller = main instanceof HTMLElement ? main : null
  const fromY = scroller ? scroller.scrollTop : window.scrollY
  const startAt = performance.now()
  let frame = 0
  const stop = (): void => {
    cancelAnimationFrame(frame)
    STOP_EVENTS.forEach((type) => window.removeEventListener(type, stop))
  }
  const step = (now: number): void => {
    const t = Math.min(1, Math.max(0, (now - startAt) / durationMs))
    // 'instant': .landing-main có scroll-behavior: smooth, cuộn mượt chồng lên từng khung sẽ bị trễ.
    ;(scroller ?? window).scrollTo({ top: fromY + (toY - fromY) * t, behavior: 'instant' })
    if (t < 1) frame = requestAnimationFrame(step)
    else stop()
  }
  STOP_EVENTS.forEach((type) => window.addEventListener(type, stop, { passive: true }))
  frame = requestAnimationFrame(step)
  return stop
}
